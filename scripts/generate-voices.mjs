import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT_DIR, '.env');
const MANIFEST_PATH = path.join(__dirname, 'voice-lines.json');
const OUTPUT_DIR = path.join(ROOT_DIR, 'public', 'audio', 'voices');

const API_URL = 'https://openrouter.ai/api/v1/audio/speech';
const MODEL = 'elevenlabs/eleven-v4';
const X_TITLE = '%D0%98%D0%98';
const MIN_MP3_BYTES = 1024;
const MAX_RETRIES = 2;
const DEFAULT_CONCURRENCY = 2;
const REQUEST_DELAY_MS = 250;

const TEST_IDS = [
  'archer_attack_1',
  'spear_select_1',
  'batyr_attack_1',
  'khan_retreat_1',
];

function loadEnv(envPath) {
  if (!fs.existsSync(envPath)) {
    return;
  }
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const normalized = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIndex = normalized.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = normalized.slice(0, eqIndex).trim();
    let value = normalized.slice(eqIndex + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function sanitize(text, secret) {
  let out = String(text ?? '');
  if (secret && secret.length > 0) {
    out = out.split(secret).join('[REDACTED]');
  }
  return out;
}

function isValidMp3Buffer(buf) {
  if (!buf || buf.length < MIN_MP3_BYTES) {
    return false;
  }
  const hasId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
  const hasMpegSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
  return hasId3 || hasMpegSync;
}

function isValidExistingMp3(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < MIN_MP3_BYTES) {
      return false;
    }
    const fd = fs.openSync(filePath, 'r');
    try {
      const header = Buffer.alloc(16);
      const read = fs.readSync(fd, header, 0, header.length, 0);
      if (read < 3) {
        return false;
      }
      const hasId3 = header[0] === 0x49 && header[1] === 0x44 && header[2] === 0x33;
      const hasMpegSync = header[0] === 0xff && (header[1] & 0xe0) === 0xe0;
      return hasId3 || hasMpegSync;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function parseArgs(argv) {
  let mode = null;
  let onlyId = null;
  let force = false;
  let concurrency = DEFAULT_CONCURRENCY;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--test') {
      mode = 'test';
    } else if (arg === '--all') {
      mode = 'all';
    } else if (arg === '--only') {
      mode = 'only';
      onlyId = argv[i + 1] ?? null;
      i += 1;
      if (!onlyId || onlyId.startsWith('--')) {
        throw new Error('Flag --only requires a line id.');
      }
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--concurrency') {
      const raw = argv[i + 1];
      i += 1;
      const parsed = Number.parseInt(raw, 10);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 4) {
        throw new Error('Flag --concurrency expects an integer between 1 and 4.');
      }
      concurrency = parsed;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { mode, onlyId, force, concurrency };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerVal) {
  if (!headerVal) return null;
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(secs * 1000, 15000);
  }
  return null;
}

async function synthesizeLine(line, apiKey) {
  const payload = {
    model: MODEL,
    input: line.ttsText,
    voice: line.voice,
    response_format: 'mp3',
  };

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    let res;
    try {
      res = await fetch(API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'X-Title': X_TITLE,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (attempt < MAX_RETRIES) {
        const waitMs = 1000 * (attempt + 1);
        console.warn(`  Retry ${attempt + 1}/${MAX_RETRIES} for ${line.id} after network error: ${sanitize(err?.message, apiKey)}`);
        await sleep(waitMs);
        continue;
      }
      throw new Error(`Network error for ${line.id}: ${sanitize(err?.message, apiKey)}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();

    if (!res.ok) {
      const errBody = sanitize(await res.text().catch(() => ''), apiKey).slice(0, 600);
      const retryable = res.status === 429 || (res.status >= 500 && res.status <= 599);
      if (retryable && attempt < MAX_RETRIES) {
        const waitMs = parseRetryAfterMs(res.headers.get('retry-after')) ?? 1200 * (attempt + 1);
        console.warn(`  Retry ${attempt + 1}/${MAX_RETRIES} for ${line.id} after HTTP ${res.status} (wait ${waitMs}ms)`);
        await sleep(waitMs);
        continue;
      }
      throw new Error(
        `HTTP ${res.status} ${res.statusText} (content-type: ${contentType || 'none'}): ${errBody}`
      );
    }

    if (
      contentType.includes('application/json') ||
      contentType.includes('text/') ||
      contentType.includes('html')
    ) {
      const bodyText = sanitize(await res.text().catch(() => ''), apiKey).slice(0, 600);
      throw new Error(
        `Unexpected non-audio content-type "${contentType}" from OpenRouter: ${bodyText}`
      );
    }

    const arrayBuffer = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuffer);

    if (!isValidMp3Buffer(buf)) {
      const preview = sanitize(
        buf.subarray(0, 240).toString('utf8').replace(/[^\x20-\x7e\u0400-\u04ff]/g, '.'),
        apiKey
      );
      throw new Error(
        `Invalid MP3 payload (${buf.length} bytes, content-type: ${contentType || 'none'}, head: "${preview}")`
      );
    }

    return buf;
  }

  throw new Error(`Exhausted retries for ${line.id}`);
}

async function main() {
  loadEnv(ENV_PATH);

  const { mode, onlyId, force, concurrency } = parseArgs(process.argv.slice(2));
  if (!mode) {
    console.error('Usage: node scripts/generate-voices.mjs (--test | --all | --only <id>) [--force] [--concurrency 1-4]');
    process.exit(1);
  }

  const apiKey = (process.env.OPENROUTER_API_KEY || '').trim();
  if (!apiKey) {
    console.error('Error: OPENROUTER_API_KEY is missing in environment and .env');
    process.exit(1);
  }

  const lines = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const byId = new Map(lines.map((item) => [item.id, item]));

  let selected = [];
  let allowOverwrite = force;

  if (mode === 'test') {
    selected = TEST_IDS.map((id) => {
      const found = byId.get(id);
      if (!found) {
        throw new Error(`Test line id not found in manifest: ${id}`);
      }
      return found;
    });
  } else if (mode === 'all') {
    selected = lines;
  } else if (mode === 'only') {
    const found = byId.get(onlyId);
    if (!found) {
      throw new Error(`Line id not found in manifest: ${onlyId}`);
    }
    selected = [found];
    allowOverwrite = true;
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  console.log(`Mode: ${mode} | Lines: ${selected.length} | Model: ${MODEL} | Concurrency: ${concurrency} | Overwrite: ${allowOverwrite}`);

  let cursor = 0;
  let generated = 0;
  let skipped = 0;
  let failed = 0;
  let totalTtsChars = 0;
  let totalDisplayChars = 0;
  let totalBytes = 0;
  const errors = [];

  async function worker() {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= selected.length) {
        return;
      }

      const line = selected[index];
      const outPath = path.join(OUTPUT_DIR, `${line.id}.mp3`);
      const label = `[${index + 1}/${selected.length}] ${line.id}`;

      if (!allowOverwrite && isValidExistingMp3(outPath)) {
        const size = fs.statSync(outPath).size;
        skipped += 1;
        totalBytes += size;
        console.log(`${label} — skipped (valid cached, ${size} bytes)`);
        continue;
      }

      try {
        const buf = await synthesizeLine(line, apiKey);
        const tmpPath = `${outPath}.tmp`;
        fs.writeFileSync(tmpPath, buf);
        fs.renameSync(tmpPath, outPath);

        generated += 1;
        totalTtsChars += line.ttsText.length;
        totalDisplayChars += line.displayText.length;
        totalBytes += buf.length;
        console.log(`${label} — ${buf.length} bytes (voice: ${line.voice}, chars: ${line.ttsText.length})`);
      } catch (err) {
        failed += 1;
        const msg = sanitize(err?.message || String(err), apiKey);
        errors.push({ id: line.id, error: msg });
        console.error(`${label} — FAILED: ${msg}`);
      }

      if (cursor < selected.length && REQUEST_DELAY_MS > 0) {
        await sleep(REQUEST_DELAY_MS);
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, selected.length) }, () => worker());
  await Promise.all(workers);

  const mb = (totalBytes / (1024 * 1024)).toFixed(3);
  console.log('\nSummary:');
  console.log(`  Generated: ${generated}`);
  console.log(`  Skipped:   ${skipped}`);
  console.log(`  Failed:    ${failed}`);
  console.log(`  Chars sent (ttsText):     ${totalTtsChars}`);
  console.log(`  Chars text (displayText): ${totalDisplayChars}`);
  console.log(`  Total size (selected):    ${totalBytes} bytes (${mb} MB)`);

  if (failed > 0) {
    console.error('\nFailures:');
    for (const item of errors) {
      console.error(`  - ${item.id}: ${item.error}`);
    }
    process.exit(1);
  }
}

main().catch((err) => {
  const apiKey = (process.env.OPENROUTER_API_KEY || '').trim();
  console.error('Fatal error:', sanitize(err?.message || String(err), apiKey));
  process.exit(1);
});

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_LOCAL_PATH = path.join(ROOT_DIR, '.env.local');
const ENV_PATH = path.join(ROOT_DIR, '.env');
const ART_TS_PATH = path.join(ROOT_DIR, 'src', 'ui', 'art.ts');
const CONCEPTS_DIR = path.join(ROOT_DIR, 'public', 'images', 'concepts');
const IMAGES_DIR = path.join(ROOT_DIR, 'public', 'images');
const ICONS_DIR = path.join(ROOT_DIR, 'public', 'images', 'icons');
const VIDEO_DIR = path.join(ROOT_DIR, 'public', 'video');
const VIDEO_OUT_PATH = path.join(VIDEO_DIR, 'menu-bg.mp4');

const CHAT_API_URL = 'https://openrouter.ai/api/v1/chat/completions';
const VIDEO_API_URL = 'https://openrouter.ai/api/v1/videos';
const DEFAULT_IMAGE_MODEL = 'google/gemini-3.1-flash-image-preview';
const PRO_IMAGE_MODEL = 'google/gemini-3-pro-image-preview';
const DEFAULT_VIDEO_MODEL = 'google/veo-3.1-fast';
const DEFAULT_BUDGET_USD = 5.0;
const DEFAULT_DURATION_SEC = 8;
const DEFAULT_RESOLUTION = '1080p';
const POLL_INTERVAL_MS = 10_000;
const POLL_TIMEOUT_MS = 10 * 60_000;
const MAX_RETRIES = 2;
const X_TITLE = 'Uly%20Kosh%201465';
const MIN_IMAGE_BYTES = 1024;
const MIN_VIDEO_BYTES = 4096;

const MIME_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
};

const EXT_TO_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

const CONCEPT_PROMPTS = [
  {
    id: 1,
    fileBase: 'menu-concept-1',
    prompt:
      'Seamless unified 16:9 widescreen cinematic landscape painting of the 15th-century Kazakh steppe at radiant early morning during the Great Migration (Uly Kosh, 1465). Natural continuous lighting spans the entire image from edge to edge with NO split screen, NO vertical seam, NO overlay strip, NO shaded panel. Vast open sunlit rolling hills and a broad clear azure morning sky sweep naturally across the left distance, sloping down toward a sparkling turquoise winding river curving gracefully through the valley. Along the right and center-right valley floor stands a lively historic Kazakh nomad camp of ornate white felt yurts with carved wooden doors and delicate white ribbons of hearth smoke drifting upward, covered wooden migration carts (arba) loaded with woven carpets along a sunlit dirt caravan trail, grazing herds of bay, chestnut, and white steppe horses, and a few tiny distant riders. Majestic snow-capped Zhetisu mountain peaks catch warm pink-gold sunrise rays on the distant horizon beneath soft sunlit clouds. Lush golden-green feather grass (kovyl) and tiny steppe wildflowers glow brightly in warm morning sunlight across the right foreground. Masterful realistic digital oil painting, rich dynamic range, harmonious natural daylight, film frame composition. STRICTLY NO flag, NO banner, NO standard, NO pennant, NO flagpole, NO pole, NO cloth on a stick, NO text, NO letters, NO signature, NO artist mark, NO logos, NO UI, NO watermarks, NO borders, NO frames.',
  },
  {
    id: 2,
    fileBase: 'menu-concept-2',
    prompt:
      'Breathtaking seamless 16:9 panoramic historical landscape painting of the 1465 Kazakh steppe on a bright crisp golden spring morning. One completely continuous natural photograph-like lighting across the whole wide canvas from left edge to right edge, with zero dividing lines, zero vertical borders, zero tinted overlays. Warm golden sunrise bursts brilliantly between towering snow-dusted Zhetisu mountain peaks on the right horizon, casting long soft sunlit beams across sweeping lush green-and-gold meadows. In the open tranquil left side of the valley, a calm winding silver-blue steppe river reflects the bright blue morning sky and gentle sunlit clouds. Across the center-right and right mid-ground winds a historic nomad caravan of covered wooden migration wagons kicking up soft sunlit dust, white Kazakh felt yurts with thin curling campfire smoke, and free herds of steppe horses grazing and trotting across sunlit feather grass glowing in the right foreground. Small distant silhouettes of mounted steppe scouts ride along the sunlit ridge. Crisp realistic cinematic concept art, natural vivid colors, atmospheric depth, zero fog murkiness. STRICTLY NO flag, NO banner, NO standard, NO tu, NO pennant, NO pole, NO staff, NO text, NO letters, NO signature, NO watermark, NO logos, NO UI, NO borders, NO frames.',
  },
  {
    id: 3,
    fileBase: 'menu-concept-3',
    prompt:
      'Luminous seamless 16:9 widescreen film-still painting of the vast 15th-century Kazakh steppe at bright golden hour just after sunrise, unified continuous sky and landscape from edge to edge with absolutely no vertical seam, no split composition, no dark band, no overlay. Soft golden sunbeams break through warm sunlit cumulus clouds above snow-capped Zhetisu mountains stretching across the distant horizon. Rolling open sunlit hills, calm distant pastures, and shimmering turquoise river bends occupy the expansive left distance, while the center-right and right valley come alive with a serene white felt yurt encampment sending slender wisps of hearth smoke into crisp morning air, ornate wooden migration carts packed for the Great Migration, herds of horses peacefully grazing in sunlit grass, and tiny distant riders guiding the caravan. Tall swaying golden-silver feather grass and colorful steppe wildflowers catch bright sunlit rim light across the lower foreground. High-craft realistic historical painting, warm optimistic palette, crystal-clear morning air, effortless depth. STRICTLY NO flag, NO banner, NO standard, NO pennant, NO flagpole, NO pole, NO horsetail staff, NO text, NO letters, NO artist signature, NO logos, NO UI, NO watermarks, NO borders, NO frames.',
  },
];

const ICON_STYLE_SUFFIX =
  'Cohesive square 1:1 painterly historical oil-painting game icon matching rich dark chiaroscuro portrait art: dark smoky charcoal-slate backdrop with subtle muted teal storm haze, warm campfire/dawn amber rim lighting on one edge, authentic 15th-century Kazakh historical clothing and subtle bronze-gold koshkar-muiyz embroidery, realistic proportions, refined visible oil brushstrokes, centered clear silhouette readable at small HUD size. NO text, NO letters, NO numbers, NO UI frames, NO decorative borders, NO watermarks.';

const ICON_SPECS = [
  {
    name: 'squad-archer',
    artMap: 'SQUAD_ART',
    artKey: 'archer',
    alwaysInclude: true,
    prompt: `Centered 3/4 waist-up portrait of a 15th-century Kazakh steppe horse archer wearing a dark fur-trimmed tymak cap, muted slate-turquoise wool scarf, and layered leather-and-cloth kaftan, drawing a recurve composite bow with a fletched arrow gleaming softly in warm dawn light. ${ICON_STYLE_SUFFIX}`,
  },
  {
    name: 'squad-spear',
    artMap: 'SQUAD_ART',
    artKey: 'spear',
    alwaysInclude: true,
    prompt: `Centered 3/4 bust portrait of a resolute 15th-century Kazakh steppe spearman infantry warrior wearing a dark lamellar-reinforced coat over muted teal cloth and a conical iron cap with fur trim, holding a steel-tipped steppe lance diagonal behind his shoulder with embers and mist drifting. ${ICON_STYLE_SUFFIX}`,
  },
  {
    name: 'squad-batyr',
    artMap: 'SQUAD_ART',
    artKey: 'batyr',
    alwaysInclude: true,
    prompt: `Centered 3/4 bust portrait of a noble 15th-century Kazakh armored batyr heavy cavalryman in weathered steel-and-bronze lamellar armor, ornate conical shishak helmet with dark horsetail plume, muted slate-turquoise sash, and fierce calm expression lit by warm firelight rim glow. ${ICON_STYLE_SUFFIX}`,
  },
  {
    name: 'ability-feint',
    artMap: 'ABILITY_ART',
    artKey: 'feint',
    alwaysInclude: true,
    prompt: `Dynamic centered historical oil painting of a Kazakh steppe rider wheeling a dark horse sharply backward in swirling dust and mist, glancing over his shoulder with composite bow ready and slate-turquoise cloak trailing — symbolizing the tactical feigned retreat maneuver (tolgau / false withdrawal). ${ICON_STYLE_SUFFIX}`,
  },
  {
    name: 'ability-kui',
    artMap: 'ABILITY_ART',
    artKey: 'kui',
    alwaysInclude: true,
    prompt: `Centered still-life painterly emblem of a hand-carved Kazakh wooden two-stringed dombra angled diagonally across dark smoky embers and faint golden sound-dust wisps, wrapped loosely with a muted turquoise silk ribbon with bronze ornament. ${ICON_STYLE_SUFFIX}`,
  },
  {
    name: 'master-shezhire',
    artMap: 'MASTER_ART',
    artKey: 'shezhire',
    alwaysInclude: true,
    prompt: `Centered 3/4 seated portrait of a venerable 15th-century Kazakh elder aksakal chronicler with silver-white beard, dark fur-trimmed tall boryk hat, dark indigo-slate embroidered chapan, holding a weathered wooden staff and rolled parchment scroll of ancestral lineage in warm hearth light with misty yurts far behind. ${ICON_STYLE_SUFFIX}`,
  },
  {
    name: 'master-craft',
    artMap: 'MASTER_ART',
    artKey: 'craft',
    alwaysInclude: true,
    prompt: `Centered 3/4 portrait of a seasoned 15th-century Kazakh master blacksmith (usta) wearing leather apron over dark wool tunic and skullcap, forging a curved steel saber blade on a dark iron anvil with glowing orange forge sparks illuminating his weathered hands and focused face. ${ICON_STYLE_SUFFIX}`,
  },
  {
    name: 'khan-kerey',
    artMap: 'KHAN_ART',
    artKey: 'kerey',
    alwaysInclude: true,
    prompt: `Centered 3/4 dignified bust portrait of elder Kazakh ruler Kerey-khan (mid-15th century): calm wise gaze, silver-streaked trimmed beard, dark sable fur-trimmed conical boryk helmet with bronze finial over deep slate-teal velvet, muted slate-turquoise wool chapan with antique bronze-gold Kazakh collar embroidery, subtle cool blue-grey dawn mist behind with faint Zhetisu mountains. ${ICON_STYLE_SUFFIX}`,
  },
  {
    name: 'khan-zhanibek',
    artMap: 'KHAN_ART',
    artKey: 'zhanibek',
    alwaysInclude: true,
    prompt: `Centered 3/4 resolute bust portrait of warrior Kazakh ruler Zhanibek-khan (mid-15th century): determined dark eyes, dark trimmed beard, ornate steel shishak helmet with bronze brow band and sweeping dark horsetail crest, warm umber and bronze lamellar collar armor with dark wool cloak and muted turquoise inner sash against storm-lit steppe dawn. ${ICON_STYLE_SUFFIX}`,
  },
  {
    name: 'ability-uran',
    artMap: 'ABILITY_ART',
    artKey: 'uran',
    alwaysInclude: false,
    prompt: `Centered dramatic still life of an ornate engraved bronze Kazakh war horn (kernai) crossed in front of a billowing slate-turquoise silk khanate banner embroidered in gold with dark horsetail tassel, sparks and mist rising through dark storm smoke. ${ICON_STYLE_SUFFIX}`,
  },
  {
    name: 'master-kui',
    artMap: 'MASTER_ART',
    artKey: 'kui',
    alwaysInclude: false,
    prompt: `Centered 3/4 seated portrait of an elder Kazakh kyushi musician with eyes gently closed playing a carved wooden two-stringed dombra by a small flickering campfire, wearing dark embroidered chapan and fur-trimmed hat with shadowy yurts in the twilight steppe. ${ICON_STYLE_SUFFIX}`,
  },
];

const VIDEO_PROMPT =
  'Subtle seamless cinemagraph loop of the exact misty Kazakh steppe dawn scene: gentle wind ripples smoothly through the tall feather grass and flows softly across the swaying turquoise khanate banner and horsetail tassel; thin campfire smoke wisps drift slowly upward from the distant white yurts; grazing horses barely shift; faint mist drifts softly over the snow-dusted Zhetisu mountains. Locked static tripod camera, zero camera shake, zero zoom, zero cuts, seamless calm motion returning smoothly to the opening frame. No text, no UI, no audio.';

function loadEnvFile(envPath) {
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
  out = out.replace(/sk-or-v1-[A-Za-z0-9_-]+/g, '[REDACTED]');
  return out;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerVal) {
  if (!headerVal) return null;
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(secs * 1000, 15_000);
  }
  return null;
}

function estimateImageCostUsd(model, imageSize) {
  const isPro = model.includes('pro');
  if (imageSize === '2K') {
    return isPro ? 0.2 : 0.08;
  }
  if (imageSize === '4K') {
    return isPro ? 0.28 : 0.12;
  }
  return isPro ? 0.15 : 0.05;
}

function estimateVideoCostUsd(model, durationSec, resolution) {
  const isFast = model.includes('fast');
  let perSecond = isFast ? 0.15 : 0.35;
  if (resolution === '720p') {
    perSecond = isFast ? 0.1 : 0.25;
  } else if (resolution === '4k' || resolution === '4K') {
    perSecond = isFast ? 0.28 : 0.6;
  }
  return Number((durationSec * perSecond).toFixed(4));
}

function detectImageFormat(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

function isValidMp4(buf) {
  if (!buf || buf.length < MIN_VIDEO_BYTES) return false;
  return buf.subarray(4, 8).toString('ascii') === 'ftyp';
}

function findExistingRaster(dir, baseName) {
  for (const ext of ['png', 'jpg', 'jpeg', 'webp']) {
    const candidate = path.join(dir, `${baseName}.${ext}`);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function extractImageFromChatResponse(json) {
  const message = json?.choices?.[0]?.message;
  if (!message) {
    throw new Error('OpenRouter response missing choices[0].message');
  }

  const candidates = [];

  if (Array.isArray(message.images)) {
    for (const img of message.images) {
      const url = img?.image_url?.url || img?.url;
      if (typeof url === 'string' && url.length > 0) {
        candidates.push(url);
      }
    }
  }

  if (Array.isArray(message.content)) {
    for (const part of message.content) {
      if (part?.type === 'image_url') {
        const url = part?.image_url?.url || part?.url;
        if (typeof url === 'string' && url.length > 0) {
          candidates.push(url);
        }
      } else if (part?.inline_data?.data) {
        const mime = part.inline_data.mime_type || 'image/png';
        candidates.push(`data:${mime};base64,${part.inline_data.data}`);
      }
    }
  }

  if (typeof message.content === 'string') {
    const match = message.content.match(/data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/);
    if (match) {
      candidates.push(match[0]);
    }
  }

  if (candidates.length === 0) {
    throw new Error('OpenRouter response did not include any image payload.');
  }

  return candidates[0];
}

function decodeDataUrl(dataUrl) {
  const match = /^data:([^;,]+);base64,([\s\S]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new Error('Expected base64 data URL from OpenRouter image response.');
  }
  const declaredMime = match[1].toLowerCase();
  const base64Data = match[2].replace(/\s+/g, '');
  const buf = Buffer.from(base64Data, 'base64');
  if (buf.length < MIN_IMAGE_BYTES) {
    throw new Error(`Decoded image is unexpectedly small (${buf.length} bytes).`);
  }
  const detected = detectImageFormat(buf);
  const ext = detected?.ext || MIME_TO_EXT[declaredMime] || 'png';
  const mime = detected?.mime || (MIME_TO_EXT[declaredMime] ? declaredMime : 'image/png');
  return { buf, mime, ext };
}

function fileToDataUrl(filePath) {
  const buf = fs.readFileSync(filePath);
  const detected = detectImageFormat(buf);
  const rawExt = path.extname(filePath).slice(1).toLowerCase();
  const mime = detected?.mime || EXT_TO_MIME[rawExt] || 'image/png';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function writeAtomic(targetPath, buf) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp`;
  fs.writeFileSync(tmpPath, buf);
  fs.renameSync(tmpPath, targetPath);
}

function updateArtTsConstant(constName, relPath) {
  if (!fs.existsSync(ART_TS_PATH)) {
    console.warn(`  Note: ${ART_TS_PATH} not found; expected ${constName} = assetUrl('${relPath}')`);
    return false;
  }
  const src = fs.readFileSync(ART_TS_PATH, 'utf8');
  const pattern = new RegExp(`(export\\s+const\\s+${constName}\\s*(?::[^=]+)?=\\s*)(?:assetUrl\\(['"][^'"]+['"]\\)|null)`);
  if (!pattern.test(src)) {
    console.log(`  Note: ${constName} not yet declared in src/ui/art.ts (add: export const ${constName} = assetUrl('${relPath}');)`);
    return false;
  }
  const next = src.replace(pattern, `$1assetUrl('${relPath}')`);
  if (next !== src) {
    fs.writeFileSync(ART_TS_PATH, next, 'utf8');
    console.log(`  Updated ${constName} in src/ui/art.ts -> '${relPath}'`);
  }
  return true;
}

function updateArtTsMapEntry(mapName, key, relPath) {
  if (!fs.existsSync(ART_TS_PATH)) {
    console.warn(`  Note: ${ART_TS_PATH} not found; expected ${mapName}.${key} = assetUrl('${relPath}')`);
    return false;
  }
  const src = fs.readFileSync(ART_TS_PATH, 'utf8');
  const blockPattern = new RegExp(
    `(export\\s+const\\s+${mapName}\\b[\\s\\S]*?=\\s*\\{)([\\s\\S]*?)(\\n\\};)`
  );
  const blockMatch = blockPattern.exec(src);
  if (!blockMatch) {
    console.log(`  Note: ${mapName} not yet declared in src/ui/art.ts (entry ${key}: assetUrl('${relPath}'))`);
    return false;
  }
  const entryPattern = new RegExp(`(\\b${key}\\s*:\\s*assetUrl\\(['"])[^'"]+(['"]\\))`);
  const body = blockMatch[2];
  if (!entryPattern.test(body)) {
    console.log(`  Note: ${mapName}.${key} not yet declared in src/ui/art.ts (set to assetUrl('${relPath}'))`);
    return false;
  }
  const nextBody = body.replace(entryPattern, `$1${relPath}$2`);
  if (nextBody !== body) {
    const nextSrc =
      src.slice(0, blockMatch.index) +
      blockMatch[1] +
      nextBody +
      blockMatch[3] +
      src.slice(blockMatch.index + blockMatch[0].length);
    fs.writeFileSync(ART_TS_PATH, nextSrc, 'utf8');
    console.log(`  Updated ${mapName}.${key} in src/ui/art.ts -> '${relPath}'`);
  }
  return true;
}

function printUsage() {
  console.log(`Usage: node scripts/generate-media.mjs [actions] [options]

Actions:
  --concepts               Generate 3 16:9 menu background concepts
  --apply-concept <1|2|3>  Copy chosen concept to public/images/menu-bg.<ext> and update src/ui/art.ts
  --icons                  Generate 1:1 painterly icons (9 new/SVG icons; add --all-icons for all 11)
  --video                  Generate seamless looping MP4 menu video via OpenRouter Videos API

Options:
  --pro                    Use ${PRO_IMAGE_MODEL} instead of ${DEFAULT_IMAGE_MODEL}
  --all-icons              Also regenerate ability-uran and master-kui
  --from <path>            Source frame image for --video (default: public/images/menu-bg.{png,jpg})
  --model <id>             Video model id (default: ${DEFAULT_VIDEO_MODEL})
  --duration <seconds>     Video duration integer (default: ${DEFAULT_DURATION_SEC})
  --resolution <res>       Video resolution (default: ${DEFAULT_RESOLUTION})
  --budget <usd>           Hard spending cap in USD (default: ${DEFAULT_BUDGET_USD.toFixed(2)})
  --force                  Overwrite existing generated raster files
  --dry-run                Print planned requests, paths, and estimated cost without calling API
`);
}

function parseArgs(argv) {
  const opts = {
    concepts: false,
    applyConcept: null,
    icons: false,
    allIcons: false,
    video: false,
    pro: false,
    fromPath: null,
    videoModel: DEFAULT_VIDEO_MODEL,
    duration: DEFAULT_DURATION_SEC,
    resolution: DEFAULT_RESOLUTION,
    budget: DEFAULT_BUDGET_USD,
    force: false,
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--concepts') {
      opts.concepts = true;
    } else if (arg === '--apply-concept') {
      const raw = argv[i + 1];
      i += 1;
      const n = Number.parseInt(raw, 10);
      if (!Number.isInteger(n) || n < 1 || n > 3) {
        throw new Error('Flag --apply-concept expects 1, 2, or 3.');
      }
      opts.applyConcept = n;
    } else if (arg === '--icons') {
      opts.icons = true;
    } else if (arg === '--all-icons') {
      opts.allIcons = true;
    } else if (arg === '--video') {
      opts.video = true;
    } else if (arg === '--pro') {
      opts.pro = true;
    } else if (arg === '--from') {
      const raw = argv[i + 1];
      i += 1;
      if (!raw || raw.startsWith('--')) {
        throw new Error('Flag --from requires a file path.');
      }
      opts.fromPath = raw;
    } else if (arg === '--model') {
      const raw = argv[i + 1];
      i += 1;
      if (!raw || raw.startsWith('--')) {
        throw new Error('Flag --model requires a model id.');
      }
      opts.videoModel = raw;
    } else if (arg === '--duration') {
      const raw = argv[i + 1];
      i += 1;
      const d = Number.parseInt(raw, 10);
      if (!Number.isInteger(d) || d < 2 || d > 16) {
        throw new Error('Flag --duration expects an integer between 2 and 16.');
      }
      opts.duration = d;
    } else if (arg === '--resolution') {
      const raw = argv[i + 1];
      i += 1;
      if (!raw || raw.startsWith('--')) {
        throw new Error('Flag --resolution requires a value (e.g. 720p, 1080p, 4k).');
      }
      opts.resolution = raw;
    } else if (arg === '--budget') {
      const raw = argv[i + 1];
      i += 1;
      const b = Number(raw);
      if (!Number.isFinite(b) || b <= 0) {
        throw new Error('Flag --budget expects a positive USD number.');
      }
      opts.budget = b;
    } else if (arg === '--force') {
      opts.force = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

function resolveVideoSourcePath(explicitFromPath) {
  if (explicitFromPath) {
    const resolved = path.resolve(process.cwd(), explicitFromPath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`--from source image does not exist: ${resolved}`);
    }
    return resolved;
  }

  const defaults = [
    path.join(IMAGES_DIR, 'menu-bg.png'),
    path.join(IMAGES_DIR, 'menu-bg.jpg'),
    path.join(IMAGES_DIR, 'menu-bg.webp'),
    path.join(CONCEPTS_DIR, 'menu-concept-1.png'),
    path.join(CONCEPTS_DIR, 'menu-concept-1.jpg'),
  ];

  for (const candidate of defaults) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }

  return defaults[1];
}

function extractUsageCost(json) {
  const raw = json?.usage?.cost ?? json?.cost;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return raw;
  }
  return null;
}

async function fetchJsonWithRetry(url, init, apiKey, label) {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    let res;
    try {
      res = await fetch(url, init);
    } catch (err) {
      if (attempt < MAX_RETRIES) {
        const waitMs = 1200 * (attempt + 1);
        console.warn(`  Retry ${attempt + 1}/${MAX_RETRIES} for ${label}: ${sanitize(err?.message, apiKey)}`);
        await sleep(waitMs);
        continue;
      }
      throw new Error(`Network error for ${label}: ${sanitize(err?.message, apiKey)}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok) {
      const errBody = sanitize(await res.text().catch(() => ''), apiKey).slice(0, 600);
      const retryable = res.status === 429 || (res.status >= 500 && res.status <= 599);
      if (retryable && attempt < MAX_RETRIES) {
        const waitMs = parseRetryAfterMs(res.headers.get('retry-after')) ?? 1500 * (attempt + 1);
        console.warn(`  Retry ${attempt + 1}/${MAX_RETRIES} for ${label} after HTTP ${res.status} (wait ${waitMs}ms)`);
        await sleep(waitMs);
        continue;
      }
      throw new Error(
        `HTTP ${res.status} ${res.statusText} for ${label} (${contentType || 'no content-type'}): ${errBody}`
      );
    }

    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`Non-JSON response for ${label}: ${sanitize(text.slice(0, 400), apiKey)}`);
    }
  }

  throw new Error(`Exhausted retries for ${label}`);
}

class BudgetTracker {
  constructor(limitUsd) {
    this.limitUsd = limitUsd;
    this.spentUsd = 0;
    this.estimatedCount = 0;
    this.reportedCount = 0;
  }

  ensureCanSpend(projectedUsd, label) {
    const nextTotal = this.spentUsd + projectedUsd;
    if (nextTotal > this.limitUsd + 1e-9) {
      throw new Error(
        `Budget guard stopped before "${label}": spent $${this.spentUsd.toFixed(3)} + projected $${projectedUsd.toFixed(3)} = $${nextTotal.toFixed(3)} exceeds limit $${this.limitUsd.toFixed(2)}.`
      );
    }
  }

  record(actualCost, fallbackEstimateUsd, label) {
    if (actualCost !== null) {
      this.spentUsd += actualCost;
      this.reportedCount += 1;
      console.log(`  Cost (${label}): $${actualCost.toFixed(4)} [reported] | total $${this.spentUsd.toFixed(4)} / $${this.limitUsd.toFixed(2)}`);
      return;
    }
    this.spentUsd += fallbackEstimateUsd;
    this.estimatedCount += 1;
    console.log(`  Cost (${label}): ~$${fallbackEstimateUsd.toFixed(4)} [estimated] | total $${this.spentUsd.toFixed(4)} / $${this.limitUsd.toFixed(2)}`);
  }
}

async function generateImage(prompt, model, aspectRatio, imageSize, apiKey, label) {
  const payload = {
    model,
    modalities: ['image', 'text'],
    image_config: {
      aspect_ratio: aspectRatio,
      image_size: imageSize,
    },
    messages: [
      {
        role: 'user',
        content: prompt,
      },
    ],
  };

  const json = await fetchJsonWithRetry(
    CHAT_API_URL,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'X-Title': X_TITLE,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    },
    apiKey,
    label
  );

  const imageUrlOrData = extractImageFromChatResponse(json);
  const cost = extractUsageCost(json);

  if (imageUrlOrData.startsWith('data:')) {
    const decoded = decodeDataUrl(imageUrlOrData);
    return { ...decoded, cost };
  }

  const dlRes = await fetch(imageUrlOrData);
  if (!dlRes.ok) {
    throw new Error(`Failed downloading generated image for ${label}: HTTP ${dlRes.status}`);
  }
  const buf = Buffer.from(await dlRes.arrayBuffer());
  if (buf.length < MIN_IMAGE_BYTES) {
    throw new Error(`Downloaded image for ${label} is unexpectedly small (${buf.length} bytes).`);
  }
  const detected = detectImageFormat(buf);
  const ct = (dlRes.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const ext = detected?.ext || MIME_TO_EXT[ct] || 'png';
  const mime = detected?.mime || (MIME_TO_EXT[ct] ? ct : 'image/png');
  return { buf, mime, ext, cost };
}

async function runConcepts(opts, apiKey, budget) {
  const model = opts.pro ? PRO_IMAGE_MODEL : DEFAULT_IMAGE_MODEL;
  const aspectRatio = '16:9';
  const imageSize = '2K';
  const estEach = estimateImageCostUsd(model, imageSize);
  let plannedEst = 0;

  console.log(`\n[Concepts] Endpoint: POST ${CHAT_API_URL}`);
  console.log(`  Model: ${model} | modalities: ["image", "text"] | image_config: { aspect_ratio: "${aspectRatio}", image_size: "${imageSize}" }`);

  for (const concept of CONCEPT_PROMPTS) {
    const existing = findExistingRaster(CONCEPTS_DIR, concept.fileBase);
    const label = `concept-${concept.id}`;

    if (!opts.force && existing) {
      console.log(`  - ${label}: cached (${path.relative(ROOT_DIR, existing)}) — use --force to regenerate`);
      continue;
    }

    plannedEst += estEach;
    const defaultOut = path.join(CONCEPTS_DIR, `${concept.fileBase}.png`);

    if (opts.dryRun) {
      console.log(`  - ${label}: -> ${path.relative(ROOT_DIR, defaultOut)} (ext matches MIME) | est. ~$${estEach.toFixed(2)}`);
      continue;
    }

    budget.ensureCanSpend(estEach, label);
    const { buf, mime, ext, cost } = await generateImage(
      concept.prompt,
      model,
      aspectRatio,
      imageSize,
      apiKey,
      label
    );
    const outPath = path.join(CONCEPTS_DIR, `${concept.fileBase}.${ext}`);
    writeAtomic(outPath, buf);
    console.log(`  Saved ${path.relative(ROOT_DIR, outPath)} (${buf.length} bytes, ${mime})`);
    budget.record(cost, estEach, label);
  }

  return plannedEst;
}

function runApplyConcept(opts) {
  const n = opts.applyConcept;
  const source = findExistingRaster(CONCEPTS_DIR, `menu-concept-${n}`);
  console.log(`\n[Apply Concept ${n}]`);

  if (!source) {
    const expected = path.relative(ROOT_DIR, path.join(CONCEPTS_DIR, `menu-concept-${n}.png`));
    if (opts.dryRun) {
      console.log(`  Would copy ${expected} -> public/images/menu-bg.<ext> and update MENU_BG_URL in src/ui/art.ts`);
      return;
    }
    throw new Error(`Concept ${n} not found in ${path.relative(ROOT_DIR, CONCEPTS_DIR)}. Run --concepts first.`);
  }

  const rawBuf = fs.readFileSync(source);
  const detected = detectImageFormat(rawBuf);
  const ext = detected?.ext || path.extname(source).slice(1).toLowerCase().replace('jpeg', 'jpg') || 'png';
  const target = path.join(IMAGES_DIR, `menu-bg.${ext}`);
  const relArtPath = `images/menu-bg.${ext}`;

  if (opts.dryRun) {
    console.log(`  Would copy ${path.relative(ROOT_DIR, source)} -> ${path.relative(ROOT_DIR, target)} (${detected?.mime || 'unknown MIME'})`);
    console.log(`  Would update MENU_BG_URL in src/ui/art.ts -> '${relArtPath}'`);
    return;
  }

  writeAtomic(target, rawBuf);
  console.log(`  Copied ${path.relative(ROOT_DIR, source)} -> ${path.relative(ROOT_DIR, target)} (${rawBuf.length} bytes)`);
  updateArtTsConstant('MENU_BG_URL', relArtPath);
}

async function runIcons(opts, apiKey, budget) {
  const model = opts.pro ? PRO_IMAGE_MODEL : DEFAULT_IMAGE_MODEL;
  const aspectRatio = '1:1';
  const imageSize = '1K';
  const estEach = estimateImageCostUsd(model, imageSize);
  const specs = opts.allIcons ? ICON_SPECS : ICON_SPECS.filter((item) => item.alwaysInclude);
  let plannedEst = 0;

  console.log(`\n[Icons] Endpoint: POST ${CHAT_API_URL}`);
  console.log(`  Model: ${model} | Count: ${specs.length} (${opts.allIcons ? 'all icons' : '9 core icons'}) | image_config: { aspect_ratio: "${aspectRatio}", image_size: "${imageSize}" }`);

  for (const spec of specs) {
    const existing = findExistingRaster(ICONS_DIR, spec.name);
    const label = `icon-${spec.name}`;

    if (!opts.force && existing) {
      console.log(`  - ${spec.name}: cached (${path.relative(ROOT_DIR, existing)}) — use --force to regenerate`);
      continue;
    }

    plannedEst += estEach;
    const defaultOut = path.join(ICONS_DIR, `${spec.name}.png`);

    if (opts.dryRun) {
      console.log(`  - ${spec.name}: -> ${path.relative(ROOT_DIR, defaultOut)} (${spec.artMap}.${spec.artKey}) | est. ~$${estEach.toFixed(2)}`);
      continue;
    }

    budget.ensureCanSpend(estEach, label);
    const { buf, mime, ext, cost } = await generateImage(
      spec.prompt,
      model,
      aspectRatio,
      imageSize,
      apiKey,
      label
    );
    const outPath = path.join(ICONS_DIR, `${spec.name}.${ext}`);
    writeAtomic(outPath, buf);
    const relArtPath = `images/icons/${spec.name}.${ext}`;
    console.log(`  Saved ${path.relative(ROOT_DIR, outPath)} (${buf.length} bytes, ${mime})`);
    updateArtTsMapEntry(spec.artMap, spec.artKey, relArtPath);
    budget.record(cost, estEach, label);
  }

  return plannedEst;
}

function resolveVideoMp4Urls(pollJson) {
  const candidates = [pollJson, pollJson?.result, pollJson?.output, pollJson?.data].filter(Boolean);
  for (const node of candidates) {
    const unsignedUrl =
      typeof node?.unsigned_urls?.mp4 === 'string'
        ? node.unsigned_urls.mp4
        : Array.isArray(node?.unsigned_urls)
          ? node.unsigned_urls.find((u) => typeof u === 'string' && u.length > 0)
          : null;
    if (unsignedUrl) {
      return { url: unsignedUrl, useAuth: true };
    }
    const signedUrl =
      typeof node?.urls?.mp4 === 'string'
        ? node.urls.mp4
        : Array.isArray(node?.urls)
          ? node.urls.find((u) => typeof u === 'string' && u.length > 0)
          : null;
    if (signedUrl) {
      return { url: signedUrl, useAuth: false };
    }
  }
  return null;
}

async function runVideo(opts, apiKey, budget) {
  const sourcePath = resolveVideoSourcePath(opts.fromPath);
  const sourceExists = fs.existsSync(sourcePath) && fs.statSync(sourcePath).isFile();
  const estVideo = estimateVideoCostUsd(opts.videoModel, opts.duration, opts.resolution);

  console.log(`\n[Video] Endpoint: POST ${VIDEO_API_URL}`);
  console.log(
    `  Model: ${opts.videoModel} | aspect_ratio: "16:9" | duration: ${opts.duration} | resolution: "${opts.resolution}" | generate_audio: false`
  );
  console.log(
    `  Source (first_frame + last_frame): ${path.relative(ROOT_DIR, sourcePath)} [${sourceExists ? 'exists' : 'missing'}]`
  );
  console.log(`  Output: ${path.relative(ROOT_DIR, VIDEO_OUT_PATH)} | est. ~$${estVideo.toFixed(2)}`);

  if (opts.dryRun) {
    console.log('  Poll: GET polling_url (or /api/v1/videos/{id}) every 10s until completed/failed');
    console.log('  Download: unsigned_urls.mp4 (Bearer) or urls.mp4 (no Authorization header)');
    console.log("  Update: MENU_VIDEO_URL in src/ui/art.ts -> 'video/menu-bg.mp4'");
    return estVideo;
  }

  if (!sourceExists) {
    throw new Error(`Source image for --video not found: ${path.relative(ROOT_DIR, sourcePath)}. Run --apply-concept or pass --from <path>.`);
  }

  budget.ensureCanSpend(estVideo, 'video-menu-bg');

  const dataUrl = fileToDataUrl(sourcePath);
  const createPayload = {
    model: opts.videoModel,
    prompt: VIDEO_PROMPT,
    generate_audio: false,
    aspect_ratio: '16:9',
    duration: opts.duration,
    resolution: opts.resolution,
    frame_images: [
      { type: 'image_url', image_url: { url: dataUrl }, frame_type: 'first_frame' },
      { type: 'image_url', image_url: { url: dataUrl }, frame_type: 'last_frame' },
    ],
  };

  const created = await fetchJsonWithRetry(
    VIDEO_API_URL,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'X-Title': X_TITLE,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(createPayload),
    },
    apiKey,
    'video-create'
  );

  const jobId = created?.id || created?.data?.id || '';
  const rawPollingUrl =
    created?.polling_url ||
    created?.data?.polling_url ||
    (jobId ? `${VIDEO_API_URL}/${encodeURIComponent(jobId)}` : '');
  const pollingUrl = rawPollingUrl ? new URL(rawPollingUrl, 'https://openrouter.ai').toString() : '';

  if (!pollingUrl) {
    throw new Error('OpenRouter video response did not return polling_url or job id.');
  }

  console.log(`  Submitted video job ${jobId || '(unknown id)'}; polling every ${POLL_INTERVAL_MS / 1000}s...`);

  const startedAt = Date.now();
  let finalJson = created;
  let reportedCost = extractUsageCost(created);

  while (true) {
    const status = String(finalJson?.status || finalJson?.data?.status || '').toLowerCase();
    if (status === 'completed' || status === 'succeeded') {
      break;
    }
    if (status === 'failed' || status === 'cancelled' || status === 'error') {
      const reason = sanitize(
        JSON.stringify(finalJson?.error || finalJson?.message || status),
        apiKey
      ).slice(0, 500);
      throw new Error(`Video generation ${status}: ${reason}`);
    }
    if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
      throw new Error(`Video generation timed out after ${Math.round(POLL_TIMEOUT_MS / 1000)}s.`);
    }

    await sleep(POLL_INTERVAL_MS);
    finalJson = await fetchJsonWithRetry(
      pollingUrl,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'X-Title': X_TITLE,
        },
      },
      apiKey,
      'video-poll'
    );
    const pollCost = extractUsageCost(finalJson);
    if (pollCost !== null) {
      reportedCost = pollCost;
    }
    const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
    console.log(`  [${elapsedSec}s] status: ${finalJson?.status || finalJson?.data?.status || 'pending'}`);
  }

  const downloadInfo = resolveVideoMp4Urls(finalJson);
  if (!downloadInfo) {
    throw new Error('Completed video payload did not expose unsigned_urls.mp4 or urls.mp4.');
  }

  const downloadHeaders = downloadInfo.useAuth
    ? { Authorization: `Bearer ${apiKey}`, 'X-Title': X_TITLE }
    : {};

  const dlRes = await fetch(downloadInfo.url, { headers: downloadHeaders });
  if (!dlRes.ok) {
    const errText = sanitize(await dlRes.text().catch(() => ''), apiKey).slice(0, 400);
    throw new Error(`Failed downloading MP4 (HTTP ${dlRes.status}): ${errText}`);
  }

  const videoBuf = Buffer.from(await dlRes.arrayBuffer());
  if (!isValidMp4(videoBuf)) {
    throw new Error(`Downloaded video payload does not look like a valid MP4 (${videoBuf.length} bytes).`);
  }

  writeAtomic(VIDEO_OUT_PATH, videoBuf);
  console.log(`  Saved ${path.relative(ROOT_DIR, VIDEO_OUT_PATH)} (${videoBuf.length} bytes)`);
  updateArtTsConstant('MENU_VIDEO_URL', 'video/menu-bg.mp4');
  budget.record(reportedCost, estVideo, 'video-menu-bg');

  return estVideo;
}

async function main() {
  loadEnvFile(ENV_LOCAL_PATH);
  loadEnvFile(ENV_PATH);

  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  const hasExplicitAction =
    opts.concepts || opts.applyConcept !== null || opts.icons || opts.video;

  if (!hasExplicitAction) {
    if (opts.dryRun) {
      opts.concepts = true;
      opts.icons = true;
      opts.video = true;
    } else {
      printUsage();
      process.exit(1);
    }
  }

  const apiKey = (process.env.OPENROUTER_API_KEY || '').trim();
  const needsPaidCall = (opts.concepts || opts.icons || opts.video) && !opts.dryRun;
  if (needsPaidCall && !apiKey) {
    throw new Error('OPENROUTER_API_KEY is missing in process.env, .env.local, and .env.');
  }

  console.log(
    `Media Pipeline | Dry-run: ${opts.dryRun} | Budget cap: $${opts.budget.toFixed(2)} | Key loaded: ${apiKey ? 'yes (redacted)' : 'no'}`
  );

  const budget = new BudgetTracker(opts.budget);
  let totalEstimated = 0;

  if (opts.concepts) {
    totalEstimated += await runConcepts(opts, apiKey, budget);
  }
  if (opts.applyConcept !== null) {
    runApplyConcept(opts);
  }
  if (opts.icons) {
    totalEstimated += await runIcons(opts, apiKey, budget);
  }
  if (opts.video) {
    totalEstimated += await runVideo(opts, apiKey, budget);
  }

  if (opts.dryRun) {
    console.log('\nDry-run summary:');
    console.log(`  Estimated total: ~$${totalEstimated.toFixed(2)} (budget cap: $${opts.budget.toFixed(2)})`);
    console.log(
      totalEstimated <= opts.budget
        ? '  Status: WITHIN BUDGET (conservative estimate; actual spend uses OpenRouter usage.cost)'
        : '  Status: EXCEEDS BUDGET — reduce tasks, disable --pro, lower --duration, or raise --budget'
    );
    return;
  }

  if (opts.concepts || opts.icons || opts.video) {
    console.log('\nRun summary:');
    console.log(`  Total spent: $${budget.spentUsd.toFixed(4)} / $${budget.limitUsd.toFixed(2)}`);
    console.log(`  Cost entries: ${budget.reportedCount} reported, ${budget.estimatedCount} estimated`);
  }
}

main().catch((err) => {
  const apiKey = (process.env.OPENROUTER_API_KEY || '').trim();
  console.error('Error:', sanitize(err?.message || String(err), apiKey));
  process.exit(1);
});

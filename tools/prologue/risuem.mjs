// Картины и голос пролога через OpenRouter. Ключ вводит владелец, в файлы он не записывается.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const API = 'https://openrouter.ai/api/v1';
const MODELS = (process.env.MODEL ?? 'openai/gpt-image-2.6-flare,bytedance-seed/seedream-4.5,google/gemini-2.5-flash-image').split(',');

const STYLE = 'Cinematic realistic oil-painting concept art for a historical strategy game prologue, 15th century Kazakh steppe, historically accurate clothes and armour, highly detailed faces, dramatic light, muted palette of ochre, dark red, steel blue and ash grey, epic wide composition for a 2.35:1 crop, empty dark space at the bottom. No text, no letters, no watermark, no blood, no bodies. ';
const KEREI = 'Kerei, about 45, stern weathered Central Asian face, dark beard with grey, pointed riveted steel dulyga helmet with chainmail aventail, chainmail and dark blue chapan coat with gold ram-horn ornament, bay horse';
const ZHANIBEK = 'Zhanibek, about 35, thoughtful Central Asian face, short black beard, tall felt hat with fur trim, ochre chapan with gold ram-horn ornament, white horse';
const DOMBRA = 'traditional Kazakh dombra: long thin neck, small pear-shaped wooden body, EXACTLY TWO strings';
const SHOTS = {
  '01-dombyra': `Extreme close-up of an old Kazakh musician's weathered hands playing a ${DOMBRA}, inside a dark yurt, warm hearth fire, floating embers, dark felt with ram-horn ornament behind.`,
  '02-dala': 'Early 15th century steppe after the fall of the Golden Horde: a torn war standard with black horsetails stands alone in the wind on a hill, groups of nomad horsemen ride away in different directions, stormy sky with one gap of light.',
  '03-khan': 'Year 1428, inside a huge dark ceremonial yurt a proud khan in a tall fur-trimmed white hat and dark red robe with gold ornament sits on white felt on a low throne, emirs in fur hats and steel helmets bow in the shadows on both sides, one beam of light from the round shanyrak above. Dignified, not a caricature.',
  '04-alym': 'Late winter, tired nomads beside felt yurts: an old herder in a white felt kalpak and a woman in a white kimeshek headscarf watch armed horsemen drive away their sheep and horses as tax. Grey snow, breath in cold air. Quiet and sad.',
  '05-oirat': 'Year 1457, blood-red dawn: a huge army of Oirat cavalry appears on a steppe ridge, dark silhouettes of hundreds of horsemen in lamellar armour and pointed helmets with tassels, forest of lances, dust glowing in backlight, low camera through the grass.',
  '06-syganaq': 'Year 1457, aftermath of a battle near the medieval steppe city of Syghnaq with mud-brick walls and towers: heavy rain, smoke over the walls, a fallen torn khan banner with horsetails in the mud, a riderless saddled horse with lowered head, broken spears and a round shield, defeated horsemen retreat far away.',
  '07-sultandar': `Two sultans on horseback on a hill at dusk, front medium shot. Left: ${KEREI}. Right: ${ZHANIBEK}. Behind them distant fires with smoke and a long line of carts carrying white felt yurts.`,
  '08-kosh': `The great migration at dawn seen from behind two leading riders. Left rider: ${KEREI}. Right rider: ${ZHANIBEK}. Ahead a long line of ox-carts with white felt yurts, camels, women in white kimeshek headscarves, children and flocks move toward snow-capped Tian Shan mountains, first golden rays break through heavy clouds.`,
  '09-arba': `Night, three people sit close together in a wooden cart under a felt cover lit by one oil lamp: a musician about 50 holding a ${DOMBRA}, a white-bearded elder in a white kalpak with a rolled leather scroll, a strong blacksmith with a leather apron and a hammer on his knees. Calm dignified Central Asian faces, cold blue steppe behind.`,
  '10-tan': `Still life close-up: an old ${DOMBRA} lies on dark felt with ram-horn ornament in a wooden cart, a ray of golden dawn light falls across the two strings, dust sparkles, blurred snowy mountains behind. No people.`,
};

const exists = (f) => access(f).then(() => true, () => false);

function askKey() {
  if (process.env.OPENROUTER_API_KEY) return Promise.resolve(process.env.OPENROUTER_API_KEY.trim());
  return new Promise((done) => {
    process.stdout.write('Вставьте НОВЫЙ ключ OpenRouter (правая кнопка мыши) и нажмите Enter. Он не показывается и не сохраняется:\n> ');
    let key = '';
    const { stdin } = process;
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    stdin.on('data', (chunk) => {
      for (const c of chunk) {
        if (c === '\u0003') process.exit(1);
        if (c === '\r' || c === '\n') { stdin.setRawMode?.(false); stdin.pause(); process.stdout.write('\n'); return done(key.trim()); }
        if (c === '\u007f' || c === '\b') key = key.slice(0, -1);
        else key += c;
      }
    });
  });
}

const key = await askKey();
const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
const problem = async (r) => `${r.status} ${(await r.text()).slice(0, 260)}`;

async function draw(prompt) {
  let last = '';
  for (const model of [...MODELS]) {
    const r = await fetch(`${API}/images`, { method: 'POST', headers, body: JSON.stringify({ model, prompt: STYLE + prompt, aspect_ratio: '16:9' }) });
    if (r.ok) {
      const image = (await r.json()).data?.[0]?.b64_json;
      if (image) return { model, bytes: Buffer.from(image, 'base64') };
      last = `${model}: пустой ответ`;
      continue;
    }
    last = `${model}: ${await problem(r)}`;
    if (r.status === 401 || r.status === 402) throw new Error(last);
    // Модель недоступна: дальше её не спрашиваем.
    if (r.status === 400 || r.status === 404) MODELS.splice(MODELS.indexOf(model), 1);
  }
  throw new Error(last);
}

await mkdir(HERE, { recursive: true });
let made = 0;
for (const [name, prompt] of Object.entries(SHOTS)) {
  const file = join(HERE, `${name}.png`);
  if (await exists(file)) { console.log(`${name}: уже есть`); made++; continue; }
  process.stdout.write(`${name}: рисую… `);
  try {
    const { model, bytes } = await draw(prompt);
    await writeFile(file, bytes);
    made++;
    console.log(`готово (${model}, ${Math.round(bytes.length / 1024)} КБ)`);
  } catch (e) {
    console.log(`не вышло: ${e.message}`);
    if (/^\S+: 40[12]/.test(e.message)) { console.log('Проверьте ключ и баланс на openrouter.ai.'); break; }
  }
}

// ---------- Голос ----------
const VOICES = (process.env.VOICE_MODEL ?? 'google/gemini-3.1-flash-tts-preview,google/gemini-3.8-flash-lite-tts,google/gemini-2.5-flash-tts').split(',');
const SPEAKER = process.env.SPEAKER ?? 'Algenib';
const HOW = 'Language: Kazakh (qazaq tili), native Kazakh pronunciation. An old steppe storyteller narrates the opening of an epic historical game: deep, low, calm male voice, slow, with weight and restrained sorrow, pauses between sentences. Read only the given text.';
const LINES = [
  ["01", "Халық — домбыра сияқты. Шегі үзілсе, үні өшеді."],
  ["02", "Алтын Орда ыдырады. Ұлы дала билікке таласты."],
  ["03", "Бір мың төрт жүз жиырма сегізінші жыл. Әбілқайыр хан таққа отырды."],
  ["04", "Отыз жылға жуық соғыс. Ауыр алым. Халық шаршады."],
  ["05", "Бір мың төрт жүз елу жетінші жыл. Шығыстан ойраттар келді."],
  ["06", "Сығанақ түбінде хан әскері жеңілді."],
  ["07", "Керей мен Жәнібек. Екі сұлтан. Бір таңдау: қалу немесе кету."],
  ["08", "Олар халықты бастап, Жетісуға бет алды."],
  ["09", "Арбада күйші, ақсақал, ұста келеді. Адам кетсе, білім де кетеді."],
  ["10", "Кімді аман алып жетсең, соның үні өшпейді."]
];
const wav = (pcm, rate) => {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
};
async function say(text) {
  let last = '';
  for (const model of [...VOICES]) {
    const r = await fetch(`${API}/audio/speech`, { method: 'POST', headers, body: JSON.stringify({ model, input: text, voice: SPEAKER, instructions: HOW, response_format: 'pcm' }) });
    if (r.ok) {
      const rate = Number(/rate=(\d+)/.exec(r.headers.get('content-type') ?? '')?.[1] ?? 24000);
      return { model, bytes: wav(Buffer.from(await r.arrayBuffer()), rate) };
    }
    last = `${model}: ${await problem(r)}`;
    if (r.status === 401 || r.status === 402) throw new Error(last);
    if (r.status === 400 || r.status === 404) VOICES.splice(VOICES.indexOf(model), 1);
  }
  throw new Error(last || 'нет доступных голосов');
}

// ---------- Музыка и эффекты ----------
const SOUND = {
  'muzyka': [['google/lyria-4', 'google/lyria-3-pro-preview'], 'Instrumental only, no vocals, no lyrics. Epic cinematic prologue score, about 80 seconds, D minor, slow. Starts with a lonely two-string Kazakh dombra by a fire, very sparse. At 15 seconds low strings and a deep drone enter. At 25 seconds distant war drums grow into a threatening cavalry rhythm with brass, peak at 35 seconds, then sudden silence with only wind and one broken string note. From 42 seconds kobyz (bowed Kazakh fiddle) plays a mournful melody. From 52 seconds the dombra returns in galloping tokpe rhythm with warm strings and frame drums, hopeful and wide like the steppe. Ends with one resonating dombra chord.'],
  'fx-konnica': [['google/lyria-3-clip-preview'], 'No melody, no music, no vocals. Pure cinematic sound design: a huge cavalry army gallops closer over dry steppe, thunder of hundreds of hooves, horses snort, armour and lances rattle, one long deep war horn far away.'],
  'fx-grom': [['google/lyria-3-clip-preview'], 'No melody, no music, no vocals. Pure cinematic sound design: heavy rain on mud after a battle, distant rolling thunder, burning wood crackles, torn banner flaps in the wind.'],
  'fx-koster': [['google/lyria-3-clip-preview'], 'No melody, no music, no vocals. Pure field recording: small hearth fire crackles inside a felt yurt at night, soft steppe wind outside.'],
  'fx-karavan': [['google/lyria-3-clip-preview'], 'No melody, no music, no vocals. Pure field recording: a caravan of wooden carts creaks slowly across the steppe, slow hoof steps, sheep and camels far away, harness bells, wind in the grass.'],
};
async function compose(models, prompt) {
  let last = '';
  for (const model of models) {
    const r = await fetch(`${API}/chat/completions`, { method: 'POST', headers, body: JSON.stringify({ model, modalities: ['text', 'audio'], audio: { format: 'mp3' }, stream: true, messages: [{ role: 'user', content: prompt }] }) });
    if (!r.ok) { last = `${model}: ${await problem(r)}`; if (r.status === 401 || r.status === 402) throw new Error(last); continue; }
    const parts = [];
    let rest = '';
    for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
      const rows = (rest + chunk).split('\n');
      rest = rows.pop();
      for (const row of rows) {
        if (!row.startsWith('data: ') || row.includes('[DONE]')) continue;
        const event = JSON.parse(row.slice(6));
        if (event.error) last = `${model}: ${JSON.stringify(event.error).slice(0, 260)}`;
        const choice = event.choices?.[0];
        const data = choice?.delta?.audio?.data ?? choice?.message?.audio?.data;
        if (data) parts.push(data);
      }
    }
    // Куски base64 бывают и целыми, и разрезанными посередине.
    const whole = parts.every((p) => p.length % 4 === 0);
    if (parts.length) return { model, bytes: whole ? Buffer.concat(parts.map((p) => Buffer.from(p, 'base64'))) : Buffer.from(parts.join(''), 'base64') };
    last ||= `${model}: звука в ответе нет`;
  }
  throw new Error(last);
}

let sounds = 0;
const jobs = [
  ...LINES.map(([id, text]) => [`golos-${id}.wav`, () => say(text)]),
  ...Object.entries(SOUND).map(([name, [models, prompt]]) => [`${name}.mp3`, () => compose(models, prompt)]),
];
for (const [name, make] of jobs) {
  const file = join(HERE, name);
  if (await exists(file)) { console.log(`${name}: уже есть`); sounds++; continue; }
  process.stdout.write(`${name}: записываю… `);
  try {
    const { model, bytes } = await make();
    await writeFile(file, bytes);
    sounds++;
    console.log(`готово (${model}, ${Math.round(bytes.length / 1024)} КБ)`);
  } catch (e) {
    console.log(`не вышло: ${e.message}`);
    if (/^\S+: 40[12]/.test(e.message)) { console.log('Проверьте ключ и баланс на openrouter.ai.'); break; }
  }
}
console.log(`\nКартин: ${made} из ${Object.keys(SHOTS).length}, звуков: ${sounds} из ${jobs.length}. Папка: ${HERE}\nНапишите Claude в чат «готово». Если что-то не вышло, запустите ещё раз: готовое не переделывается.`);

#!/usr/bin/env node
/**
 * Список установки Bodycam — app/bodycam/bodycam-manifest.json.
 *
 *   node tools/bodycam-manifest.js [путь к voice-env]      (по умолчанию ..\voice-env)
 *
 * Bodycam не едет в Protocol.exe: среда распознавания весит гигабайты, и
 * нужна она не всем. Приложение скачивает её само по этому списку. Список
 * собирается с проверенного окружения разработчика (voice-env), чтобы у
 * пользователя стояло ровно то, на чём всё проверено:
 *
 *   python  — встраиваемый Python той же версии, с python.org;
 *   pip     — колесо pip: им ставятся остальные колёса, без сети (--no-index);
 *   wheels  — каждый пакет voice-env: тот файл с PyPI, чья метка совпадает
 *             с установленной (cp314-win_amd64, abi3, none-any…). base — всем
 *             (Bodycam с GigaAM, субтитры, Alt+V), whisper — только с моделью
 *             Whisper, cuda — только при видеокарте NVIDIA (2 ГБ на диске);
 *   speaker — модель голосов (ERes2Net) с GitHub;
 *   tts     — голос персонажа: модель Silero TTS (v5_6_ru.pt, CC BY-NC-SA 4.0) с models.silero.ai,
 *             копия — в bodycam-files; пакеты к ней (torch на процессоре) — wheels.tts.
 *             Ставится только по кнопке «Голос персонажа», номер среды не меняет;
 *   live    — «Живой» голос персонажа (22.12.2026): Qwen3-TTS-12Hz-1.7B-VoiceDesign (Apache-2.0)
 *             на видеокарте. Пакеты (wheels.live) — из второй среды разработчика: voice-env +
 *             qwen-tts и torch с CUDA (индекс pytorch cu132). Берётся всё, что в ней стоит, кроме
 *             base той же версии: torch, huggingface-hub и tokenizers там другие — при «Живом» они
 *             главнее версий Silero и Whisper (так проверено). Модель — снимок репозитория по
 *             коммиту, копии нет (3,8 ГБ — больше предела GitHub). Вторая среда:
 *               uv venv -p 3.14 live314
 *               uv pip install -p live314 --torch-backend=cu132 -c <voice-env freeze без tokenizers и
 *                 huggingface-hub> torch==2.16.0 transformers==4.57.3 accelerate==1.12.0 librosa einops
 *                 soundfile onnxruntime
 *               uv pip install -p live314 --no-deps qwen-tts==0.1.1
 *             torchaudio и sox не ставятся: их ждёт только 25-герцовый токенизатор, служба
 *             подставляет заглушки (torchaudio под torch 2.16 не выпущен).
 *             Голос держит Qwen3-TTS-12Hz-1.7B-Base — клон по отпечатку образца (VoiceDesign от
 *             фразы к фразе звучит разными людьми; замер 22.12.2026). Её файлы — в той же группе с
 *             путём base/…, кроме speech_tokenizer/: он у обеих моделей один (сумма та же), служба
 *             берёт его из папки VoiceDesign.
 *             Путь ко второй среде — третий аргумент или PROTOCOL_LIVE_ENV; без него пакеты берутся
 *             из прежнего списка (модели снимаются заново: адрес и суммы — по API huggingface);
 *   models  — модели речи: файлы снимка из кэша huggingface разработчика,
 *             адрес привязан к коммиту — через месяц скачается то же самое.
 *             Модели, которых в кэше нет (кэш чистили), берутся из прежнего
 *             списка: коммит и суммы в нём те же, переснимать нечего.
 *             GigaAM — не из кэша, а прямо из репозитория по закреплённому
 *             коммиту (HF_PINNED): только нужные файлы RNN-T int8, суммы
 *             больших файлов — из LFS, мелких — по скачанному.
 *
 * У каждого файла — адрес, размер и sha256. Приложение не установит файл,
 * чья сумма не совпала: даже взломанный хостинг не подсунет чужое.
 *
 * Сеть: метаданные PyPI и сам встраиваемый Python (~11 МБ, ради суммы).
 * Суммы колёс берутся из PyPI, суммы моделей — считаются по кэшу на диске.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const APP = path.join(__dirname, '..');
const ENV = path.resolve(process.argv[2] || path.join(APP, '..', 'voice-env'));
const OUT = path.join(APP, 'bodycam', 'bodycam-manifest.json');
const PY = path.join(ENV, 'Scripts', 'python.exe');
const LIVE_ENV = process.argv[3] || process.env.PROTOCOL_LIVE_ENV || '';
const LIVE_MODEL = { repo: 'Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign', commit: '5ecdb67327fd37bb2e042aab12ff7391903235d3', license: 'Apache-2.0' };
const LIVE_BASE = { repo: 'Qwen/Qwen3-TTS-12Hz-1.7B-Base', commit: 'fd4b254389122332181a7c3db7f27e918eec64e3', license: 'Apache-2.0' };
// Обе модели «Живого» одной группой: VoiceDesign в корне, Base — в base/ без общего speech_tokenizer.
async function liveModels() {
  const d = await pinned('live', LIVE_MODEL), b = await pinned('live/base', LIVE_BASE);
  const st = new Map(d.files.filter((f) => /^speech_tokenizer\//.test(f.path)).map((f) => [f.path, f.sha256]));
  for (const f of b.files) {
    if (/^speech_tokenizer\//.test(f.path) && st.get(f.path) !== f.sha256) throw new Error('speech_tokenizer у Base другой: ' + f.path);
  }
  const files = d.files.concat(b.files.filter((f) => !/^speech_tokenizer\//.test(f.path)).map((f) => Object.assign({}, f, { path: 'base/' + f.path })));
  return { repo: d.repo, commit: d.commit, license: d.license, base: { repo: b.repo, commit: b.commit }, files };
}
const TORCH_INDEX = 'https://download.pytorch.org/whl/cu132/';

// модели — те же, что предлагает приложение (VOICE_MODELS в main.js)
const MODELS = {
  'large-v3': 'Systran/faster-whisper-large-v3',
  'large-v3-turbo': 'mobiuslabsgmbh/faster-whisper-large-v3-turbo',
  'medium': 'Systran/faster-whisper-medium',
  'small': 'Systran/faster-whisper-small',
};

// Модели, которые берутся прямо из репозитория: коммит и список файлов.
// GigaAM-v3 e2e RNN-T int8 (~225 МБ): только эти файлы нужны onnx_asr;
// кодировщик — последним (по нему служба видит, что модель скачана целиком).
const HF_PINNED = {
  'gigaam-v3': {
    repo: 'istupakov/gigaam-v3-onnx',
    commit: '322c3b29492673eb7d0b434bfa9dfb8653e34d02',
    files: ['config.json', 'v3_e2e_rnnt.yaml', 'v3_e2e_rnnt_vocab.txt', 'v3_e2e_rnnt_decoder.int8.onnx',
      'v3_e2e_rnnt_joint.int8.onnx', 'v3_e2e_rnnt_encoder.int8.onnx'],
  },
};

// Что нужно только Whisper (12.12.2026). GigaAM, голоса и звук обходятся без них — проверено
// запуском службы с одними base. Новый пакет voice-env, которого здесь нет, едет всем.
const WHISPER_ONLY = new Set(['av', 'ctranslate2', 'faster-whisper', 'tokenizers', 'huggingface-hub', 'hf-xet', 'fsspec',
  'filelock', 'httpx', 'httpcore', 'h11', 'anyio', 'idna', 'certifi', 'click', 'pyyaml', 'tqdm', 'colorama', 'typing-extensions']);
// Голос персонажа (22.12.2026): torch на процессоре и то, что он тянет. Модели Silero нужен только
// torch (её архив перечисляет внешние модули: torch и стандартная библиотека), но torch при импорте
// ждёт свои зависимости — ставятся все, как у разработчика. Общие с Whisper (filelock,
// typing-extensions, fsspec) — в обеих группах: установщик берёт их один раз.
const TTS_ONLY = new Set(['torch', 'sympy', 'mpmath', 'networkx', 'jinja2', 'markupsafe', 'setuptools']);
const TTS_SHARED = new Set(['filelock', 'typing-extensions', 'fsspec']);
const TTS_MODEL = { file: 'v5_6_ru.pt', url: 'https://models.silero.ai/models/tts/ru/v5_6_ru.pt', license: 'CC BY-NC-SA 4.0',
  speakers: ['aidar', 'eugene', 'baya', 'kseniya', 'xenia'] };
// Стоят у разработчика, службе не нужны вовсе.
const UNUSED = new Set(['soundfile']);

const log = (m) => process.stdout.write(m + '\n');

function sha256File(p) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(p, 'r');
  const buf = Buffer.alloc(8 * 1048576);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return h.digest('hex');
}

async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Protocol-bodycam-manifest' } });
  if (!r.ok) throw new Error(url + ' → ' + r.status);
  return r.json();
}

// Метки колеса из имени файла: name-ver(-build)?-py-abi-plat.whl, сжатые
// наборы через точку (py2.py3-none-any) раскрываются в произведение.
function wheelTags(filename) {
  const parts = filename.replace(/\.whl$/, '').split('-');
  const [py, abi, plat] = parts.slice(-3);
  const out = new Set();
  for (const a of py.split('.')) for (const b of abi.split('.')) for (const c of plat.split('.')) out.add(a + '-' + b + '-' + c);
  return out;
}

// Установленные пакеты voice-env с метками из их WHEEL — так выбирается
// ровно тот файл с PyPI, который поставил pip, а не «похожий».
function installed(py) {
  py = py || PY;
  const code = [
    'import json, importlib.metadata as m',
    'out = []',
    'for d in m.distributions():',
    '    w = d.read_text("WHEEL") or ""',
    '    tags = [l.split(":", 1)[1].strip() for l in w.splitlines() if l.startswith("Tag:")]',
    '    out.append({"name": d.metadata["Name"], "version": d.version, "tags": tags})',
    'print(json.dumps(out))',
  ].join('\n');
  const ver = execFileSync(py, ['-c', 'import platform; print(platform.python_version())'], { encoding: 'utf8' }).trim();
  const list = JSON.parse(execFileSync(py, ['-c', code], { encoding: 'utf8' }));
  return { ver, list };
}

// Колесо со своей меткой версии (torch 2.16.0+cu132) — с индекса pytorch: на PyPI его нет.
// Сумма — из ссылки индекса, размер — по заголовку ответа.
async function torchWheel(pkg) {
  const name = pkg.name.toLowerCase().replace(/[-_.]+/g, '-');
  const r = await fetch(TORCH_INDEX + name + '/', { headers: { 'User-Agent': 'Protocol-bodycam-manifest' } });
  if (!r.ok) throw new Error(TORCH_INDEX + name + ' → ' + r.status);
  const html = await r.text();
  const want = new Set(pkg.tags);
  const re = /href="([^"#]+)#sha256=([0-9a-f]{64})"/g;
  let mm;
  while ((mm = re.exec(html))) {
    const url = new URL(mm[1], TORCH_INDEX + name + '/').href;
    const file = decodeURIComponent(url.split('/').pop());
    const ver = file.split('-')[1];
    if (ver !== pkg.version || ![...wheelTags(file)].some((t) => want.has(t))) continue;
    const h = await fetch(url, { method: 'HEAD', redirect: 'follow' });
    const size = Number(h.headers.get('content-length'));
    if (!h.ok || !size) throw new Error(url + ' → ' + h.status + ' без размера');
    return { name: pkg.name, version: pkg.version, file, url, size, sha256: mm[2] };
  }
  throw new Error(pkg.name + ' ' + pkg.version + ': нет колеса на ' + TORCH_INDEX);
}

async function wheelFor(pkg) {
  if (/\+/.test(pkg.version)) return torchWheel(pkg);
  const meta = await getJson('https://pypi.org/pypi/' + encodeURIComponent(pkg.name) + '/' + encodeURIComponent(pkg.version) + '/json');
  const want = new Set(pkg.tags);
  const cands = meta.urls.filter((u) => u.packagetype === 'bdist_wheel' && [...wheelTags(u.filename)].some((t) => want.has(t)));
  if (!cands.length) throw new Error(pkg.name + ' ' + pkg.version + ': на PyPI нет колеса с меткой ' + pkg.tags.join(', ') +
    ' — значит, у разработчика пакет собирался на месте, и раздать его так нельзя');
  // точное совпадение набора меток — первым
  cands.sort((a, b) => Math.abs(wheelTags(a.filename).size - want.size) - Math.abs(wheelTags(b.filename).size - want.size));
  const u = cands[0];
  return { name: pkg.name, version: pkg.version, file: u.filename, url: u.url, size: u.size, sha256: u.digests.sha256 };
}

async function python(ver) {
  const file = 'python-' + ver + '-embed-amd64.zip';
  const url = 'https://www.python.org/ftp/python/' + ver + '/' + file;
  const tmp = path.join(os.tmpdir(), file);
  log('  встраиваемый Python ' + ver + ' — качаю ради контрольной суммы…');
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' → ' + r.status);
  fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
  const res = { version: ver, file, url, size: fs.statSync(tmp).size, sha256: sha256File(tmp) };
  fs.rmSync(tmp, { force: true });
  return res;
}

// Известные упаковки той же модели голосов. sherpa-onnx перезалил файл по тому же
// адресу (28.11.2026): на байт длиннее, другая сумма, отпечатки голоса те же до
// последнего знака (проверено onnxruntime на одинаковом входе). Обе упаковки
// принимаются установщиком (alt), иначе установка падала у всех на сумме.
// Копия файлов, чей исходник может уйти (29.11.2026): пре-релиз `bodycam-files` в
// Fox-Cod/Protocol. Установщик берёт её, только если исходный адрес не дал нужного файла;
// сумма та же. Whisper не копируется: файл до 3 ГБ, а предел GitHub — 2 ГБ на файл, и на
// Hugging Face модели привязаны к коммиту. Пакеты PyPI заменить нельзя.
const MIRROR = 'https://github.com/Fox-Cod/Protocol/releases/download/bodycam-files/';
const MIRRORED_MODELS = ['gigaam-v3'];
function mirrorName(kind, f) { return kind === 'model' ? f.model + '__' + f.path : f.file; }
function withMirrors(m) {
  m.python.mirror = MIRROR + mirrorName('file', m.python);
  m.speaker.mirror = MIRROR + mirrorName('file', m.speaker);
  if (m.tts) m.tts.mirror = MIRROR + mirrorName('file', m.tts);
  for (const id of MIRRORED_MODELS) {
    if (!m.models[id]) continue;
    for (const f of m.models[id].files) f.mirror = MIRROR + mirrorName('model', { model: id, path: f.path });
  }
  return m;
}

const SPEAKER_KNOWN = [
  { size: 39593766, sha256: '78d4730ad5a6dc1ed86914e2d76c796c6bfc6852f558dd1cbb9b16abd3c3f672' },  // 28.11.2026
  { size: 39593765, sha256: 'e2d2048292e055f7b61cdec3db010503f35369b245bf0b3bbad021c9a91e4053' },  // до 28.11.2026
];

function speaker() {
  const src = fs.readFileSync(path.join(APP, 'voice', 'protocol_voice.py'), 'utf8');
  const url = (src.match(/SPK_URL = \(([\s\S]*?)\)/) || [])[1].replace(/['\s]/g, '');
  const file = url.split('/').pop();
  const local = path.join(APP, 'voice', 'models', file);
  if (!fs.existsSync(local)) throw new Error('нет модели голосов ' + local + ' — скачайте её (app/CLAUDE.md)');
  const own = { size: fs.statSync(local).size, sha256: sha256File(local) };
  const alt = SPEAKER_KNOWN.filter((k) => k.sha256 !== own.sha256);
  return Object.assign({ file, url }, own, alt.length ? { alt } : {});
}

function tts() {
  const local = path.join(APP, 'voice', 'models', TTS_MODEL.file);
  if (!fs.existsSync(local)) throw new Error('нет модели голоса персонажа ' + local + ' — скачайте её с ' + TTS_MODEL.url);
  return Object.assign({}, TTS_MODEL, { size: fs.statSync(local).size, sha256: sha256File(local) });
}

// У разработчика может лежать прежняя упаковка той же модели: тогда запись прежнего списка
// остаётся как была, а не меняется местами с alt (22.12.2026).
function keepSpeaker(old, s) {
  const o = old && old.speaker;
  if (!o || o.file !== s.file || o.url !== s.url) return s;
  const known = [o].concat(o.alt || []).some((v) => v.sha256 === s.sha256);
  return known ? o : s;
}

function hubDir() {
  return process.env.HF_HUB_CACHE ||
    path.join(process.env.HF_HOME || path.join(os.homedir(), '.cache', 'huggingface'), 'hub');
}

function model(id, repo) {
  const snaps = path.join(hubDir(), 'models--' + repo.replace('/', '--'), 'snapshots');
  let commit = null;
  try { commit = fs.readdirSync(snaps).find((c) => fs.existsSync(path.join(snaps, c, 'model.bin'))); } catch (e) {}
  if (!commit) throw new Error('модель ' + id + ' не скачана у разработчика (' + snaps + ') — запустите с ней Bodycam хоть раз');
  const dir = path.join(snaps, commit);
  const files = fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort().map((f) => {
    log('  ' + id + '/' + f + '…');
    const p = path.join(dir, f);
    return { path: f, url: 'https://huggingface.co/' + repo + '/resolve/' + commit + '/' + f, size: fs.statSync(p).size, sha256: sha256File(p) };
  });
  return { repo, commit, files };
}

async function pinned(id, spec) {
  const p = spec || HF_PINNED[id];
  const tree = await getJson('https://huggingface.co/api/models/' + p.repo + '/tree/' + p.commit + '?recursive=1');
  const list = p.files || tree.filter((x) => x.type === 'file' && !/^\.git|(^|\/)README\.md$/.test(x.path)).map((x) => x.path).sort();
  const files = [];
  for (const f of list) {
    const t = tree.find((x) => x.path === f);
    if (!t) throw new Error(p.repo + '@' + p.commit + ': нет файла ' + f);
    const url = 'https://huggingface.co/' + p.repo + '/resolve/' + p.commit + '/' + f;
    let sha = t.lfs && t.lfs.oid;
    if (!sha) {   // мелкий файл не в LFS — сумму считаем по скачанному
      const r = await fetch(url);
      if (!r.ok) throw new Error(url + ' → ' + r.status);
      sha = crypto.createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex');
    }
    log('  ' + id + '/' + f + '…');
    files.push({ path: f, url, size: t.lfs ? t.lfs.size : t.size, sha256: sha });
  }
  return Object.assign({ repo: p.repo, commit: p.commit }, p.license ? { license: p.license } : {}, { files });
}

// Пакеты «Живого»: всё из второй среды, кроме pip и base той же версии (те и так стоят у всех).
async function liveWheels(ver, base) {
  const { ver: lv, list } = installed(path.join(path.resolve(LIVE_ENV), 'Scripts', 'python.exe'));
  if (lv !== ver) throw new Error('вторая среда на Python ' + lv + ', а voice-env — ' + ver);
  const key = (n) => n.toLowerCase().replace(/[-_.]+/g, '-');
  const inBase = new Set(base.map((w) => key(w.name) + '==' + w.version));
  const out = [];
  for (const d of list.sort((a, b) => a.name.localeCompare(b.name))) {
    if (key(d.name) === 'pip' || inBase.has(key(d.name) + '==' + d.version)) continue;
    const w = await wheelFor(d);
    out.push(w);
    log('  живой: ' + w.file + '  ' + (w.size / 1048576).toFixed(1) + ' МБ');
  }
  if (!out.some((w) => key(w.name) === 'qwen-tts')) throw new Error('во второй среде нет qwen-tts');
  return out;
}

(async () => {
  log('Список установки Bodycam по ' + ENV);
  let old = null;
  try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) {}
  const { ver, list } = installed();
  const pip = list.find((d) => d.name.toLowerCase() === 'pip');
  if (!pip) throw new Error('в voice-env нет pip');
  const wheels = { base: [], whisper: [], cuda: [], tts: [], live: [] };
  for (const d of list.sort((a, b) => a.name.localeCompare(b.name))) {
    const key = d.name.toLowerCase().replace(/[-_.]+/g, '-');
    if (key === 'pip' || UNUSED.has(key)) continue;
    const w = await wheelFor(d);
    if (TTS_ONLY.has(key)) wheels.tts.push(w);
    else (/^nvidia-/.test(key) ? wheels.cuda : WHISPER_ONLY.has(key) ? wheels.whisper : wheels.base).push(w);
    if (TTS_SHARED.has(key)) wheels.tts.push(w);
    log('  ' + w.file + '  ' + (w.size / 1048576).toFixed(1) + ' МБ');
  }
  const manifest = {
    // Номер среды: менять при любой правке состава. С 5.3.0 приложение сравнивает сами
    // пакеты, а по номеру судят прежние версии (до 5.2.0), если к ним вернулись.
    version: 1,
    made: new Date().toISOString().slice(0, 10),
    python: await python(ver),
    pip: await wheelFor(pip),
    wheels,
    speaker: keepSpeaker(old, speaker()),
    tts: tts(),
    live: null,
    models: {},
  };
  if (LIVE_ENV) {
    wheels.live = await liveWheels(ver, wheels.base);
    manifest.live = await liveModels();
  } else if (old && old.live && old.wheels && old.wheels.live) {
    log('  «Живой» — второй среды не дали, пакеты беру из прежнего списка');
    wheels.live = old.wheels.live;
    manifest.live = await liveModels();
  } else delete manifest.live;
  for (const id of Object.keys(MODELS)) {
    try { manifest.models[id] = model(id, MODELS[id]); } catch (e) {
      if (!(old && old.models && old.models[id])) throw e;
      log('  модель ' + id + ' — нет в кэше, беру из прежнего списка (' + old.models[id].commit.slice(0, 8) + ')');
      manifest.models[id] = old.models[id];
    }
  }
  for (const id of Object.keys(HF_PINNED)) manifest.models[id] = await pinned(id);
  withMirrors(manifest);
  // номер среды не сбрасываем: если состав не изменился, оставляем прежний,
  // если изменился — поднимаем на единицу
  if (old) {
    // модель голосов — по файлу и адресу: другая упаковка той же модели (alt) не
    // меняет среду, иначе у всех установленных всплыло бы ложное «обновление Bodycam»
    // адрес копии (mirror) среду не меняет — иначе у всех всплыло бы ложное «обновление Bodycam»
    // голос персонажа (wheels.tts, tts, wheels.live, live) — необязательная часть, как модели речи: номер не меняет
    const same = (o) => JSON.stringify([o.python, o.pip, Object.assign({}, o.wheels, { tts: undefined, live: undefined }), o.speaker && [o.speaker.file, o.speaker.url]],
      (k, v) => (k === 'mirror' ? undefined : v));
    manifest.version = same(old) === same(manifest) ? old.version : old.version + 1;
  }
  fs.writeFileSync(OUT, JSON.stringify(manifest, null, 1) + '\n');
  const sum = (a) => a.reduce((s, x) => s + x.size, 0);
  const gb = (b) => (b / 1073741824).toFixed(2) + ' ГБ';
  log('\nГотово: ' + path.relative(process.cwd(), OUT) + ', среда v' + manifest.version);
  log('  Python ' + gb(manifest.python.size) + ', основа ' + gb(sum(wheels.base) + manifest.pip.size) +
    ', Whisper ' + gb(sum(wheels.whisper)) + ', CUDA ' + gb(sum(wheels.cuda)) + ', голоса ' + gb(manifest.speaker.size));
  log('  голос персонажа: пакеты ' + gb(sum(wheels.tts)) + ', модель ' + gb(manifest.tts.size));
  if (manifest.live) log('  «Живой»: пакеты ' + gb(sum(wheels.live)) + ', модель ' + gb(sum(manifest.live.files)));
  for (const id of Object.keys(manifest.models)) log('  модель ' + id + ' ' + gb(sum(manifest.models[id].files)));
})().catch((e) => { console.error('ОШИБКА: ' + e.message); process.exit(1); });

/**
 * Установка Bodycam — среда распознавания, которую Protocol.exe скачивает сам.
 *
 * В .exe её нет: это гигабайты, нужные не всем. По списку
 * bodycam-manifest.json (собирается tools/bodycam-manifest.js с проверенного
 * окружения разработчика) ставится:
 *
 *   root/python/          встраиваемый Python с python.org + пакеты в Lib\site-packages
 *   root/models/<id>/     модель речи (файлы снимка huggingface)
 *   root/models/speaker/  модель голосов
 *   root/installed.json   отметка «установлено» — пишется ПОСЛЕДНЕЙ
 *
 * Среда ОДНА на Bodycam, «Субтитры игры» и голосовой вопрос (12.12.2026): поставили ради
 * субтитров — Bodycam уже работает, и наоборот; второй раз ничего не качается. Части:
 *   wheels.base     — нужно всем: GigaAM, голоса, звук (~0,15 ГБ на диске);
 *   wheels.whisper  — только если выбрана модель Whisper (~0,17 ГБ);
 *   wheels.cuda     — ускорение NVIDIA, только для Whisper (~2 ГБ).
 * Чего не хватает, видно по самим пакетам на диске, а не по номеру в отметке: среда
 * прежних версий (всё сразу) обновления не требует.
 *
 * Правила, на которых держится надёжность:
 *   - каждый скачанный файл сверяется по sha256 из списка, иначе удаляется;
 *   - скачивание своё и с докачкой: прерванный файл лежит как .part и
 *     продолжается с места (Range), а не начинается заново (у загрузчика
 *     huggingface докачки нет — проверено 31.10.2026);
 *   - пакеты ставит pip, запущенный прямо из своего колеса, без сети
 *     (--no-index) и только из уже проверенных файлов; без кэша
 *     (--no-cache-dir) — за пределами папки Bodycam ничего не остаётся;
 *   - пока нет installed.json, Bodycam не установлен — недоустановка
 *     не выдаёт себя за готовую;
 *   - добавление к рабочей среде её не ломает: отметка снимается, только когда
 *     пакеты правда переставляются, а отмена и обрыв сети возвращают как было.
 *
 * Модуль не знает про окна Electron: его проверяют обычным node
 * (test/bodycam_install_test.js).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { execFile } = require('child_process');

const MARK = 'installed.json';

const pyDir = (root) => path.join(root, 'python');
const pythonExe = (root) => path.join(pyDir(root), 'python.exe');
const modelDir = (root, id) => path.join(root, 'models', id);
const speakerFile = (root, m) => path.join(root, 'models', 'speaker', m.speaker.file);
const dlDir = (root) => path.join(root, 'downloads');

function readMark(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, MARK), 'utf8')); } catch (e) { return null; }
}

function sha256File(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(p, { highWaterMark: 4 * 1048576 })
      .on('data', (c) => h.update(c)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

function dirBytes(p) {
  let n = 0;
  let list = [];
  try { list = fs.readdirSync(p, { withFileTypes: true }); } catch (e) { return 0; }
  for (const d of list) {
    const f = path.join(p, d.name);
    if (d.isSymbolicLink()) continue;
    if (d.isDirectory()) n += dirBytes(f);
    else { try { n += fs.statSync(f).size; } catch (e) {} }
  }
  return n;
}

/** Свободно на диске, где будет root (байт), или null, если не узнать. */
function freeSpace(dir) {
  let d = path.resolve(dir);
  while (!fs.existsSync(d) && path.dirname(d) !== d) d = path.dirname(d);
  try { const s = fs.statfsSync(d); return s.bavail * s.bsize; } catch (e) { return null; }
}

// Whisper — все модели, кроме GigaAM: им нужны свои пакеты (wheels.whisper).
const isWhisper = (id) => !/^gigaam/.test(String(id));
const whisperWheels = (m) => (m.wheels && m.wheels.whisper) || [];

/**
 * Что скачать с нуля. cuda — библиотеки NVIDIA (они только для Whisper, поэтому тянут и его
 * пакеты); models — какие модели речи. Список файлов и сколько их всего.
 */
function plan(m, opts) {
  const o = opts || {};
  const items = [];
  const add = (kind, name, f, dest) => items.push({ kind, name, version: f.version, url: f.url, mirror: f.mirror, size: f.size, sha256: f.sha256, alt: f.alt, dest });
  add('python', 'Python ' + m.python.version, m.python, ['downloads', m.python.file]);
  add('pip', 'pip', m.pip, ['downloads', m.pip.file]);
  for (const w of m.wheels.base) add('wheel', w.name, w, ['downloads', w.file]);
  if (o.cuda || o.whisper || (o.models || []).some(isWhisper)) for (const w of whisperWheels(m)) add('wheel', w.name, w, ['downloads', w.file]);
  if (o.cuda) for (const w of m.wheels.cuda) add('cuda', w.name, w, ['downloads', w.file]);
  add('speaker', 'модель голосов', m.speaker, ['models', 'speaker', m.speaker.file]);
  for (const id of o.models || []) {
    const mm = m.models[id];
    if (!mm) throw new Error('нет такой модели в списке: ' + id);
    for (const f of mm.files) add('model', id, f, ['models', id, f.path]);
  }
  return { items, bytes: items.reduce((s, x) => s + x.size, 0) };
}

/**
 * То же, но только недостающее в этой папке. inPlace — Python той же версии уже стоит:
 * качаются и ставятся лишь пакеты, которых нет. Что у среды уже было (модели Whisper,
 * ускорение), учитывается: переустановка ради субтитров их не теряет.
 */
function planFor(root, m, opts) {
  const o = opts || {};
  const prev = readMark(root);
  const inPlace = !!(prev && prev.python === m.python.version && fs.existsSync(pythonExe(root)));
  const keep = ((prev && prev.models) || []).filter((id) => m.models[id] && modelReady(root, m, id));
  const cuda = o.cuda == null ? !!(prev && prev.cuda) : !!o.cuda;
  const p = plan(m, { cuda, models: o.models || [], whisper: keep.some(isWhisper) });
  const exists = (it) => { try { const n = fs.statSync(path.join(root, ...it.dest)).size; return variants(it).some((v) => v.size === n); } catch (e) { return false; } };
  if (inPlace) {
    const have = installedDists(root);
    p.items = p.items.filter((it) => it.kind !== 'python' &&
      !((it.kind === 'wheel' || it.kind === 'cuda') && have.has(distKey(it.name, it.version))));
    if (!p.items.some((it) => it.kind === 'wheel' || it.kind === 'cuda')) p.items = p.items.filter((it) => it.kind !== 'pip');
    p.bytes = p.items.reduce((s, x) => s + x.size, 0);
  }
  // сколько правда придётся скачать: модели, уже лежащие целиком, — нет
  const dl = p.items.filter((it) => !exists(it)).reduce((s, x) => s + x.size, 0);
  return { items: p.items, bytes: p.bytes, dl, prev, inPlace, keep, cuda };
}

/** Чего среде не хватает для модели id: 'python' | 'packages' | 'model' | '' (всё на месте). */
function lacks(root, m, id) {
  const mark = readMark(root);
  if (!mark || !fs.existsSync(pythonExe(root))) return 'python';
  if (m && m.wheels) {
    const have = installedDists(root);
    const need = m.wheels.base.concat(isWhisper(id) ? whisperWheels(m) : []);
    if (!need.every((w) => have.has(distKey(w.name, w.version)))) return 'packages';
  }
  return modelReady(root, m, id) ? '' : 'model';
}

/** Стоят ли пакеты Whisper (хоть часть — для «Убрать»). */
function whisperBytes(root, m) {
  const names = whisperWheels(m).map((w) => w.name);
  return distsOf(root, names).reduce((s, d) => s + recordFiles(root, d).reduce((a, f) => { try { return a + fs.statSync(f).size; } catch (e) { return a; } }, 0), 0);
}

/**
 * Модель скачана целиком: все её файлы из списка на месте. У Whisper главный
 * файл — model.bin, у GigaAM — пять файлов onnx; проверка по одному файлу
 * выдала бы недокачанную модель за готовую. Без списка — по model.bin.
 */
function modelReady(root, m, id) {
  const mm = m && m.models && m.models[id];
  const dir = modelDir(root, id);
  if (!mm) return fs.existsSync(path.join(dir, 'model.bin'));
  return mm.files.every((f) => fs.existsSync(path.join(dir, f.path)));
}

// Имя пакета так, как его пишет pip в папке *.dist-info: «onnx-asr» → «onnx_asr».
const distKey = (name, ver) => String(name).toLowerCase().replace(/[-_.]+/g, '_') + '-' + ver;
/** Пакеты, уже стоящие в Python установки: «имя-версия». RECORD pip пишет последним: без него пакет недоставлен. */
function installedDists(root) {
  const out = new Set();
  const site = path.join(pyDir(root), 'Lib', 'site-packages');
  let list = [];
  try { list = fs.readdirSync(site); } catch (e) { return out; }
  for (const d of list) {
    const m = /^([^~].*)-([^-]+)\.dist-info$/.exec(d);
    if (m && fs.existsSync(path.join(site, d, 'RECORD'))) out.add(distKey(m[1], m[2]));
  }
  return out;
}

// Папки *.dist-info пакетов с такими именами, любой версии.
function distsOf(root, names) {
  const want = new Set(names.map((n) => distKey(n, '')));
  let list = [];
  try { list = fs.readdirSync(path.join(pyDir(root), 'Lib', 'site-packages')); } catch (e) { return []; }
  return list.filter((d) => { const m = /^(.+)-([^-]+)\.dist-info$/.exec(d); return m && want.has(distKey(m[1], '')); });
}
// Файлы пакета по его RECORD — только внутри папки Python этой установки.
function recordFiles(root, dist) {
  const site = path.join(pyDir(root), 'Lib', 'site-packages'), base = path.resolve(pyDir(root)) + path.sep;
  let text = '';
  try { text = fs.readFileSync(path.join(site, dist, 'RECORD'), 'utf8'); } catch (e) { return []; }
  return text.split(/\r?\n/).map((l) => { const q = /^"((?:[^"]|"")*)"/.exec(l); return q ? q[1].replace(/""/g, '"') : l.split(',')[0]; })
    .filter(Boolean).map((f) => path.resolve(site, f)).filter((f) => f.startsWith(base));
}
/**
 * Снять пакеты без pip и без сети: файлы — по списку RECORD, который пишет сам pip.
 * Чужого не трогает: у каждого пакета свой список.
 */
function dropWheels(root, names) {
  const site = path.join(pyDir(root), 'Lib', 'site-packages');
  let freed = 0;
  // «~…» — начатое и прерванное удаление: пакет уже не считается стоящим, pip поставит его заново
  for (const d of fs.existsSync(site) ? fs.readdirSync(site).filter((x) => /^~protocol-/.test(x)) : []) fs.rmSync(path.join(site, d), { recursive: true, force: true });
  for (const d of distsOf(root, names)) {
    const dirs = new Set();
    const files = recordFiles(root, d), gone = path.join(site, '~protocol-' + d);
    try { freed += fs.statSync(path.join(site, d, 'RECORD')).size; } catch (e) {}
    fs.renameSync(path.join(site, d), gone);
    for (const f of files) {
      try { freed += fs.statSync(f).size; } catch (e) { continue; }
      fs.rmSync(f, { force: true, maxRetries: 3, retryDelay: 200 });
      for (let p = path.dirname(f); p.length > site.length && p.startsWith(site); p = path.dirname(p)) {
        if (path.basename(p) !== '__pycache__') dirs.add(p);
        const c = path.join(p, '__pycache__');              // байт-код, написанный уже при работе
        if (fs.existsSync(c) && !fs.readdirSync(p).some((x) => x.endsWith('.py'))) fs.rmSync(c, { recursive: true, force: true });
      }
    }
    fs.rmSync(gone, { recursive: true, force: true });
    [...dirs].sort((a, b) => b.length - a.length).forEach((p) => { try { fs.rmdirSync(p); } catch (e) {} });   // только пустые
  }
  return freed;
}

/** Убрать пакеты Whisper и ускорение NVIDIA: GigaAM, субтитры и Alt+V работают без них. */
function dropWhisper(root, m) {
  const mark = readMark(root);
  if (!mark) throw new Error('среда не установлена');
  const left = (mark.models || []).filter((id) => isWhisper(id) && modelReady(root, m, id));
  if (left.length) throw new Error('сначала удалите модели Whisper: ' + left.join(', '));
  // ускорение снимается первым, и отметка о нём — сразу: прерванное не соврёт, что оно стоит
  fs.writeFileSync(path.join(root, MARK), JSON.stringify(Object.assign(mark, { cuda: false }), null, 1));
  return dropWheels(root, m.wheels.cuda.map((w) => w.name)) + dropWheels(root, whisperWheels(m).map((w) => w.name));
}

/** Недокачанное прошлых попыток: сколько лежит и убрать. */
const leftoverBytes = (root) => dirBytes(dlDir(root));
function dropLeftover(root) { const n = leftoverBytes(root); fs.rmSync(dlDir(root), { recursive: true, force: true, maxRetries: 3 }); return n; }

/** Что стоит сейчас. */
function status(root, m) {
  const mark = readMark(root);
  const models = mark ? (mark.models || []).filter((id) => modelReady(root, m, id)) : [];
  const need = !mark || !m || !m.wheels ? '' : lacks(root, m, models.find(isWhisper) || 'gigaam-v3');
  return {
    installed: !!(mark && fs.existsSync(pythonExe(root))),
    version: mark ? mark.version : 0,
    needsUpdate: !!mark && (need === 'packages' || need === 'python'),
    cuda: !!(mark && mark.cuda),
    models,
    bytes: dirBytes(root),
    whisper: mark && m && m.wheels ? whisperBytes(root, m) : 0,
    leftover: leftoverBytes(root),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Скачать один файл с докачкой и проверкой суммы. onBytes(n) — прирост.
 * Уже скачанный и верный файл не качается заново.
 */
// Допустимые варианты файла: основной + alt — та же модель в другой упаковке.
// Файл с GitHub-релиза можно заменить по тому же адресу: 28.11.2026 модель голосов
// sherpa-onnx перезалили (на байт длиннее, отпечатки голоса те же до последнего
// знака), и установка Bodycam у всех версий 4.0–4.8.0 падала на контрольной сумме.
function variants(item) {
  return [{ size: item.size, sha256: item.sha256 }].concat(Array.isArray(item.alt) ? item.alt : []);
}
async function matches(file, item) {
  const v = variants(item);
  const size = fs.statSync(file).size;
  if (!v.some((x) => x.size === size)) return false;
  const sum = await sha256File(file);
  return v.some((x) => x.size === size && x.sha256 === sum);
}

// Копия файла в выпуске Protocol (29.11.2026). 28.11 sherpa-onnx перезалил модель
// голосов по тому же адресу, и установка Bodycam упала у всех на контрольной сумме.
// Теперь: исходный адрес не дал нужного файла (404, чужая сумма, сеть до конца попыток) —
// тот же файл берётся с копии (item.mirror) и проверяется той же суммой. Подменить
// файл копия не может: сумма в списке установки, а он едет в .exe.
async function fetchFile(item, dest, onBytes, signal, onNote) {
  try {
    return await fetchFrom(item, item.url, dest, onBytes, signal);
  } catch (e) {
    if (e.cancelled || !item.mirror || item.mirror === item.url) throw e;
    if (onNote) { try { onNote(item.name + ': исходный адрес не дал файла (' + (e.message || e) + ') — беру копию Protocol'); } catch (er) {} }
    try {
      return await fetchFrom(item, item.mirror, dest, onBytes, signal);
    } catch (e2) {
      if (e2.cancelled) throw e2;
      throw Object.assign(new Error((e.message || e) + '; копия Protocol: ' + (e2.message || e2)), { bad: e.bad && e2.bad, http: e2.http });
    }
  }
}

async function fetchFrom(item, url, dest, onBytes, signal) {
  if (fs.existsSync(dest) && await matches(dest, item)) {
    onBytes(fs.statSync(dest).size);
    return;
  }
  const maxSize = Math.max.apply(null, variants(item).map((x) => x.size));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = dest + '.part';
  let tries = 0;
  for (;;) {
    let have = 0;
    try { have = fs.statSync(part).size; } catch (e) {}
    if (have > maxSize) { fs.rmSync(part, { force: true }); have = 0; }
    if (have) onBytes(have);
    try {
      if (have < maxSize && !(have && await matches(part, item))) {
        const r = await fetch(url, {
          headers: Object.assign({ 'User-Agent': 'Protocol-Bodycam' }, have ? { Range: 'bytes=' + have + '-' } : {}),
          signal, redirect: 'follow',
        });
        if (have && r.status === 200) {          // сервер не умеет докачку — с начала
          onBytes(-have);
          have = 0;
        } else if (!r.ok && r.status !== 206) {
          throw Object.assign(new Error(item.name + ': сервер ответил ' + r.status), { http: r.status });
        }
        const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
        // счётчик — звеном цепочки: байт засчитан, только когда ушёл в файл
        const count = new Transform({ transform(c, enc, cb) { onBytes(c.length); cb(null, c); } });
        await pipeline(Readable.fromWeb(r.body), count, out, signal ? { signal } : {});
      }
      const size = fs.statSync(part).size;
      if (!(await matches(part, item))) {
        fs.rmSync(part, { force: true });
        onBytes(-size);
        throw Object.assign(new Error(item.name + ': файл не совпал с ожидаемым (контрольная сумма) — удалён'), { bad: true });
      }
      fs.renameSync(part, dest);
      return;
    } catch (e) {
      if (signal && signal.aborted) throw Object.assign(new Error('отменено'), { cancelled: true });
      // Чужой файл и отказ сервера (404, 403) повтором не лечатся. Обрыв
      // сети — лечится: докачиваем с места, с нарастающей паузой.
      if (e.bad || (e.http && e.http < 500)) throw e;
      if (++tries > 4) throw new Error(item.name + ': не скачалось — ' + (e.message || e));
      try { onBytes(-fs.statSync(part).size); } catch (er) {}
      await sleep([1000, 3000, 8000, 15000][tries - 1]);
    }
  }
}

function run(file, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(file, args, Object.assign({ windowsHide: true, maxBuffer: 32 * 1048576 }, opts), (err, stdout, stderr) => {
      if (err) {
        if (opts && opts.signal && opts.signal.aborted) return reject(Object.assign(new Error('отменено'), { cancelled: true }));
        return reject(new Error((String(stderr || stdout || err.message).trim().split('\n').slice(-3).join(' ')).slice(0, 400)));
      }
      resolve(stdout);
    });
  });
}

// tar из Windows (bsdtar) распаковывает zip. Именно системный: tar из Git
// for Windows, если он раньше в PATH, zip не понимает.
const TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');

// Колёса ставит pip, запущенный из своего колеса, без сети и кэша.
async function pipInstall(root, m, items, signal) {
  const wheels = items.filter((it) => it.kind === 'wheel' || it.kind === 'cuda').map((it) => path.join(root, ...it.dest));
  if (!wheels.length) return;
  await run(pythonExe(root), [path.join(dlDir(root), m.pip.file, 'pip'), 'install', '--no-index', '--no-deps',
    '--disable-pip-version-check', '--no-warn-script-location', '--no-cache-dir', ...wheels], { signal, cwd: pyDir(root) });
}

/**
 * Поставить среду или добавить к ней недостающее. onProgress({ phase, name,
 * done, total }) — phase: download | unpack | install | done.
 * opts: { cuda, models: [id], signal }. cuda не задан — как было.
 *
 * Python той же версии уже стоит — качаются и ставятся только пакеты, которых нет; Python
 * не трогается (иначе ради одного пакета в 30 КБ каждый перекачивал бы всю среду).
 * cuda: false у стоявшего ускорения — библиотеки снимаются.
 */
async function install(root, m, opts) {
  const o = opts || {};
  const onProgress = o.onProgress || (() => {});
  const signal = o.signal;
  fs.mkdirSync(root, { recursive: true });
  const p = planFor(root, m, o);
  const prev = p.prev, inPlace = p.inPlace;
  const mark = path.join(root, MARK);
  // С чистого листа отметки нет до самого конца. На месте она остаётся, пока идёт
  // скачивание: раньше отменённое добавление ускорения (1,4 ГБ) превращало рабочий
  // Bodycam в «не установлен», и всё ставилось заново.
  if (!inPlace) fs.rmSync(mark, { force: true });

  let done = 0;
  for (const it of p.items) {
    if (signal && signal.aborted) throw Object.assign(new Error('отменено'), { cancelled: true });
    await fetchFile(it, path.join(root, ...it.dest), (n) => {
      done += n;
      onProgress({ phase: 'download', name: it.name, done, total: p.bytes });
    }, signal, o.onNote || ((t) => console.log('bodycam: ' + t)));
  }

  // Python — с чистого листа: старые пакеты другой версии не должны мешаться
  if (!inPlace) {
    onProgress({ phase: 'unpack', name: 'Python', done, total: p.bytes });
    fs.rmSync(pyDir(root), { recursive: true, force: true });
    fs.mkdirSync(pyDir(root), { recursive: true });
    await run(TAR, ['-xf', path.join(dlDir(root), m.python.file), '-C', pyDir(root)], { signal });
    // Встраиваемый Python видит только то, что перечислено в pythonXY._pth.
    // Добавляем site-packages и включаем site — иначе пакеты не импортируются.
    const pth = fs.readdirSync(pyDir(root)).find((f) => /^python\d+\._pth$/.test(f));
    if (!pth) throw new Error('в архиве Python нет ._pth — не тот архив');
    const zipName = pth.replace('._pth', '.zip');
    fs.writeFileSync(path.join(pyDir(root), pth), [zipName, '.', 'Lib\\site-packages', 'import site', ''].join('\r\n'));
    fs.mkdirSync(path.join(pyDir(root), 'Lib', 'site-packages'), { recursive: true });
  }

  onProgress({ phase: 'install', name: 'пакеты', done, total: p.bytes });
  // Пакет меняет версию — его файлы на миг разобраны: отметку снимаем до удачи. Только
  // добавление нового рабочую среду не задевает.
  const swap = inPlace && distsOf(root, p.items.filter((it) => it.kind === 'wheel' || it.kind === 'cuda').map((it) => it.name)).length > 0;
  if (swap) fs.rmSync(mark, { force: true });
  await pipInstall(root, m, p.items, signal);
  if (inPlace && prev.cuda && !p.cuda) {
    // ускорение больше не нужно — библиотеки CUDA (~2 ГБ на диске) снимаем
    onProgress({ phase: 'install', name: 'убираю ускорение NVIDIA', done, total: p.bytes });
    dropWheels(root, m.wheels.cuda.map((w) => w.name));
  }

  const models = Array.from(new Set([...(prev && prev.models || []), ...(o.models || [])]))
    .filter((id) => modelReady(root, m, id));
  fs.writeFileSync(mark, JSON.stringify({
    version: m.version, cuda: p.cuda, python: m.python.version, models, date: new Date().toISOString(),
  }, null, 1));
  // скачанные колёса и архив больше не нужны — это до 1,4 ГБ
  fs.rmSync(dlDir(root), { recursive: true, force: true });
  onProgress({ phase: 'done', name: '', done: p.bytes, total: p.bytes });
  return status(root, m);
}

/** Докачать ещё одну модель к готовой установке — вместе с её пакетами, если их ещё нет. */
async function addModel(root, m, id, opts) {
  if (!m.models[id]) throw new Error('нет такой модели в списке: ' + id);
  const o = opts || {};
  if (!readMark(root)) throw new Error('среда распознавания не установлена');
  await install(root, m, { models: [id], signal: o.signal, onNote: o.onNote,
    onProgress: (p) => (o.onProgress || (() => {}))(Object.assign({}, p, p.phase === 'download' ? { name: id } : {})) });
}

/** Удалить одну модель речи. */
function removeModel(root, id) {
  if (!/^[\w.-]+$/.test(id) || id === 'speaker') throw new Error('не модель речи: ' + id);
  fs.rmSync(modelDir(root, id), { recursive: true, force: true, maxRetries: 3 });
  const mark = readMark(root);
  if (mark) {
    mark.models = (mark.models || []).filter((x) => x !== id);
    fs.writeFileSync(path.join(root, MARK), JSON.stringify(mark, null, 1));
  }
}

/** Удалить Bodycam целиком. Сначала отметку — недоудалённое не выглядит установленным. */
function remove(root) {
  // Страховка: путь берётся из userData/bodycam.json, и испорченный файл
  // («D:\\») превратил бы «Удалить Bodycam» в удаление всего диска. Сам
  // Protocol ставит только в «…\\Bodycam» или «…\\Protocol Bodycam».
  const abs = path.resolve(root);
  if (!/bodycam/i.test(path.basename(abs)) || path.dirname(abs) === abs) {
    throw new Error('папка не похожа на установку Bodycam: ' + abs);
  }
  const freed = dirBytes(root);
  fs.rmSync(path.join(root, MARK), { force: true });
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return freed;
}

module.exports = {
  plan, planFor, lacks, status, install, addModel, removeModel, remove, freeSpace, modelReady, isWhisper,
  dropWhisper, dropWheels, dropLeftover, pythonExe, modelDir, speakerFile, fetchFile, sha256File, MARK, installedDists,
};

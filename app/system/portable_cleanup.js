// Уборка брошенных распаковок portable-версии (07.11.2026).
//
// Protocol.exe — portable-сборка: при каждом запуске он распаковывает себя
// (~330 МБ) во временную папку %TEMP%\<случайное имя> и стирает её при
// нормальном выходе. Упал, закрыт через диспетчер задач, выключили ПК —
// папка остаётся навсегда, и с каждым таким разом их больше.
//
// Здесь при запуске стираются ЧУЖИЕ (не текущего запуска) распаковки, но
// только наши и только незанятые. Удаляем, лишь когда сходится всё:
//   • прямая подпапка %TEMP%, не папка текущего запуска;
//   • в ней Protocol.exe, LICENSES.chromium.html и resources/app.asar;
//   • в app.asar — package.json с именем «protokol» (не чужое приложение
//     на Electron с тем же именем файла);
//   • старше 10 минут (не распаковка, которая идёт прямо сейчас);
//   • переименовывается: у работающей копии файлы заняты, и Windows не даст
//     тронуть папку — значит, она не брошена.
'use strict';
// В Electron — original-fs: обычный fs открывает .asar как архив и ДЕРЖИТ его
// открытым, и папка становится «занятой» — не переименуется и не удалится
// (найдено проверкой на настоящем app.asar, 07.11.2026).
let fs;
try { fs = require('original-fs'); } catch (e) { fs = require('fs'); }
const path = require('path');

const MIN_AGE_MS = 10 * 60 * 1000;
const NAME = 'protokol';

function same(a, b) { return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase(); }

// readPkg(dir) → объект package.json из resources/app.asar (или null).
// Архив читается сам, по формату asar, и сразу закрывается: [8 байт: размер
// заголовка] [заголовок: 4 байта, длина строки, JSON со списком файлов]
// [файлы]; у файла в заголовке — size и offset от конца заголовка.
// Если app.asar — папка (тесты), читаем как обычный файл.
function defaultReadPkg(dir) {
  const asar = path.join(dir, 'resources', 'app.asar');
  try {
    if (fs.statSync(asar).isDirectory()) return JSON.parse(fs.readFileSync(path.join(asar, 'package.json'), 'utf8'));
  } catch (e) { return null; }
  let fd = null;
  try {
    fd = fs.openSync(asar, 'r');
    const head = Buffer.alloc(8);
    fs.readSync(fd, head, 0, 8, 0);
    const headerSize = head.readUInt32LE(4);
    if (!headerSize || headerSize > 64 * 1024 * 1024) return null;
    const hb = Buffer.alloc(headerSize);
    fs.readSync(fd, hb, 0, headerSize, 8);
    const header = JSON.parse(hb.toString('utf8', 8, 8 + hb.readUInt32LE(4)));
    const e = header.files && header.files['package.json'];
    if (!e || !(e.size > 0) || e.size > 1024 * 1024) return null;
    const fb = Buffer.alloc(e.size);
    fs.readSync(fd, fb, 0, e.size, 8 + headerSize + Number(e.offset));
    return JSON.parse(fb.toString('utf8'));
  } catch (e) {
    return null;
  } finally {
    if (fd !== null) try { fs.closeSync(fd); } catch (e) {}
  }
}

function isOurs(dir, readPkg) {
  try {
    for (const f of ['Protocol.exe', 'LICENSES.chromium.html', path.join('resources', 'app.asar')]) {
      if (!fs.existsSync(path.join(dir, f))) return false;
    }
    const pkg = (readPkg || defaultReadPkg)(dir);
    return !!pkg && pkg.name === NAME;
  } catch (e) { return false; }
}

/**
 * opts: { tmp, current, now?, readPkg?, rm? }
 *   tmp     — папка временных файлов (os.tmpdir());
 *   current — папка текущего запуска (path.dirname(process.execPath));
 *   rm      — удаление папки целиком. В Electron — через original-fs:
 *             обычный fs принимает app.asar за папку и лезет внутрь.
 * Возвращает { removed: [имена], kept: [{name, why}] }.
 */
function cleanupStale(opts) {
  const tmp = opts.tmp, current = opts.current, now = opts.now || Date.now();
  const rm = opts.rm || ((p) => fs.rmSync(p, { recursive: true, force: true }));
  const res = { removed: [], kept: [] };
  let names = [];
  try { names = fs.readdirSync(tmp, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (e) { return res; }
  for (const name of names) {
    const dir = path.join(tmp, name);
    if (current && same(dir, current)) continue;
    if (!isOurs(dir, opts.readPkg)) continue;
    let st;
    try { st = fs.statSync(dir); } catch (e) { continue; }
    const born = Math.max(st.mtimeMs, st.birthtimeMs || 0);
    if (now - born < MIN_AGE_MS) { res.kept.push({ name, why: 'свежая' }); continue; }
    // занятая (работающая копия) не переименуется — её не трогаем
    const trash = dir + '.protocol-old';
    try { fs.renameSync(dir, trash); } catch (e) { res.kept.push({ name, why: 'занята' }); continue; }
    try { rm(trash); res.removed.push(name); } catch (e) { res.kept.push({ name, why: 'не удалилась: ' + e.message }); }
  }
  // недоудалённое прошлым запуском (*.protocol-old) — добрать
  for (const name of names) {
    if (!/\.protocol-old$/.test(name) || !isOurs(path.join(tmp, name), opts.readPkg)) continue;
    try { rm(path.join(tmp, name)); res.removed.push(name); } catch (e) {}
  }
  return res;
}

// ── Кэш распаковки (04.12.2026, tools/portable.nsi) ──
// С 5.0.0 обёртка распаковывает приложение один раз на сборку — в
// %TEMP%\Protocol\<версия-отпечаток> — и дальше запускает готовое. Здесь:
//   • узнать, что мы запущены из этого кэша (cacheOf);
//   • убрать другие версии (после обновления старая больше не нужна) и
//     брошенные «.part»-распаковки — cleanupCache;
//   • «Быстрый запуск» выключен или нажато «Очистить» — файл «.drop» в своей
//     папке: обёртка сотрёт её после выхода (сами себя мы стереть не можем).
// Имена папок — только наши: «5.0.0-1a2b3c4d5e» (готовая), «….part123» (распаковка копии с
// номером процесса 123), «….old123» и «….del123» (обёртка переименовала, чтобы стереть: неполную
// и по «.drop»; не дотёрла — добирает уборка), «….protocol-old» (то же, но переименовали мы).
const CACHE_DIR = 'Protocol';
const KEY_RE = /^\d+\.\d+\.\d+[0-9A-Za-z.\-]*-[0-9a-f]{10}$/;
const PART_RE = /^\d+\.\d+\.\d+[0-9A-Za-z.\-]*-[0-9a-f]{10}\.part\d+$/;
const TRASH_RE = /^\d+\.\d+\.\d+[0-9A-Za-z.\-]*-[0-9a-f]{10}(\.(part|old|del)\d+)+$/;

// cacheOf(execDir, tmp) → { root, dir, key, part } или null: запущены не из кэша
// (исходники, старая обёртка electron-builder, распакованная папка).
function cacheOf(execDir, tmp) {
  try {
    // настоящие пути: %TEMP% бывает записан коротким именем 8.3 («C:\Users\IVANOV~1\…»), и
    // путь запуска и путь временной папки Electron могут прийти в разной форме — тогда
    // сравнение не совпало бы, и «Быстрый запуск» с уборкой молча выключились бы
    const real = (p) => { try { return fs.realpathSync.native(p); } catch (e) { return path.resolve(p); } };
    const root = real(path.join(tmp, CACHE_DIR)), dir = real(execDir);
    if (!same(path.dirname(dir), root)) return null;
    const key = path.basename(dir);
    const part = PART_RE.test(key);
    if (!KEY_RE.test(key) && !part) return null;
    if (!fs.existsSync(path.join(dir, '.files'))) return null;
    return { root, dir, key, part };
  } catch (e) { return null; }
}

function dirSize(dir) {
  let n = 0, list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return 0; }
  for (const e of list) {
    const p = path.join(dir, e.name);
    try { n += e.isDirectory() ? dirSize(p) : fs.statSync(p).size; } catch (err) {}
  }
  return n;
}

/**
 * opts: { root, current, now?, rm?, minAge? }
 *   root    — %TEMP%\Protocol;  current — папка этого запуска (её не трогать);
 *   minAge  — моложе не трогать (по умолчанию 10 мин: её, может быть, только что
 *             распаковали и вот-вот запустят; «Очистить» передаёт столько же).
 * Удаляет: готовые распаковки других сборок (наши — по isOurs) и брошенные
 * «.part». Занятую (работает другая копия) — нет: переименование не пройдёт.
 */
function cleanupCache(opts) {
  const root = opts.root, current = opts.current, now = opts.now || Date.now();
  const minAge = opts.minAge == null ? MIN_AGE_MS : opts.minAge;
  const rm = opts.rm || ((p) => fs.rmSync(p, { recursive: true, force: true }));
  const res = { removed: [], kept: [] };
  let names = [];
  try { names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (e) { return res; }
  for (const name of names) {
    const dir = path.join(root, name);
    if (current && same(dir, current)) continue;
    const old = /\.protocol-old$/.test(name);
    const base = old ? name.slice(0, -'.protocol-old'.length) : name;
    const part = TRASH_RE.test(base);
    if (!KEY_RE.test(base) && !part) { res.kept.push({ name, why: 'не наша' }); continue; }
    // готовая распаковка — только если это правда Protocol; «.part» бывает недораспакованной,
    // «.old»/«.del»/«.protocol-old» — недоудалённой (переименовали её обёртка или мы)
    if (!part && !old && !isOurs(dir, opts.readPkg)) { res.kept.push({ name, why: 'не наша' }); continue; }
    if (!old) {
      let born = 0;
      try { const st = fs.statSync(dir); born = Math.max(st.mtimeMs, st.birthtimeMs || 0); } catch (e) { continue; }
      try { born = Math.max(born, fs.statSync(path.join(dir, '.ready')).mtimeMs); } catch (e) {}
      if (now - born < minAge) { res.kept.push({ name, why: 'свежая' }); continue; }
    }
    let target = dir;
    if (!old) {
      target = dir + '.protocol-old';
      try { fs.renameSync(dir, target); } catch (e) { res.kept.push({ name, why: 'занята' }); continue; }
    }
    try { rm(target); res.removed.push(name); } catch (e) { res.kept.push({ name, why: 'не удалилась: ' + e.message }); }
  }
  return res;
}

// «.drop» в папке запуска: есть — обёртка сотрёт папку после выхода.
// В «.part»-папке его поставила сама обёртка (не смогла переименовать) — не снимаем.
function setDrop(cache, on) {
  if (!cache) return false;
  const f = path.join(cache.dir, '.drop');
  try {
    if (on) fs.writeFileSync(f, '');
    else if (!cache.part) { try { fs.unlinkSync(f); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
    return true;
  } catch (e) { return false; }
}
function hasDrop(cache) { try { return !!cache && fs.existsSync(path.join(cache.dir, '.drop')); } catch (e) { return false; } }

module.exports = { cleanupStale, isOurs, cacheOf, cleanupCache, setDrop, hasDrop, dirSize, CACHE_DIR };

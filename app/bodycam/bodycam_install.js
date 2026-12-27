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
 *   wheels.cuda     — ускорение NVIDIA, только для Whisper (~2 ГБ);
 *   wheels.tts      — голос персонажа (torch на процессоре, ~0,8 ГБ на диске) вместе с
 *                     моделью Silero (m.tts, root/models/tts/) — только по кнопке «Голос персонажа».
 *                     Пакет может быть и в whisper, и в tts (filelock…): снимается, только
 *                     когда не нужен ни тому, ни другому.
 *   wheels.live     — «Живой» голос персонажа: с 24.12.2026 — программа qwentts.cpp и модели
 *                     (m.live, root/models/live/, 2,7 ГБ), из пакетов — один soundfile. По кнопке.
 *   liveOld         — что ставил «Живой» до 6.0.0 включительно (PyTorch, ~10 ГБ): имена пакетов с
 *                     версиями. Их torch, huggingface-hub и tokenizers годятся Silero и Whisper (oldOk),
 *                     поэтому обновление Protocol ничего не «недоставляет»; снимаются вместе со старыми
 *                     файлами модели, когда человек ставит новый «Живой» или удаляет прежний.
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
 *   - добавление к рабочей среде её не ломает: отметка остаётся на месте всегда (24.12.2026), чего не
 *     хватает — видно по пакетам; отмена, обрыв сети и закрытый Protocol продолжаются с того же места.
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
const { writeSafe } = require('../system/safe_write');

const MARK = 'installed.json';

const pyDir = (root) => path.join(root, 'python');
const pythonExe = (root) => path.join(pyDir(root), 'python.exe');
const modelDir = (root, id) => path.join(root, 'models', id);
const speakerFile = (root, m) => path.join(root, 'models', 'speaker', m.speaker.file);
const ttsFile = (root, m) => path.join(root, 'models', 'tts', m.tts.file);
const liveDir = (root) => path.join(root, 'models', 'live');
const dlDir = (root) => path.join(root, 'downloads');

// Новый «Живой» (qwentts.cpp) отмечен своим файлом, а в installed.json — live: false. Папка одна на все версии Protocol, а 6.0.0,
// увидев там live: true, считает своим «Живой» на PyTorch и вместе с любой моделью Bodycam молча докачивает его ~8 ГБ
// (24.12.2026: «Скачиваю GigaAM-v3 · 3,6 ГБ из ~0,23 ГБ»). В памяти: live 'gguf' — новый, true — прежний.
const LIVE_MARK = 'live-gguf.json';
const liveMarked = (root) => fs.existsSync(path.join(root, LIVE_MARK));
function readMark(root) {
  let v = null;
  try { v = JSON.parse(fs.readFileSync(path.join(root, MARK), 'utf8')); } catch (e) { return null; }
  return v && liveMarked(root) ? Object.assign(v, { live: 'gguf' }) : v;
}
// Рядом и с переименованием: выключенный посреди записи ПК оставлял бы пустую отметку — и «не установлено» при целых файлах
function writeMark(root, v) {
  const own = v.live === 'gguf';
  if (own) writeSafe(path.join(root, LIVE_MARK), '{}');
  else fs.rmSync(path.join(root, LIVE_MARK), { force: true });
  writeSafe(path.join(root, MARK), JSON.stringify(Object.assign({}, v, { live: own ? false : !!v.live }), null, 1));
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
const ttsWheels = (m) => (m.wheels && m.wheels.tts) || [];
const liveWheels = (m) => (m.wheels && m.wheels.live) || [];
const nameKey = (n) => String(n).toLowerCase().replace(/[-_.]+/g, '_');
// имена — приведённые (pip пишет и «huggingface_hub», и «huggingface-hub»)
const names = (list) => list.map((w) => nameKey(w.name));
// Пакеты прежнего «Живого» (PyTorch), которые ещё стоят в этой установке.
const oldList = (m) => (m && m.liveOld && m.liveOld.wheels) || [];
/** Стоит нужная версия — или версия прежнего «Живого»: с ней Silero и Whisper работают (проверено 22.12.2026). */
function hasWheel(have, m, w) {
  if (have.has(distKey(w.name, w.version))) return true;
  if (!oldList(m).every((x) => have.has(distKey(x.name, x.version)))) return false;   // снят наполовину — его torch уже не запустится
  const o = oldList(m).find((x) => nameKey(x.name) === nameKey(w.name));
  return !!o && have.has(distKey(o.name, o.version));
}
const haveAll = (have, m, list) => list.every((w) => hasWheel(have, m, w));
/** Стоит ли прежний «Живой» — хоть один пакет, который ставил только он (снятие могло прерваться на полпути). */
function hasOld(root, m) {
  if (!oldList(m).length) return false;
  const now = new Set([].concat(m.wheels.base, whisperWheels(m), m.wheels.cuda || [], ttsWheels(m), liveWheels(m)).map((w) => distKey(w.name, w.version)));
  const have = installedDists(root);
  return oldList(m).some((w) => { const k = distKey(w.name, w.version); return !now.has(k) && have.has(k); });
}
/** Файлы в папке «Живого» не из списка — от прежней версии. Недокачанное (.part) и распакованная программа — свои. */
function oldLiveFiles(root, m) {
  if (!m || !m.live) return [];
  const own = new Set(m.live.files.reduce((a, f) => a.concat(f.path, f.path + '.part'), ['engine']));
  try { return fs.readdirSync(liveDir(root)).filter((x) => !own.has(x)); } catch (e) { return []; }
}
/** Стереть файлы прежней модели «Живого» (~8 ГБ). */
function tidyLive(root, m) {
  let freed = 0;
  for (const x of oldLiveFiles(root, m)) {
    const p = path.join(liveDir(root), x);
    try { const s = fs.statSync(p); freed += s.isDirectory() ? dirBytes(p) : s.size; } catch (e) {}
    fs.rmSync(p, { recursive: true, force: true, maxRetries: 3 });
  }
  return freed;
}
/** Какие пакеты прежнего «Живого» снять: всё, кроме того, что в той же версии нужно остальному.
 *  restore — у Silero или Whisper была своя версия: её надо поставить заново. live — ставится новый: его пакеты
 *  (soundfile, typing_extensions — той же версии) не снимать, план их уже не качает. */
function oldToDrop(root, m, live) {
  const mark = readMark(root) || {}, have = installedDists(root);
  const whisperOn = !!mark.cuda || (mark.models || []).some((id) => isWhisper(id) && modelReady(root, m, id));
  const want = new Map();
  for (const w of m.wheels.base.concat(whisperOn ? whisperWheels(m) : [], mark.tts ? ttsWheels(m) : [], mark.cuda ? m.wheels.cuda : [], live ? liveWheels(m) : [])) want.set(nameKey(w.name), w.version);
  const drop = [];
  let restore = false;
  if (hasOld(root, m)) for (const w of oldList(m)) {
    const v = want.get(nameKey(w.name));
    if (v === w.version || !have.has(distKey(w.name, w.version))) continue;
    if (v) restore = true;
    drop.push(w.name);
  }
  return { drop, restore };
}

/**
 * Что скачать с нуля. cuda — библиотеки NVIDIA (они только для Whisper, поэтому тянут и его
 * пакеты); models — какие модели речи. Список файлов и сколько их всего.
 */
function plan(m, opts) {
  const o = opts || {};
  const items = [];
  const seen = new Set();
  const add = (kind, name, f, dest) => {
    const key = dest.join('/');
    if (seen.has(key)) return;               // пакет, общий у Whisper и голоса персонажа, — один раз
    seen.add(key);
    items.push({ kind, name, version: f.version, url: f.url, mirror: f.mirror, size: f.size, sha256: f.sha256, alt: f.alt, dest });
  };
  if (o.live && !m.live) throw new Error('в этом списке установки нет «Живого» голоса');
  const wh = (list, kind) => { for (const w of list) add(kind, w.name, w, ['downloads', w.file]); };
  add('python', 'Python ' + m.python.version, m.python, ['downloads', m.python.file]);
  add('pip', 'pip', m.pip, ['downloads', m.pip.file]);
  wh(m.wheels.base, 'wheel');
  if (o.cuda || o.whisper || (o.models || []).some(isWhisper)) wh(whisperWheels(m), 'wheel');
  if (o.cuda) wh(m.wheels.cuda, 'cuda');
  if (o.tts) {
    if (!m.tts) throw new Error('в этом списке установки нет голоса персонажа');
    wh(ttsWheels(m), 'wheel');
  }
  if (o.live) wh(liveWheels(m), 'wheel');
  add('speaker', 'модель голосов', m.speaker, ['models', 'speaker', m.speaker.file]);
  if (o.tts) add('tts', 'Voice — «Быстрый» голос', m.tts, ['models', 'tts', m.tts.file]);
  if (o.live) for (const f of m.live.files) add('live', 'Voice — «Живой» голос', f, ['models', 'live', ...f.path.split('/')]);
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
  // голос персонажа — как ускорение: стоял — переустановка ради субтитров его не теряет
  const tts = !!m.tts && (o.tts == null ? !!(prev && prev.tts) : !!o.tts);
  // прежний «Живой» (PyTorch) сам не заменяется: ради субтитров молча качались бы 2,7 ГБ — только по кнопке
  const live = !!m.live && (o.live == null ? !!(prev && prev.live) && !hasOld(root, m) : !!o.live);
  const swap = o.live === true && inPlace && hasOld(root, m);
  const p = plan(m, { cuda, tts, live, models: o.models || [], whisper: keep.some(isWhisper) });
  // модель «Живого» — только по его кнопке: ради субтитров или Bodycam недостающее не докачивается, страница Voice предложит сама
  if (o.live !== true) { p.items = p.items.filter((it) => it.kind !== 'live'); p.bytes = p.items.reduce((s, x) => s + x.size, 0); }
  const exists = (it) => { try { const n = fs.statSync(path.join(root, ...it.dest)).size; return variants(it).some((v) => v.size === n); } catch (e) { return false; } };
  if (inPlace) {
    const have = installedDists(root);
    p.items = p.items.filter((it) => it.kind !== 'python' &&
      !((it.kind === 'wheel' || it.kind === 'cuda') && (swap ? have.has(distKey(it.name, it.version)) : hasWheel(have, m, it))));
    if (!p.items.some((it) => it.kind === 'wheel' || it.kind === 'cuda')) p.items = p.items.filter((it) => it.kind !== 'pip');
    p.bytes = p.items.reduce((s, x) => s + x.size, 0);
  }
  // сколько правда придётся скачать: модели, уже лежащие целиком, — нет, у недокачанных — остаток
  const have = (it) => { try { return Math.min(it.size, fs.statSync(path.join(root, ...it.dest) + '.part').size); } catch (e) { return 0; } };
  const dl = p.items.filter((it) => !exists(it)).reduce((s, x) => s + x.size - have(x), 0);
  return { items: p.items, bytes: p.bytes, dl, prev, inPlace, keep, cuda, tts, live, swap };
}

/** Чего не хватает голосу персонажа: 'python' | 'packages' | 'model' | '' (всё на месте). */
function lacksTts(root, m) {
  const mark = readMark(root);
  if (!mark || !fs.existsSync(pythonExe(root))) return 'python';
  if (!m || !m.tts) return 'model';
  const have = installedDists(root);
  if (!haveAll(have, m, m.wheels.base.concat(ttsWheels(m)))) return 'packages';
  try { return fs.statSync(ttsFile(root, m)).size === m.tts.size ? '' : 'model'; } catch (e) { return 'model'; }
}

/** Модель «Живого» скачана целиком: все файлы на месте и нужного размера. */
function liveModelReady(root, m) {
  if (!m || !m.live) return false;
  return m.live.files.every((f) => { try { return fs.statSync(path.join(liveDir(root), ...f.path.split('/'))).size === f.size; } catch (e) { return false; } });
}

/** Осталось ли что-то от прежнего «Живого» (PyTorch): пакеты или файлы модели. */
const liveOldLeft = (root, m) => hasOld(root, m) || oldLiveFiles(root, m).length > 0;

/** Чего не хватает «Живому»: 'python' | 'packages' | 'model' | '' (всё на месте). */
function lacksLive(root, m) {
  const mark = readMark(root);
  if (!mark || !fs.existsSync(pythonExe(root))) return 'python';
  if (!m || !m.live) return 'model';
  if (!haveAll(installedDists(root), m, m.wheels.base.concat(liveWheels(m)))) return 'packages';
  return liveModelReady(root, m) ? '' : 'model';
}

/** Чего среде не хватает для модели id: 'python' | 'packages' | 'model' | '' (всё на месте). */
function lacks(root, m, id) {
  const mark = readMark(root);
  if (!mark || !fs.existsSync(pythonExe(root))) return 'python';
  if (m && m.wheels) {
    const have = installedDists(root);
    if (!haveAll(have, m, m.wheels.base.concat(isWhisper(id) ? whisperWheels(m) : []))) return 'packages';
  }
  return modelReady(root, m, id) ? '' : 'model';
}

/** Стоят ли пакеты Whisper (хоть часть — для «Убрать»). */
function whisperBytes(root, m) {
  // общие с голосом персонажа пакеты (filelock…) Whisper не считаются: иначе «Библиотеки
  // Whisper» показывались бы у того, кто ставил только голос
  // и общие с «Живым» (huggingface-hub, tokenizers, tqdm…)
  return filesBytes(ownFiles(root, whisperOwn(root, m)));
}
function whisperOwn(root, m) {
  const other = new Set(names(ttsWheels(m)).concat(names(liveWheels(m)), hasOld(root, m) ? names(oldList(m)) : []));
  return whisperWheels(m).map((w) => w.name).filter((n) => !other.has(nameKey(n)));
}
// Файлы пакетов с такими именами (по RECORD) и их общий размер.
const ownFiles = (root, own) => [].concat(...distsOf(root, own).map((d) => recordFiles(root, d)));
const filesBytes = (list) => list.reduce((a, f) => { try { return a + fs.statSync(f).size; } catch (e) { return a; } }, 0);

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
  // «~…» — начатое и прерванное удаление (файл держал антивирус, выключили ПК): довести до конца. Файлы, которые с тех
  // пор стали чужими (пакет поставили заново), не трогать
  const old = fs.existsSync(site) ? fs.readdirSync(site).filter((x) => /^~protocol-/.test(x)) : [];
  if (old.length) {
    const taken = new Set([].concat(...fs.readdirSync(site).filter((x) => /^[^~].*\.dist-info$/.test(x)).map((d) => recordFiles(root, d))));
    for (const d of old) {
      for (const f of recordFiles(root, d)) {
        if (taken.has(f)) continue;
        try { freed += fs.statSync(f).size; } catch (e) { continue; }
        fs.rmSync(f, { force: true, maxRetries: 3, retryDelay: 200 });
      }
      fs.rmSync(path.join(site, d), { recursive: true, force: true });
    }
  }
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
  writeMark(root, Object.assign(mark, { cuda: false }));
  // общие с голосом персонажа пакеты остаются, пока он стоит
  // и общие с «Живым» — пока он стоит
  const keepTts = new Set((mark.tts ? names(ttsWheels(m)) : []).concat(mark.live ? names(liveWheels(m)) : [], hasOld(root, m) ? names(oldList(m)) : []));
  return dropWheels(root, m.wheels.cuda.map((w) => w.name)) + dropWheels(root, whisperWheels(m).map((w) => w.name).filter((n) => !keepTts.has(nameKey(n))));
}

/** Убрать голос персонажа: модель и torch. Общее с Whisper остаётся, если Whisper стоит. */
function dropTts(root, m) {
  const mark = readMark(root);
  if (!mark) throw new Error('среда не установлена');
  writeMark(root, Object.assign(mark, { tts: false }));
  let freed = 0;
  const dir = path.join(root, 'models', 'tts');
  freed += dirBytes(dir);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  const whisperOn = whisperBytes(root, m) > 0;
  // torch и прочее, что нужно «Живому», остаётся, пока он стоит
  const keep = new Set(names(m.wheels.base).concat(whisperOn ? names(whisperWheels(m)) : [], mark.live ? names(liveWheels(m)) : []));
  return freed + dropWheels(root, ttsWheels(m).map((w) => w.name).filter((n) => !keep.has(nameKey(n))));
}

/**
 * Убрать «Живой»: программу, модели и его пакеты — и всё, что осталось от прежнего (PyTorch). Пакет, который у Silero или
 * Whisper был своей версии (torch, huggingface-hub, tokenizers), надо поставить заново: restore: true, и main.js сразу
 * зовёт install (без «Живого»).
 */
function dropLive(root, m) {
  const mark = readMark(root);
  if (!mark) throw new Error('среда не установлена');
  writeMark(root, Object.assign(mark, { live: false }));
  let freed = dirBytes(liveDir(root));
  fs.rmSync(liveDir(root), { recursive: true, force: true, maxRetries: 3 });
  const old = oldToDrop(root, m);
  // typing_extensions — общий с «Быстрым» и Whisper: стоят они — остаётся
  const keep = new Set(names(m.wheels.base).concat(mark.tts ? names(ttsWheels(m)) : [], whisperBytes(root, m) > 0 ? names(whisperWheels(m)) : []));
  freed += dropWheels(root, Array.from(new Set(old.drop.concat(liveWheels(m).map((w) => w.name).filter((n) => !keep.has(nameKey(n)))))));
  return { freed, restore: old.restore };
}

/** Сколько занимает «Живой»: папка и его пакеты, вместе с оставшимся от прежнего (PyTorch), кроме общих с Bodycam. */
function liveBytes(root, m) {
  if (!m || !m.live) return 0;
  return dirBytes(liveDir(root)) + filesBytes(ownFiles(root, liveOwn(root, m)));
}
function liveOwn(root, m) {
  const other = new Set(names(m.wheels.base).concat(names(whisperWheels(m))));
  return Array.from(new Set(liveWheels(m).concat(hasOld(root, m) ? oldList(m) : []).map((w) => w.name))).filter((n) => !other.has(nameKey(n)));
}

/** Сколько занимает «Быстрый» (модель и пакеты только его: общие с Whisper и стоящим «Живым» не считаются). */
function ttsBytes(root, m) {
  if (!m || !m.tts) return 0;
  return dirBytes(path.join(root, 'models', 'tts')) + filesBytes(ownFiles(root, ttsOwn(root, m)));
}
function ttsOwn(root, m) {
  const other = new Set(names(whisperWheels(m)).concat(names(liveWheels(m)), hasOld(root, m) ? names(oldList(m)) : []));
  return ttsWheels(m).map((w) => w.name).filter((n) => !other.has(nameKey(n)));
}

/**
 * Размеры (вся папка, Whisper, обе модели Voice, недокачанное) — с памятью. Подсчёт обходит тысячи файлов
 * torch (~0,7 с) и шёл при каждом входе в Voice и в Bodycam прямо в главном процессе: окно замирало
 * (жалоба автора 23.12.2026). Ключ — время изменения корня, отметки установки, папки пакетов, папок моделей
 * и загрузок: установка, «Удалить» и скачивание модели их меняют.
 */
let sizesMemo = null;
function sizesKey(root) {
  const t = (p) => { try { return fs.statSync(p).mtimeMs; } catch (e) { return 0; } };
  return [root, t(root), t(path.join(root, MARK)), t(path.join(pyDir(root), 'Lib', 'site-packages')), t(path.join(root, 'models')),
    t(path.join(root, 'models', 'tts')), t(liveDir(root)), t(dlDir(root))].join('|');
}
const sizesFresh = (root, m) => !!(sizesMemo && sizesMemo.m === m && sizesMemo.key === sizesKey(root));
function sizes(root, m) {
  const key = sizesKey(root);
  if (sizesMemo && sizesMemo.key === key && sizesMemo.m === m) return sizesMemo.v;
  const mark = readMark(root);
  const v = {
    bytes: dirBytes(root),
    whisper: mark && m && m.wheels ? whisperBytes(root, m) : 0,
    tts: mark && m && m.tts ? ttsBytes(root, m) : 0,
    live: mark && m && m.live ? liveBytes(root, m) : 0,
    leftover: leftoverBytes(root),
  };
  sizesMemo = { key, m, v };
  return v;
}
// То же без остановки главного процесса: обход файлов — по очереди через fs.promises, пачками.
async function dirBytesAsync(p) {
  let n = 0, list = [];
  try { list = await fs.promises.readdir(p, { withFileTypes: true }); } catch (e) { return 0; }
  const files = [];
  for (const d of list) {
    const f = path.join(p, d.name);
    if (d.isSymbolicLink()) continue;
    if (d.isDirectory()) n += await dirBytesAsync(f); else files.push(f);
  }
  return n + await filesBytesAsync(files);
}
async function filesBytesAsync(list) {
  let n = 0;
  for (let i = 0; i < list.length; i += 64) {
    const part = await Promise.all(list.slice(i, i + 64).map((f) => fs.promises.stat(f).then((x) => x.size, () => 0)));
    n += part.reduce((a, b) => a + b, 0);
  }
  return n;
}
let sizesJob = null;
/** Посчитать размеры заранее, не останавливая окно; потом sizes() отдаёт их из памяти. */
function warmSizes(root, m) {
  if (sizesFresh(root, m)) return Promise.resolve(sizesMemo.v);
  if (sizesJob && sizesJob.root === root && sizesJob.m === m) return sizesJob.p;
  const key = sizesKey(root);
  const p = (async () => {
    const mark = readMark(root);
    const v = {
      bytes: await dirBytesAsync(root),
      whisper: mark && m && m.wheels ? await filesBytesAsync(ownFiles(root, whisperOwn(root, m))) : 0,
      tts: mark && m && m.tts ? await dirBytesAsync(path.join(root, 'models', 'tts')) + await filesBytesAsync(ownFiles(root, ttsOwn(root, m))) : 0,
      live: mark && m && m.live ? await dirBytesAsync(liveDir(root)) + await filesBytesAsync(ownFiles(root, liveOwn(root, m))) : 0,
      leftover: await dirBytesAsync(dlDir(root)),
    };
    // пока считали, папку поменяли — эти числа не запоминать
    if (sizesKey(root) === key) sizesMemo = { key, m, v };
    return v;
  })().finally(() => { if (sizesJob && sizesJob.p === p) sizesJob = null; });
  sizesJob = { root, m, p };
  return p;
}
/** Размеры моделей Voice для страницы. */
const voiceBytes = (root, m) => { const z = sizes(root, m); return { tts: z.tts, live: z.live }; };

/** Недокачанное прошлых попыток: сколько лежит и убрать. */
const leftoverBytes = (root) => dirBytes(dlDir(root));
function dropLeftover(root) { const n = leftoverBytes(root); fs.rmSync(dlDir(root), { recursive: true, force: true, maxRetries: 3 }); return n; }

/** Что стоит сейчас. */
function status(root, m) {
  const mark = readMark(root);
  const models = mark ? (mark.models || []).filter((id) => modelReady(root, m, id)) : [];
  const need = !mark || !m || !m.wheels ? '' : lacks(root, m, models.find(isWhisper) || 'gigaam-v3');
  const z = sizes(root, m);
  return {
    installed: !!(mark && fs.existsSync(pythonExe(root))),
    version: mark ? mark.version : 0,
    needsUpdate: !!mark && (need === 'packages' || need === 'python'),
    cuda: !!(mark && mark.cuda),
    models,
    bytes: z.bytes,
    whisper: z.whisper,
    tts: !!(mark && m && m.tts && !lacksTts(root, m)),
    ttsBytes: z.tts,
    live: !!(mark && m && m.live && !lacksLive(root, m)),
    liveBytes: z.live,
    liveOld: !!(mark && m && m.live && liveOldLeft(root, m)),
    leftover: z.leftover,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Пауза между попытками, но «Отменить» и закрытие Protocol не ждут её конца
const nap = (ms, signal) => new Promise((r) => {
  if (signal && signal.aborted) return r();
  const fin = () => { clearTimeout(t); if (signal) signal.removeEventListener('abort', fin); r(); };
  const t = setTimeout(fin, ms);
  if (signal) signal.addEventListener('abort', fin);
});

// Сервер замолчал посреди файла (уснувший Wi-Fi, VPN): без своего предела fetch ждёт до пяти минут, и окно стоит на месте.
const IDLE_MS = Number(process.env.PROTOCOL_DL_IDLE) || 45000;

/** Ошибки диска и сети — словами: «ENOSPC: no space left on device, write» человеку не говорит ничего. */
function plain(e) {
  const code = String((e && (e.code || (e.cause && e.cause.code))) || ''), t = String((e && e.message) || e);
  if (code === 'ENOSPC' || /ENOSPC|No space left|Errno 28|not enough space/i.test(t)) return 'на диске не хватило места — освободите его и продолжите, скачанное сохранено';
  if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY' || /EACCES|EPERM|EBUSY|Errno 13|WinError (5|32)\b/.test(t)) return 'Windows не дала записать файл — его держит антивирус или другая программа, либо нет прав на папку';
  if (code === 'ENOENT' && /mkdir/.test(t)) return 'папка недоступна — диск отключён? Выберите другую';
  if (code === 'EROFS') return 'диск защищён от записи';
  if (code === 'IDLE') return 'сервер перестал отвечать';
  if (/^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR\w*)$/.test(code) || /^(fetch failed|terminated)$/.test(t)) return 'нет связи с сервером — проверьте интернет';
  return t;
}
// Повтором не лечится: место само не появится
const fatal = (e) => /^(ENOSPC|EACCES|EPERM|EROFS)$/.test(String((e && e.code) || ''));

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
    if (e.cancelled || !item.mirror || item.mirror === item.url || fatal(e)) throw e;   // нет места — копия не поможет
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
  let tries = 0, again = false;
  for (;;) {
    let have = 0;
    try { have = fs.statSync(part).size; } catch (e) {}
    if (have > maxSize) { fs.rmSync(part, { force: true }); have = 0; }
    const from = have;                 // продолжаем ли чужую (прошлую) попытку
    let told = 0;                      // сколько этот заход прибавил к прогрессу — ровно столько и снимать при повторе
    const add = (n) => { told += n; onBytes(n); };
    if (have) add(have);
    const idle = new AbortController();
    let idleT = null;
    const alive = () => { clearTimeout(idleT); idleT = setTimeout(() => idle.abort(Object.assign(new Error('сервер перестал отвечать'), { code: 'IDLE' })), IDLE_MS); };
    const sig = signal ? AbortSignal.any([signal, idle.signal]) : idle.signal;
    try {
      if (have < maxSize && !(have && await matches(part, item))) {
        alive();
        const r = await fetch(url, {
          headers: Object.assign({ 'User-Agent': 'Protocol-Bodycam' }, have ? { Range: 'bytes=' + have + '-' } : {}),
          signal: sig, redirect: 'follow',
        });
        alive();
        if (have && r.status === 200) {          // сервер не умеет докачку — с начала
          add(-have);
          have = 0;
        } else if (!r.ok && r.status !== 206) {
          throw Object.assign(new Error(item.name + ': сервер ответил ' + r.status), { http: r.status });
        }
        const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
        // счётчик — звеном цепочки: байт засчитан, только когда ушёл в файл
        const count = new Transform({ transform(c, enc, cb) { alive(); add(c.length); cb(null, c); } });
        await pipeline(Readable.fromWeb(r.body), count, out, { signal: sig });
      }
      clearTimeout(idleT);
      if (!(await matches(part, item))) {
        fs.rmSync(part, { force: true });
        throw Object.assign(new Error(item.name + ': файл не совпал с ожидаемым (контрольная сумма) — удалён'), { bad: true });
      }
      fs.renameSync(part, dest);
      return;
    } catch (err) {
      clearTimeout(idleT);
      if (signal && signal.aborted) throw Object.assign(new Error('отменено'), { cancelled: true });
      const e = idle.signal.aborted ? idle.signal.reason : err;
      // засчитанное этим заходом снять до любого выхода: дальше тот же файл берут с копии, и начатое считалось бы дважды
      add(-told);
      // Не совпал файл, начатый в прошлый раз: выключенный ПК оставляет в хвосте нули. Или докачивать нечего (416 —
      // начатое длиннее файла). Это не чужой файл — один раз с начала; раньше человек видел «контрольная сумма» и всё.
      if (from && !again && (e.bad || e.http === 416)) {
        again = true;
        fs.rmSync(part, { force: true });
        continue;
      }
      // Чужой файл и отказ сервера (404, 403) повтором не лечатся. Обрыв
      // сети — лечится: докачиваем с места, с нарастающей паузой.
      // 408 и 429 — «подождите»: тоже повтор.
      if (e.bad || (e.http && e.http < 500 && e.http !== 408 && e.http !== 429)) throw e;
      if (fatal(e) || ++tries > 4) throw Object.assign(new Error(item.name + ': не скачалось — ' + plain(e)), { code: e.code });
      await nap([1000, 3000, 8000, 15000][tries - 1], signal);
    }
  }
}

function run(file, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(file, args, Object.assign({ windowsHide: true, maxBuffer: 32 * 1048576 }, opts), (err, stdout, stderr) => {
      if (err) {
        if (opts && opts.signal && opts.signal.aborted) return reject(Object.assign(new Error('отменено'), { cancelled: true }));
        const text = String(stderr || stdout || err.message).trim(), p = plain(new Error(text));
        return reject(new Error(p !== text ? p : text.split('\n').slice(-3).join(' ').slice(0, 400)));
      }
      resolve(stdout);
    });
  });
}

const gb = (n) => (n / 1073741824).toFixed(1).replace('.', ',') + ' ГБ';

// tar из Windows (bsdtar) распаковывает zip. Именно системный: tar из Git
// for Windows, если он раньше в PATH, zip не понимает.
const TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');

// Прерванная установка (закрыли Protocol, выключили ПК) оставляет пакет без RECORD. pip такой не чинит: ту же версию
// считает поставленной, другую отказывается снять («no RECORD file») — и «Установить» не помогало бы никогда.
function dropBroken(root) {
  const site = path.join(pyDir(root), 'Lib', 'site-packages');
  let list = [];
  try { list = fs.readdirSync(site); } catch (e) { return; }
  for (const d of list) {
    if (/^[^~].*\.dist-info$/.test(d) && !fs.existsSync(path.join(site, d, 'RECORD'))) fs.rmSync(path.join(site, d), { recursive: true, force: true, maxRetries: 3 });
    else if (/^~(?!protocol-)/.test(d)) { try { fs.rmSync(path.join(site, d), { recursive: true, force: true }); } catch (e) {} }   // то, что убирал сам pip
  }
}

// Колёса ставит pip, запущенный из своего колеса, без сети и кэша.
async function pipInstall(root, m, items, signal) {
  const wheels = items.filter((it) => it.kind === 'wheel' || it.kind === 'cuda').map((it) => path.join(root, ...it.dest));
  if (!wheels.length) return;
  dropBroken(root);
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
  try { return await installNow(root, m, opts); } finally { sizesMemo = null; }   // недокачанное растёт внутри папок — ключ размеров этого не видит
}
async function installNow(root, m, opts) {
  const o = opts || {};
  const onProgress = o.onProgress || (() => {});
  const signal = o.signal;
  try { fs.mkdirSync(root, { recursive: true }); } catch (e) { throw new Error(plain(e)); }
  // модель прежнего «Живого» новой программе не годится — её ~8 ГБ освобождаются до скачивания
  if (o.live && m.live) await off('tidyLive', root, m);
  const p = planFor(root, m, o);
  // место — до скачивания, а не после десяти гигабайт
  const free = freeSpace(root);
  if (free != null && free < p.dl + 100 * 1048576) throw new Error('на диске не хватает места: скачать ' + gb(p.dl) + ', свободно ' + gb(free));
  const prev = p.prev, inPlace = p.inPlace;
  // С чистого листа отметки нет до самого конца; стоявшая — остаётся: раньше отменённое добавление
  // ускорения (1,4 ГБ) превращало рабочий Bodycam в «не установлен», и всё ставилось заново.

  let done = 0;
  // окну — на каком шаге: сначала Python и пакеты (pk байт), потом модели
  const isModel = (it) => it.kind === 'tts' || it.kind === 'live' || it.kind === 'model';
  const pk = p.items.reduce((s, it) => s + (isModel(it) ? 0 : it.size), 0);
  for (const it of p.items) {
    if (signal && signal.aborted) throw Object.assign(new Error('отменено'), { cancelled: true });
    await fetchFile(it, path.join(root, ...it.dest), (n) => {
      done += n;
      onProgress({ phase: 'download', name: it.name, part: isModel(it) ? 'model' : 'pk', pk, done, total: p.bytes });
    }, signal, o.onNote || ((t) => console.log('bodycam: ' + t)));
  }

  // Python — с чистого листа: старые пакеты другой версии не должны мешаться
  if (!inPlace) {
    onProgress({ phase: 'unpack', name: 'Python', done, total: p.bytes });
    // прежняя среда разбирается: что в ней было (голоса, модели) — помним, но её Python больше не годится
    if (prev) writeMark(root, Object.assign({}, prev, { python: '' }));
    await off('dropPython', root);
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
  // Пакет меняет версию (torch «Быстрого» ↔ «Живого») — прежний снимаем сами: первым делом у него пропадает dist-info, и
  // прерванная замена честно видна как «не хватает пакетов». Отметку не снимаем: до 24.12.2026 закрытый в эту минуту
  // Protocol показывал «не установлено» и ставил всё заново, забыв об обоих голосах Voice.
  if (inPlace) await off('dropWheels', root, p.items.filter((it) => it.kind === 'wheel' || it.kind === 'cuda').map((it) => it.name).concat(p.swap ? oldToDrop(root, m, true).drop : []));
  await pipInstall(root, m, p.items, signal);
  if (inPlace && prev.cuda && !p.cuda) {
    // ускорение больше не нужно — библиотеки CUDA (~2 ГБ на диске) снимаем
    onProgress({ phase: 'install', name: 'убираю ускорение NVIDIA', done, total: p.bytes });
    await off('dropWheels', root, m.wheels.cuda.map((w) => w.name));
  }

  const models = Array.from(new Set([...(prev && prev.models || []), ...(o.models || [])]))
    .filter((id) => modelReady(root, m, id));
  writeMark(root, { version: m.version, cuda: p.cuda, tts: p.tts, live: p.live && 'gguf', python: m.python.version, models, date: new Date().toISOString() });
  // 6.0.0, запущенная рядом, могла докачивать сюда свой «Живой» — новый стоит, и эти гигабайты ничьи
  if (p.live && !lacksLive(root, m) && oldLiveFiles(root, m).length) { try { await off('tidyLive', root, m); } catch (e) {} }
  // скачанные колёса и архив больше не нужны — это до 1,4 ГБ. Не дали стереть — установке это не мешает
  try { await fs.promises.rm(dlDir(root), { recursive: true, force: true, maxRetries: 3 }); } catch (e) { (o.onNote || (() => {}))('загрузки не стёрлись: ' + (e.code || e.message)); }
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

// Папки в models/, где не распознавание речи: модель голосов и оба голоса Voice. До 24.12.2026 «live» и «tts» стояли в списке
// моделей Bodycam как «не докачана» — корзина рядом (и «Удалить все модели») стёрла бы голоса Voice.
const NOT_SPEECH = ['speaker', 'tts', 'live'];

/** Удалить одну модель речи. */
function removeModel(root, id) {
  if (!/^[\w.-]+$/.test(id) || /^\.+$/.test(id) || NOT_SPEECH.includes(id.toLowerCase())) throw new Error('не модель речи: ' + id);
  fs.rmSync(modelDir(root, id), { recursive: true, force: true, maxRetries: 3 });
  const mark = readMark(root);
  if (mark) {
    mark.models = (mark.models || []).filter((x) => x !== id);
    writeMark(root, mark);
  }
}

/** Удалить Bodycam целиком. Сначала отметку — недоудалённое не выглядит установленным. */
function remove(root) {
  // Страховка: путь берётся из userData/bodycam.json, и испорченный файл
  // («D:\\») превратил бы «Удалить Bodycam» в удаление всего диска. Сам
  // Protocol ставит только в «…\\Voice», «…\\Protocol Voice» и (до 22.12.2026) «…\\Bodycam», «…\\Protocol Bodycam».
  const abs = path.resolve(root);
  const base = path.basename(abs);
  if (!(/bodycam/i.test(base) || /^(protocol )?voice$/i.test(base)) || path.dirname(abs) === abs) {
    throw new Error('папка не похожа на установку Bodycam: ' + abs);
  }
  if (!fs.existsSync(abs)) return 0;
  fs.rmSync(path.join(abs, MARK), { force: true });
  // Сначала — в другое имя: место свободно сразу, а закрыли Protocol посреди удаления — остаток уберёт следующий запуск
  // (removeLeft). Папку держит Проводник или антивирус — стираем на месте.
  let dir = abs + '.removing-' + Date.now().toString(36);
  try { fs.renameSync(abs, dir); } catch (e) { dir = abs; }
  const freed = dirBytes(dir);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return freed;
}
/** Недоудалённое прошлым запуском: только «<папка>.removing-…» рядом с ней. */
function leftRemoving(root) {
  const abs = path.resolve(root), head = path.basename(abs) + '.removing-';
  try {
    return fs.readdirSync(path.dirname(abs)).filter((x) => x.startsWith(head) && /^[a-z0-9]+$/.test(x.slice(head.length))).map((x) => path.join(path.dirname(abs), x));
  } catch (e) { return []; }
}
function removeLeft(root) {
  let n = 0;
  for (const d of leftRemoving(root)) { n += dirBytes(d); fs.rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); }
  return n;
}
/**
 * Перенести установленное на другой диск (24.12.2026, просьба автора: выбор диска для Voice — а среда с Bodycam одна).
 * Абсолютных путей внутри нет. Копия — в «<куда>.moving», каждый файл сверяется по размеру, имя настоящим становится
 * последним; прежнюю папку не трогает — её убирает main.js, когда новая уже выбрана. Прервали — всё осталось как было.
 */
const MOVING = '.moving';
async function moveTo(from, to, opts) {
  const o = opts || {}, onProgress = o.onProgress || (() => {}), signal = o.signal;
  const a = path.resolve(from), b = path.resolve(to), low = (x) => x.toLowerCase();
  if (low(a) === low(b)) throw new Error('Bodycam и Voice уже лежат в этой папке');
  if (low(b).startsWith(low(a) + path.sep)) throw new Error('это внутри самой папки Voice — выберите другую');
  let there = []; try { there = fs.readdirSync(b); } catch (e) {}
  if (there.length) throw new Error('там уже есть папка «' + path.basename(b) + '» — выберите другое место');
  const stop = () => { if (signal && signal.aborted) throw Object.assign(new Error('отменено'), { cancelled: true }); };
  try { fs.mkdirSync(path.dirname(b), { recursive: true }); } catch (e) { throw new Error(plain(e)); }
  try { fs.rmdirSync(b); } catch (e) {}                       // пустая
  if (low(path.parse(a).root) === low(path.parse(b).root)) {  // тот же диск — просто другое имя
    try { fs.renameSync(a, b); onProgress({ phase: 'move', done: 1, total: 1 }); return { renamed: true }; } catch (e) {}
  }
  const part = b + MOVING, files = [], dirs = [];
  await fs.promises.rm(part, { recursive: true, force: true, maxRetries: 3 });
  const walk = async (rel) => {
    stop();
    for (const d of await fs.promises.readdir(path.join(a, rel), { withFileTypes: true })) {
      const r = path.join(rel, d.name);
      if (d.isDirectory()) { dirs.push(r); await walk(r); } else if (d.isFile()) files.push({ r, size: (await fs.promises.stat(path.join(a, r))).size });
    }
  };
  try {
    await walk('');
    const total = files.reduce((s, f) => s + f.size, 0), free = freeSpace(path.dirname(b));
    if (free != null && free < total + 200 * 1048576) throw new Error('на том диске не хватает места: нужно ' + gb(total) + ', свободно ' + gb(free));
    await fs.promises.mkdir(part, { recursive: true });
    for (const d of dirs) await fs.promises.mkdir(path.join(part, d), { recursive: true });
    let done = 0, i = 0;
    const step = (n) => { done += n; onProgress({ phase: 'move', done, total }); };
    const one = async () => {
      while (i < files.length) {
        const f = files[i++], src = path.join(a, f.r), dst = path.join(part, f.r);
        stop();
        if (f.size > 32 * 1048576) {
          // большие — потоком: виден ход, и «Отменить» не ждёт конца файла в 4 ГБ
          const count = new Transform({ transform(c, enc, cb) { step(c.length); cb(null, c); } });
          await pipeline(fs.createReadStream(src, { highWaterMark: 4 * 1048576 }), count, fs.createWriteStream(dst), { signal });
        } else { await fs.promises.copyFile(src, dst); step(f.size); }
        if ((await fs.promises.stat(dst)).size !== f.size) throw new Error('файл скопировался не целиком: ' + f.r);
      }
    };
    const res = await Promise.allSettled(Array.from({ length: 6 }, one).map((p) => p.catch((e) => { i = files.length; throw e; })));
    const bad = res.find((x) => x.status === 'rejected');
    if (bad) throw bad.reason;
    stop();
    for (let n = 0; ; n++) { try { fs.renameSync(part, b); break; } catch (e) { if (n >= 5) throw e; await sleep(400); } }   // папку на миг держит антивирус
    return { bytes: total };
  } catch (e) {
    try { await fs.promises.rm(part, { recursive: true, force: true, maxRetries: 3 }); } catch (e2) {}
    if (signal && signal.aborted) throw Object.assign(new Error('отменено'), { cancelled: true });
    throw new Error(plain(e));
  }
}
/** Недокопированное прерванным переносом: только «….moving». */
function dropMoving(to) { fs.rmSync(path.resolve(to) + MOVING, { recursive: true, force: true, maxRetries: 3 }); }

/** Python среды — перед установкой с чистого листа. */
function dropPython(root) { fs.rmSync(pyDir(root), { recursive: true, force: true }); }

/**
 * Удаление в отдельном потоке: off('remove', root) → то же, что remove(root), но главный процесс не замирает.
 * Поток не поднялся — удаляем здесь: пусть с паузой, но удалится.
 */
const OFF = ['remove', 'removeLeft', 'removeModel', 'dropTts', 'dropLive', 'tidyLive', 'dropWhisper', 'dropLeftover', 'dropWheels', 'dropPython', 'dropMoving'];
function off(name, ...args) {
  if (!OFF.includes(name)) return Promise.reject(new Error('не удаление: ' + name));
  return new Promise((resolve, reject) => {
    let started = false, done = false, w = null;
    const end = (fn, v) => { if (!done) { done = true; fn(v); } };
    const here = () => { try { end(resolve, module.exports[name](...args)); } catch (e) { end(reject, e); } };
    try { w = new (require('worker_threads').Worker)(path.join(__dirname, 'bodycam_rm.js'), { workerData: { name, args } }); }
    catch (e) { return here(); }
    w.on('message', (r) => {
      if (r.started) { started = true; return; }
      if (r.ok) end(resolve, r.value); else end(reject, Object.assign(new Error(r.message), { code: r.code, path: r.path }));
    });
    w.on('error', (e) => { if (started) end(reject, e); else { console.log('bodycam: поток удаления не поднялся (' + e.message + ')'); here(); } });
    w.on('exit', () => { if (started) end(reject, new Error('удаление прервано')); else if (!done) here(); });
  });
}

module.exports = {
  plain, plan, planFor, lacks, lacksTts, dropTts, ttsFile, lacksLive, dropLive, tidyLive, oldToDrop, liveOldLeft, liveDir, liveModelReady, status, install, addModel, removeModel, NOT_SPEECH, remove, removeLeft, leftRemoving, dropPython, off, moveTo, dropMoving, freeSpace, modelReady, isWhisper,
  dropWhisper, dropWheels, dropLeftover, pythonExe, modelDir, speakerFile, fetchFile, sha256File, MARK, installedDists, voiceBytes, warmSizes,
};

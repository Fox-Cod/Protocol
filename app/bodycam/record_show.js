/**
 * «Показать запись» (28.12.2026): видео, которое человек записал сам (NVIDIA, OBS, Xbox — любая программа), с отметками
 * сцены Bodycam. Окно открывают в Discord через демонстрацию экрана — адвокату, прокурору, начальству.
 *
 * - Видео ищется в папке, где человек выбирал его в прошлый раз, и в «Видео» Windows (вглубь на три папки: NVIDIA кладёт
 *   по папке на игру, Xbox — в Captures). Читаются только заголовки файлов, и только изменённых после начала сцены.
 * - Файл никуда не копируется и не отправляется: окно играет его с диска.
 * - Окно видно в записи и демонстрации ВСЕГДА, даже при «Скрывать от записи»: ради этого его и открывают.
 */
'use strict';
const fs = require('fs'), path = require('path');
const { pathToFileURL } = require('url');
const VT = require('./video_time.js');

const EXT = /\.(mp4|mkv|mov|webm|m4v)$/i, DEPTH = 3, MAX_FILES = 6000, MAX_READ = 24;

/** Заголовок файла: имя, длительность, дорожки. Путь окну не отдаётся. */
function info(file) {
  let fd = null;
  try {
    const stat = fs.statSync(file);
    fd = fs.openSync(file, 'r');
    const readAt = (pos, len) => {
      len = Math.max(0, Math.min(len, stat.size - pos));
      const b = Buffer.alloc(len), n = fs.readSync(fd, b, 0, len, pos);
      return b.subarray(0, n);
    };
    const m = VT.mediaInfo(readAt, stat.size);
    return { ok: true, name: path.basename(file), size: stat.size, mtimeMs: stat.mtimeMs, duration: m.duration, audio: m.audio, codec: m.codec };
  } catch (err) {
    return { ok: false, error: 'не удалось прочитать файл: ' + (err.code || err.message) };
  } finally {
    if (fd != null) try { fs.closeSync(fd); } catch (err) {}
  }
}

/** Файлы видео, изменённые после since, — свежие первыми. */
async function recent(roots, since) {
  const out = [], seen = new Set();
  let left = MAX_FILES;
  const walk = async (dir, depth) => {
    const key = path.resolve(dir).toLowerCase();
    if (seen.has(key) || left <= 0) return;
    seen.add(key);
    let list;
    try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (err) { return; }
    for (const d of list) {
      if (left-- <= 0) return;
      const p = path.join(dir, d.name);
      if (d.isDirectory()) { if (depth > 0 && !d.name.startsWith('.')) await walk(p, depth - 1); }
      else if (d.isFile() && EXT.test(d.name)) {
        try { const s = await fs.promises.stat(p); if (s.mtimeMs >= since && s.size > 0) out.push({ file: p, mtimeMs: s.mtimeMs }); } catch (err) {}
      }
    }
  };
  for (const r of roots) if (r) await walk(r, DEPTH);
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, MAX_READ);
}

/** Видео сцены: {found: [{file, info, start, cover}], writing: запись, похоже, ещё идёт}. */
async function find(roots, scene, now) {
  const files = await recent(roots, scene.wall0), infos = [];
  let writing = false;
  for (const f of files) {
    const i = info(f.file);
    if (!i.ok) { writing = writing || now - f.mtimeMs < 15000; continue; }
    if (!(i.duration > 0)) { if (now - i.mtimeMs < 15000) writing = true; continue; }
    infos.push(Object.assign({ file: f.file }, i));
  }
  return { found: VT.matchScene(infos, scene).map((x) => ({ file: x.info.file, info: x.info, start: x.start, cover: x.cover })), writing };
}

function create(opt) {
  const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
  let win = null, cur = null, picked = null, foundAt = null;   // foundAt — что нашлось для сцены: {wall0, found}
  const cfgFile = () => path.join(app.getPath('userData'), 'record.json');
  const lastDir = () => { try { const d = JSON.parse(fs.readFileSync(cfgFile(), 'utf8')).dir; return typeof d === 'string' ? d : ''; } catch (err) { return ''; } };
  const videos = () => { try { return app.getPath('videos'); } catch (err) { return ''; } };

  /** Человек выбрал файл сам: запомнить папку — в следующий раз видео найдётся там. */
  function use(file, i) {
    picked = i && i.ok ? { file, info: i } : null;
    try { fs.writeFileSync(cfgFile(), JSON.stringify({ dir: path.dirname(file) })); } catch (err) {}
  }
  /** OBS сказал, куда пишет: искать видео и там. */
  function folder(dir) { try { if (dir && fs.statSync(dir).isDirectory()) fs.writeFileSync(cfgFile(), JSON.stringify({ dir })); } catch (err) {} }
  async function choose(parent) {
    const r = await dialog.showOpenDialog(parent, { title: 'Видео этой сцены', defaultPath: lastDir() || videos(), properties: ['openFile'],
      filters: [{ name: 'Видео', extensions: ['mp4', 'mkv', 'mov', 'webm', 'm4v'] }, { name: 'Все файлы', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths.length) return { ok: false, cancelled: true };
    const i = info(r.filePaths[0]);
    if (i.ok) use(r.filePaths[0], i);
    return i.ok ? { ok: true, file: r.filePaths[0], info: i } : i;
  }
  const pub = (i) => ({ name: i.name, duration: i.duration, mtimeMs: i.mtimeMs, audio: i.audio, codec: i.codec });

  function setVideo(file, i, shift) {
    const st = VT.videoStart(i, cur.scene);
    // начало видео не той сцены не берём: отметки ставит человек, одной кнопкой
    cur.file = file; cur.info = i;
    cur.shift = typeof shift === 'number' ? shift : st && st.overlap !== false ? (cur.scene.wall0 - st.start) / 1000 : null;
  }
  const data = () => cur && { url: pathToFileURL(cur.file).href, video: pub(cur.info), shift: cur.shift, marks: cur.marks, wall0: cur.scene.wall0, server: cur.server,
    others: (cur.others || []).filter((x) => x.file !== cur.file).map((x, k) => ({ k, name: x.info.name })) };

  function open() {
    if (win && !win.isDestroyed()) { win.webContents.send('record-data', data()); if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
    const w = win = new BrowserWindow({
      width: 1180, height: 720, minWidth: 720, minHeight: 440, show: false, title: 'Запись задержания', backgroundColor: '#0c0c12', autoHideMenuBar: true,
      icon: path.join(opt.dir, 'icon.ico'), titleBarStyle: 'hidden', titleBarOverlay: { color: '#12121a', symbolColor: '#c9c7d8', height: 39 },
      webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(opt.dir, 'windows', 'record_preload.js'),
        // несколько звуковых дорожек (микрофон отдельно) видны странице только с этим
        enableBlinkFeatures: 'AudioVideoTracks' }
    });
    w._share = true;
    try { w.setContentProtection(false); } catch (err) {}
    w.once('ready-to-show', () => { if (!w.isDestroyed()) { w.show(); w.focus(); } });
    w.on('closed', () => { if (win === w) { win = null; cur = null; } });
    w.loadFile(path.join(opt.dir, 'windows', 'record.html'));
  }

  const num = (v) => typeof v === 'number' && isFinite(v), str = (v, n) => String(v == null ? '' : v).slice(0, n);
  function clean(o) {
    if (!o || !num(o.wall0) || !num(o.end) || !Array.isArray(o.marks)) return null;
    return { scene: { wall0: o.wall0, end: Math.max(o.end, o.wall0 + 1000) }, server: str(o.server, 60),
      marks: o.marks.slice(0, 300).filter((m) => m && num(m.t)).map((m) => ({ id: str(m.id, 80), t: m.t, end: num(m.end) ? m.end : null, label: str(m.label, 200), kind: str(m.kind, 20), on: !!m.on, ref: str(m.ref, 60), law: str(m.law, 1200) })) };
  }

  // Сразу после «Стоп» (28.12.2026): есть ли видео этой сцены — чтобы вкладка показала его сама. Окно не открывает.
  ipcMain.handle('record-find', async (e, o) => {
    const main = opt.main();
    if (!main || main.isDestroyed() || e.sender !== main.webContents) return { ok: false };
    const c = clean(Object.assign({ marks: [] }, o));
    if (!c) return { ok: false };
    const f = await find([lastDir(), videos()], c.scene, Date.now());
    if (!f.found.length) return { ok: false, writing: f.writing };
    foundAt = { wall0: c.scene.wall0, found: f.found };
    picked = { file: f.found[0].file, info: f.found[0].info };
    return { ok: true, video: pub(picked.info), more: f.found.length - 1 };
  });

  // o.pick — выбрать файл самому; o.shift — поправка, сделанная в «Тайм-кодах»; o.same — видео, уже выбранное там
  ipcMain.handle('record-show', async (e, o) => {
    const main = opt.main();
    if (!main || main.isDestroyed() || e.sender !== main.webContents) return { ok: false };
    const c = clean(o);
    if (!c) return { ok: false, error: 'в сцене нет времени' };
    let file = null, i = null, others = [];
    if (o.pick) {
      const p = await choose(main);
      if (!p.ok) return p;
      file = p.file; i = p.info;
    } else if (o.same && picked && picked.info.name === o.same && fs.existsSync(picked.file)) {
      file = picked.file; i = picked.info;
      if (foundAt && foundAt.wall0 === c.scene.wall0) others = foundAt.found;
    }
    else {
      const f = await find([lastDir(), videos()], c.scene, Date.now());
      if (!f.found.length) return { ok: false, none: true, writing: f.writing };
      file = f.found[0].file; i = f.found[0].info; others = f.found;
      picked = { file, info: i };
    }
    cur = Object.assign(c, { others });
    setVideo(file, i, num(o.shift) ? o.shift : undefined);
    open();
    return { ok: true, video: pub(i) };
  });

  const own = (e) => win && !win.isDestroyed() && e.sender === win.webContents && cur;
  ipcMain.handle('record-data', (e) => own(e) ? data() : null);
  ipcMain.handle('record-other', async (e, k) => {
    if (!own(e)) return null;
    if (num(k)) { const x = cur.others.filter((y) => y.file !== cur.file)[k]; if (!x) return null; setVideo(x.file, x.info); picked = { file: x.file, info: x.info }; }
    else { const p = await choose(win); if (!p.ok) return p.cancelled ? null : { error: p.error }; if (!cur) return null; setVideo(p.file, p.info); }
    tell({ video: pub(cur.info), shift: null });
    return data();
  });
  ipcMain.on('record-edit', (e, p) => {
    if (!own(e) || !p) return;
    if (num(p.shift)) cur.shift = p.shift;
    const pick = {};
    if (p.pick && typeof p.pick === 'object') cur.marks.forEach((m) => { if (typeof p.pick[m.id] === 'boolean') { m.on = p.pick[m.id]; pick[m.id] = m.on; } });
    tell({ shift: num(p.shift) ? p.shift : undefined, pick });
  });
  // формат, который Protocol не играет, — в плеере человека
  ipcMain.on('record-player', (e) => { if (own(e)) shell.openPath(cur.file).catch(() => {}); });
  function tell(p) { const m = opt.main(); if (m && !m.isDestroyed()) m.webContents.send('record-edited', Object.assign({ wall0: cur.scene.wall0 }, p)); }

  return { info, use, folder, dir: () => lastDir() || videos(), file: () => picked && fs.existsSync(picked.file) ? picked.file : null, recent: (since) => recent([lastDir(), videos()], since),
    win: () => win, close: () => { if (win && !win.isDestroyed()) win.close(); } };
}

module.exports = { create, info, find, recent };

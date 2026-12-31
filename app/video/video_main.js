/**
 * Раздел «Видео» (28.12.2026, просьба автора): вырезать лишнее, соединить куски и сохранить новым файлом — для форума или жалобы.
 * Без входа, подписки и сторонних сайтов; ничего никуда не отправляется. Исходный файл только читается.
 *
 * - Обычное сохранение — копирование кадров как есть (mp4.js): секунды, качество то же, начало куска — с ключевого кадра.
 * - «Сжать» и сведение двух звуковых дорожек — в скрытом окне (worker.html): там есть кодеки Chromium.
 * - Новый файл пишется рядом как «….protocol-part» и получает своё имя, только когда готов. Отмена и ошибка его убирают.
 */
'use strict';
const fs = require('fs'), path = require('path');
const { pathToFileURL } = require('url');
const MP4 = require('./mp4.js');
const FIT = require('./fit.js');           // «Уместить в … МБ»: размер картинки, кадры, битрейт
const MOMENTS = require('./moments_main.js');   // «Найти моменты»: прочитать ролик, как Bodycam слушает и смотрит задержание

const BUF = 8 << 20, GB = 1024 ** 3;
const human = (t) => { const e = new Error(t); e.human = true; return e; };
const ERR = { ENOSPC: 'на диске не хватило места', EACCES: 'Windows не пускает в эту папку', EPERM: 'Windows не пускает в эту папку', EBUSY: 'файл занят другой программой', ENOENT: 'файла больше нет на месте' };
const say = (e) => e && e.human ? e.message : ERR[e && e.code] || 'не получилось: ' + (e && (e.code || e.message) || e);

/** Прочитать оглавление файла. */
function read(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const st = fs.fstatSync(fd);
    const src = MP4.open((pos, len) => { len = Math.max(0, Math.min(len, st.size - pos)); const b = Buffer.alloc(len); return b.subarray(0, fs.readSync(fd, b, 0, len, pos)); }, st.size);
    src.mtimeMs = st.mtimeMs;
    return src;
  } finally { fs.closeSync(fd); }
}

/** Записать план в файл. h — открытые исходники: Map src → FileHandle. */
async function write(p, out, h, job, tick) {
  const f = await fs.promises.open(out, 'w');
  try {
    const buf = Buffer.allocUnsafe(BUF);
    let n = 0, done = 0;
    const flush = async () => { let o = 0; while (o < n) o += (await f.write(buf, o, n - o)).bytesWritten; done += n; n = 0; tick(done / p.size); };
    const put = async (b) => { for (let o = 0; o < b.length;) { const k = Math.min(b.length - o, BUF - n); b.copy(buf, n, o, o + k); n += k; o += k; if (n === BUF) await flush(); } };
    await put(p.head);
    for (const r of p.runs) {
      if (job.stop) throw human('отменено');
      if (r.buf) { await put(r.buf); continue; }
      for (let pos = r.pos, left = r.len; left > 0;) {
        const k = Math.min(left, BUF - n), x = await h.get(r.src).read(buf, n, k, pos);
        if (!x.bytesRead) throw human('исходный файл обрывается');
        n += x.bytesRead; pos += x.bytesRead; left -= x.bytesRead;
        if (n === BUF) { await flush(); if (job.stop) throw human('отменено'); }
      }
    }
    await flush();
    await f.sync();
  } finally { await f.close(); }
}

/** Название человека — годным для Windows именем файла. */
function cleanName(t) {
  t = String(t || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).replace(/[. ]+$/, '');
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(t) ? t + ' видео' : t;
}
/** Имя рядом с исходником: своё название, а без него — «… — обрезка.mp4». Занято — «… 2.mp4». */
function freeName(file, title, ext) {
  const d = path.dirname(file), own = path.basename(file, path.extname(file)), t = cleanName(title);
  const b = t && t !== own ? t : own.replace(/ — обрезка( \d+)?$/, '') + ' — обрезка';
  for (let i = 1; i < 500; i++) { const f = path.join(d, b + (i > 1 ? ' ' + i : '') + (ext || '.mp4')); if (!fs.existsSync(f)) return f; }
  return path.join(d, b + ' ' + Date.now() + (ext || '.mp4'));
}
/** Кадры дорожки i…to одним куском памяти; соседние — одним чтением. */
async function grab(f, t, i, to) {
  let n = 0; for (let x = i; x < to; x++) n += t.size[x];
  const data = Buffer.allocUnsafe(n), size = [], pts = [];
  for (let x = i, q = 0; x < to;) {
    let y = x, m = 0; while (y < to && t.pos[y] === t.pos[x] + m) m += t.size[y++];
    let got = 0; while (got < m) { const r = await f.read(data, q + got, m - got, t.pos[x] + got); if (!r.bytesRead) throw human('исходный файл обрывается'); got += r.bytesRead; }
    q += m; x = y;
  }
  for (let x = i; x < to; x++) { size.push(t.size[x]); pts.push(t.pts[x]); }
  return { data, size, pts };
}
const conf = (t) => ({ codec: MP4.codecOf(t), conf: t.conf && (t.conf.t === 'esds' ? MP4.asc(t.conf.data) : t.conf.t === 'dOps' ? null : t.conf.data), rate: t.rate, channels: t.channels });
const samePath = (a, b) => { const r = (f) => { try { return fs.realpathSync.native(f).toLowerCase(); } catch (e) { return path.resolve(f).toLowerCase(); } }; return r(a) === r(b); };

function create(opt) {
  const { BrowserWindow, ipcMain, dialog, shell } = require('electron');
  const clips = new Map();
  MOMENTS.sweep();
  let seq = 0, job = null, last = '', shown = [];
  const mine = (e) => { const m = opt.main(); return m && !m.isDestroyed() && e.sender === m.webContents; };
  const tell = (o) => { const m = opt.main(); if (m && !m.isDestroyed()) m.webContents.send('video-progress', o); };

  /** size — каким файл был, когда его резали («Продолжить монтаж»). */
  function open(file, size) {
    try {
      if (/\.(mkv|webm|avi|flv|ts)$/i.test(file)) throw human('Protocol режет только MP4, а это ' + path.extname(file).slice(1).toUpperCase() + '. В OBS: «Файл → Ремультиплексировать записи» — получится такой же файл в MP4, без потери качества.');
      const src = read(file), v = src.video, id = ++seq;
      if (size && size !== src.size) throw human('файл «' + path.basename(file) + '» изменился — прежние разрезы к нему не подойдут');
      clips.set(id, { file, src });
      return { ok: true, id, name: path.basename(file), path: file, url: pathToFileURL(file).href, duration: src.duration, w: v.w, h: v.h, fps: v.n / Math.max(0.001, v.end - v.first), size: src.size,
        audio: src.audio.length, tracks: src.audio.map(conf), gap: MP4.keyGap(v), pts: Float64Array.from(v.pts).sort(), exact: v.codec === 'avc1' && v.entries === 1 && !!v.conf && !!MP4.paramSets(v.conf.data), keys: v.key.map((i) => Math.round(v.pts[i] * 1e6) / 1e6),
        sig: v.stsd.toString('base64') + v.tk.toString('base64') + v.entries };
    } catch (e) { return { ok: false, error: say(e) }; }
  }

  async function choose() {
    const r = await dialog.showOpenDialog(opt.main(), { title: 'Видео', defaultPath: opt.record.dir(), properties: ['openFile'],
      filters: [{ name: 'Видео', extensions: ['mp4', 'm4v', 'mov', 'mkv'] }, { name: 'Все файлы', extensions: ['*'] }] });
    return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
  }

  // o: {pick} — выбрать самому, {k} — из «Последних», {scene} — видео, найденное для сцены Bodycam, {path} — файл, который перетащили
  ipcMain.handle('video-open', async (e, o) => {
    if (!mine(e) || !o) return { ok: false };
    const f = o.scene ? opt.record.file() : typeof o.k === 'number' ? shown[o.k] : typeof o.path === 'string' ? (path.isAbsolute(o.path) ? o.path : null) : await choose();
    if (!f && typeof o.path === 'string') return { ok: false, error: 'это не файл с диска — сохраните видео на ПК и откройте его' };
    if (!f) return { ok: false, cancelled: !o.scene, error: o.scene ? 'видео этой сцены уже не найти — откройте файл сами' : '' };
    return open(f, +o.size || 0);
  });
  // сначала — первые несколько (o.n), остальные — по кнопке: заголовок читается у каждого файла
  ipcMain.handle('video-recent', async (e, o) => {
    if (!mine(e)) return { list: [], more: false };
    const list = [], n = Math.min(200, o && +o.n || 200);
    for (const x of await opt.record.recent(Date.now() - 30 * 86400000)) { const i = opt.record.info(x.file); if (i.ok && i.duration > 0) list.push({ file: x.file, name: i.name, duration: i.duration, size: i.size, mtimeMs: i.mtimeMs }); if (list.length > n) break; await new Promise(setImmediate); }
    // номер у файла один и тот же, сколько бы раз список ни спросили
    const num = (f) => { const k = shown.indexOf(f); return k < 0 ? shown.push(f) - 1 : k; };
    return { list: list.slice(0, n).map((x) => ({ k: num(x.file), name: x.name, duration: x.duration, size: x.size, mtimeMs: x.mtimeMs })), more: list.length > n };
  });
  // звук ролика — странице, чтобы нарисовать волну: по ~20 секунд за раз
  ipcMain.handle('video-audio', async (e, o) => {
    const c = mine(e) && o && clips.get(o.id), t = c && c.src.audio[o.n];
    if (!t || !(o.from >= 0) || o.from >= t.n) return null;
    const f = await fs.promises.open(c.file, 'r');
    try { const to = Math.min(t.n, o.from + 1000), r = await grab(f, t, Math.floor(o.from), to); r.next = to < t.n ? to : null; return r; } catch (err) { return null; } finally { await f.close(); }
  });
  // один кадр картинкой PNG — как в ролике, в полном размере
  ipcMain.handle('video-frame', async (e, o) => {
    const c = mine(e) && o && clips.get(o.id);
    if (!c || !isFinite(o.t)) return { ok: false };
    if (job) return { ok: false, error: job.moments ? 'сначала закончится поиск моментов' : 'прошлое видео ещё сохраняется' };
    const j = job = { stop: false, tmp: [], win: null };
    let f = null;
    try {
      const cov = coversOf([Object.assign({}, c, { id: o.id })], o.covers), crop = cropOf(o.crop), v = c.src.video, half = 0.4 * (v.end - v.first) / v.n, t = Math.max(0, Math.min(+o.t, v.end - half * 2));
      const r = await dialog.showSaveDialog(opt.main(), { title: 'Сохранить кадр', defaultPath: freeName(c.file, (cleanName(o.name) || path.basename(c.file, path.extname(c.file))) + ' — кадр', '.png'), filters: [{ name: 'Картинка PNG', extensions: ['png'] }] });
      if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
      f = await fs.promises.open(c.file, 'r');
      const w = await work(j, { P: [{ src: c.src, a: t, b: t + half, covers: cov, crop }], h: new Map([[c.src, f]]), frame: true, tick: () => {} });
      const out = /\.png$/i.test(r.filePath) ? r.filePath : r.filePath + '.png';
      await fs.promises.writeFile(out, w.png);
      last = out;
      return { ok: true, name: path.basename(out) };
    } catch (err) { return { ok: false, error: say(err) }; } finally { if (f) try { await f.close(); } catch (x) {} if (job === j) job = null; }
  });
  ipcMain.on('video-close', (e, id) => { if (mine(e) && (!job || job.moments)) clips.delete(id); });
  ipcMain.on('video-cancel', (e) => { if (mine(e)) stop(); });
  ipcMain.on('video-reveal', (e) => { if (mine(e) && last) shell.showItemInFolder(last); });

  // o: {parts: [{id, a, b}], small, mute, exact, name, covers, top, fit} — covers: что замазать, подписать, приблизить (paint.js), gain: громкость дорожек, crops: рамка формата у каждого ролика [{id, x, y, w, h}] (нет — вся картинка), top: качество (1080, 720, 480), fit: не больше скольких байт
  ipcMain.handle('video-save', async (e, o) => {
    if (!mine(e) || !o || !Array.isArray(o.parts)) return { ok: false };
    if (job) return { ok: false, error: job.moments ? 'сначала закончится поиск моментов' : 'прошлое видео ещё сохраняется' };
    const j = job = { stop: false, tmp: [], win: null }, h = new Map();
    try {
      const parts = o.parts.slice(0, 500).filter((p) => p && clips.has(p.id) && isFinite(p.a) && isFinite(p.b)).map((p) => ({ c: clips.get(p.id), a: Math.max(0, +p.a), b: +p.b }));
      if (!parts.length) throw human('нечего сохранять: все куски убраны');
      const r = await dialog.showSaveDialog(opt.main(), { title: 'Сохранить видео', defaultPath: freeName(parts[0].c.file, o.name), filters: [{ name: 'Видео MP4', extensions: ['mp4'] }] });
      if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
      const out = /\.mp4$/i.test(r.filePath) ? r.filePath : r.filePath + '.mp4';
      for (const c of clips.values()) if (samePath(c.file, out)) throw human('это исходное видео — Protocol его не перезаписывает. Выберите другое имя.');
      for (const { c } of parts) {
        if (h.has(c.src)) continue;
        const f = await fs.promises.open(c.file, 'r'); h.set(c.src, f);
        const st = await f.stat();
        if (st.size !== c.src.size) throw human('файл изменился с тех пор, как вы его открыли, — откройте его заново');
      }
      const gain = !o.mute && Array.isArray(o.gain) && o.gain.some((g) => g !== 1) ? [0, 1, 2, 3, 4, 5, 6, 7].map((k) => typeof o.gain[k] === 'number' && o.gain[k] >= 0 ? Math.min(2, o.gain[k]) : 1) : null;
      const covers = coversOf([...clips].map(([id, c]) => Object.assign({ id }, c)), o.covers);
      const crops = new Map((Array.isArray(o.crops) ? o.crops : []).map((x) => [x && clips.get(x.id) && clips.get(x.id).src, cropOf(x)]).filter((x) => x[0] && x[1]));
      const fit = o.fit >= 1e6 ? +o.fit : 0, top = [720, 480].includes(o.top) ? o.top : 1080, part = out + '.protocol-part', tmp = out + '.protocol-video';
      /** Собрать ролик: сжать, что нужно, и разложить по местам. again — которая попытка уместить, cut — насколько сжать сильнее. */
      const make = async (small, again, cut) => {
      if (crops.size) small = true;   // другая форма кадра — только заново
      // точно, но без пережатия всего: заново сжимаются только доли секунды у разрезов (o.exact решает страница — есть ли кодек)
      const exact = !small && !!o.exact && parts.every((p) => p.c.src.video.codec === 'avc1' && p.c.src.video.entries === 1 && p.c.src.video.conf && MP4.paramSets(p.c.src.video.conf.data));
      const over = (p) => covers.filter((c) => c.src === p.c.src && c.a < p.b && c.b > p.a), cov = parts.some((p) => over(p).length);
      if (cov && !exact) small = true;   // замазанное без сжатия не запишешь — а записать незамазанным нельзя
      // иначе без сжатия кусок начинается с ключевого кадра — и звук к нему режется там же
      const P = parts.map((p) => { const c = small || exact ? null : MP4.cut(p.c.src.video, p.a, p.b); return { src: p.c.src, a: c ? c.t0 : p.a, b: c ? c.t0 + c.len : Math.min(p.b, p.c.src.duration), covers: over(p), crop: crops.get(p.c.src) || null }; }).filter((p) => p.b - p.a > 0.02);
      const A = P.map((p) => p.src.audio);
      // звук копируется, когда дорожка одна и у всех роликов одинаковая; иначе — сводится в одну: сайты и плееры играют только первую
      const same = A.every((x) => x.length === A[0].length && x.every((t, i) => MP4.sameAudio(t, A[0][i])));
      const mix = !o.mute && A.some((x) => x.length) && ((small && fit) || !!gain || !(same && A[0].length === 1));
      const len = P.reduce((s, p) => s + Math.max(0, p.b - p.a), 0);
      const pieces = exact ? P.map((p) => MP4.pieces(p.src.video, p.a, p.b, p.covers)) : null;
      const enc = exact ? [].concat(...pieces.map((l, q) => l.filter((x) => x.enc).map((x) => ({ x, src: P[q].src, a: x.a, b: x.b, covers: P[q].covers })))) : [];
      const need = small ? len * 1.6e6 : P.reduce((s, p) => s + p.src.size * Math.max(0, p.b - p.a) / p.src.duration, 0) + (cov ? enc.reduce((s, e) => s + e.src.size * 1.5 * (e.b - e.a) / e.src.duration, 0) : 0);
      try { const d = await fs.promises.statfs(path.dirname(out)); if (d.bavail * d.bsize < need * 1.05) throw human('на диске не хватит места: нужно около ' + (need / GB).toFixed(1).replace('.', ',') + ' ГБ'); } catch (x) { if (x.human) throw x; }
      const V = small ? FIT.plan(Object.assign(most(P), { len, top, fit, sound: mix, up: crops.size > 0 })) : null;
      if (V) V.bitrate = Math.round(V.bitrate * cut);
      const share = small ? 0.96 : cov ? 0.92 : enc.length || mix ? 0.6 : 0;   // какая доля полосы — у скрытого окна
      let t = 0;
      const tick = (p) => { if (Date.now() - t > 120) { t = Date.now(); tell({ p: Math.min(1, p), again }); } };
      tell({ p: 0, again });
      const po = { audio: o.mute ? 'none' : 'all' };
      if (pieces) po.pieces = pieces;
      let encSrc = null;
      if (enc.length) {
        // замазано надолго — сжатого много: не в память, а во временный файл
        if (cov && !j.tmp.includes(tmp)) j.tmp.push(tmp);
        const w = await work(j, { P: enc, h, enc: true, tmp: cov ? tmp : null, tick: (p) => tick(p * share * (mix ? 0.5 : 1)) });
        enc.forEach((e, i) => { e.x.frames = w.pieces[i]; e.x.sets = w.sets; });
        if (w.src) { encSrc = w.src; const f = await fs.promises.open(tmp, 'r'); h.set(encSrc, f); }
      }
      if (small || mix) {
        if (!j.tmp.includes(tmp)) j.tmp.push(tmp);
        const w = await work(j, { P, h, small, V, strict: !!fit, mix, gain, tmp: small ? tmp : null, tick: (p) => tick(enc.length ? share * (0.5 + p / 2) : p * share) });
        if (w.video) { po.video = w.video; const f = await fs.promises.open(tmp, 'r'); h.set(w.video.src, f); }
        if (w.audio) po.audio = [w.audio];
      }
      return { p: MP4.plan(P, po), tick, share, tmpSrc: po.video ? po.video.src : encSrc };
      };
      let m = await make(!!o.small, 0, 1);
      // кодек держит битрейт не ровно: больше обещанного — ещё раз, сильнее. Не сжималось вовсе — сжать
      for (let n = 1, k = 1, sm = !!o.small; fit && m.p.size > fit; n++) {
        if (n > 4) throw human('не вышло уместить в ' + Math.round(fit / 1e6) + ' МБ — выберите размер побольше или уберите ещё кусок');
        if (m.tmpSrc) { const f = h.get(m.tmpSrc); h.delete(m.tmpSrc); if (f) await f.close(); }
        if (sm) k *= fit / m.p.size * 0.95; sm = true;
        m = await make(true, n, k);
      }
      const { p, tick, share } = m;
      j.tmp.push(part);
      await write(p, part, h, j, (x) => tick(share + x * (1 - share)));
      if (j.stop) throw human('отменено');
      await fs.promises.rename(part, out);
      last = out;
      return { ok: true, name: path.basename(out), size: p.size, duration: p.duration };
    } catch (err) {
      if (j.stop) return { ok: false, cancelled: true };
      return { ok: false, error: say(err) };
    } finally {
      for (const f of h.values()) try { await f.close(); } catch (x) {}
      if (j.win && !j.win.isDestroyed()) j.win.destroy();
      for (const f of j.tmp) try { await fs.promises.unlink(f); } catch (x) {}
      if (job === j) job = null;
    }
  });

  /** Скрытое окно с кодеками Chromium: set вешает ответы на его запросы, bye — убрать за собой. */
  function hidden(j, bye, set) {
    return new Promise((done, fail) => {
      const w = j.win = new BrowserWindow({ show: false, width: 200, height: 100, skipTaskbar: true, focusable: false, title: 'Protocol',
        webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, preload: path.join(__dirname, 'worker_preload.js') } });
      const wc = w.webContents, chans = [];
      let end = false, beat = Date.now();
      const finish = (err, v) => {
        if (end) return;
        end = true; clearInterval(guard);
        chans.forEach((c) => ipcMain.removeHandler(c));
        if (bye) try { bye(); } catch (e) {}
        if (!w.isDestroyed()) w.destroy();
        err ? fail(err) : done(v);
      };
      j.abort = () => finish(human('отменено'));
      const guard = setInterval(() => { if (Date.now() - beat > 60000) finish(human('видеокодек не отвечает — попробуйте ещё раз, закрыв лишние программы')); }, 3000);
      set((c, f) => { chans.push(c); ipcMain.removeHandler(c); ipcMain.handle(c, async (e, a) => { if (end || e.sender !== wc) throw new Error('нет задания'); beat = Date.now(); try { return await f(a || {}); } catch (err) { if (end) return null; finish(err); throw err; } }); }, finish);
      wc.on('render-process-gone', () => finish(human('видеокодек остановился — попробуйте ещё раз')));
      w.loadFile(path.join(__dirname, 'worker.html')).catch((e) => finish(e));
    });
  }

  // «Найти моменты»: реплики и строки чата ролика — странице, а что они значат, решает она (moments.js)
  ipcMain.handle('video-moments', async (e, o) => {
    const c = mine(e) && o && clips.get(o.id);
    if (!c) return { ok: false };
    if (job) return { ok: false, error: 'прошлое видео ещё сохраняется' };
    const no = opt.moments.busy();
    if (no) return { ok: false, error: no };
    const j = job = { stop: false, tmp: [], win: null, moments: true };
    let f = null;
    try {
      f = await fs.promises.open(c.file, 'r');
      if ((await f.stat()).size !== c.src.size) throw human('файл изменился с тех пор, как вы его открыли, — откройте его заново');
      return Object.assign({ ok: true }, await MOMENTS.run(j, { src: c.src, human, tell, eyes: opt.moments.eyes, voice: opt.moments.voice, work: (m) => look(j, c.src, f, m) }));
    } catch (err) {
      if (j.stop) return { ok: false, cancelled: true, error: typeof j.stop === 'string' ? j.stop : '' };
      return { ok: false, error: say(err) };
    } finally {
      if (f) try { await f.close(); } catch (x) {}
      if (j.win && !j.win.isDestroyed()) j.win.destroy();
      if (job === j) job = null;
    }
  });

  /** Скрытое окно для «Найти моменты»: кадры картинками и весь звук одной дорожкой 16 кГц. Звук и картинка — порознь: сломалось одно, другое доходит. */
  function look(j, src, f, m) {
    const v = src.video, plan = m.plan;
    let run = 0, at = plan && plan.runs.length ? plan.runs[0][0] : 0;
    return hidden(j, null, (on, finish) => {
      on('vw-job', () => ({ moments: { picture: !!plan, audio: m.audio }, total: m.dur, parts: [{ a: 0, b: m.dur, video: { codec: MP4.codecOf(v), conf: v.conf && v.conf.data, w: v.w, h: v.h }, audio: src.audio.map(conf) }] }));
      on('vw-read', async (a) => {
        if (a.k === 'a') { const t = src.audio[a.n], i = lower(t, a.t0); let to = i; while (to < t.n && t.pts[to] < a.t1) to++; return grab(f, t, i, to); }
        const R = plan.runs;
        while (run < R.length && at >= R[run][1]) { run++; if (run < R.length) at = R[run][0]; }
        if (run >= R.length) return { size: [], pts: [], end: true };
        const i = at; let sum = 0, to = i;
        while (to < R[run][1] && to - i < 60 && sum < 6e6) sum += v.size[to++];
        at = to;
        const r = await grab(f, v, i, to), ks = v.keySet || (v.keySet = new Set(v.key));
        r.key = r.size.map((x, q) => ks.has(i + q)); r.want = r.size.map((x, q) => plan.want.has(i + q));
        return r;
      });
      on('vw-video', async (a) => { for (const x of a.list) await m.frame(x.t, Buffer.from(x.jpeg)); });
      on('vw-audio', (a) => { if (a.pcm) m.pcm(Buffer.from(a.pcm), a.p || 0); if (a.end) m.pcmEnd(); });
      on('vw-done', (a) => { if (a.error) finish(human(a.error)); else finish(null, a); });
    });
  }

  /** Что замазать — от страницы, доли картинки 0…1: {id, a, b, x, y, w, h, blur} → то же с src вместо id. */
  function coversOf(list, l) {
    return (Array.isArray(l) ? l : []).slice(0, 100).map((c) => {
      const f = c && list.find((x) => x.id === c.id);
      if (!f || ![c.a, c.b, c.x, c.y, c.w, c.h].every((n) => typeof n === 'number' && isFinite(n)) || c.b <= c.a) return null;
      return { src: f.src, a: c.a, b: c.b >= f.src.duration - 1e-3 ? Infinity : c.b, x: Math.max(0, c.x), y: Math.max(0, c.y), w: Math.min(1, c.w), h: Math.min(1, c.h), blur: !!c.blur, k: c.k === 'text' || c.k === 'zoom' ? c.k : '', t: String(c.t || '').slice(0, 160) };
    }).filter((c) => c && c.w > 0 && c.h > 0 && (c.k !== 'text' || c.t.trim()));
  }

  /** Рамка формата — от страницы, доли картинки; не похоже на рамку — null. */
  function cropOf(c) {
    if (!c || ![c.x, c.y, c.w, c.h].every((n) => typeof n === 'number' && isFinite(n)) || c.w < 0.02 || c.h < 0.02 || c.w > 1 || c.h > 1) return null;
    return { x: Math.max(0, Math.min(1 - c.w, c.x)), y: Math.max(0, Math.min(1 - c.h, c.y)), w: c.w, h: c.h };
  }

  /** Скрытое окно с кодеками: сжатое видео — в файл tmp, сведённый звук — в память (минута — около 1,5 МБ). */
  function work(j, o) {
    const fd = o.tmp ? fs.openSync(o.tmp, 'w') : null;
    return hidden(j, () => { if (fd != null) fs.closeSync(fd); }, (on, finish) => {
      const vf = [], af = [];
      let wr = 0;
      const track = (a) => a.k === 'v' ? o.P[a.q].src.video : o.P[a.q].src.audio[a.n];
      const big = o.P.reduce((m, p) => ({ w: Math.max(m.w, p.src.video.w), h: Math.max(m.h, p.src.video.h) }), { w: 0, h: 0 });
      const fps = Math.min(60, Math.max(...o.P.map((p) => p.src.video.n / Math.max(0.01, p.src.video.end - p.src.video.first))));
      const rate = Math.min(...o.P.map((p) => p.src.size * 8 / p.src.duration)), W = o.V ? o.V.w : big.w, H = o.V ? o.V.h : big.h;
      const total = o.P.reduce((s, p) => s + p.b - p.a, 0);
      on('vw-job', () => ({
        frame: !!o.frame, video: o.frame ? { w: big.w, h: big.h, fps } : o.enc ? { w: W, h: H, fps, exact: true, bitrate: Math.round(o.tmp ? Math.min(9e7, Math.max(W * H * fps * 0.06, rate * 1.2)) : Math.max(W * H * fps * 0.15, Math.min(9e7, rate * 1.3))) } : o.small ? { w: W, h: H, fps: o.V.fps, cap: o.V.cap, bitrate: o.V.bitrate, strict: !!o.strict } : null, audio: o.mix ? { bitrate: o.V ? o.V.audio : 192000 } : null, gain: o.gain || null, total,
        parts: o.P.map((p) => ({ a: p.a, b: Math.min(p.b, p.src.duration), covers: (p.covers || []).map((c) => Object.assign({}, c, { src: null })), crop: p.crop || null, video: { codec: MP4.codecOf(p.src.video), conf: p.src.video.conf && p.src.video.conf.data, w: p.src.video.w, h: p.src.video.h },
          audio: p.src.audio.map(conf) }))
      }));
      // кадры дорожки: видео — с ключевого до a, по i; звук — по времени
      on('vw-read', async (a) => {
        const t = track(a), p = o.P[a.q];
        let i, to;
        if (a.k === 'v') {
          if (a.from == null) { i = t.key[0]; for (const x of t.key) { if (t.pts[x] <= p.a + 1e-6) i = x; else break; } } else i = a.from;
          let sum = 0; to = i;
          while (to < t.n && to - i < 60 && sum < 6e6 && more(t, to, p.b)) sum += t.size[to++];
        } else { i = lower(t, a.t0); to = i; while (to < t.n && t.pts[to] < a.t1) to++; }
        const r = await grab(o.h.get(p.src), t, i, to), ks = t.key && (t.keySet || (t.keySet = new Set(t.key))), key = [];
        for (let x = i; x < to; x++) key.push(ks ? ks.has(x) : true);
        return { data: r.data, size: r.size, pts: r.pts, key, next: to, end: to >= t.n || (a.k === 'v' && !more(t, to, p.b)) };
      });
      on('vw-video', (a) => { for (const f of a.list) { if (o.enc && fd == null) vf.push({ buf: Buffer.from(f.data), t: f.t, key: f.key, q: f.q }); else if (o.enc) { fs.writeSync(fd, f.data); vf.push({ pos: wr, len: f.data.length, t: f.t, key: f.key, q: f.q }); wr += f.data.length; } else { fs.writeSync(fd, f.data); vf.push({ len: f.data.length, t: f.t, key: f.key }); } } if (a.p != null) o.tick(a.p); });
      on('vw-audio', (a) => { for (const f of a.list) af.push(Buffer.from(f)); if (a.p != null) o.tick(a.p); });
      on('vw-done', (a) => {
        const r = {};
        if (a.error) { finish(human(a.error)); return; }
        if (o.frame) { if (!a.png) throw human('кадр не прочитался'); finish(null, { png: Buffer.from(a.png) }); return; }
        if (o.enc) {
          r.sets = a.avcC && MP4.paramSets(Buffer.from(a.avcC));
          if (!r.sets) throw human('видеокодек ничего не вернул');
          let at = 0;
          if (fd != null) r.src = { tmp: true };
          r.pieces = o.P.map((p, q) => { const l = vf.filter((f) => f.q === q).map((f) => ({ buf: f.buf, src: r.src, pos: f.pos, len: f.len, t: Math.max(0, f.t - at), key: f.key })); at += p.b - p.a; return l; });
          if (r.pieces.some((l) => !l.length || !l[0].key)) throw human('видеокодек вернул не все кадры — попробуйте «Сжать»');
        }
        if (o.small) {
          if (!vf.length || !a.avcC) throw human('видеокодек ничего не вернул');
          const S = 90000, at = vf.map((f) => Math.round(f.t * S)), all = Math.round(total * S);
          at[0] = 0;
          vf.forEach((f, i) => { f.dur = Math.max(1, (i + 1 < vf.length ? at[i + 1] : Math.max(all, at[i] + 1)) - at[i]); });
          r.video = { scale: S, w: W, h: H, stsd: MP4.videoEntry(Buffer.from(a.avcC), W, H), frames: vf, src: { tmp: true } };
        }
        if (o.mix && af.length) r.audio = { scale: a.rate, stsd: MP4.audioEntry(Buffer.from(a.asc), a.rate, 2, o.V ? o.V.audio : 192000), skip: a.skip || 0, frames: af.map((buf) => ({ buf, dur: 1024 })) };
        finish(null, r);
      });
    });
  }
  /** Самый большой из роликов — по нему сжимаются все. */
  function most(P) { const m = (f) => Math.max(...P.map(f)); return { w: m((p) => p.src.video.w * (p.crop ? p.crop.w : 1)), h: m((p) => p.src.video.h * (p.crop ? p.crop.h : 1)), fps: m((p) => p.src.video.n / Math.max(0.01, p.src.video.end - p.src.video.first)), rate: Math.min(...P.map((p) => p.src.size * 8 / p.src.duration)) }; }
  /** Есть ли ещё кадры, которые показываются до b: из-за B-кадров они лежат и чуть дальше. */
  function more(t, i, b) { for (let x = i; x < Math.min(t.n, i + 32); x++) if (t.pts[x] < b) return true; return false; }
  function lower(t, s) { let lo = 0, hi = t.n; while (lo < hi) { const m = lo + hi >> 1; if (t.pts[m] < s) lo = m + 1; else hi = m; } return lo; }

  /** why — сказать человеку, почему прервали (без него отменил он сам). */
  function stop(why) { const j = job; if (!j) return; j.stop = why || true; if (j.halt) j.halt(); if (j.abort) j.abort(); }
  /** Protocol закрывается: остановить и убрать недописанное сразу — ждать некому. */
  function quit() { const j = job; if (!j) return; stop(); if (j.dir) try { fs.rmSync(j.dir, { recursive: true, force: true }); } catch (e) {} if (j.win && !j.win.isDestroyed()) j.win.destroy(); }
  return { quit, busy: () => !!job, open, looking: () => !!(job && job.moments), stopLook: (why) => { if (job && job.moments) stop(why); } };
}

module.exports = { create, read, write, freeName, cleanName };

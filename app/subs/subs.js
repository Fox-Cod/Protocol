/**
 * subs.js — «Субтитры игры»: всё, что слышно в игре, текстом поверх неё (12.12.2026, проба к 5.3.0).
 *
 * Слушает та же служба, что Bodycam (voice/protocol_voice.py, mode 'subs'): только звук игры,
 * микрофон не открывается, GigaAM на процессоре, наружу не уходит ничего. Фраза приходит и
 * незаконченной (событие part) — текст идёт вслед за речью. Нигде не сохраняется.
 *
 * Служба одна, поэтому два случая:
 *   own  — слушаем сами (записи Bodycam нет);
 *   иначе — идёт запись Bodycam: берём её же реплики, только просим незаконченные (/live).
 * Запись началась — уступаем (yield), кончилась — слушаем дальше сами (resume).
 *
 * Bodycam для них не обязателен: нет распознавания речи — окно само предлагает его скачать
 * (phase 'need' → 'load' → слушаем). Это та же среда, что у Bodycam, только без Whisper и CUDA,
 * поэтому Bodycam потом докачивать нечего, а у кого он есть — сразу работают субтитры.
 */
'use strict';

const GR = require('./subs_grid.js');

module.exports = function (d) {
  let win = null;
  let on = false;          // субтитры включены
  let own = false;         // служба слушает ради нас
  let phase = 'off';       // off | need | load | start | on | error
  let error = '';
  let need = null;         // чего не хватает: { dl, disk, free }
  let prog = null;         // ход скачивания
  let failed = '';         // почему прошлая попытка не удалась
  let laws = null;         // номера и названия статей сервера — для подсветки (присылает главное окно)
  let heard = '';          // что слушаем на самом деле: game | pc
  let gen = 0;             // номер запуска: поздний ответ отменённого ничего не включает
  // «Разговор ИИ» (Voice, 23.12.2026): слушает игру без окна субтитров — готовые чужие реплики уходят в d.heard
  let talk = false;
  const want = () => on || talk;
  const file = () => d.path.join(d.app.getPath('userData'), 'subs-window.json');
  const load = () => { try { return JSON.parse(d.fs.readFileSync(file(), 'utf8')) || {}; } catch (e) { return {}; } };
  const alive = () => !!(win && !win.isDestroyed());
  function save(extra) {
    const was = load();
    const b = alive() ? win.getBounds() : null;
    const v = Object.assign(was, b ? { x: b.x, y: b.y, w: b.width, h: b.height } : {}, extra || {});
    try { d.fs.writeFileSync(file(), JSON.stringify(v)); } catch (e) {}
  }
  const source = () => (load().src === 'pc' ? 'pc' : 'game');

  const gridOn = () => load().grid !== false;
  function state() { return { on, talk, phase, error, need, prog, src: source(), heard, grid: gridOn(), scene: want() && !own && d.scene() }; }
  function tell() {
    const s = state();
    if (alive()) win.webContents.send('subs-state', s);
    const m = d.main();
    if (m && !m.isDestroyed()) m.webContents.send('subs-state', s);
  }
  function set(p, err) { phase = p; error = err || ''; tell(); }

  // ── окно ──
  function bounds() {
    const p = load();
    const w = Math.max(GR.MIN_W, Math.min(2600, p.w || 820)), h = Math.max(GR.MIN_H, Math.min(900, p.h || 190));
    const vis = Number.isFinite(p.x) && Number.isFinite(p.y) && d.screen.getAllDisplays().some((s) => {
      const b = s.bounds;
      return p.x + 60 > b.x && p.x < b.x + b.width - 60 && p.y >= b.y - 10 && p.y < b.y + b.height - 40;
    });
    if (vis) return { x: p.x, y: p.y, width: w, height: h };
    // внизу по центру, как в кино; выше края — там у игры свои строки
    return GR.home(d.screen.getPrimaryDisplay().bounds);
  }
  function open() {
    if (alive()) { win.showInactive(); focus(); return; }
    win = new d.BrowserWindow(Object.assign(bounds(), {
      minWidth: 320, minHeight: 110, frame: false, show: false, transparent: true, backgroundColor: '#00000000',
      hasShadow: false, resizable: true, skipTaskbar: true, alwaysOnTop: true, focusable: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, preload: d.path.join(d.dir, 'preload.js') },
    }));
    win.setAlwaysOnTop(true, 'screen-saver');
    win.loadFile(d.path.join(d.dir, 'windows', 'subs.html'));
    win.once('ready-to-show', () => { if (alive()) { win.showInactive(); focus(); } });
    let t = null;
    const later = () => { clearTimeout(t); t = setTimeout(() => { if (alive()) save(); }, 400); };
    win.on('move', later); win.on('resize', later);
    win.on('closed', () => { clearTimeout(t); win = null; });
  }
  function close() {
    if (alive()) { save(); win.destroy(); } win = null;
    laws = null;                               // нужны, только пока окно есть
    if (gwin && !gwin.isDestroyed()) gwin.destroy(); gwin = null; gready = false; gdata = null;
  }

  // ── сетка на весь экран, пока окно тянут ──
  // Отдельное сквозное окно: рисуется под субтитрами, прячется с концом жеста.
  let gwin = null, gready = false, gdata = null;
  function gridWin() {
    if (gwin && !gwin.isDestroyed()) return gwin;
    gready = false;
    gwin = new d.BrowserWindow({ x: 0, y: 0, width: 200, height: 200, frame: false, show: false, transparent: true, backgroundColor: '#00000000',
      hasShadow: false, resizable: false, skipTaskbar: true, alwaysOnTop: true, focusable: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, preload: d.path.join(d.dir, 'preload.js') } });
    gwin.setAlwaysOnTop(true, 'screen-saver');
    gwin.setIgnoreMouseEvents(true);
    gwin.loadFile(d.path.join(d.dir, 'windows', 'subs-grid.html'));
    gwin.on('closed', () => { gwin = null; gready = false; });
    return gwin;
  }
  function gridShow(s, r, hit, free) {
    const g = GR.grid(s);
    gdata = { on: true, W: s.width, H: s.height, cols: g.cols, rows: g.rows, hit: free ? {} : hit, free,
      f: { x: r.x - s.x, y: r.y - s.y, w: r.width, h: r.height }, s };
    gridPaint();
  }
  function gridPaint() {
    const w = gridWin();
    if (!gready || !gdata) return;              // придёт subs-grid-ready — покажем
    const s = gdata.s;
    const b = w.getBounds();
    // на 1 px ниже экрана: окно ровно во весь экран Windows сочла бы полноэкранной программой
    if (b.x !== s.x || b.y !== s.y || b.width !== s.width || b.height !== s.height - 1) w.setBounds({ x: s.x, y: s.y, width: s.width, height: s.height - 1 });
    w.webContents.send('subs-grid-data', gdata);
    if (!w.isVisible()) { w.showInactive(); if (alive()) win.moveTop(); }
  }
  let ghide = null;
  function gridHide() {
    gdata = null;
    if (!gwin || gwin.isDestroyed()) return;
    gwin.webContents.send('subs-grid-data', { on: false });
    clearTimeout(ghide);
    ghide = setTimeout(() => { if (!gdata && gwin && !gwin.isDestroyed()) gwin.hide(); }, 200);
  }
  // мышь — игре; окно забирает её только под своей полоской (следит само, движения доходят)
  function focus() {
    if (!alive()) return;
    try { win.setIgnoreMouseEvents(true, { forward: true }); win.webContents.send('subs-nofocus', d.noFocus()); } catch (e) {}
  }

  // ── слушать ──
  async function listen() {
    const me = ++gen;
    if (d.starting()) return;                  // идёт запуск Bodycam — подхватим в resume()
    if (d.scene() && !own) {                   // запись Bodycam уже идёт
      await d.live();
      if (me === gen && want()) { heard = ''; set('on'); }
      return;
    }
    const av = d.available();
    if (!av.supported) return set('error', av.reason);
    const job = d.job();
    need = d.need();
    // ставится (нами или из вкладки Bodycam) — покажем ход; кончится — resume() начнёт слушать.
    // Качается другая модель, а GigaAM на месте — субтитрам это не мешает
    if (job && (job.kind !== 'model' || job.hold || need)) { prog = job.p || null; return set('load'); }
    if (need) return set('need', need.dev ? 'нет модели GigaAM-v3 в кэше' : failed);
    failed = '';
    set('start');
    const h = await d.ensure();
    if (me !== gen || !want()) return;
    if (!h) return set('error', 'служба распознавания не запустилась');
    const ask = () => d.req('POST', '/start', { mode: 'subs', model: 'gigaam-v3', split: 'full', src: source() });
    let r = await ask();
    if (!r && me === gen && want()) {              // достучались до службы, которую как раз закрывали, — ещё раз
      await new Promise((k) => setTimeout(k, 1500));
      if (me === gen && want() && await d.ensure()) r = await ask();
    }
    if (me !== gen || !want()) { if (r && r.ok && !d.starting() && !d.scene()) await d.req('POST', '/stop'); return; }
    if (!r || !r.ok) return set('error', (r && r.error) || 'не удалось начать слушать');
    own = true; heard = '';
    d.pump(r.since);
    set('on');
  }
  async function quiet() {                     // перестать слушать (окно не трогаем)
    gen++;
    if (own) { own = false; d.pumpStop(); await d.req('POST', '/stop'); }
    else if (d.scene()) await d.live();
  }
  function toggle(v) {
    const w = v == null ? !on : !!v;
    if (w === on && phase !== 'error') return;
    if (w) {
      const already = talk && (phase === 'on' || phase === 'start');   // разговор уже слушает — окно просто показывает
      on = true; open();
      if (already) { tell(); return; }
      phase = 'start'; error = ''; tell(); return listen();
    }
    on = false; failed = '';
    close();
    if (talk) { tell(); return; }               // разговору слушать дальше
    const q = quiet();
    set('off');
    return q;
  }
  /** Разговор ИИ: слушать игру без окна. Выключили — служба отпускается, если и субтитры выключены. */
  function talkSet(v) {
    v = !!v;
    if (v === talk) { if (v && phase === 'error' && !on) return listen(); tell(); return; }
    talk = v;
    if (v) {
      if (on && phase !== 'error' && phase !== 'off') { tell(); return; }
      phase = 'start'; error = ''; tell(); return listen();
    }
    if (on) { tell(); return; }
    const q = quiet();
    set('off');
    return q;
  }

  // «Скачать» в окне: та же установка, что у Bodycam, с GigaAM и без ускорения
  async function install() {
    if (d.job()) return;
    const n = d.need();
    if (!n || n.dev) return listen();
    if (n.free != null && n.free < n.disk + n.dl * 0.3) {
      failed = 'не хватает места: нужно ' + gb(n.disk + n.dl * 0.3) + ', свободно ' + gb(n.free) + '. Другой диск выбирается во вкладке Bodycam';
      return listen();
    }
    failed = '';
    const r = await d.install();
    if (r && r.ok && r.check && !r.check.ok) failed = 'самопроверка не прошла: ' + r.check.error;
    else if (r && !r.ok && !r.cancelled) failed = r.error;
    const m = d.main();
    if (m && !m.isDestroyed()) m.webContents.send('bodycam-installed', { ok: !!(r && r.ok) });   // вкладка Bodycam перечитает состояние
    if (failed && on && phase === 'need') set('need', failed);
  }
  const gb = (b) => (b / 1073741824).toFixed(1).replace('.', ',') + ' ГБ';
  function progress(p) { if (on && p && phase === 'load') { prog = p; tell(); } }

  // Bodycam начинает запись: служба нужна ему
  async function yieldTo() { if (want()) await quiet(); }
  // запуск или запись Bodycam кончились (или начались) — субтитры продолжаются
  function resume() { if (want()) listen(); }
  // насос остановился сам: служба упала или остановлена
  function ended() { if (own) { own = false; if (want()) set('error', on ? 'распознавание остановилось — выключите и включите субтитры' : 'распознавание остановилось'); } }

  function feed(items) {
    if (talk && d.heard) {
      // разговору — только готовые реплики чужих голосов (свой микрофон — дорожка you — не идёт)
      for (const x of items) {
        if (x && x.kind === 'utt' && x.track !== 'you' && String(x.text || '').trim()) d.heard({ text: String(x.text).slice(0, 600), spk: x.spk == null ? null : String(x.spk), t0: x.t0, t1: x.t1 });
      }
    }
    if (!on || !alive()) return;
    const out = [];
    for (const x of items) {
      if (!x) continue;
      if (x.kind === 'note') {
        // что слушаем на самом деле — служба говорит это в журнале
        const t = String(x.text || '');
        const was = heard;
        if (/← только GTA5/.test(t)) heard = 'game'; else if (/слушаю весь звук ПК|← весь звук ПК/.test(t)) heard = 'pc';
        if (was !== heard) tell();
      } else if (x.kind === 'fault' && x.track !== 'you' && x.source !== 'микрофон') out.push({ kind: 'warn', on: true, text: x.source + ' не открылся: ' + x.text });
      else if (x.kind === 'warn' && x.track !== 'you') out.push({ kind: 'warn', on: !!x.on, text: x.text });
      else if (x.kind === 'spkmerge') out.push({ kind: 'spkmerge', from: x.from, to: x.to });
      else if ((x.kind === 'utt' || x.kind === 'part' || x.kind === 'partend') && x.track !== 'you') {
        out.push({ kind: x.kind, seg: x.seg, t0: x.t0, t1: x.t1, text: x.text, lines: x.lines, spk: x.spk || null, sure: x.sure !== false, weak: !!x.weak });
      }
    }
    if (out.length) win.webContents.send('subs-items', out);
  }

  const mine = (e) => alive() && e.sender === win.webContents;
  d.ipcMain.on('subs-toggle', (e, v) => toggle(v));
  d.ipcMain.on('subs-install', (e) => { if (mine(e)) install(); });
  d.ipcMain.on('subs-cancel', (e) => { if (mine(e)) d.cancel(); });
  d.ipcMain.on('subs-ready', (e) => { if (mine(e)) { tell(); focus(); if (laws) win.webContents.send('subs-laws', laws); } });
  d.ipcMain.on('subs-laws', (e, v) => {
    const m = d.main();
    if (!m || e.sender !== m.webContents || !v || !Array.isArray(v.arts)) return;
    laws = v;
    if (alive()) win.webContents.send('subs-laws', laws);
  });
  // щелчок по подсвеченной статье — открыть её в Protocol
  d.ipcMain.on('subs-ref', (e, ref) => { if (mine(e) && typeof ref === 'string' && ref.length < 200) d.openRef(ref); });
  d.ipcMain.on('subs-source', async (e, v) => {
    if (!mine(e) || source() === v) return;
    save({ src: v === 'pc' ? 'pc' : 'game' });
    if (own || phase === 'error') { await quiet(); if (want()) listen(); } else tell();
  });
  d.ipcMain.on('subs-through', (e, v) => {
    if (!mine(e) || (d.noFocus() && !v)) return;
    try { win.setIgnoreMouseEvents(!!v, { forward: true }); } catch (err) {}
    if (!v && gridOn()) gridWin();              // мышь на полоске — сетка уже готова к первому движению
  });
  let g0 = null;
  function gesture(e, p, fn) {
    if (!mine(e) || !p) return;
    const x = Math.round(Number(p.dx != null ? p.dx : p.dw)), y = Math.round(Number(p.dy != null ? p.dy : p.dh));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (p.begin || !g0) g0 = win.getBounds();
    fn(x, y, !!p.free || !gridOn());
  }
  d.ipcMain.on('subs-move', (e, p) => gesture(e, p, (x, y, free) => {
    const r = { x: g0.x + x, y: g0.y + y, width: g0.width, height: g0.height };
    const s = d.screen.getDisplayNearestPoint({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }).bounds;
    const to = free ? r : Object.assign(r, GR.move(r, s));
    win.setBounds({ x: to.x, y: to.y, width: g0.width, height: g0.height });
    if (gridOn()) gridShow(s, to, to.hit, free);
  }));
  d.ipcMain.on('subs-resize', (e, p) => gesture(e, p, (x, y, free) => {
    const s = d.screen.getDisplayMatching(g0).bounds, to = GR.size(g0, x, y, s, free);
    win.setBounds({ x: to.x, y: to.y, width: to.width, height: to.height });
    if (gridOn()) gridShow(s, to, to.hit, free);
  }));
  d.ipcMain.on('subs-end', (e) => { if (mine(e)) { g0 = null; gridHide(); } });
  // двойной щелчок по «Субтитры» — на место по умолчанию
  d.ipcMain.on('subs-home', (e) => { if (mine(e)) win.setBounds(GR.home(d.screen.getDisplayMatching(win.getBounds()).bounds)); });
  d.ipcMain.on('subs-grid', (e, v) => { if (mine(e)) { save({ grid: !!v }); if (!v) gridHide(); tell(); } });
  d.ipcMain.on('subs-grid-ready', (e) => {
    if (!gwin || gwin.isDestroyed() || e.sender !== gwin.webContents) return;
    gready = true; gridPaint();
  });

  /** «Сбросить всё»: субтитры выключены, место окна и звук — по умолчанию. */
  async function reset() {
    const q = on ? toggle(false) : null;        // окно закрывается сразу — место уже не запишет
    try { d.fs.unlinkSync(file()); } catch (e) {}
    await q;
  }
  return { toggle, talk: talkSet, talking: () => talk, listening: want, reset, win: () => (alive() ? win : null), progress, off: async () => { const t = talk; talk = false; if (on) await toggle(false); else if (t) { await quiet(); set('off'); } }, feed, ended, resume, yield: yieldTo, focus, own: () => own, on: () => on, shutdown: () => { on = false; talk = false; own = false; gen++; close(); } };
};

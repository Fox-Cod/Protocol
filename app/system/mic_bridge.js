/**
 * Виртуальный микрофон «Голоса персонажа» (22.12.2026) — главный процесс.
 *
 * Скрытое окно windows/mic-bridge.html держит граф WebAudio: свой микрофон и голос персонажа →
 * «CABLE Input» (VB-Audio Virtual Cable), а в игре микрофоном выбирают «CABLE Output». Окно живёт,
 * только пока переключатель включён: выключили — окно уничтожается, микрофон освобождается.
 * Protocol в игре ничего не нажимает: клавиша рации — за человеком.
 *
 *   const MIC = makeMicBridge({ BrowserWindow, ipcMain, page, preload, log, onState, onLevel })
 *   MIC.apply(cfg)      — { on, input, micVol, ttsVol, monitor, monVol, duck, only, ptt, pttVk, pttKey } (sink — только для проверок)
 *   MIC.play(wavB64)    — Promise<{ok, sec}>; MIC.stop(); MIC.meter(on); MIC.rescan()
 *   MIC.state(), MIC.on(), MIC.isBridge(webContents), MIC.destroy()
 */
'use strict';

const CFG_KEYS = ['on', 'input', 'micVol', 'ttsVol', 'monitor', 'monVol', 'duck', 'only', 'ptt', 'pttVk', 'pttKey'];
const PTT = require('./ptt.js');

function clean(c, sink) {
  const o = c || {};
  const num = (v, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(2, Math.max(0, v)) : d; };
  return {
    on: !!o.on,
    input: typeof o.input === 'string' ? o.input.slice(0, 300) : '',
    micVol: num(o.micVol, 1), ttsVol: num(o.ttsVol, 1), monVol: num(o.monVol, 0.6),
    monitor: o.monitor !== false, duck: o.duck !== false,
    // «В игру — только персонаж» (23.12.2026): свой микрофон в кабель не идёт вовсе
    only: !!o.only,
    ...PTT.clean(o),
    sink: sink || '',
  };
}

function makeMicBridge(o) {
  const { BrowserWindow, ipcMain } = o;
  const log = o.log || (() => {});
  let win = null, cfg = clean(null, o.sink), st = { ready: false, error: '', cable: false, inputs: [], playing: false };
  let loaded = false, seq = 0, meterOn = false;
  const waits = new Map();            // id фразы → resolve

  const alive = () => !!(win && !win.isDestroyed());
  const sendWin = (ch, d) => { if (alive() && loaded) win.webContents.send(ch, d); };
  const setState = (s) => { st = Object.assign({ on: cfg.on }, s); if (o.onState) o.onState(st); };

  function create() {
    if (alive()) return;
    loaded = false;
    win = new BrowserWindow({
      show: false, width: 1, height: 1, skipTaskbar: true, focusable: false, frame: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, preload: o.preload,
        backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    const me = win;
    win.webContents.on('render-process-gone', (e, d) => {
      log('страница упала: ' + (d && d.reason));
      if (win === me) { win = null; loaded = false; setState({ ready: false, error: 'виртуальный микрофон упал — включите заново' }); flush({ ok: false, error: 'виртуальный микрофон упал' }); }
      // само окно не закрывается со страницей — иначе висело бы скрытым до выхода
      setImmediate(() => { try { if (!me.isDestroyed()) me.destroy(); } catch (err) {} });
    });
    win.on('closed', () => { if (win === me) win = null; });
    win.loadFile(o.page).catch((e) => log('не загрузилась: ' + e.message));
  }

  function flush(r) { for (const [, res] of waits) res(r); waits.clear(); }

  function destroy() {
    flush({ ok: false, error: 'виртуальный микрофон выключен' });
    if (alive()) { try { win.destroy(); } catch (e) {} }
    win = null; loaded = false;
  }

  const fromBridge = (e) => alive() && e.sender === win.webContents;
  ipcMain.on('mic-ready', (e) => { if (!fromBridge(e)) return; loaded = true; win.webContents.send('mic-config', cfg); if (meterOn) win.webContents.send('mic-meter', true); });
  ipcMain.on('mic-state', (e, s) => { if (fromBridge(e) && s && typeof s === 'object') setState(s); });
  ipcMain.on('mic-level', (e, v) => { if (fromBridge(e) && o.onLevel) o.onLevel(Number(v) || 0); });
  ipcMain.on('mic-played', (e, id, r) => { if (!fromBridge(e)) return; const res = waits.get(id); if (res) { waits.delete(id); res(r || { ok: false }); } });

  return {
    apply(c) {
      const next = clean(c, o.sink);
      const changed = CFG_KEYS.some((k) => next[k] !== cfg[k]);
      cfg = next;
      if (!cfg.on) { if (alive()) { destroy(); setState({ ready: false, error: '', cable: false, inputs: [], playing: false }); } return; }
      if (!alive()) { create(); setState({ ready: false, error: '', starting: true }); return; }
      if (changed) sendWin('mic-config', cfg);
    },
    play(wav) {
      if (!alive() || !loaded || !st.ready) return Promise.resolve({ ok: false, error: st.error || 'виртуальный микрофон не готов' });
      const id = ++seq;
      return new Promise((res) => {
        waits.set(id, res);
        setTimeout(() => { if (waits.has(id)) { waits.delete(id); res({ ok: false, error: 'виртуальный микрофон не ответил' }); } }, 10000);
        win.webContents.send('mic-play', { id, wav });
      });
    },
    stop() { sendWin('mic-stop'); },
    // щелчок только себе в наушники (в кабель — никогда): начало и конец фразы для рации
    beep(kind) { sendWin('mic-beep', kind); },
    cfg: () => Object.assign({}, cfg),
    meter(on) { meterOn = !!on; sendWin('mic-meter', meterOn); },
    rescan() { sendWin('mic-rescan'); },
    state: () => Object.assign({ on: cfg.on }, st),
    on: () => cfg.on,
    isBridge: (wc) => alive() && wc === win.webContents,
    win: () => (alive() ? win : null),
    destroy,
  };
}

module.exports = makeMicBridge;
module.exports.clean = clean;

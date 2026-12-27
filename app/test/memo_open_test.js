/**
 * «Памятка иногда не открывается, помогает перезапуск Protocol» (жалоба игроков, 24.12.2026): окно памятки живёт до выхода,
 * и сломанное (страница упала или зависла, место за экраном, снято «поверх всех») клавиша показывала снова и снова.
 *
 *   npm run test:memoopen        (настоящий main.js, невидимый рабочий стол)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, globalShortcut, ipcMain, screen } = require('electron');
require('electron').desktopCapturer.getSources = async () => [];   // игру не ищем, экран не снимаем
const GK = new Map(); let deny = '';
globalShortcut.register = (a, f) => { if (a === deny || GK.has(a)) return false; GK.set(a, f); return true; };
globalShortcut.unregister = (a) => { GK.delete(a); }; globalShortcut.unregisterAll = () => GK.clear(); globalShortcut.isRegistered = (a) => GK.has(a);
const UD = path.join(os.tmpdir(), 'protocol_memoopen_' + process.pid);
fs.mkdirSync(path.join(UD, 'lad'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'lad'), PROTOCOL_MOUSE_DRY: '1', PROTOCOL_HK_RETRY: '700' });
process.chdir(path.join(__dirname, '..')); app.setAppPath(path.join(__dirname, '..'));
require('../main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await f()) return true; await wait(80); } return !!(await f()); };
let fails = 0; const ok = (c, m) => { console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + m); if (!c) fails++; };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 85000);
const memo = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /memo\.html/.test(w.webContents.getURL()));
const askW = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /ai-overlay\.html/.test(w.webContents.getURL()));
const js = (w, c, ms) => Promise.race([w.webContents.executeJavaScript(c).catch(() => null), wait(ms || 700).then(() => null)]);
// «открыта» для человека: окно видно, на экране, поверх всех, страница жива и в ней есть карточки
const good = async () => {
  const w = memo(); if (!w || !w.isVisible() || !w.isAlwaysOnTop() || w.webContents.isCrashed()) return false;
  const b = w.getBounds(), on = screen.getAllDisplays().some((d) => b.x + 60 > d.workArea.x && b.x < d.workArea.x + d.workArea.width - 60 && b.y >= d.workArea.y - 10 && b.y < d.workArea.y + d.workArea.height - 40);
  return on && (await js(w, "document.querySelectorAll('.card').length", 700)) > 0;
};
app.whenReady().then(async () => { try {
  const main = () => BrowserWindow.getAllWindows().find((w) => /lumen\.html/.test(w.webContents.getURL()));
  await until(() => main() && js(main(), "!!document.querySelector('.navitem')"), 12000);
  await js(main(), "localStorage.setItem('lumenHotkeys', JSON.stringify(Object.assign({}, JSON.parse(localStorage.getItem('lumenHotkeys') || '{}'), { memo: 'Alt+M' }))); 1");
  ipcMain.emit('set-hotkeys', { sender: main().webContents }, { memo: 'Alt+M' }); await until(() => GK.has('Alt+M'), 3000);
  const key = () => GK.get('Alt+M')();
  key(); ok(await until(good), 'первое нажатие — памятка на экране');
  key(); await wait(300); ok(!memo() || !memo().isVisible(), 'второе — спрятана');

  memo().webContents.forcefullyCrashRenderer(); await wait(600);
  key(); ok(await until(good), 'страница упала, пока окно спрятано, — следующее нажатие открывает');
  memo().webContents.forcefullyCrashRenderer();
  ok(await until(good), 'упала на экране — вернулась сама');
  key(); await wait(400);

  memo().setPosition(9000, 9000); await wait(100);
  key(); ok(await until(good, 3000), 'место стало за экраном (монитор отключили) — открывается на видном');
  memo().setPosition(9000, 9000); await wait(100);
  key(); ok(await until(good, 3000), 'открыта, но за экраном — нажатие возвращает, а не «прячет»');
  key(); await wait(400);

  memo().setAlwaysOnTop(false); key(); ok(await until(good, 3000), 'снято «поверх всех» (окно под игрой) — нажатие возвращает наверх');
  memo().setAlwaysOnTop(false); key(); ok(await until(good, 3000), 'на экране, но под игрой — нажатие поднимает, а не прячет');
  key(); await wait(400);

  memo().webContents.executeJavaScript('setTimeout(function () { while (true) {} }, 10); 1').catch(() => {}); await wait(200);
  key(); ok(await until(good, 9000), 'страница зависла — окно создаётся заново');
  for (let i = 0; i < 20; i++) { key(); await wait(160); }   // так быстро жмёт человек; чаще — уже удержание (system/press_once.js)
  await wait(400); if (!memo().isVisible()) key();
  ok(await until(good, 4000), '20 нажатий подряд — памятка открывается');
  await wait(1200); let blink = 0, vis = true;
  for (let i = 0; i < 40; i++) { key(); await wait(30); const v = memo().isVisible(); if (v !== vis) { blink++; vis = v; } }
  await wait(400); ok(blink === 1 && !memo().isVisible(), 'клавишу держат — одно нажатие, памятка не мигает (переключений: ' + blink + ')');
  key(); ok(await until(good, 4000), 'отпустили и нажали снова — открывается');
  const m0 = memo().id; await wait(3500); ok(memo().id === m0 && await good(), 'здоровое окно не пересоздаётся');

  // Alt+Q — то же
  const askGood = async () => { const w = askW(); return !!w && w.isVisible() && w.isAlwaysOnTop() && !w.webContents.isCrashed() && w.getBounds().x < 8000 && !!(await js(w, "!!document.querySelector('input,textarea')")); };
  const q = require('../main.js').toggleAiOverlay;
  q(); ok(await until(askGood), 'Alt+Q открывается');
  ipcMain.emit('ai-overlay-hide', {}); await wait(300);
  askW().webContents.forcefullyCrashRenderer(); await wait(600); q(); ok(await until(askGood), 'Alt+Q: страница упала — открывается снова');
  ipcMain.emit('ai-overlay-hide', {}); await wait(300);
  askW().setPosition(9000, 9000); askW().setAlwaysOnTop(false); await wait(100); q(); ok(await until(askGood, 3000), 'Alt+Q: за экраном и не «поверх всех» — открывается на виду');

  // клавишу держала другая программа, потом отпустила
  GK.delete('Alt+M'); deny = 'Alt+M';
  ipcMain.emit('set-hotkeys', { sender: main().webContents }, { memo: 'Alt+M' }); await wait(900);
  ok(!GK.has('Alt+M'), 'клавиша занята другой программой'); deny = '';
  ok(await until(() => GK.has('Alt+M'), 4000), 'программа отпустила клавишу — Protocol берёт её сам, без перезапуска');

  // клавиши в настройках: обмен, ожидание занятой, две просьбы подряд
  const set = (m) => ipcMain.emit('set-hotkeys', { sender: main().webContents }, m);
  // что делает клавиша — по делу: открывает памятку или нет (обработчики Protocol оборачивает, сравнивать их нельзя)
  const opens = async (k) => {
    const f = GK.get(k); if (!f) return null;
    if (memo() && memo().isVisible()) { memo().hide(); await wait(100); }
    f(); const r = await until(() => !!memo() && memo().isVisible(), 900); f(); await wait(300); return r;
  };
  set({ memo: 'Alt+M', hideAll: 'Alt+H' }); await wait(500);
  ok(await opens('Alt+M') === true && await opens('Alt+H') === false, 'до обмена: Alt+M — памятка, Alt+H — нет');
  set({ memo: 'Alt+H', hideAll: 'Alt+M' }); await wait(1200);
  ok(await opens('Alt+H') === true && await opens('Alt+M') === false, 'обмен клавишами двух действий — каждая вызывает своё');
  set({ memo: 'Alt+J', hideAll: 'Alt+H' }); await wait(500);
  deny = 'Alt+K'; set({ memo: 'Alt+K' }); await wait(500);
  ok(await opens('Alt+J') === true, 'новая клавиша занята другой программой — пока работает прежняя');
  deny = ''; await until(() => GK.has('Alt+K'), 4000);
  ok(await opens('Alt+K') === true && !GK.has('Alt+J'), 'новая освободилась — берётся она, прежняя отпущена');
  deny = 'Alt+L'; set({ memo: 'Alt+L' }); await wait(60); deny = ''; set({ memo: 'Alt+N' }); await wait(900);
  ok(await opens('Alt+N') === true && !GK.has('Alt+L') && !GK.has('Alt+K'), 'пока ждали занятую, назначили другую — остаётся только последняя');
  console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'памятка открывается: всё в порядке'); app.exit(fails ? 1 : 0);
} catch (e) { console.log(e); app.exit(1); } });

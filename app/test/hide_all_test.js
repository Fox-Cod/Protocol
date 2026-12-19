// Alt+H «Спрятать / вернуть всё поверх игры» и «Сбросить всё» для субтитров.
// Настоящий main.js, отдельная папка данных. Запуск: npx electron test/hide_all_test.js
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];      // настоящую игру на этом ПК не ищем
const UD = path.join(os.tmpdir(), 'protocol_hideall_' + Date.now());
fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
fs.writeFileSync(path.join(UD, 'memo-window.json'), JSON.stringify({ hud: true }));   // памятка — сразу на весь экран
process.env.PROTOCOL_USER_DATA = UD;
process.env.PROTOCOL_BODYCAM_DIR = path.join(UD, 'пусто');     // распознавания нет: субтитры предложат скачать
const M = require(path.join(__dirname, '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 60000);
const win = (re) => BrowserWindow.getAllWindows().find((w) => re.test(w.webContents.getURL()));

app.whenReady().then(async () => {
  try {
    await wait(2500);
    const main = win(/lumen\.html/), fake = { sender: main.webContents };
    // запуск файлом из test/: относительный loadFile('lumen.html') сюда не попадает
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(2000);
    const ui = (c) => main.webContents.executeJavaScript(c);
    await ui("window.__s=null; winAPI.onSubsState(function(x){window.__s=x}); winAPI.openMemo(true); winAPI.createStickerWith({title:'проба',text:'текст'}); winAPI.subsToggle(); 1");
    await wait(2500);
    const memo = win(/memo\.html/), note = win(/sticker\.html/), subs = win(/subs\.html/);
    ok(!!(memo && note && subs), 'открыты памятка, заметка и субтитры');
    const scr = require('electron').screen.getDisplayMatching(memo.getBounds()).bounds, mb = memo.getBounds();
    ok(mb.width === scr.width && mb.height === scr.height - 1, 'памятка на весь экран — вместе с местом панели задач: ' + mb.width + '×' + mb.height);
    const all = [main, memo, note, subs];
    ok(all.every((w) => w.isVisible()) && await ui("!!document.querySelector('.app')"), 'все на экране, интерфейс настоящий');
    M.hideAllToggle(); await wait(200);
    ok(all.every((w) => !w.isDestroyed() && !w.isVisible()), 'Alt+H — на экране ничего нет, окна целы');
    M.hideAllToggle(); await wait(200);
    ok(all.every((w) => w.isVisible()), 'ещё раз — всё вернулось');
    note.close(); await wait(200);
    M.hideAllToggle(); await wait(100); memo.destroy(); M.hideAllToggle(); await wait(200);
    ok(main.isVisible() && subs.isVisible(), 'окно закрыли, пока было спрятано, — остальные вернулись');
    M.hideAllToggle(); await wait(100); ipcMain.emit('win-summon', fake); await wait(400);
    ok(main.isVisible() && subs.isVisible(), 'позвали Protocol — вернулось всё');
    M.hideAllToggle(); await wait(100); M.hideAllToggle(); await wait(100);
    ok(main.isVisible(), 'и клавиша после этого работает с начала');

    console.log('«Сбросить всё»:');
    const f = path.join(UD, 'subs-window.json');
    fs.writeFileSync(f, JSON.stringify({ x: 50, y: 60, w: 500, h: 150, src: 'pc' }));
    ipcMain.emit('reset-app-state', fake); await wait(800);
    ok(!win(/subs\.html/), 'субтитры закрыты');
    ok(!fs.existsSync(f), 'место их окна забыто');
    const st = await ui('window.__s');
    ok(st && st.on === false, 'и в интерфейсе они выключены');

    console.log('клавиши:');
    const src = fs.readFileSync(path.join(__dirname, '..', 'lumen.html'), 'utf8');
    ok(/panic: 'Свернуть Protocol'/.test(src) && /hideAll: 'Alt\+H'/.test(src), 'Esc подписан честно, «спрятать всё» — своя клавиша');
    await ui("localStorage.setItem('lumenHotkeys', JSON.stringify({memo:'Alt+H'})); 1");
    main.webContents.reload(); await wait(2500);
    const hk = JSON.parse(await ui("localStorage.getItem('lumenHotkeys')"));
    ok(hk.memo === 'Alt+H' && hk.hideAll === '', 'Alt+H уже занят человеком — не отнимаем');
  } catch (e) { ok(false, 'ERR ' + e.stack); }
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'спрятать всё: всё в порядке');
  app.exit(bad ? 1 : 0);
});

// Клавиша Селектора «В игре / Везде» (31.12.2026, просьба автора). Настоящий main.js, отдельная
// папка данных, учёт клавиш свой. Запуск: npm run test:selkey (невидимый рабочий стол, tools/quiet.js)
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
const held = new Set(), alien = new Set();   // занято нами; занято «другой программой»
globalShortcut.register = (a) => { if (held.has(a) || alien.has(a)) return false; held.add(a); return true; };
globalShortcut.unregister = (a) => { held.delete(a); };
globalShortcut.unregisterAll = () => held.clear();
globalShortcut.isRegistered = (a) => held.has(a);
const UD = path.join(os.tmpdir(), 'protocol_selkey_' + Date.now());
fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_HK_RETRY: '500' });
const M = require(path.join(__dirname, '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 60000);
const reg = (a) => held.has(a);

app.whenReady().then(async () => {
  try {
    await wait(1500);
    const main = BrowserWindow.getAllWindows().find((w) => /lumen\.html/.test(w.webContents.getURL()));
    const ui = (c) => main.webContents.executeJavaScript(c);
    const shot = async (n) => { if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); await wait(300); fs.writeFileSync(path.join(process.env.SHOT, n + '.png'), (await main.webContents.capturePage()).toPNG()); } };
    const hk = async (a) => { ipcMain.emit('set-hotkeys', { sender: main.webContents }, { selector: a }); await wait(60); };
    const cfg = (c) => ipcMain.emit('set-selector-cfg', { sender: main.webContents }, c);
    const game = () => M._front('GTA5', 'Majestic Multiplayer (v1.28.7)'), web = () => M._front('chrome', 'Grand Theft Auto V — YouTube'), own = () => M._front('electron', 'Protocol');
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(2000); cfg({});

    console.log('клавиша-буква (N):');
    await hk('N');
    ok(M._frontOn() && reg('N'), 'не выбирали — «В игре»; чьё окно впереди, ещё неизвестно — работает');
    web(); ok(!reg('N') && !reg('Shift+N'), 'впереди браузер — N свободна, и с Shift тоже: можно печатать');
    own(); ok(!reg('N'), 'впереди сам Protocol — тоже свободна: в поиске и заметке N печатается');
    game(); ok(reg('N') && reg('Shift+N'), 'вернулись в игру — снова открывает Селектор, и на бегу');
    M._selector.press(true); await wait(500); own();
    ok(M._selector.shown() && reg('N'), 'Селектор открыт (впереди он сам) — клавиша наша: ею закрывают');
    M._selector.close(); await wait(700); own(); ok(!reg('N'), 'закрыли, впереди Protocol — свободна');
    game(); ok(reg('N'), 'снова игра — снова наша');

    console.log('«Везде» и сочетание:');
    cfg({ keyAt: 'any' }); web(); ok(!M._frontOn() && reg('N'), '«Везде» — занята и в браузере, за окнами не следим');
    cfg({}); ok(M._frontOn(), 'вернули «В игре»');
    await hk('Alt+C'); web(); ok(!M._frontOn() && reg('Alt+C') && !reg('N'), 'Alt+C, не выбирали — везде, как раньше');
    cfg({ keyAt: 'game' }); web(); ok(!reg('Alt+C') && !reg('Alt+Shift+C'), 'Alt+C «В игре» — в браузере свободна');
    own(); ok(reg('Alt+C') && reg('Alt+Shift+C'), 'в самом Protocol сочетание работает: им не печатают');

    console.log('занята другой программой, помощника нет, колёсико:');
    web(); alien.add('Alt+C'); game(); ok(!reg('Alt+C'), 'пока отдавали, её заняли — не наша');
    alien.delete('Alt+C'); await wait(900); ok(reg('Alt+C'), 'освободили — занята снова сама');
    web(); ok(!reg('Alt+C'), 'и дальше отпускается, как обычно'); M._front(null);
    ok(reg('Alt+C'), 'помощник пропал (антивирус) — клавиша работает везде, а не нигде');
    web(); await hk('Alt+V'); game(); ok(reg('Alt+V') && !reg('Alt+C'), 'сменили клавишу, пока прежняя отпущена, — прежняя не вернулась');
    await hk(''); ok(!M._frontOn() && !reg('Alt+V'), 'клавишу убрали — за окнами не следим');
    await hk('MouseMiddle'); ok(!M._frontOn(), 'колёсико — своя настройка, помощник для клавиши не нужен');

    console.log('настройки:');
    await ui("var h=JSON.parse(localStorage.getItem('lumenHotkeys')||'{}');h.selector='N';localStorage.setItem('lumenHotkeys',JSON.stringify(h));localStorage.removeItem('lumenSelectorCfg');1");
    main.webContents.reload(); await wait(2500);
    const go = async () => { await ui("(document.querySelector('.footbtn[title^=\"Настройки\"]')||{click(){}}).click();1"); await wait(300); await ui("Array.from(document.querySelectorAll('.nav .navitem')).find(function(x){return /Селектор/.test(x.textContent)}).click();1"); await wait(500); };
    await go();
    const on = () => ui("Array.from(document.querySelectorAll('[data-sl^=\"keyAt:\"]')).filter(function(b){return !b.closest('[data-appear-ghost]')&&b.className==='on'}).map(function(b){return b.dataset.sl}).join()");
    ok(await on() === 'keyAt:game' && !(await ui("!!document.querySelector('[data-sl^=\"wheel:\"]')")), 'клавиша N — есть «Где работает клавиша», отмечено «В игре»; строки колёсика нет');
    await ui("document.querySelector('[data-sl=\"keyAt:game\"]').scrollIntoView({block:'center'});1"); await shot('key_game');
    await ui("document.querySelector('[data-sl=\"keyAt:any\"]').click();1"); await wait(300);
    ok(await on() === 'keyAt:any' && JSON.parse(await ui("localStorage.getItem('lumenSelectorCfg')")).keyAt === 'any' && !M._frontOn(), '«Везде» — сохранено и действует');
    ok(await ui("/печатать N в них не получится/.test(document.querySelector('[data-sl=\"keyAt:any\"]').closest('.swrow').textContent)"), 'и сказано, чем это неудобно');
    ok(await ui("document.documentElement.scrollWidth <= innerWidth"), 'вширь ничего не вылезло');

    console.log('настоящий помощник, режим front (только чтение):');
    const exe = require('../tools/build-mouse.js').build(), got = [];
    const F = require('../system/mouse_hold.js')({ spawn: require('child_process').spawn, exe, args: ['front'], onWhose: (p, t) => got.push(p + '|' + t) });
    F.start(); for (let i = 0; i < 40 && !got.length; i++) await wait(100);
    ok(F.ready() && got.length >= 1, 'запустился и сразу сказал, чьё окно впереди');
    const w = new BrowserWindow({ width: 300, height: 200, title: 'Проба окна' }); w.loadURL('data:text/html,<title>Проба окна</title>'); w.show(); w.focus(); await wait(1800);
    console.log('          ' + got.join('  →  '));
    const pid = F._proc().pid; F.stop(); await wait(1300);
    let live = true; try { process.kill(pid, 0); } catch (e) { live = false; }
    ok(!live, 'остановили — процесса нет');
  } catch (e) { bad++; console.log('  ПРОВАЛ  сбой проверки: ' + (e && e.stack || e)); }
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  app.exit(bad ? 1 : 0);
});

// Горячие клавиши: пять основных, остальные — по кнопке (24.12.2026, вместо режимов Lite / Full), и «Свернуть Protocol» глобальной клавишей.
// Настоящий main.js, отдельная папка данных. Запуск: npm run test:hkmode (невидимый рабочий стол, tools/quiet.js)
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];      // настоящую игру на этом ПК не ищем
// Свой учёт клавиш вместо системного: запущенный рядом Protocol (или другая программа) держит те же сочетания, и проверка
// падала бы не из-за кода. Здесь «занято» — только тем, что зарегистрировал этот main.js.
{ const held = new Set();
  globalShortcut.register = (a) => { if (held.has(a)) return false; held.add(a); return true; };
  globalShortcut.unregister = (a) => { held.delete(a); };
  globalShortcut.unregisterAll = () => held.clear();
  globalShortcut.isRegistered = (a) => held.has(a); }
const UD = path.join(os.tmpdir(), 'protocol_hkmode_' + Date.now());
fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
process.env.PROTOCOL_USER_DATA = UD;
const M = require(path.join(__dirname, '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 90000);
const win = (re) => BrowserWindow.getAllWindows().find((w) => re.test(w.webContents.getURL()));
const reg = (a) => globalShortcut.isRegistered(a);

// Новая установка: эти пять — есть; остальные Protocol не занимает
const LITE_ON = ['CommandOrControl+D', 'Alt+Q', 'CommandOrControl+Shift+P'];   // Селектор — колёсико мыши, не сочетание
const LITE_OFF = ['CommandOrControl+F', 'CommandOrControl+B', 'Alt+M', 'Alt+H', 'Alt+X', 'Alt+F', 'Alt+B', 'Alt+P', 'Alt+G'];

app.whenReady().then(async () => {
  try {
    await wait(2500);
    const main = win(/lumen\.html/);
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(2500);
    const ui = (c) => main.webContents.executeJavaScript(c);
    const reload = async () => { main.webContents.reload(); await wait(2800); };

    console.log('новая установка:');
    ok(LITE_ON.every(reg) && M._mouse.running(), 'Фокус игры, Быстрый ИИ, Приоритетный вызов — заняты, Селектор — на колёсике (помощник мыши запущен)');
    ok(LITE_OFF.every((a) => !reg(a)), 'остальные свободны для игры: ' + LITE_OFF.filter(reg).join(', '));
    const strip = await ui("Array.from(document.querySelectorAll('.hkstrip kbd')).map(function(k){return k.textContent}).join(' ')");
    ok(!/Ctrl\+F|Alt\+M|Alt\+H/.test(strip), 'в полосе внизу — только основные: ' + strip);
    ok(await ui("!document.querySelector('.hkcm')"), 'остальных не назначено — «ещё» в полосе нет');
    const saved = JSON.parse(await ui("localStorage.getItem('lumenHotkeys')"));
    ok(saved.memo === '' && saved.class === '' && saved.overlay === 'Alt+Q', 'остальные — без клавиши');

    console.log('настройки → «Горячие клавиши» (раздел, не окно):');
    await ui("document.querySelector('.footbtn[title=\"Горячие клавиши\"]').click(); 1"); await wait(300);
    // уходящее дорисовывается копией (ui/appear.js, data-appear-ghost) — её не считать
    const rows = () => ui("document.querySelectorAll('.hkrow:not([data-appear-ghost]):not([data-appear-ghost] *)').length");
    ok(await ui("document.querySelectorAll('.modal').length") === 0 && await ui("!!document.querySelector('.nav .setback') && /Горячие клавиши/.test(document.querySelector('.nav .navitem.active').textContent)"), 'кнопка внизу открывает раздел настроек, панель — разделы с «Назад»');
    const nLite = await rows();
    ok(nLite === 5 && await ui("Array.from(document.querySelectorAll('.hkrow .hkname')).map(function(e){return e.textContent}).join('|')") === 'Фокус игры|Селектор поверх игры|Быстрый ИИ (оверлей)|Приоритетный вызов Protocol|Свернуть Protocol' && await ui("!document.querySelector('.hkmb')"), 'пять основных строк, режимов нет');
    await ui("document.querySelector('.hkmore').click(); 1"); await wait(600);
    ok(await rows() > nLite && !reg('Alt+M'), '«Показать остальные» — все строки (' + await rows() + '), сами они клавиш не заняли');
    const memoRow = "Array.from(document.querySelectorAll('.hkrow')).filter(function(r){return /Памятка/.test(r.textContent)})[0]";
    ok(await ui(memoRow + ".querySelector('.hkusual').textContent") === 'Alt+M', 'у строки без клавиши — кнопка с обычной');
    await ui(memoRow + ".querySelector('.hkusual').click(); 1"); await wait(700);
    ok(reg('Alt+M') && !reg('Alt+H') && await ui("!" + memoRow + ".querySelector('.hkusual')"), 'щелчок — назначена и занята только она');
    if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); await wait(400); fs.writeFileSync(path.join(process.env.SHOT, 'keys-all.png'), (await main.webContents.capturePage()).toPNG()); }
    await ui("document.querySelector('.hkmore').click(); 1"); await wait(400);
    { const n = await rows(); if (n !== 5) console.log('   строк: ' + n + ', кнопка: ' + await ui("document.querySelector('.hkmore').textContent")); }
    ok(await rows() === 5 && /назначено 1/.test(await ui("document.querySelector('.hkmore').textContent")) && reg('Alt+M'), 'скрыли — снова пять, назначенная работает');
    if (process.env.SHOT) { await wait(400); fs.writeFileSync(path.join(process.env.SHOT, 'keys-main.png'), (await main.webContents.capturePage()).toPNG()); }
    const inStrip = () => ui("Array.from(document.querySelectorAll('.hkstrip .hkc')).some(function(e){return /Памятка/.test(e.textContent)&&!e.closest('[data-appear-ghost]')})");
    ok(!(await inStrip()) && await ui("document.querySelector('.hkcm:not([data-appear-ghost]):not([data-appear-ghost] *)').textContent") === 'ещё 1', 'в полосе внизу — основные и «ещё 1»');
    await ui("document.querySelector('.hkcm').click(); 1"); await wait(300); ok(await inStrip(), '«ещё» — показывает и её');
    await ui("Array.from(document.querySelectorAll('.setpage button, .setouter button')).filter(function(b){return /Сбросить клавиши/.test(b.textContent)})[0].click(); 1"); await wait(700);
    ok(!reg('Alt+M') && LITE_ON.every(reg) && M._mouse.running(), '«Сбросить клавиши» — снова только основные');

    console.log('был режим Lite:');
    await ui("localStorage.setItem('lumenHkMode','lite'); localStorage.setItem('lumenHotkeys', JSON.stringify({class:'Alt+J', focus:'CommandOrControl+D', fav:'CommandOrControl+B', overlay:'Alt+W', summon:'CommandOrControl+Shift+P', panic:'Escape', hideAll:'Alt+H', memo:'Alt+K', selector:'MouseMiddle'})); 1");
    await reload();
    ok(reg('Alt+W') && !reg('Alt+K') && !reg('Alt+H') && !reg('Alt+J') && await ui("localStorage.getItem('lumenHkMode')") === null, 'основные — свои, остальные по-прежнему не заняты');
    await ui("document.querySelector('.hkmore') || document.querySelector('.footbtn[title=\"Горячие клавиши\"]').click(); 1"); await wait(400); await ui("document.querySelector('.hkmore').click(); 1"); await wait(300);
    ok(await ui(memoRow + ".querySelector('.hkusual').textContent") === 'Alt+K', 'и своё прежнее сочетание возвращается одним щелчком');
    // «Назад»: пункты обычной панели — новые, а не переделанные из настроек (плашка Селектора «превращалась» в «Аудит законов»)
    await ui("Array.from(document.querySelectorAll('.nav button, .nav > div')).forEach(function(e){e.__set=1}); 1");
    await ui("document.querySelector('.setback').click(); 1"); await wait(60);
    const old = await ui("Array.from(document.querySelectorAll('.nav button, .nav > div')).filter(function(e){return e.__set&&!e.closest('[data-appear-ghost]')}).map(function(e){return e.className+':'+e.textContent.slice(0,20)}).join('|')");
    ok(!old, '«Назад» — панель собрана заново, ничего не переезжает' + (old ? ': ' + old : '')); await wait(400);

    console.log('уже настроенные клавиши после обновления:');
    // человек со своими клавишами (как у вышедших версий: lumenHotkeys есть, режима ещё нет)
    await ui("localStorage.removeItem('lumenHkMode'); localStorage.setItem('lumenHotkeys', JSON.stringify({class:'Alt+J', focus:'CommandOrControl+D', fav:'CommandOrControl+B', overlay:'Alt+W', summon:'CommandOrControl+Shift+P', panic:'Escape', hideAll:'Alt+H', memo:'Alt+K', stage:'Alt+E', stageBack:'Alt+Shift+E', voiceStop:'Alt+Shift+S', voiceAsk:'Alt+V', screenPick:'', subs:'Alt+Y'})); 1");
    await reload();
    const hk = JSON.parse(await ui("localStorage.getItem('lumenHotkeys')"));
    ok(hk.class === 'Alt+J' && hk.memo === 'Alt+K' && hk.overlay === 'Alt+W' && hk.screenPick === '' && hk.selector === 'MouseMiddle',
      'свои клавиши те же, убранная — убрана, новый Селектор — на колёсике');
    ok(reg('Alt+J') && reg('Alt+K') && reg('Alt+W') && reg('Alt+H') && !reg('Alt+X') && !reg('Alt+G'), 'и заняты именно они');
    // Alt+G уже у человека — Селектор её не отнимает (и в Full)
    await ui("localStorage.removeItem('lumenHkMode'); localStorage.setItem('lumenHotkeys', JSON.stringify({memo:'Alt+G'})); 1");
    await reload();
    const hk2 = JSON.parse(await ui("localStorage.getItem('lumenHotkeys')"));
    ok(hk2.memo === 'Alt+G' && hk2.selector === 'MouseMiddle' && reg('Alt+G'), 'Alt+G у памятки — у памятки и осталась, Селектор на колёсике');

    // колёсико можно сменить на сочетание и вернуть
    await ui("var h = JSON.parse(localStorage.getItem('lumenHotkeys')); h.selector = 'Alt+Shift+G'; localStorage.setItem('lumenHotkeys', JSON.stringify(h)); 1");
    await reload();
    ok(reg('Alt+Shift+G') && !M._mouse.running(), 'Селектору — сочетание: оно занято, помощник мыши остановлен');
    await ui("var h = JSON.parse(localStorage.getItem('lumenHotkeys')); h.selector = 'MouseMiddle'; localStorage.setItem('lumenHotkeys', JSON.stringify(h)); 1");
    await reload();
    ok(!reg('Alt+Shift+G') && M._mouse.running(), 'снова колёсико — сочетание свободно, помощник запущен');
    // окно «Горячие клавиши»: подпись и назначение колёсика щелчком средней кнопки
    await ui("document.querySelector('.footbtn[title=\"Горячие клавиши\"]').click(); 1"); await wait(300);
    const selRow = "Array.from(document.querySelectorAll('.hkrow')).filter(function(r){return /Селектор/.test(r.textContent)})[0]";
    ok(/Колёсико мыши/.test(await ui(selRow + '.textContent')), 'в окне клавиш у Селектора — «Колёсико мыши»');
    await ui(selRow + ".querySelector('.hkclr').click(); 1"); await wait(500);
    ok(JSON.parse(await ui("localStorage.getItem('lumenHotkeys')")).selector === '' && !M._mouse.running(), '✕ — у Селектора клавиши нет, помощник мыши остановлен');
    await ui(selRow + ".querySelector('.hkkey').click(); 1"); await wait(200);
    const capTxt = await ui(selRow + '.textContent');
    main.webContents.sendInputEvent({ type: 'mouseDown', x: 20, y: 20, button: 'middle', clickCount: 1 });
    main.webContents.sendInputEvent({ type: 'mouseUp', x: 20, y: 20, button: 'middle', clickCount: 1 }); await wait(500);
    ok(/колёсико…/.test(capTxt) && JSON.parse(await ui("localStorage.getItem('lumenHotkeys')")).selector === 'MouseMiddle', 'назначение: «клавиши или колёсико…», средняя кнопка — колёсико');
    ok(M._mouse.running(), 'и помощник мыши снова запущен');
    await ui("document.querySelector('.footbtn[title=\"Горячие клавиши\"]').click(); 1"); await wait(500);
    ok(await ui("document.querySelectorAll('.hklist').length === 0 && !document.querySelector('.nav .setback')"), 'второе нажатие — на «Обзор», панель снова обычная');

    console.log('настройки → «Селектор» → действия в круге:');
    await ui("document.querySelector('.footbtn[title=\"Настройки\"]').click(); 1"); await wait(500);
    ok(await ui("!document.querySelector('.selrow') && document.querySelectorAll('.settile').length === 7"), 'на обзоре — только плитки разделов');
    await ui("Array.from(document.querySelectorAll('.settile')).filter(function(b){return /Селектор/.test(b.textContent)})[0].click(); 1"); await wait(300);
    const selRows = () => ui("Array.from(document.querySelectorAll('.selrow')).map(function(r){return (r.querySelector('.selchk.on')?'+':'-')+r.querySelector('.hkname').textContent.replace(/^\\d+/,'')}).join('|')");
    ok(await selRows() === '+Protocol|+Памятка|+Запись Bodycam', 'по умолчанию — прежние три, по порядку');
    await ui("document.querySelectorAll('.selrow')[1].querySelector('.selchk').click(); 1"); await wait(200);   // убрать памятку
    await ui("document.querySelectorAll('.selrow')[1].querySelectorAll('.hkclr')[0].click(); 1"); await wait(300);   // Bodycam выше
    ok(await selRows() === '+Запись Bodycam|+Protocol', 'убрали одно и переставили: ' + await selRows());
    ok(M._selector.items().map((x) => x.id).join() === 'cam,main', 'Селектор получил набор сразу');
    if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOT, 'selector_items.png'), (await main.webContents.capturePage()).toPNG()); }
    ok(await ui("localStorage.getItem('lumenSelector')") === JSON.stringify(['cam','main']), 'набор сохранён');
    for (let i = 0; i < 3; i++) { await ui("var c = document.querySelector('.selrow .selchk.on:not([disabled])'); if (c) c.click(); 1"); await wait(120); }
    ok((await selRows()).split('|').filter((x) => x[0] === '+').length === 1 && M._selector.items().length === 1, 'последнее действие не убирается');
    await ui("Array.from(document.querySelectorAll('.selreset')).filter(function(b){return /Как было/.test(b.textContent)})[0].click(); 1"); await wait(300);
    ok(M._selector.items().length === 3 && await ui("localStorage.getItem('lumenSelector')") === null, '«Как было» — снова все три');

    console.log('«Свернуть Protocol»:');
    await ui("var h = JSON.parse(localStorage.getItem('lumenHotkeys')); h.panic = 'Escape'; localStorage.setItem('lumenHotkeys', JSON.stringify(h)); 1");
    await reload();
    ok(!reg('Escape'), 'Esc глобально не занят — он нужен игре');
    await ui("var h = JSON.parse(localStorage.getItem('lumenHotkeys')); h.panic = 'Alt+Shift+Z'; localStorage.setItem('lumenHotkeys', JSON.stringify(h)); 1");
    await reload();
    ok(reg('Alt+Shift+Z'), 'сочетание — глобальное: работает и из игры');
    // окно не в фокусе (как из игры) — сворачивается сразу
    main.isFocused = () => false;
    M._panic(); await wait(500);
    ok(main.isMinimized(), 'из игры — Protocol свёрнут');
    main.restore(); await wait(500);
    // в фокусе — решает само окно (открытое окошко внутри закрылось бы первым), здесь его нет — сворачивается
    main.isFocused = () => true;
    let sent = 0; const real = main.webContents.send.bind(main.webContents);
    main.webContents.send = (ch, ...a) => { if (ch === 'hk-panic') sent++; return real(ch, ...a); };
    M._panic(); await wait(600);
    ok(sent === 1 && main.isMinimized(), 'в фокусе — через окно, свёрнут');
    main.restore(); await wait(300);
    await ui("var h = JSON.parse(localStorage.getItem('lumenHotkeys')); h.panic = ''; localStorage.setItem('lumenHotkeys', JSON.stringify(h)); 1");
    await reload();
    ok(!reg('Alt+Shift+Z'), 'клавишу убрали — сочетание свободно');
    const err = await ui("document.querySelector('.app') ? '' : 'нет интерфейса'");
    ok(!err, 'интерфейс жив');
  } catch (e) { ok(false, 'ERR ' + e.stack); }
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'горячие клавиши: всё в порядке');
  app.exit(bad ? 1 : 0);
});

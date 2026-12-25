/**
 * Селектор поверх игры (system/selector.js, windows/selector.html) на настоящем main.js.
 *
 *   npm run test:selector        (невидимый рабочий стол, tools/quiet.js)
 *
 * Клавиши мимо Windows: нажатие клавиши селектора — вызов SELECTOR.press(), как его зовёт глобальная клавиша;
 * отпускание, цифры, Esc и мышь — sendInputEvent в окно селектора (идут тем же путём, что настоящие:
 * before-input-event в main.js → страница). SHOT=<папка> — снимки окна селектора.
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, globalShortcut, ipcMain } = require('electron');
require('electron').desktopCapturer.getSources = async () => [];   // экран не снимаем, игру не ищем
const realReg = globalShortcut.register.bind(globalShortcut);
const GK = new Map();   // «занятые» сочетания: у Windows на самом деле не занимаем ничего, кроме своего пробного
globalShortcut.register = (a, f) => { if (/Ctrl\+Alt\+Shift/.test(a)) return realReg(a, f); GK.set(a, f); return true; };
const realUn = globalShortcut.unregister.bind(globalShortcut), realIs = globalShortcut.isRegistered.bind(globalShortcut);
globalShortcut.unregister = (a) => { GK.delete(a); return realUn(a); };
globalShortcut.isRegistered = (a) => GK.has(a) || realIs(a);
const APP = path.join(__dirname, '..');
const UD = path.join(os.tmpdir(), 'protocol_selector_userdata');
fs.rmSync(UD, { recursive: true, force: true });
fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
app.setPath('userData', UD);
process.chdir(APP); app.setAppPath(APP);
process.env.PROTOCOL_SELECTOR_IDLE = '2500';   // спрятанный селектор освобождает память через 2,5 с, а не через 5 минут
// поддельный помощник клавиш для макросов: пишет, что просили нажать, в файл; впереди всегда «игра»
const PLOG = path.join(UD, 'ptt.log'), PFAKE = path.join(UD, 'ptt_fake.js');
const PKEY = path.join(UD, 'key_down');   // файл есть — клавиша Селектора «зажата»
fs.writeFileSync(PFAKE, `const fs=require('fs');process.stdout.write('R\\n');let b='';process.stdin.on('data',c=>{b+=c;let i;while((i=b.indexOf('\\n'))>=0){const f=b.slice(0,i).split('\\t');b=b.slice(i+1);
  if(f[0]==='F')process.stdout.write('F\\tGTA5\\t\\n');else if(f[0]==='N')process.stdout.write('N\\t0\\n');
  else if(f[0]==='H'){const K=${JSON.stringify(PKEY)};clearInterval(global.h);if(f[1]!=='0'){if(!fs.existsSync(K))process.stdout.write('H\\t0\\n');else global.h=setInterval(()=>{if(!fs.existsSync(K)){clearInterval(global.h);process.stdout.write('H\\t1\\n');}},15);}}
  else{fs.appendFileSync(${JSON.stringify(PLOG)},f[0]+(f[0]==='T'?Buffer.from(f[1],'base64').toString():f[1]||'')+'\\n');process.stdout.write(f[0]+(f[0]==='T'?'\\t1':'')+'\\n');}}}).on('end',()=>process.exit(0));`);
process.env.PROTOCOL_PTT_FAKE = PFAKE;
process.env.PROTOCOL_MOUSE_DRY = '1';   // курсор и щелчки человека не трогаем: команды помощнику только записываются
const M = require(path.join(APP, 'main.js'));
const SHOT = process.env.SHOT || '';

const log = []; let fails = 0;
const ok = (c, w) => { if (!c) fails++; log.push((c ? '  ок      ' : '  ПРОВАЛ  ') + w); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const finish = () => { log.push(fails ? 'ПРОВАЛОВ: ' + fails : 'селектор: всё в порядке'); console.log(log.join('\n')); app.exit(fails ? 1 : 0); };
const byUrl = (re) => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && re.test(w.webContents.getURL()));

app.whenReady().then(async () => {
  try {
    await wait(1800);
    const main = byUrl(/lumen\.html/)[0];
    ok(!!main, 'главное окно поднялось');
    await main.loadFile(path.join(APP, 'lumen.html'));
    await wait(2200);
    const ui = (js) => main.webContents.executeJavaScript(js);
    // новая установка — колёсико мыши (проверяется в конце); шаги с клавишей — на Alt+G
    ok(M._mouse.running(), 'новая установка — Селектор на колёсике, помощник мыши запущен');
    await ui("localStorage.setItem('lumenHotkeys', JSON.stringify({selector:'Alt+G'})); 1");
    main.webContents.reload(); await wait(2500);
    ok(!M._mouse.running(), 'Селектору назначили Alt+G — помощник мыши остановлен');
    const sent = [];
    const realSend = main.webContents.send.bind(main.webContents);
    main.webContents.send = (ch, v) => { if (ch === 'scene-action') sent.push(v); return realSend(ch, v); };

    // В игре фокус селектору даёт сама клавиша (Windows разрешает его тому, кто получил горячую клавишу). Здесь настоящих
    // нажатий нет, и отданный игре фокус процессу проверки обратно не вернуть — поэтому после действия фокус идёт
    // туда, откуда пришли (своё окно), а не «в игру». Селектор без фокуса — отдельной проверкой ниже.
    ipcMain.emit('set-focus-back', {}, false);
    const W = () => M._selector.win();
    const shown = () => !!(W() && W().isVisible());
    const page = (js) => W().webContents.executeJavaScript(js);
    const errs = [];
    const mid = () => { const b = W().getBounds(); return { x: Math.round(b.width / 2), y: Math.round(b.height / 2) }; };
    // зажат ли Alt по сценарию: после нажатия клавиши селектора — да, после её отпускания — нет (мышь это видит)
    let altDown = false;
    const move = async (dx, dy) => { const c = mid(); W().webContents.sendInputEvent({ type: 'mouseMove', x: c.x + dx, y: c.y + dy, modifiers: altDown ? ['alt'] : [] }); await wait(60); };
    // Пока фокус у окна настоящий — клавиша идёт как настоящая (before-input-event в system/selector.js → страница).
    // Без него Chromium клавиши отбрасывает — тогда то же сообщение, что шлёт главный процесс.
    const realFocus = () => BrowserWindow.prototype.isFocused.call(W());
    const KEYS = { G: ['g', 'KeyG'], Alt: ['Alt', 'AltLeft'], Escape: ['Escape', 'Escape'], Enter: ['Enter', 'Enter'] };
    let viaInput = 0, viaMsg = 0;
    const key = async (type, keyCode) => {
      if (type === 'keyUp') altDown = false;
      if (realFocus()) { viaInput++; W().webContents.sendInputEvent({ type, keyCode }); }
      else { viaMsg++; const k = KEYS[keyCode] || [keyCode, /^\d$/.test(keyCode) ? 'Digit' + keyCode : keyCode]; W().webContents.send('selector-key', { type: type === 'keyUp' ? 'up' : 'down', key: k[0], code: k[1], repeat: false }); }
      await wait(60);
    };
    // «фокус есть» (см. выше); окно без фокуса — там, где isFocused подменён на false
    const open = async (ms) => { altDown = true; if (W() && !W()._noFocus) W().isFocused = () => true; M._selector.press(); if (W() && !W()._noFocus) { W().isFocused = () => true; if (W().isVisible()) M._selector.front(); else W().once('show', () => setTimeout(() => M._selector.front(), 0)); } await wait(ms || 350); if (W() && !W()._errHook) { W()._errHook = 1; W().webContents.on('console-message', (e, lv, msg) => { if (lv >= 3) errs.push(msg); }); } };
    // направление на действие i (0 — сверху, по часовой), 160 px от середины; действий — сколько в круге
    const N = () => M._selector.items().length;
    const ang = (i) => -Math.PI / 2 + i * 2 * Math.PI / N();
    const toward = async (i) => { const a = ang(i); await move(0, 0); await move(Math.round(160 * Math.cos(a)), Math.round(160 * Math.sin(a))); };
    const title = () => page("document.getElementById('mt').textContent");
    const hint = () => page("document.getElementById('hint').textContent");
    const shot = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await page("document.body.style.background='#4a5547'"); await wait(150); const img = await W().webContents.capturePage(); await page("document.body.style.background=''"); fs.writeFileSync(path.join(SHOT, name + '.png'), img.toPNG()); };

    // клавиша по умолчанию дошла до main.js
    const items0 = M._selector.items();
    ok(items0.length === 3, 'в круге 3 действия');
    ok(items0.map((x) => x.id).join() === 'main,memo,cam', 'порядок: Protocol сверху, памятка, Bodycam');

    // 1. открытие: окно на весь экран без 1 px снизу, поверх всех, в фокусе
    await open(1500);
    ok(shown(), 'нажатие клавиши — селектор на экране');
    const { screen } = require('electron');
    const disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds, wb = W().getBounds();
    ok(wb.x === disp.x && wb.y === disp.y && wb.width === disp.width && wb.height === disp.height - 1, 'окно — экран под курсором без 1 px снизу (' + wb.width + '×' + wb.height + ')');
    ok(W().isAlwaysOnTop(), 'поверх всех');
    ok(await page("document.querySelectorAll('.seg').length") === 3, 'на странице 3 кружка');
    ok(/Щёлкните или нажмите 1–3 · отпустите Alt\+G или ПКМ — закрыть/.test(await hint()), 'подсказка: щёлкнуть или 1–3, отпустить — закрыть');
    ok(await title() === 'Селектор', 'пока мышь не двигали — ничего не выбрано');
    await shot('open');

    // 2. зажали, повели вправо-вниз, отпустили G — памятка
    await toward(1);
    ok(await title() === 'Памятка', 'мышь вправо-вниз — «Памятка»');
    await shot('memo_sel');
    await key('keyUp', 'G');
    await wait(500);
    ok(!shown() && !byUrl(/memo\.html/).some((w) => w.isVisible()), 'отпустили клавишу на «Памятке» — закрылся и ничего не выполнил');
    const clickOn = async (i, r) => { const a = ang(i), c = mid(), x = c.x + Math.round((r || 160) * Math.cos(a)), y = c.y + Math.round((r || 160) * Math.sin(a));
      W().webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); W().webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); await wait(700); };
    await open(); await clickOn(1);
    ok(!shown() && byUrl(/memo\.html/).some((w) => w.isVisible()), 'держа клавишу, щёлкнули по «Памятке» — памятка открылась');
    ok(M._selector.items()[1].label === 'Спрятать памятку', 'подпись сменилась: «Спрятать памятку»');

    // 3. отпустили Alt (а не букву) — тоже закрыть, ничего не выполняя
    await open(); await toward(1);
    await key('keyUp', 'Alt');
    await wait(500);
    ok(!shown() && byUrl(/memo\.html/).some((w) => w.isVisible()), 'отпустили Alt — закрылся, памятка как была');
    await open(); await toward(1); await clickOn(1, 8);
    ok(!shown() && byUrl(/memo\.html/).some((w) => w.isVisible()), 'щелчок в середину — закрылся, ничего не выполнено');
    ok(await (async () => { await open(); const v = await page("getComputedStyle(document.body).backgroundColor"); await key('keyUp', 'G'); await wait(400); return /, 0\.01/.test(v); })(), 'пустое место не совсем прозрачное — мышь не проваливается в игру');
    // попадать в кружок не нужно: чуть сдвинули в его сторону или далеко за ним
    await open(); await clickOn(1, 45); ok(!shown() && !byUrl(/memo\.html/).some((w) => w.isVisible()), 'щелчок у самой середины в сторону «Памятки» — сработало');
    await open(); await clickOn(1, 600); ok(!shown() && byUrl(/memo\.html/).some((w) => w.isVisible()), 'щелчок далеко за кружком в ту же сторону — тоже');
    await open(); await clickOn(1);

    // 4. нажали и сразу отпустили — закрылся; дальше — выбор цифрой
    await open(150); await key('keyUp', 'G'); await wait(200);
    ok(!shown(), '«Зажать»: нажали и сразу отпустили — закрылся');
    await open(150);
    const memoOn = () => byUrl(/memo\.html/).some((w) => w.isVisible());
    await key('keyDown', '2');
    await wait(500);
    ok(!shown(), 'цифра 2 — выполнено, селектор ушёл');
    ok(memoOn(), 'памятка открылась');
    await open(); ok(/Спрятать/.test(await page("document.querySelectorAll('.seg')[1].title")), 'подпись: «Спрятать памятку»');
    ok(await page("document.querySelectorAll('.seg em').length") === 3 && await page("document.querySelector('.it')") === null, 'в кружках — цифры 1–3, подписей рядом нет');
    await key('keyDown', '2'); await wait(400);
    ok(!memoOn(), 'ещё раз — памятка спрятана');

    // 5. Esc, щелчок в середину, правая кнопка — закрыть, ничего не делая
    await open(); await key('keyDown', 'Escape'); await wait(200);
    ok(!shown(), 'Esc — закрыто');
    await open(150);
    { const c = mid(); W().webContents.sendInputEvent({ type: 'mouseDown', x: c.x, y: c.y, button: 'left', clickCount: 1 }); W().webContents.sendInputEvent({ type: 'mouseUp', x: c.x, y: c.y, button: 'left', clickCount: 1 }); }
    await wait(250);
    ok(!shown(), 'щелчок в середину — закрыто');

    // 6. держат клавишу: повторы нажатия (автоповтор Windows) не закрывают селектор
    await open(200);
    await wait(400);
    for (let i = 0; i < 6; i++) { M._selector.press(); await wait(i === 2 ? 400 : 35); }   // и с паузой: на занятом ПК повторы реже
    await wait(300);
    ok(shown(), 'автоповтор нажатия, пока клавишу держат (и с паузой 0,4 с), — селектор открыт');
    // отпустили раньше, чем окно взяло фокус (отпускания окно не видело): второе нажатие закрывает своим отпусканием
    await key('keyDown', 'Escape'); await wait(150);
    await open(600); altDown = false;
    M._selector.press(); await wait(200);
    ok(shown(), 'второе нажатие, пока отпускания не было, — селектор открыт (это мог быть автоповтор)');
    await key('keyUp', 'G'); await wait(250);
    ok(!shown(), 'отпустили — закрыто');
    await open(600);
    // долго держали и отпустили в середине — закрыть, ничего не делая
    await key('keyUp', 'G'); await wait(200);
    ok(!shown(), 'держали и отпустили, ничего не выбрав, — закрыто');
    // отпускания окно не видело (отпустили раньше фокуса): нажали заново после тишины — закрыть
    await open(1500); M._selector.press(); await wait(300);
    ok(!shown(), 'отпускание потерялось, нажали через 1,5 с — закрыто');

    // «Нажать»: отпускание ничего не делает, второе нажатие закрывает, выбранное мышью не выполняется
    ipcMain.emit('set-selector-cfg', {}, { mode: 'press' });
    const memo0 = memoOn();
    await open(150); await key('keyUp', 'G'); await wait(500);
    ok(shown() && /Alt\+G ещё раз или ПКМ/.test(await hint()), '«Нажать»: отпустили — остаётся, подсказка «ещё раз»');
    await toward(1); M._selector.press(); await wait(400);
    ok(!shown() && memoOn() === memo0, '«Нажать»: второе нажатие, мышь на «Памятке», — закрылся и ничего не выполнил');
    await open(200); for (let i = 0; i < 5; i++) { M._selector.press(); await wait(35); }
    ok(shown(), '«Нажать»: автоповтор зажатой клавиши не закрывает');
    await key('keyUp', 'G'); await key('keyDown', 'Escape'); await wait(150);
    ipcMain.emit('set-selector-cfg', {}, null);

    // вид: размер, цвет, видимость, без подписей; у курсора — круг целиком на экране
    ipcMain.emit('set-selector-cfg', {}, { size: 's', color: '#74edae', alpha: 50, nums: false, name: false, hint: false, anim: false, at: 'cursor', idle: 5 });
    await open();
    { const v = await page("(function(){var q=function(s){return getComputedStyle(document.querySelector(s))},b=document.getElementById('ring').getBoundingClientRect();return {c:q('.seg span').color,o:q('.seg span').opacity,n:q('.seg em').display,t:q('#mt').display,h:q('#hint').display,s:window.__selectorScale(),l:document.getElementById('svg').getBoundingClientRect(),w:innerWidth,hh:innerHeight}})()");
      ok(v.c === 'rgb(116, 237, 174)' && v.o === '0.5' && v.s <= 0.5, 'свой цвет, видимость 50 %, маленький');
      ok(v.n === 'none' && v.t === 'none' && v.h === 'none', 'цифры, название и подсказка убраны'); }
    await shot('custom');
    for (const [x, y] of [[0, 0], [99999, 99999]]) {
      await page('1'); W().webContents.send('selector-open', { items: M._selector.items(), key: 'Alt+G', cfg: { at: 'cursor' }, cur: { x, y } }); await wait(200);
      const b = await page("(function(){var r=document.getElementById('svg').getBoundingClientRect(),h=document.getElementById('hint').getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&h.bottom<=innerHeight+1})()");
      ok(b, 'курсор в углу (' + (x ? 'правый нижний' : 'левый верхний') + ') — круг целиком на экране');
    }
    await key('keyDown', 'Escape'); await wait(150);
    ipcMain.emit('set-selector-cfg', {}, null);

    // XS…XL: круг разный, надписи у маленьких не мельчают, всё на экране — и посередине, и в углах
    { const seen = {};
      for (const size of ['xs', 's', 'm', 'l', 'xl']) for (const cur of [null, { x: 0, y: 0 }, { x: 99999, y: 99999 }]) {
        ipcMain.emit('set-selector-cfg', {}, { size: size }); if (!shown()) await open(200);
        W().webContents.send('selector-open', { items: M._selector.items(), key: 'Alt+G', cfg: { size: size, at: cur ? 'cursor' : 'center' }, cur: cur }); await wait(cur ? 200 : 450);
        if (!cur) { await page('document.dispatchEvent(new Event("x"))'); await shot('size-' + size); }
        const v = await page("(function(){var R=function(s){return document.querySelector(s).getBoundingClientRect()},r=R('#svg'),h=R('#hint'),m=R('#mt'),k=R('.seg span');return {in:r.left>=0&&r.top>=0&&r.right<=innerWidth&&h.bottom<=innerHeight+1&&h.left>=-1&&h.right<=innerWidth+1,ring:r.width,mt:m.height,below:m.top>=r.bottom,seg:k.width}})()");
        if (!cur) seen[size] = v;
        ok(v.in && v.below, 'размер ' + size.toUpperCase() + (cur ? ', курсор в углу' : '') + ' — целиком на экране');
      }
      ok(seen.xs.ring < seen.s.ring && seen.s.ring < seen.m.ring && seen.m.ring <= seen.l.ring && seen.l.ring <= seen.xl.ring, 'XS < S < M ≤ L ≤ XL: ' + Object.values(seen).map((x) => Math.round(x.ring)).join(' '));
      ok(seen.xs.mt >= 24 && seen.s.mt >= 24 && seen.xs.seg >= 28, 'у XS и S название и кружки читаются: ' + Math.round(seen.xs.mt) + ' / ' + Math.round(seen.xs.seg) + ' px');
      await key('keyDown', 'Escape'); await wait(150); ipcMain.emit('set-selector-cfg', {}, null); }

    // макрос в круге: щелчок — строки ушли помощнику по порядку; закрытие на нём — нет
    ipcMain.emit('set-selector-macros', {}, { list: [{ id: 'zz', name: 'Жетон', icon: 'badge', color: '#ffd35c', lines: [{ t: '/me достал жетон', wait: 0.3 }, { t: '/do LSPD', wait: 1 }] }, { id: 'pp', name: 'Пустой', lines: [] }] });
    ok(M._selector.items().length === 3, 'макрос есть, но в круг не выбран — в круге прежние три');
    ipcMain.emit('set-selector-items', {}, ['main', 'm:zz', 'm:pp']);
    ok(M._selector.items().map((x) => x.id).join() === 'main,m:zz,m:pp' && !!M._selector.items()[2].off, 'макросы в круге, пустой — недоступен');
    const plog = () => { try { return fs.readFileSync(PLOG, 'utf8').trim().split('\n').join('|'); } catch (e) { return ''; } };
    await open(); await toward(1);
    ok(await title() === 'Жетон', 'название макроса под кругом');
    await shot('macro');
    await key('keyUp', 'G'); await wait(600);
    ok(plog() === '', 'отпустили клавишу на макросе — ничего не отправлено');
    await open(); await clickOn(1); await wait(1800);
    ok(plog() === 'K84|T/me достал жетон|K13|K84|T/do LSPD|K13', 'щелчок по макросу — чат, строка, Enter, по порядку: ' + plog());
    ipcMain.emit('set-selector-items', {}, null); ipcMain.emit('set-selector-macros', {}, null);

    // 7. щелчок по кружку: памятка
    await open(150);
    await toward(1);
    ok(await title() === 'Памятка', 'мышь вправо-вниз — «Памятка»');
    { const a = ang(1), c = mid(), x = c.x + Math.round(160 * Math.cos(a)), y = c.y + Math.round(160 * Math.sin(a));
      W().webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); W().webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); }
    await wait(900);
    ok(memoOn(), 'щелчок — памятка открылась');
    byUrl(/memo\.html/).forEach((w) => w.hide());
    await open(); await key('keyDown', '2'); await wait(400);   // спрятать «по-настоящему» — main.js знает, что памятки нет
    if (memoOn()) { await open(); await key('keyDown', '2'); await wait(400); }

    // 8. Bodycam: недоступен — сектор не выполняется; доступен — главному окну уходит «начать»
    const cam = M._selector.items()[2];
    await open(150);
    await toward(2);
    await shot('cam_off');
    ok(await title() === cam.label, 'мышь влево-вниз — «' + cam.label + '»');
    if (cam.off) {
      ok(await page("document.getElementById('ms').textContent") === cam.off, 'причина недоступности видна в середине: «' + cam.off + '»');
      await key('keyDown', 'Enter'); await wait(300);
      ok(shown() && !sent.length, 'недоступное не выполняется, селектор открыт');
      await key('keyDown', 'Escape'); await wait(200);
    } else {
      await key('keyDown', 'Enter'); await wait(400);
      ok(!shown() && sent.some((a) => a && a.type === 'start'), 'Enter — главному окну ушло «начать запись»');
    }

    // 9. Protocol — главное окно на экране
    main.hide(); await wait(200);
    await open(); await clickOn(0);
    ok(main.isVisible(), 'Protocol — главное окно на экране');

    // ─── то, что может сломаться (21.12.2026) ───
    const sels = () => byUrl(/selector\.html/).length;
    const visibleNow = () => !!(W() && W().isVisible() && W().getOpacity() > 0);
    // окно видно только после того, как страница нарисовала круг
    M._selector.press();
    ok(W() && W().isVisible() && W().getOpacity() === 0, 'в первый миг окно прозрачное (старый кадр не мелькнёт)');
    await wait(400);
    ok(W() && W().getOpacity() === 1, 'круг нарисован — окно видно');
    await key('keyDown', 'Escape'); await wait(150);

    // цифры без фокуса (в игре, 24.12.2026): заняты глобально, только пока Селектор на экране
    { const dig = () => [...GK.keys()].filter((a) => /(^|\+)(num)?[0-9]$/i.test(a));
      ok(!dig().length && !GK.has('Escape'), 'Селектор закрыт — цифры и Esc у игры');
      let hit = 0; GK.set('Alt+3', () => { hit++; });   // чужое сочетание с цифрой остаётся чужим
      await open();
      ok(['1', '2', '3', 'num2', 'Alt+2', 'Escape'].every((a) => GK.has(a)) && !GK.has('4'), 'открыт — заняты по числу действий: ' + dig().join(' '));
      const m0 = memoOn();
      GK.get('2')(); await wait(500);
      ok(!shown() && memoOn() !== m0, 'цифра мимо окна — выполнено (памятка)');
      ok(dig().join() === 'Alt+3' && !GK.has('Escape'), 'закрылся — свободны, «Alt+3» человека на месте');
      await open(); GK.get('Alt+2')(); await wait(500); ok(!shown() && memoOn() === m0, 'Alt+2 мимо окна — тоже');
      await open(); GK.get('Escape')(); await wait(200); ok(!shown() && memoOn() === m0, 'Esc мимо окна — закрыт, ничего не выполнено');
      GK.delete('Alt+3');
      // мышь и клавиши возвращаются сразу, кто бы ни спрятал окно (24.12.2026: щелчки забирались во всей системе до закрытия Protocol)
      const S = () => M._mouse._sent;
      for (const [how, go] of [['цифра', () => GK.get('2')()], ['окно спрятано напрямую', () => W().hide()], ['без фокуса', () => { W().isFocused = () => false; GK.get('2')(); }]]) {
        await open(); const taken = S().slice(-3).includes('G'); go(); await wait(300);
        const k = S().length, last = S()[k - 1]; await wait(1300);
        ok(taken && !shown() && last === 'S' && S().length === k && !dig().length, how + ': щелчки и цифры отданы сразу, помощнику больше ни слова');
        if (W()) delete W().isFocused;
      }
      await open(); ok(W().isFocusable(), 'после действий окно снова может взять фокус'); GK.get('Escape')(); await wait(200); }

    // Alt+цифра: цифра выполняет, системное меню не открывается (нажатие погашено в окне)
    await open(150);
    W().webContents.sendInputEvent({ type: 'keyDown', keyCode: '2', modifiers: ['alt'] }); await wait(450);
    ok(!shown() && memoOn(), 'Alt+2 — выполнено (памятка)');
    await open(); await key('keyDown', '2'); await wait(400);

    // автоповтор зажатой клавиши внутри окна — не выбор
    await open(); await toward(1);
    W().webContents.sendInputEvent({ type: 'keyDown', keyCode: 'G', modifiers: ['alt', 'isAutoRepeat'] }); await wait(100);
    ok(shown() && await title() === 'Памятка', 'автоповтор Alt+G в окне — селектор открыт, выбор на месте');
    await key('keyDown', 'Escape'); await wait(150);

    // окно не получило фокус (Windows не дала): второе нажатие закрывает и без отпускания, ничего не выполняя
    await open(); await toward(1);
    { const w = W(); w._noFocus = true; w.isFocused = () => false;
      M._selector.press(); await wait(400);
      ok(!shown() && !byUrl(/memo\.html/).some((x) => x.isVisible()), 'без фокуса: второе нажатие закрывает, выбранное не выполняется');
      await open(); M._selector.press(); await wait(300);
      ok(!shown(), 'без фокуса: второе нажатие без выбора — закрыто');
      w._noFocus = false; }
    byUrl(/memo\.html/).forEach((x) => x.hide());
    // оставленный селектор закрывается сам
    await open(); await page('window.__selectorIdle(600); 1'); await wait(1200);
    ok(!shown(), 'не трогали — закрылся сам (в жизни через 15 с)');
    await open(); await page('window.__selectorIdle(15000); 1'); await key('keyDown', 'Escape'); await wait(150);

    // Alt+H при открытом селекторе — селектор убран
    await open(); M.hideAllToggle(); await wait(250);
    ok(!shown(), 'Alt+H — селектор убран');
    M.hideAllToggle(); await wait(300);   // вернуть остальное

    // недоступное или неизвестное действие, присланное страницей, — селектор убран, ничего не выполнено
    await open();
    await page("window.selectorAPI.run('нет-такого'); 1"); await wait(250);
    ok(!shown(), 'неизвестное действие — селектор убран');

    // маленький экран: круг уменьшается, выбор направлением верный
    await open();
    W().setBounds({ x: 0, y: 0, width: 900, height: 480 }); await wait(300);
    const sc = await page('window.__selectorScale()');
    ok(sc < 1 && sc > 0.55, 'экран 900×480 — круг уменьшен (' + sc.toFixed(2) + ')');
    { const fitIn = await page("(function(){var b=document.getElementById('wrap').getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight&&b.left>=0&&b.right<=innerWidth})()");
      ok(fitIn, 'весь круг и подсказка на экране'); }
    await shot('small');
    { const a = ang(1), c = mid(); await move(0, 0);
      W().webContents.sendInputEvent({ type: 'mouseMove', x: c.x + Math.round(150 * sc * Math.cos(a)), y: c.y + Math.round(150 * sc * Math.sin(a)) }); await wait(80);
      ok(await title() === 'Памятка', 'уменьшенный круг — направление вправо-вниз выбирает «Памятка»'); }
    await key('keyDown', 'Escape'); await wait(150);
    await open(); { const b = W().getBounds(); ok(b.width === disp.width, 'следующее открытие — снова весь экран'); }
    await key('keyDown', 'Escape'); await wait(150);

    // страница упала, пока селектор спрятан, — следующее нажатие создаёт окно заново и работает
    W().webContents.forcefullyCrashRenderer(); await wait(600);
    ok(!W(), 'страница упала — окно убрано, а не оставлено');
    await open(1500);
    ok(visibleNow() && await title() === 'Селектор', 'следующее нажатие — новое окно, круг на экране');
    // страница упала, пока селектор на экране, — невидимого окна во весь экран не остаётся
    W().webContents.forcefullyCrashRenderer(); await wait(600);
    ok(!W() && sels() === 0, 'упала на экране — окна нет (мышь снова у игры)');

    // страница зависла — селектор не показывается невидимым, следующее нажатие создаёт новое окно
    await open(1500); await key('keyDown', 'Escape'); await wait(200);
    W().webContents.executeJavaScript('setTimeout(function(){ var t = Date.now(); while (Date.now() - t < 20000) {} }, 0); 1').catch(() => {});
    await wait(200);
    M._selector.press(); await wait(1300);
    ok(!visibleNow(), 'зависшая страница — окно так и не стало видимым и убрано');
    await open(1500);
    ok(visibleNow(), 'следующее нажатие — новое окно работает');
    await key('keyDown', 'Escape'); await wait(200);
    ok(sels() <= 1, 'окон селектора не больше одного (' + sels() + ')');

    // нагрузка: 40 открытий и закрытий подряд разными способами
    for (let i = 0; i < 40; i++) {
      M._selector.press(); await wait(40 + (i % 3) * 30);
      if (!W()) continue;
      const how = i % 4;
      if (how === 0) await key('keyDown', 'Escape');
      else if (how === 1) await key('keyUp', 'G');
      else if (how === 2) { M._selector.press(); await wait(200); }
      else { const c = mid(); W().webContents.sendInputEvent({ type: 'mouseUp', x: c.x, y: c.y, button: 'left', clickCount: 1 }); }
      await wait(30);
    }
    await wait(600);
    if (shown()) { await key('keyDown', 'Escape'); await wait(200); }
    ok(!visibleNow(), '40 открытий подряд — в конце селектор закрыт');
    ok(sels() <= 1, 'и окно одно');
    await open(); ok(visibleNow() && await title() === 'Селектор', 'после нагрузки открывается как надо');
    await key('keyDown', 'Escape'); await wait(200);

    // спрятанный без дела — окно освобождает память, следующее нажатие создаёт его заново
    await wait(3000);
    ok(!W() && sels() === 0, 'без дела 2,5 с (в жизни — 5 минут) — окно убрано');
    await open(1500); ok(visibleNow(), 'после этого открывается');
    await key('keyDown', 'Escape'); await wait(200);

    // 11а. «Зажать» клавишей: отпускание, которого окно не слышало, сообщает помощник (жалоба автора 24.12.2026)
    fs.writeFileSync(PKEY, '1'); M._selector.hotkey('Alt+G'); await wait(1300);
    ok(visibleNow(), '«Зажать»: пока Alt+G держат — на экране');
    fs.unlinkSync(PKEY); await wait(300);
    ok(!shown(), '«Зажать»: отпустили (окно не слышало) — закрылся');
    M._selector.hotkey('Alt+G'); await wait(700);
    ok(!shown(), '«Зажать»: нажали и сразу отпустили — не остался висеть');
    ipcMain.emit('set-selector-cfg', {}, { mode: 'press' });
    M._selector.hotkey('Alt+G'); await wait(900);
    ok(visibleNow(), '«Нажать»: отпустили — остаётся');
    M._selector.win().webContents.send('selector-press', { force: true }); await wait(300);
    ipcMain.emit('set-selector-cfg', {}, null);

    // 11б. Клавишу держат, а окно фокуса не получило (игра не отдала): автоповтор Windows — одно нажатие (жалоба автора 24.12.2026:
    // Селектор открывался и закрывался десятки раз в секунду, «пк сильно лагает»)
    for (const [mode, cold] of [['hold', false], ['hold', true], ['press', false]]) {
      ipcMain.emit('set-selector-cfg', {}, { mode });
      if (cold) M._selector.win().destroy();
      else { const w = W(); w._noFocus = true; w.isFocused = () => false; }
      let shows = 0, regs = 0; const gs = require('electron').globalShortcut, r0 = gs.register;
      const onShow = (e, w) => { w.on('show', () => shows++); if (cold) w.isFocused = () => false; };
      if (cold) app.on('browser-window-created', onShow); else W().on('show', () => shows++);
      gs.register = (...a) => { regs++; return r0(...a); };
      fs.writeFileSync(PKEY, '1');
      M._selector.hotkey('Alt+G'); await wait(500);
      for (let i = 0; i < 60; i++) { M._selector.hotkey('Alt+G'); await wait(33); }
      const tag = '«' + (mode === 'hold' ? 'Зажать' : 'Нажать') + '»' + (cold ? ', первое открытие' : '');
      ok(shows === 1 && visibleNow() && regs < 60, tag + ': клавишу держат 2,5 с — открылся один раз (показов ' + shows + ', занято клавиш ' + regs + ')');
      fs.unlinkSync(PKEY); await wait(300);
      if (mode === 'hold') ok(!shown(), tag + ': отпустили — закрылся');
      else { ok(visibleNow(), tag + ': отпустили — остаётся'); M._selector.hotkey('Alt+G'); await wait(300); ok(!shown(), tag + ': нажали ещё раз — закрылся'); }
      gs.register = r0; app.removeListener('browser-window-created', onShow);
    }
    // щёлкнули, а клавишу ещё держат — сам не открывается снова
    ipcMain.emit('set-selector-cfg', {}, null);
    fs.writeFileSync(PKEY, '1'); await wait(1400); M._selector.hotkey('Alt+G'); await wait(500);
    { const rep = setInterval(() => M._selector.hotkey('Alt+G'), 33); await wait(200); const was = shown(); await clickOn(2, 8); await wait(700); clearInterval(rep);
      ok(was, 'клавишу держат — Селектор на экране'); }
    ok(!shown(), 'закрыли щелчком, клавишу ещё держат — снова не открылся');
    fs.unlinkSync(PKEY); await wait(200);
    M._selector.hotkey('Alt+G'); fs.writeFileSync(PKEY, '1'); await wait(500); ok(shown(), 'отпустили и нажали снова — открылся'); fs.unlinkSync(PKEY); await wait(400);
    if (shown()) { M._selector.win().webContents.send('selector-press', { force: true }); await wait(300); }

    // 11в. На бегу зажат Shift — та же клавиша с Shift тоже открывает; другому действию она уступает
    { const gs = require('electron').globalShortcut;
      ok(gs.isRegistered('Alt+Shift+G'), 'Alt+Shift+G занята вместе с Alt+G — бег не мешает');
      ok(gs.register('Shift+Alt+G', () => {}), 'понадобилась другому действию — Селектор её отдаёт'); gs.unregister('Alt+Shift+G');
      ipcMain.emit('set-hotkeys', {}, { selector: 'Alt+J' }); await wait(500);
      ok(gs.isRegistered('Alt+Shift+J') && !gs.isRegistered('Alt+Shift+G'), 'клавишу Селектора сменили — сменилась и она');
      ipcMain.emit('set-hotkeys', {}, { selector: '' }); await wait(500);
      ok(!gs.isRegistered('Alt+Shift+J') && !gs.isRegistered('Alt+J'), 'клавишу убрали — обе свободны');
      ipcMain.emit('set-hotkeys', {}, { selector: 'Alt+G' }); await wait(500);
      M._selector.press(); await wait(600);
      ok(gs.isRegistered('Shift+1') && gs.isRegistered('Alt+Shift+1'), 'цифры при зажатом Shift — тоже Селектору');
      M._selector.win().webContents.send('selector-press', { force: true }); await wait(300);
      ok(!gs.isRegistered('Shift+1') && !gs.isRegistered('Alt+Shift+1'), 'закрылся — и они свободны'); }

    // 11г. Бег не прерывается (жалоба автора 24.12.2026 «персонаж останавливается»): окно открывается без фокуса и выходит вперёд, только
    // когда мышь пошла к действию; «Отпусканием» — не выходит вовсе
    { const S = M._mouse._sent, F = (k) => S.slice(k).filter((x) => x[0] === 'F'), memoOn = () => byUrl(/memo\.html/).some((w) => w.isVisible());
      if (W()) { W().destroy(); await wait(100); }   // без подставленного «фокус есть»
      let focused = 0; const onF = (e, w) => { if (w === W()) focused++; }; app.on('browser-window-focus', onF);
      const press = async () => { await wait(1350); fs.writeFileSync(PKEY, '1'); M._selector.hotkey('Alt+G'); await wait(900); };
      const letGo = async () => { try { fs.unlinkSync(PKEY); } catch (e) {} await wait(500); };
      let k = S.length; await press();
      ok(visibleNow() && focused === 0 && !F(k).length, '«Щелчком»: открылся — фокус остался у игры');
      await move(0, 0); await move(4, 3); ok(!F(k).length, 'мышь в середине — вперёд не выходит');
      await toward(1); ok(F(k).length === 1 && /^F\t-?\d+$/.test(F(k)[0]), 'мышь пошла к действию — помощника просят вывести окно вперёд');
      await toward(2); ok(F(k).length === 1, 'и один раз за открытие');
      await letGo(); ok(!shown() && !memoOn(), 'отпустили на действии — закрылся, ничего не выполнено');
      const lead = async (ms) => { const t0 = Date.now(); let at = 0; W().once('hide', () => { at = Date.now() - t0; }); W().webContents.sendInputEvent({ type: 'mouseDown', x: mid().x, y: mid().y - 160, button: 'left', clickCount: 1 }); W().webContents.sendInputEvent({ type: 'mouseUp', x: mid().x, y: mid().y - 160, button: 'left', clickCount: 1 }); if (ms) setTimeout(() => M._mouseEv.onFront(true), ms); await wait(600); return at; };
      await press(); { const a = await lead(60); ok(a >= 50 && a < 230, 'Protocol: сначала вперёд, потом действие (' + a + ' мс)'); } await letGo();
      await press(); { const a = await lead(0); ok(a >= 230 && a < 500, 'помощник молчит — ждём недолго (' + a + ' мс)'); } await letGo();
      ipcMain.emit('set-selector-cfg', {}, { pick: 'release' });
      if (W()) W().destroy(); await wait(100); focused = 0; k = S.length;
      await press(); ok(/Наведите и отпустите Alt\+G/.test(await hint()), '«Отпусканием»: подсказка — навести и отпустить');
      await toward(1); await shot('release'); await letGo();
      ok(!shown() && memoOn() && !F(k).length && focused === 0, '«Отпусканием»: отпустили на «Памятке» — открылась, фокус у игры не брали');
      await press(); await toward(1); await move(0, 0); await letGo(); ok(!shown() && memoOn(), 'вернули мышь в середину и отпустили — ничего');
      ipcMain.emit('set-selector-cfg', {}, { pick: 'release', view: 'edge' }); await press(); await move(600, 0); const was = await page("window.__selectorState().sel"); M._mouseEv.onRight(); await wait(250); const gone = !shown(); M._selector.hotkey('Alt+G'); await letGo();
      ok(was != null && gone && !shown() && memoOn(), '«У края»: повели к действию, ПКМ — закрылся, клавишу отпустили — ничего не выполнено'); ipcMain.emit('set-selector-cfg', {}, { pick: 'release' });
      await press(); await toward(1); await letGo(); ok(!memoOn(), 'ещё раз — памятка спрятана');
      app.removeListener('browser-window-focus', onF);
      // помощник клавиш отпускания не видит (игра от имени администратора): судим по автоповтору
      ipcMain.emit('set-selector-cfg', {}, null); await wait(1400);
      M._selector.hotkey('Alt+G'); await wait(300);
      const rep = setInterval(() => M._selector.hotkey('Alt+G'), 33); await wait(1500); ok(shown(), 'отпускания не видно, повторы идут — на экране');
      clearInterval(rep); await wait(1100); ok(!shown(), 'повторы кончились — закрылся'); }

    // 12. Колёсико мыши (по умолчанию у новой установки): события — те, что шлёт помощник (system/mouse_hold.js)
    await ui("localStorage.setItem('lumenHotkeys', JSON.stringify({selector:'MouseMiddle'})); 1");
    main.webContents.reload(); await wait(2500);
    for (let i = 0; i < 30 && !M._mouse.ready(); i++) await wait(100);
    ok(M._mouse.running() && M._mouse.ready(), 'Селектор на колёсике — помощник мыши запущен и готов');
    const EV = M._mouseEv;
    // точка экрана в физических пикселях (так их шлёт помощник): от середины окна селектора на dx, dy
    const phys = (dx, dy) => { const b = W().getBounds(); const q = { x: b.x + Math.round(b.width / 2) + dx, y: b.y + Math.round(b.height / 2) + dy }; return screen.dipToScreenPoint ? screen.dipToScreenPoint(q) : q; };
    const wheelTo = async (i) => { const a = ang(i); let p = phys(0, 0); EV.onMove(p.x, p.y); await wait(50); p = phys(Math.round(160 * Math.cos(a)), Math.round(160 * Math.sin(a))); EV.onMove(p.x, p.y); await wait(120); };
    EV.onDown('explorer', 'Проводник'); await wait(500);
    ok(!shown(), 'колёсико не над игрой — Селектор не открывается');
    EV.onUp(); await wait(100);
    EV.onDown('Discord', '#общий', 'chrome', 'GTA5 — видео'); await wait(500); ok(!visibleNow(), 'впереди Discord, под курсором браузер — не открывается'); EV.onUp();
    EV.onDown('Discord', '#общий', 'GTA5', 'Majestic Multiplayer'); await wait(900); ok(visibleNow(), 'впереди Discord, а курсор над игрой — открывается'); EV.onUp(); await wait(500);
    EV.onDown(path.basename(process.execPath, '.exe'), 'Protocol'); await wait(1200);
    ok(visibleNow(), 'колёсико над самим Protocol — открывается: можно попробовать без игры'); EV.onUp(); await wait(300);
    ipcMain.emit('set-selector-cfg', {}, { wheel: 'any' });
    EV.onDown('explorer', 'Проводник'); await wait(700); ok(visibleNow(), '«Везде» — и над другой программой'); EV.onUp(); await wait(300);
    ipcMain.emit('set-selector-cfg', {}, null);
    EV.onDown('GTA5', 'Grand Theft Auto V'); await wait(1200);
    ok(visibleNow(), 'колёсико над игрой — Селектор на экране');
    ok(/отпустите колёсико/.test(await hint()), 'подсказка: «отпустите колёсико» — закрыть');
    await shot('wheel');
    { const b = W().getBounds(), c = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }, q = screen.dipToScreenPoint ? screen.dipToScreenPoint(c) : c, S = M._mouse._sent;
      ok(S.lastIndexOf('G') > S.lastIndexOf('S') && S.filter((x) => x[0] === 'P').pop() === 'P\t' + Math.round(q.x) + '\t' + Math.round(q.y), 'на экране: щелчки игре не отдаются, курсор — в середину круга'); }
    await wheelTo(1);
    ok(await title() === 'Памятка', 'курсор вправо-вниз (по точкам помощника) — «Памятка»');
    EV.onUp(); await wait(500);
    ok(M._mouse._sent[M._mouse._sent.length - 1] === 'S', 'закрылся — мышь снова у игры');
    { const k = M._mouse._sent.length; ipcMain.emit('set-selector-cfg', {}, { at: 'cursor' }); EV.onDown('GTA5', ''); await wait(700); ok(!M._mouse._sent.slice(k).some((x) => x[0] === 'P'), '«У курсора» — курсор не переставляется');
      EV.onRight(); await wait(200); ok(!shown(), 'правая кнопка — закрыть'); EV.onUp(); ipcMain.emit('set-selector-cfg', {}, null); }
    ok(!shown() && !byUrl(/memo\.html/).some((w) => w.isVisible()), 'отпустили колёсико на «Памятке» — закрылся, ничего не выполнено');
    // щелчок при зажатом колёсике — от помощника (окну Windows его может не отдать)
    const wheelClick = async (i) => { await wheelTo(i); const a = ang(i), p = phys(Math.round(160 * Math.cos(a)), Math.round(160 * Math.sin(a))); EV.onClick(p.x, p.y); await wait(700); EV.onUp(); await wait(200); };
    EV.onDown('GTA5', ''); await wait(700); await wheelClick(1);
    ok(!shown() && byUrl(/memo\.html/).some((w) => w.isVisible()), 'колёсико зажато, щелчок по «Памятке» — открылась');
    // макрос через колёсико — путь автора 24.12.2026 («в чате ничего не происходит»)
    try { fs.unlinkSync(PLOG); } catch (e) {}
    ipcMain.emit('set-selector-macros', {}, { list: [{ id: 'my1fpec1fy', name: '', lines: [{ t: '/me достал жетон' }] }] }); ipcMain.emit('set-selector-items', {}, ['main', 'm:my1fpec1fy']);
    EV.onDown('GTA5', ''); await wait(700);
    { const p = phys(0, 120); EV.onMove(p.x, p.y - 30); EV.onMove(p.x, p.y); await wait(80); EV.onClick(p.x, p.y); await wait(1500); EV.onUp(); }
    ok(fs.readFileSync(PLOG, 'utf8').trim().split('\n').join('|') === 'K84|T/me достал жетон|K13' && sent.some((x) => x && x.type === 'macro-done' && x.ok), 'колёсико, щелчок по макросу — строка ушла в чат, итог — в настройки');
    ipcMain.emit('set-selector-items', {}, null); ipcMain.emit('set-selector-macros', {}, null);
    ipcMain.emit('set-selector-cfg', {}, { mode: 'press' });
    EV.onDown('GTA5', ''); await wait(500); EV.onUp(); await wait(300);
    ok(visibleNow(), '«Нажать» колёсиком: отпустили — остаётся');
    EV.onDown('', 'Protocol'); await wait(300); EV.onUp();
    ok(!shown(), '«Нажать» колёсиком: ещё раз — закрылся');
    ipcMain.emit('set-selector-cfg', {}, null);
    EV.onDown('GTA5_Enhanced', ''); await wait(700); await wheelClick(1);
    ok(!byUrl(/memo\.html/).some((w) => w.isVisible()), 'ещё раз — памятка спрятана');
    // отпустили, ничего не выбрав, — закрыто, сколько ни держали (Селектор живёт, только пока колёсико зажато)
    EV.onDown('', 'Majestic Multiplayer (v1.0)'); await wait(700);
    ok(visibleNow(), 'окно игры узнано по названию');
    EV.onUp(); await wait(300);
    ok(!shown(), 'отпустили сразу, ничего не выбрав, — Селектор закрыт');
    // отпустили раньше, чем окно открылось, — не открывается вовсе
    W().destroy(); await wait(100);
    EV.onDown('GTA5', ''); EV.onUp(); await wait(1500);
    ok(!visibleNow(), 'отпустили, пока окно грузилось, — Селектор так и не открылся');
    // средняя кнопка внутри окна (страница видит её как щелчок) — не закрывает
    EV.onDown('GTA5', ''); await wait(700);
    { const c = mid(); W().webContents.sendInputEvent({ type: 'mouseDown', x: c.x, y: c.y, button: 'middle', clickCount: 1 }); W().webContents.sendInputEvent({ type: 'mouseUp', x: c.x, y: c.y, button: 'middle', clickCount: 1 }); }
    await wait(250);
    ok(visibleNow(), 'средняя кнопка внутри окна — Селектор остаётся');
    EV.onUp(); await wait(300);
    // помощник упал посреди зажатого колёсика — «отпущено», Селектор не остаётся висеть, помощник поднят снова
    EV.onDown('GTA5', ''); await wait(700);
    M._mouse._proc().kill(); await wait(400);
    ok(!shown(), 'помощник упал при зажатом колёсике — Селектор закрыт');
    await wait(1400);
    ok(M._mouse.running(), 'помощник мыши поднят снова');
    // выбор действий: убрали и переставили — в круге только выбранные, по порядку
    ipcMain.emit('set-selector-items', {}, ['cam', 'нет-такого', 'main']); await wait(100);
    ok(M._selector.items().map((x) => x.id).join() === 'cam,main', 'свой набор действий — по порядку, неизвестное отброшено');
    EV.onDown('GTA5', ''); await wait(800);
    ok(await page("document.querySelectorAll('.seg').length") === 2 && /1–2/.test(await hint()), 'в круге 2 кружка, подсказка «1–2»');
    await shot('two');
    EV.onUp(); await wait(300);
    // остальные действия — по желанию: каждое из списка есть в main.js и что-то делает
    const ACT = require('../ui/selector_look.js').ACTIONS.map((a) => a[0]);
    for (let i = 0; i < ACT.length; i += 10) { ipcMain.emit('set-selector-items', {}, ACT.slice(i, i + 10)); ok(M._selector.items().map((x) => x.id).join() === ACT.slice(i, i + 10).join() && M._selector.items().every((x) => x.label && x.icon), 'по желанию: ' + M._selector.items().map((x) => x.label).join(', ')); }
    // десятое действие — клавиша 0, и мимо окна тоже
    { ipcMain.emit('set-selector-items', {}, ACT.slice(3, 12).concat('memo', 'main')); await open(700); const m = memoOn();
      ok(M._selector.items().length === 10 && GK.has('0') && GK.has('num0') && /1–9, 0/.test(await hint()), 'действий не больше десяти, у десятого — 0');
      GK.get('0')(); await wait(500); ok(!shown() && memoOn() !== m && !GK.has('0'), '0 выполняет десятое и освобождается'); if (memoOn()) { ipcMain.emit('memo-open', {}, false); await wait(150); } }
    const doIt = async (id) => { ipcMain.emit('set-selector-items', {}, [id]); await open(700); await key('keyDown', '1'); await wait(700); };
    const spec = () => ui("(document.querySelector('.crumbs .cur') || {}).textContent || ''");
    await doIt('note'); ok(!shown() && byUrl(/sticker\.html/).length === 1, 'новая заметка'); byUrl(/sticker\.html/).forEach((w) => w.close());
    await doIt('focus'); ok(M._selector.items()[0].on === true, 'фокус игры включился'); await doIt('focus'); ok(!M._selector.items()[0].on, 'и снялся');
    await doIt('ai'); ok(byUrl(/ai-overlay\.html/).some((w) => w.isVisible()), 'быстрый ИИ'); byUrl(/ai-overlay\.html/).forEach((w) => w.hide());
    await doIt('p:report'); ok(/Рапорт/.test(await spec()), 'страница «Рапорт»: ' + await spec());
    await doIt('p:uk'); ok(/Уголовный/.test(await ui("document.querySelector('.main').textContent.slice(0, 300)")), 'Уголовный кодекс');
    ipcMain.emit('set-selector-items', {}, ['stage']); ok(!!M._selector.items()[0].off, 'этап Bodycam без записи — недоступен');
    ipcMain.emit('set-selector-items', {}, []); await wait(100);
    ok(M._selector.items().length === 3, 'пустой набор — снова все три');
    await ui("localStorage.setItem('lumenSelector', JSON.stringify(['memo','subs'])); 1");
    main.webContents.reload(); await wait(2500);
    ok(M._selector.items().map((x) => x.id).join() === 'memo,subs', 'набор из настроек доходит до Селектора при запуске');
    await ui("localStorage.removeItem('lumenSelector'); 1");
    main.webContents.reload(); await wait(2500);

    // 13. Alt+G человек уже отдал другому действию — Селектор на колёсике, остальные клавиши на месте
    await ui("localStorage.setItem('lumenHotkeys', JSON.stringify({memo:'Alt+G', overlay:'Alt+W'})); 1");
    main.webContents.reload(); await wait(2500);
    { const hk = JSON.parse(await ui("localStorage.getItem('lumenHotkeys')"));
      ok(hk.memo === 'Alt+G' && hk.selector === 'MouseMiddle' && hk.overlay === 'Alt+W' && hk.hideAll === 'Alt+H', 'обновление: у Селектора колёсико, Alt+G памятки и остальные клавиши как были'); }
    await ui("localStorage.removeItem('lumenHotkeys'); 1");
    main.webContents.reload(); await wait(2500);
    { const hk = JSON.parse(await ui("localStorage.getItem('lumenHotkeys')"));
      ok(hk.selector === 'MouseMiddle', 'новая установка — Селектор на колёсике'); }
    log.push('  (клавиши: настоящим вводом ' + viaInput + ', сообщением ' + viaMsg + ')');
    // 14. окно селектора без ошибок
    ok(errs.length === 0, 'ошибок в окне селектора нет' + (errs.length ? ': ' + errs.join(' | ') : ''));

    // 15. Protocol закрыли — спрятанный селектор не держит приложение
    // (если бы селектор держал приложение, до выхода дело бы не дошло — итог по запасному таймеру)
    const w0 = W();
    const t = setTimeout(() => { ok(false, 'Protocol закрыли — приложение не вышло (селектор держит?)'); finish(); }, 4000);
    app.once('will-quit', (e) => { e.preventDefault(); clearTimeout(t); ok(!w0 || w0.isDestroyed(), 'Protocol закрыли — окна селектора нет, приложение выходит'); finish(); });
    main.close();
    return;
  } catch (e) { ok(false, 'сбой проверки: ' + (e && e.stack || e)); }
  finish();
});

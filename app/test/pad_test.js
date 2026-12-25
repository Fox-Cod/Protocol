/**
 * Ввод текста в Селекторе (25.12.2026, просьба игрока): Tab — записать имя и статик с документов; открыл снова — записанное ждёт.
 *
 *   npm run test:pad        (настоящий main.js, невидимый рабочий стол; SHOT=<папка> — снимки)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const el = require('electron'), { app, BrowserWindow, globalShortcut, ipcMain } = el;
el.desktopCapturer.getSources = async () => [];
const copied = []; el.clipboard.writeText = async (t) => { copied.push(t); };   // настоящий буфер — человека, его не трогаем
const GK = new Map();
globalShortcut.register = (a, f) => { if (GK.has(a)) return false; GK.set(a, f); return true; };
globalShortcut.unregister = (a) => { GK.delete(a); }; globalShortcut.unregisterAll = () => GK.clear(); globalShortcut.isRegistered = (a) => GK.has(a);
const UD = path.join(os.tmpdir(), 'protocol_pad_' + process.pid), SHOT = process.env.SHOT;
fs.mkdirSync(path.join(UD, 'lad'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'lad'), PROTOCOL_MOUSE_DRY: '1' });
process.chdir(path.join(__dirname, '..')); app.setAppPath(path.join(__dirname, '..'));
const M = require('../main.js'), S = M._selector, LOOK = require('../ui/selector_look.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let fails = 0; const ok = (c, m) => { console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + m); if (!c) fails++; };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 150000);
const js = (c) => S.win().webContents.executeJavaScript(c).catch((e) => { throw new Error('в окне не выполнилось: ' + String(c).slice(0, 200) + ' — ' + e.message.slice(0, 80)); });
const rows = () => js("Array.from(document.querySelectorAll('#pl li:not(.bye)')).map(function(l){return Array.from(l.querySelectorAll('b,u')).map(function(e){return e.textContent}).join('+')}).join('|')");
const ev = (type, k, mod) => S.win().webContents.sendInputEvent({ type, keyCode: k, modifiers: mod || [] });
const key = async (k, mod) => { ev('keyDown', k, mod); if (k === 'Enter') ev('char', k, mod); ev('keyUp', k, mod); await wait(120); };
const type = async (t) => { S.win().webContents.insertText(t); await until(async () => (await js("document.getElementById('pq').value")).includes(t), 2000); };
const writing = () => js("document.body.classList.contains('writing')");
const val = () => js("document.getElementById('pq').value");
const shot = async (n) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await js("document.body.style.background='linear-gradient(#5b5570,#6d6a66 45%,#4a4d52)';1"); await wait(250); await S.win().webContents.capturePage(); fs.writeFileSync(path.join(SHOT, n + '.png'), (await S.win().webContents.capturePage()).resize({ width: 1200 }).toPNG()); };
// щелчок так, как его присылает помощник мыши: точкой экрана
const click = async (sel) => { const p = await js(`(function(){var r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`); S.win().webContents.send('selector-click', { x: p[0], y: p[1] }); await wait(120); };
app.whenReady().then(async () => { try {
  const main = () => BrowserWindow.getAllWindows().find((w) => /lumen\.html/.test(w.webContents.getURL()));
  await until(() => main() && main().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const open = async () => { if (S.shown()) { S.close(); await wait(150); } const up = () => S.shown() && S.win().getOpacity() === 1; for (let i = 0; i < 4; i++) { S.press(true); if (await until(up)) break; if (S.shown()) S.close(); await wait(200); } await wait(60); };   // под нагрузкой окно могло не нарисоваться — нажать ещё раз
  const enter = () => S.win().webContents.send('selector-key', { type: 'down', key: 'Tab', code: 'Tab' });
  const pad = async () => { await open(); enter(); await until(writing); await wait(300); };
  const strip = () => js("document.body.classList.contains('strip')?Array.from(document.querySelectorAll('#ps [data-copy]')).map(function(e){return e.textContent}).join('|'):null");
  const gone = () => until(() => !S.shown(), 1500);
  // что считается статиком
  const w0 = async (t) => js(`(function(){var p=window.SelectorPad,t=p.tidy(${JSON.stringify(t)}),s=p.split(t);return t+' / '+s.name+' / '+s.id})()`);

  console.log('записать:');
  ok(!LOOK.ACTIONS.some((a) => a[0] === 'pad') && S.items().length === 3, 'действия в круге для этого нет');
  await open(); ok(await strip() === '' && /Записать имя или #статик.*Tab/.test(await js("document.getElementById('ps').textContent")), 'пусто — вверху подсказка, чем записать'); await shot('0-first');
  ok(GK.has('Tab') && GK.has('Shift+Tab'), 'Tab занят, и на бегу с Shift, пока Селектор открыт'); S.close(); await wait(80); ok(!GK.has('Tab'), 'закрыт — свободен');
  const n0 = BrowserWindow.getAllWindows().length;
  await open(); GK.get('Tab')(); await until(writing); await wait(300);
  ok(S.shown() && await writing() && await js("document.activeElement.id") === 'pq' && await js("getComputedStyle(document.getElementById('wrap')).visibility") === 'hidden', 'Tab — Селектор на экране, вместо круга строка ввода');
  ok(BrowserWindow.getAllWindows().length === n0, 'своего окна нет');
  ok(S.win().isFocused() && !GK.has('1') && !GK.has('num1') && !GK.has('Shift+1') && GK.has('Escape'), 'окно в фокусе; цифры отданы вводу, Esc закрывает');
  const g = await js("(function(){var r=document.getElementById('pad').getBoundingClientRect();return [r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,r.bottom/innerHeight]})()");
  ok(g[0] && g[1] < 0.25, 'строка вверху экрана — документ посередине не закрыт (до ' + Math.round(g[1] * 100) + ' % высоты)');
  await shot('1-empty');
  S.release(); S.win().webContents.send('selector-key', { type: 'up', key: 'g', code: 'KeyG' }); await wait(150); ok(S.shown() && await writing(), 'отпустили колёсико или клавишу — пишется дальше');
  for (const c of '149') { ev('keyDown', c); ev('char', c); ev('keyUp', c); } await wait(150); ok(await val() === '149' && S.shown(), 'цифры печатаются, а не выбирают действие');
  await js("document.getElementById('pq').value='';1"); await type('14920  Иван Петров'); await key('Enter');
  ok(await gone(), 'Enter — записано, Селектор ушёл, фокус в игре');
  await pad(); ok(await rows() === 'Иван Петров+#14920' && await val() === '', 'в списке — имя и статик порознь, «#» дописан сам');
  await type('Анна Ли №305'); await key('Enter', ['shift']); ok(S.shown() && await rows() === 'Анна Ли+#305|Иван Петров+#14920' && await val() === '', 'Shift+Enter — записать и писать дальше; новое сверху');
  await key('Enter'); ok(await gone(), 'пустой Enter — обратно в игру');
  const T = [['#14920', '#14920 /  / #14920'], ['14920', '#14920 /  / #14920'], ['Ivan Petrov # 14920', 'Ivan Petrov #14920 / Ivan Petrov / #14920'], ['паспорт 123456', 'паспорт 123456 / паспорт 123456 / '], ['Иван 25 лет', 'Иван 25 лет / Иван 25 лет / '], ['Иван 14920 красная машина', 'Иван #14920 красная машина / Иван красная машина / #14920'], ['дом 12 кв 7', 'дом 12 кв 7 / дом 12 кв 7 / ']];
  await open(); const bad = []; for (const [a, b] of T) { const r = await w0(a); if (r !== b) bad.push(a + ' → ' + r); } ok(!bad.length, 'статик узнаётся, прочие числа не трогаются' + (bad.length ? ': ' + bad.join(' | ') : ''));

  console.log('взять записанное:');
  await open(); await until(async () => (await strip()) !== null, 2000); ok(await strip() === 'Анна Ли|#305|Иван Петров|#14920' && await js("document.querySelectorAll('.seg').length") === 3 && !(await writing()), 'открыли Селектор — записанное уже ждёт вверху, круг на месте'); await shot('2-strip');
  { const c = innerMid(), t = await js("(function(){var r=document.querySelectorAll('#ps [data-copy]')[3].getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()"); S.win().webContents.send('selector-move', c); S.win().webContents.send('selector-move', { x: c.x, y: c.y - 200 }); await wait(40);
    S.win().webContents.send('selector-move', t); await wait(60); ok(await js("window.__selectorState().sel") === null && await js("(document.querySelector('#ps .hot')||{}).textContent") === '#14920', 'мышь на записи — действие в её стороне не выбрано');
    S.win().webContents.send('selector-click', t); await wait(100); ok(copied.join() === '#14920' && /Скопировано: #14920/.test(await js("document.getElementById('ps').textContent")) && await gone(), 'щелчок по статику — скопирован он, Селектор закрылся'); copied.length = 0; }
  await open(); await click('#ps kbd'); ok(await until(writing, 1000) && S.shown(), 'щелчок по «Tab» — тоже ввод'); S.close(); await wait(80);
  await pad(); await shot('3-rows'); ok(await js("(function(){var h=document.getElementById('ph'),b=document.getElementById('pad').getBoundingClientRect();return /записать.*скопировать/.test(h.textContent)&&h.scrollWidth<=h.clientWidth&&b.width<=innerHeight/1080*275})()"), 'подсказка на месте и помещается, окошко маленькое'); await click('#pl li:nth-child(2) u'); ok(copied.join() === '#14920' && /Скопировано: #14920/.test(await js("document.getElementById('ph').textContent")), 'щелчок по статику — в буфере только он');
  await click('#pl li:nth-child(1) b'); ok(copied.length === 1 && await gone(), 'и Селектор закрылся сам');
  await pad(); await click('#pl li:nth-child(1) b'); ok(copied[1] === 'Анна Ли' && await gone(), 'щелчок по имени — только имя');
  await pad(); await click('#pl li:nth-child(1) s'); ok(await rows() === 'Иван Петров+#14920' && S.shown() && copied.length === 2, '✕ — запись удалена, ввод открыт'); await until(() => js("!document.querySelector('#pl .bye')"), 1000);
  { await type('Раз #1'); await key('Enter', ['shift']); await type('Два #2'); await key('Enter', ['shift']); const p = await js("[1,2].map(function(k){var r=document.querySelector('#pl li:nth-child('+k+') s').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})");
    await js("window.__bye=0;new MutationObserver(function(){window.__bye=Math.max(window.__bye,document.querySelectorAll('#pl li.bye').length)}).observe(document.getElementById('pl'),{subtree:true,attributes:true});1");
    p.forEach((x) => S.win().webContents.send('selector-click', x)); await until(async () => await js('window.__bye') === 2, 1000); const seen = await js("window.__bye===2&&getComputedStyle(document.querySelector('#pl li')).transitionProperty.indexOf('height')>=0");
    ok(!(await js("(function(){var l=document.getElementById('pl');return l.offsetHeight>l.clientHeight||getComputedStyle(l).overflowX!=='hidden'})()")), 'полосы прокрутки вбок не появляется');
    ok(seen && await rows() === 'Иван Петров+#14920' && await until(() => js("document.querySelectorAll('#pl li').length===1"), 1000), 'строка уезжает на глазах; две подряд — убраны обе и только они'); }
  // ✕ под настоящей мышью: пока он поворачивается, а строка уезжает, полос прокрутки быть не должно ни в одном кадре (жалоба автора, дважды)
  { const watch = () => js("window.__sb=[];window.__f=0;(function t(){var l=document.getElementById('pl');window.__f++;if(l.children.length&&l.children.length<4&&(l.scrollHeight>l.clientHeight||l.scrollWidth>l.clientWidth||l.offsetWidth>l.clientWidth||l.offsetHeight>l.clientHeight))window.__sb.push([l.children.length,l.scrollWidth-l.clientWidth,l.scrollHeight-l.clientHeight,l.offsetWidth-l.clientWidth].join('/'));if(window.__f<3000)requestAnimationFrame(t)})();1");
    const over = async (k) => { const p = await js("(function(){var r=document.querySelector('#pl li:nth-child(" + k + ") s').getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()"); S.win().webContents.sendInputEvent({ type: 'mouseMove', x: p[0], y: p[1] }); return p; };
    await watch(); const hov = []; for (const n of [1, 2, 3]) { if (n > 1) { await type('Строка #' + n); await key('Enter', ['shift']); } for (let k = n; k >= 1; k--) { await over(k); await wait(170); hov.push(await js("document.querySelector('#pl li:nth-child(" + k + ")').matches(':has(s:hover)')")); } S.win().webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 }); await wait(170); }
    for (let i = 0; i < 2; i++) { const p = await over(1); await wait(60); S.win().webContents.send('selector-click', { x: p[0], y: p[1] }); await wait(280); }
    const r = await js('({f:window.__f,b:window.__sb.slice(0,3)})'); await js('window.__f=9999;1'); ok(hov.every(Boolean) && r.f > 30 && !r.b.length && await rows() === 'Иван Петров+#14920', '✕ под мышью и удаление: полос прокрутки нет ни в одном из ' + r.f + ' кадров' + (r.b.length ? ' — ' + r.b.join(' ') : '')); }
  await type('14920 Иван Петров'); await key('Enter', ['shift']); ok(await rows() === 'Иван Петров+#14920', 'та же запись второй раз — не двоится');
  await type('<img src=x onerror=alert(1)> «Ёж»'); await key('Enter', ['shift']); ok(!(await js("!!document.querySelector('#pl img')")) && /^<img/.test(await rows()), 'разметка — обычным текстом');
  await click('#pc'); ok(await rows() !== '' && /Стереть/.test(await js("document.getElementById('pc').textContent")), '«Очистить» — сначала переспрашивает'); await wait(150); await click('#pc'); ok(await rows() === '', 'второй раз — стёрто');

  console.log('закрыть и вернуться:');
  await type('черновик'); await key('Escape'); ok(await gone(), 'Esc — закрыт');
  await open(); ok(!(await writing()) && GK.has('1') && await js("getComputedStyle(document.getElementById('wrap')).visibility") === 'visible', 'открыли снова — круг, цифры опять выбирают');
  GK.get('Tab')(); await until(writing); await wait(200); ok(await val() === 'черновик', 'снова Tab — недописанное на месте');
  ev('keyDown', 'Tab', ['isAutoRepeat']); await key('Tab'); ok(S.shown() && await val() === 'черновик' && await js("document.activeElement.id") === 'pq', 'Tab ещё держат или нажали снова — ввод на месте');
  S.press(true); ok(await gone(), 'клавиша Селектора ещё раз — закрыт');
  await pad(); S.win().webContents.send('selector-click', { x: 20, y: 20 }); ok(await gone(), 'щелчок мимо — закрыт');
  await pad(); S.win().webContents.sendInputEvent({ type: 'mouseDown', x: 600, y: 300, button: 'right', clickCount: 1 }); ok(await gone(), 'правая кнопка — закрыт');
  await main().webContents.executeJavaScript("localStorage.setItem('lumenPad', JSON.stringify([{t:'Анна Ли #305',at:1}])); 1"); await wait(200);
  { ipcMain.emit('set-selector-cfg', {}, { mode: 'hold', pick: 'release' }); await wait(100); await open(); const t = await js("(function(){var r=document.querySelector('#ps u').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()"); S.win().webContents.send('selector-move', innerMid()); S.win().webContents.send('selector-move', t); await wait(80); S.release(); await wait(80);
    ok(copied[copied.length - 1] === '#305' && await gone(), '«Отпусканием»: отпустили на статике — скопирован'); await open(); GK.get('Tab')(); await until(writing); S.release(); await wait(150); ok(S.shown() && await writing() && await until(() => S.win().isFocused(), 1500), 'и ввод после отпускания колёсика остаётся'); S.close(); }
  { ipcMain.emit('set-selector-cfg', {}, { padKey: 'ctrl' }); await open(); const c = GK.has('Ctrl+Enter') && !GK.has('Tab'); GK.get('Ctrl+Enter')(); const c2 = await until(writing, 1000); S.close(); await wait(80);
    ipcMain.emit('set-selector-cfg', {}, { padKey: 'space' }); await open(); const p = GK.has('Space') && !GK.has('Tab') && /Пробел/.test(await js("document.getElementById('ps').textContent")); S.win().webContents.send('selector-key', { type: 'down', key: ' ', code: 'Space' }); ok(c && c2 && p && await until(writing, 1000), 'клавиша на выбор: Ctrl+Enter, Пробел'); S.close(); await wait(80);
    const W = LOOK.writeKey, C = LOOK.clean; ok(W(C({}), 'Alt+G').id === 'space' && W(C({ mode: 'press' }), 'Alt+G').id === 'tab' && W(C({}), 'MouseMiddle').id === 'tab', 'Селектор держат на клавише с Alt — вместо Tab Пробел'); }
  ipcMain.emit('set-selector-cfg', {}, { pad: false }); await open(); ok(await strip() === null && !GK.has('Tab'), 'выключено в настройках — ни полоски, ни клавиши'); S.close(); ipcMain.emit('set-selector-cfg', {}, null); await wait(100);

  console.log('список и хранилище:');
  await main().webContents.executeJavaScript("localStorage.setItem('lumenPad', JSON.stringify([{t:'из копии',at:1},5,null,{t:7},{at:3}])); 1"); await wait(300);
  await pad(); ok(await rows() === 'из копии', 'строки из копии — сразу, чужое отброшено'); S.close();
  await main().webContents.executeJavaScript("localStorage.setItem('lumenPad', '{битое'); 1"); await wait(300); await pad(); ok(await rows() === '', 'битое — пусто, без ошибки'); S.close();
  await main().webContents.executeJavaScript("localStorage.setItem('lumenPad', JSON.stringify(Array.from({length:30},function(x,i){return {t:'Константин Константинопольский-Задунайский '+i+' и ещё длинная примета #'+(1000+i),at:Date.now()}}))); 1"); await wait(300);
  const wrong = [], bare = [];
  for (const [view] of LOOK.VIEWS) for (const size of ['auto', 'xs', 'xl']) for (const wh of [null, [900, 480], [2560, 1440]]) {
    ipcMain.emit('set-selector-cfg', {}, { view, size }); await open(); if (wh) S.win().setBounds({ x: 0, y: 0, width: wh[0], height: wh[1] }); await wait(60); { const chk = () => js("(function(){var p=document.getElementById('ps').getBoundingClientRect(),o=[],s=document.body.classList.contains('strip');if(!s)return 'нет полоски';if(p.left<0||p.top<0||p.right>innerWidth||p.bottom>innerHeight)o.push('полоска вылезла');[].forEach.call(document.querySelectorAll('.seg span,#cam,#text,#hint'),function(e){if(e.offsetParent===null)return;var r=e.getBoundingClientRect();if(r.width&&Math.min(r.right,p.right)-Math.max(r.left,p.left)>1&&Math.min(r.bottom,p.bottom)-Math.max(r.top,p.top)>1)o.push('на '+(e.id||'кружке'))});return o.join()})()"); let b = ''; await until(async () => !(b = await chk()), 1000); if (b) bare.push([view, size, wh] + ' ' + b); } enter(); await until(writing, 1000); await wait(30);
    const r = await js("(function(){var p=document.getElementById('pad').getBoundingClientRect(),l=document.getElementById('pl'),o=[];if(p.left<0||p.top<0||p.right>innerWidth||p.bottom>innerHeight)o.push('вылез '+[p.left,p.top,p.right,p.bottom].map(Math.round));if(l.scrollWidth>l.clientWidth+1)o.push('шире списка');if(parseFloat(getComputedStyle(l).height)>91)o.push('высокий');[].forEach.call(l.querySelectorAll('li'),function(li){if(li.querySelector('s').getBoundingClientRect().right>p.right)o.push('✕ за краем')});return o.join()})()"); if (r) wrong.push([view, size, wh] + ' ' + r);
  }
  ok(!wrong.length, 'длинные записи: всё на экране во всех видах и размерах' + (wrong.length ? ': ' + wrong.slice(0, 3).join(' | ') : ''));
  ok(!bare.length, 'полоска видна во всех видах и размерах и ничего не закрывает' + (bare.length ? ' — ' + bare.length + ': ' + bare.slice(0, 5).join(' | ') : ''));
  ipcMain.emit('set-selector-cfg', {}, null); await pad(); await shot('4-many'); await type('недописанное'); ipcMain.emit('reset-app-state', { sender: main().webContents }); await wait(200);
  ok(!S.win(), 'сброс — недописанное не осталось');
  await pad(); ok(await val() === '', 'после сброса — чистая строка');
  main().close(); ok(await until(() => BrowserWindow.getAllWindows().length === 0, 4000), 'Protocol закрыли — Селектор его не держит');
  } catch (e) { console.log('ОШИБКА', e && e.stack || e); fails++; }
  console.log(fails ? '\nПРОВАЛОВ: ' + fails : '\nввод текста в Селекторе: всё в порядке'); app.exit(fails ? 1 : 0);
});
function innerMid() { const b = S.win().getBounds(); return { x: Math.round(b.width / 2), y: Math.round(b.height / 2) }; }
app.on('will-quit', (e) => { e.preventDefault(); setTimeout(() => { try { fs.rmSync(UD, { recursive: true, force: true }); } catch (x) {} app.exit(fails ? 1 : 0); }, 800); });

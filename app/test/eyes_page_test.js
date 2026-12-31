/**
 * «Очевидец» в окне: настройки, помощник — только во время записи, прочитанное отмечает этапы.
 *   npm run test:eyes      (настоящий main.js, невидимый рабочий стол; экран не снимается, строки подставлены, имена выдуманы; SHOT=<папка>)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const UD = path.join(os.tmpdir(), 'protocol_eyespage_' + process.pid), SHOT = process.env.SHOT;
fs.mkdirSync(path.join(UD, 'local'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(path.join(__dirname, '..')); app.setAppPath(path.join(__dirname, '..'));
// помощник настоящий не нужен: считаем только запуски и остановки
const cp = require('child_process'), { EventEmitter } = require('events'), real = cp.spawn, eyes = [];
cp.spawn = function (f, a, o) {
  if (!/protocol_eyes\.exe$/i.test(String(f))) return real.call(cp, f, a, o);
  const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stdout.setEncoding = () => {}; p.stdin = new EventEmitter(); p.said = []; p.stdin.write = (s) => { p.said.push(s.trim().replace(/\t/g, ' ')); }; p.exitCode = null; p.kill = () => {};
  p.stdin.end = () => { p.exitCode = 0; setTimeout(() => p.emit('exit', 0), 5); }; eyes.push(p); return p;
};
require('../main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 100000);
const hook = (ch, f) => { try { ipcMain.removeHandler(ch); } catch (e) {} ipcMain.handle(ch, (e, a) => f(a)); };

app.whenReady().then(async () => { try {
  const win = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => win() && win().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = win(), ui = (c) => main.webContents.executeJavaScript(c);
  const errs = []; main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  const full = await ui('window.winAPI.bodycamStatus()');
  hook('voice-available', () => ({ ok: true, supported: true })); hook('bodycam-status', () => Object.assign({}, full, { installed: true, bytes: 1, models: ['gigaam-v3'], root: 'C:\\X' })); hook('voice-models', () => []);
  hook('voice-start', () => ({ ok: true, device: 'cpu', known: {} })); hook('voice-stop', () => ({ ok: true }));
  await ui("localStorage.setItem('lumenBodycamIntro','1');localStorage.setItem('lumenDevHooks','1');localStorage.setItem('lumenServer','orlando');1");
  const page = async (w, h) => { main.setSize(w, h); await main.loadFile(path.join(__dirname, '..', 'lumen.html')); const nav = "[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Bodycam')===0})[0]"; await until(() => ui('!!' + nav).catch(() => false)); await wait(500); await ui(nav + '.click();1'); await wait(600);
    await ui("(function(){var b=[].filter.call(document.querySelectorAll('.modal button'),function(b){return /Понятно/.test(b.textContent)})[0];b&&b.click()})()"); await wait(200);
    await ui("(function(){var b=[].filter.call(document.querySelectorAll('.bcpage .cxghost'),function(b){return /^Настройки/.test(b.textContent)})[0];b&&b.click()})()"); await wait(400);
    return until(() => ui("!!document.querySelector('.bxeyes')"), 2500); };
  const shot = async (n) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); for (const th of ['dark', 'light']) { await ui(`document.documentElement.setAttribute('data-theme','${th}');1`); await wait(350); for (let k = 0; k < 4; k++) try { fs.writeFileSync(path.join(SHOT, n + '-' + th + '.png'), (await main.webContents.capturePage()).toPNG()); break; } catch (e) { await wait(400); } } await ui("document.documentElement.setAttribute('data-theme','dark');1"); };
  const sw = () => ui("document.querySelector('.bxeyes .sw').classList.contains('on')"), text = () => ui("document.querySelector('.bxeyes').textContent");
  const send = (m) => main.webContents.send('game-eyes', m); let cue = null; ipcMain.on('scene-push', (e, d) => { cue = d; });

  console.log('«Очевидец» в настройках:');
  ok(await page(1040, 720) && !(await sw()), 'есть, по умолчанию выключена');
  await ui('window.__bcDev.t0(Date.now());window.__bcDev.on(true);1'); await wait(300);
  ok(!eyes.length, 'запись идёт, а настройка выключена — помощник не запускается');
  const eyePage = async () => { await ui("document.querySelector('.cxmbtn').click();1"); await wait(120); await ui("document.querySelector('[data-m=eyes]').click();1"); };   // «Ещё» → «Очевидец»
  ok(await until(() => ui("!document.querySelector('.cxsheet')"), 2000), 'запись началась — настройки закрылись: звук и модель уже не поменять');
  await eyePage(); ok(await until(() => ui("!!document.querySelector('.bxeyes')&&!document.querySelector('.bxmores')"), 2000), '«Ещё» → «Очевидец» открывает «Очевидец» посреди записи'); await wait(300);
  await ui("document.querySelector('.bxeyes .sw').click();1"); await wait(300); ok(!eyes.length && await sw() && /Обязательно, как в чате/.test(await text()), 'включили, а ника нет — не читает и говорит, что вписать');
  await ui("(function(){var i=document.querySelector('.bxeyi');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Пётр Пробный');i.dispatchEvent(new Event('input',{bubbles:true}))})()"); ok(await until(() => eyes.length === 1, 3000), 'вписали ник — запустился'); await wait(150);
  ok(/имена латиницей/.test(await text()), 'имя русскими буквами — подсказка, что в чате латиница');
  send({ state: 'away' }); await wait(150); ok(/Ждёт игру/.test(await text()), 'игра не впереди — так и написано'); await shot('1-away');
  send({ state: 'nolang' }); await wait(150); ok(/нет распознавания русского/.test(await text()), 'нет языка в Windows — сказано, что сделать'); await shot('2-nolang');

  console.log('чтение отмечает этапы:');
  const steps = () => ui("window.__bcDev.brain().state().steps.filter(function(s){return s.done}).map(function(s){return s.src}).join('|')");
  const say = async (kind, lines, at) => { send({ kind, lines, shot: 3, read: 120, at }); await wait(60); };
  const t = Date.now(), old = '[111] Пётр Пробный достал ID карту из кармана у [222]';
  await ui(`window.__bcDev.t0(${t});1`);
  await say('C', [old], t + 1000); await say('C', [old], t + 3000); await say('C', [old], t + 5000); await say('C', [old], t + 7000);
  ok(!(await steps()), 'висевшее в чате до записи — не этап');
  await say('C', [old, 'Пётр Пробный [111] снял с пояса наручники и надел их на Ивана Тестова [222]'], t + 9000); await wait(250);
  const s1 = await steps(); ok(/наручники/.test(s1) && s1.split('|').length === 1, 'надел наручники — этап отмечен: ' + s1);
  ok(/2 строки чата, 123 мс/.test(await text()), 'в настройках видно, сколько прочитано и за сколько'); await shot('3-on');
  send({ state: 'away' }); await wait(150); ok(/Ждёт игру.*Последнее чтение: 2 строки чата, 123 мс/.test(await text()), 'вернулся из игры в Protocol — последнее чтение видно');
  if (SHOT) { await ui("document.querySelector('.cxshx').click();1"); await wait(500); for (const w of [860, 1040, 1280]) { main.setSize(w, 720); await wait(300); await shot('5-live-' + w); } main.setSize(1040, 720); await eyePage(); await until(() => ui("!!document.querySelector('[data-eye=big]')"), 2000); await wait(1200); }
  await say('C', [old, 'Анна Чужая [333] прощупала верхнюю и нижнюю части тела у Олега Другова [444]'], t + 11000); ok(await steps() === s1, 'чужой обыск рядом — мимо');

  console.log('настройки на ходу:');
  const eye = async (k) => { await ui(`document.querySelector('[data-eye=${k}]').click();1`); await wait(150); }, last = () => eyes[0].said[eyes[0].said.length - 1], on = (k) => ui(`document.querySelector('[data-eye=${k}]').classList.contains('on')`), off = (k) => ui(`document.querySelector('[data-eye=${k}]').disabled`);
  ok(last() === 'S 1500 CN 0 0' && await ui("document.querySelectorAll('.bxch.on').length===11&&/Как быстро замечать/.test(document.querySelector('.cxshb').textContent)"), 'сперва — всё и обычно: ' + last());
  await eye('slow'); await eye('big'); ok(last() === 'S 3000 CN 1 0', 'реже и крупный чат — помощник знает сразу, без перезапуска: ' + last());
  await eye('note'); ok(last() === 'S 3000 C 1 0' && await off('badge') && !(await off('ident')), 'только чат — удостоверение отметить не с чего, и это видно');
  await eye('chat'); ok(await on('chat'), 'последнее выключить нельзя'); await eye('note'); await eye('chat');
  ok(last() === 'S 3000 N 1 0' && await off('ident') && await off('deliver') && !(await off('badge')), 'только уведомления — без ID-карты и доставки'); await eye('chat');
  await eye('search'); ok(!(await on('search')), 'обыск не отмечать');
  const mineSearch = 'Пётр Пробный [111] прощупал верхнюю и нижнюю части тела у Ивана Тестова [222]';
  await say('C', [old, mineSearch], t + 12000); ok(await steps() === s1, 'обыск снят — в этапы не попал');
  await say('C', [old, mineSearch, 'Пётр Пробный [111] достал ID карту из кармана у Ивана Тестова [222]'], t + 12500); ok(await steps() !== s1, 'остальное отмечается: ' + await steps());
  await wait(200); ok(cue && cue.eyes && /ID-карта проверена/.test(cue.eyes.text) && !/обыск/.test(cue.eyes.text), 'поверх игры уходит, что отмечено: ' + (cue && cue.eyes && cue.eyes.text));
  const over0 = await ui("(function(){var b=document.querySelector('.cxshb');return b.scrollHeight-b.clientHeight})()"); ok(over0 <= 1, 'страница «Очевидца» в 1040×720 без прокрутки' + (over0 > 1 ? ': лишних ' + over0 + ' px' : '')); await shot('6-full');

  console.log('запись кончилась, выключение, сохранение:');
  await eye('video'); send({ state: 'away' }); await wait(150);
  ok(last() === 'S 3000 CN 1 1' && /Ждёт видео/.test(await text()) && await ui("document.querySelector('.bxeyi').value") === '', '«Проверить на видео» — помощник читает и видео, имя своё: ' + last());
  ok(await ui("(function(){var b=document.querySelector('.cxshb');return b.scrollHeight-b.clientHeight})()") <= 1, 'и тут без прокрутки'); await shot('7-video');
  await say('C', ['Джон Другой [555] снял с пояса наручники и надел их на Кого Угодно [666]'], Date.now()); await eye('video');
  ok(last() === 'S 3000 CN 1 0' && await ui("document.querySelector('.bxeyi').value") === 'Пётр Пробный' && await ui("localStorage.getItem('lumenBodycamEyesName')") === 'Пётр Пробный', 'выключили — снова только игра и своё имя');
  const s2 = await steps(); await ui('window.__bcDev.on(false);1'); await wait(250); ok(eyes[0].exitCode === 0, 'запись остановлена — помощник закрыт');
  await say('C', ['Пётр Пробный [111] прощупал верхнюю и нижнюю части тела у Ивана Тестова [222]'], t + 13000); ok(await steps() === s2, 'после записи ничего не отмечается');
  const over = [];
  for (const [w, h] of [[700, 560], [1040, 720], [1500, 900]]) { if (!(await page(w, h))) { over.push(w + ': вкладка не открылась'); continue; }
    const o = await ui("(function(){var p=document.querySelector('.bxeyes'),R=p.getBoundingClientRect(),o=[];[].forEach.call(p.querySelectorAll('button,input,span,i,div'),function(e){var b=e.getBoundingClientRect();if(b.width&&(b.right>R.right+1||b.left<R.left-1))o.push(e.className||e.tagName)});var i=p.querySelector('.bxeyi').getBoundingClientRect();if(i.width<120)o.push('поле имени '+i.width);var q=p.parentElement;if(q.scrollWidth>q.clientWidth+1)o.push('шире панели');[].forEach.call(document.querySelectorAll('.main'),function(m){if(m.scrollWidth>m.clientWidth+1)o.push('страница шире окна')});return o.join(', ')})()"); if (o) over.push(w + ': ' + o); if (w !== 1500) await shot('4-' + w); }
  ok(!over.length, 'ничего не вылезает от 700 до 1500' + (over.length ? ' — ' + over.join(' | ') : ''));
  ok(await sw() && await ui("document.querySelector('.bxeyi').value") === 'Пётр Пробный', 'после перезапуска окна настройка и имя на месте');
  await ui('window.__bcDev.t0(Date.now());window.__bcDev.on(true);1'); ok(await until(() => eyes.length === 2, 3000), 'новая запись — запускается сам');
  await until(() => ui("!!document.querySelector('.cxmbtn')"), 2000); await wait(300); await eyePage(); await until(() => ui("!!document.querySelector('.bxeyes .sw')"), 2000);
  await ui("document.querySelector('.bxeyes .sw').click();1"); await wait(250); ok(eyes[1].exitCode === 0 && !(await sw()), 'выключили посреди записи — закрыт сразу');

  console.log('ник обязателен:');
  let starts = 0; hook('voice-start', () => { starts++; return { ok: true, device: 'cpu', known: {} }; });
  const bcpage = async (w, h) => { main.setSize(w, h); await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await until(() => ui("!!document.querySelector('.navitem')").catch(() => false), 8000);
    await ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Bodycam')===0})[0].click();1"); return until(() => ui("!!document.querySelector('.cxstart')&&!document.querySelector('.cxstart').disabled"), 6000); };
  const btnT = (t) => ui(`(function(){var b=[].filter.call(document.querySelectorAll('.modal button'),function(b){return b.textContent.trim()==='${t}'})[0];if(!b||b.disabled)return false;b.click();return true})()`);
  await ui("localStorage.setItem('lumenBodycamEyes','1');localStorage.setItem('lumenBodycamEyesName','');1"); await bcpage(1040, 720);
  await ui("document.querySelector('.cxstart').click();1"); await wait(400);
  ok(!starts && await ui("/игровой ник/.test((document.querySelector('.modal')||{}).textContent||'')&&document.querySelector('.modal .bxeyi').placeholder==='Lee Meller'"), 'Очевидец включён, ника нет — запись не началась, спрашивает ник'); await wait(500); await shot('8-ask');
  ok(!(await btnT('Начать запись')) && !starts, 'пустой ник — «Начать запись» не нажимается');
  await ui("(function(){var i=document.querySelector('.modal .bxeyi');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'John Carter');i.dispatchEvent(new Event('input',{bubbles:true}))})()"); await wait(150);
  ok(await btnT('Начать запись') && await until(() => starts === 1, 3000) && await ui("localStorage.getItem('lumenBodycamEyesName')==='John Carter'&&localStorage.getItem('lumenBodycamEyes')==='1'"), 'вписали — запись пошла, ник и Очевидец сохранены');
  await bcpage(1040, 720); await ui("document.querySelector('.cxstart').click();1"); ok(await until(() => starts === 2, 3000) && await ui("!document.querySelector('.modal')"), 'в следующий раз не спрашивает');
  await ui("localStorage.setItem('lumenBodycamEyesName','');1"); await bcpage(700, 560); await ui("document.querySelector('.cxstart').click();1"); await wait(400);
  ok(await btnT('Без Очевидца') && await until(() => starts === 3, 3000) && await ui("localStorage.getItem('lumenBodycamEyes')==='0'"), '«Без Очевидца» — выключен, обычная запись пошла');
  await bcpage(1040, 720); await ui("localStorage.setItem('lumenVoiceSplit','full');1"); await bcpage(1040, 720);
  await ui("[].filter.call(document.querySelectorAll('.bcpage .cxghost'),function(b){return /^Настройки/.test(b.textContent)})[0].click();1"); await until(() => ui("!!document.querySelector('.bxrecs')"), 3000); await shot('9-rec');
  ok(await ui("(function(t){return /Очевидец/.test(t)&&!/голосам/.test(t)})(document.querySelector('.bxrecs').textContent)"), 'в настройках — чего не хватает до рекомендуемого; деление реплик не советуем');
  await ui("document.querySelector('.bxrecs button').click();1"); await wait(300);
  ok(await ui("localStorage.getItem('lumenVoiceSplit')==='full'&&localStorage.getItem('lumenBodycamEyes')==='1'&&document.querySelector('.bxrecs').className==='bxrecs ok'"), '«Включить» — всё рекомендуемое включено, деление реплик — как выбрал человек'); await shot('10-rec-on');
  const over9 = await ui("(function(){var b=document.querySelector('.cxshb');return b.scrollHeight-b.clientHeight})()"); ok(over9 <= 1, 'и всё без прокрутки в 1040×720' + (over9 > 1 ? ": лишних " + over9 : ""));
  ok(!errs.length, 'ошибок в окне нет' + (errs.length ? ': ' + errs.slice(0, 2).join(' | ').slice(0, 300) : ''));
  } catch (e) { bad++; console.log('ОШИБКА', e && e.stack || e); }
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : '«Очевидец» в окне: всё в порядке'); app.exit(bad ? 1 : 0);
});
app.on('will-quit', (e) => { e.preventDefault(); setTimeout(() => { try { fs.rmSync(UD, { recursive: true, force: true }); } catch (x) {} app.exit(bad ? 1 : 0); }, 600); });

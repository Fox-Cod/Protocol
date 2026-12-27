/**
 * Вкладка Bodycam для новичка: мало кнопок на виду, остальное — в «Ещё» с пояснениями (27.12.2026).
 *   npm run test:simplepage   (настоящий main.js, невидимый рабочий стол; реплики подложены, микрофон не открывается; SHOT=<папка>)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const UD = path.join(os.tmpdir(), 'protocol_simplepage_' + process.pid), SHOT = process.env.SHOT;
fs.mkdirSync(path.join(UD, 'local'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(path.join(__dirname, '..')); app.setAppPath(path.join(__dirname, '..'));
require('../main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 60000);
const hook = (ch, f) => { try { ipcMain.removeHandler(ch); } catch (e) {} ipcMain.handle(ch, (e, a) => f(a)); };

app.whenReady().then(async () => { try {
  const win = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => win() && win().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = win(), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  const full = await ui('window.winAPI.bodycamStatus()');
  hook('voice-available', () => ({ ok: true, supported: true })); hook('bodycam-status', () => Object.assign({}, full, { installed: true, bytes: 900e6, models: ['gigaam-v3'] }));
  hook('voice-start', async () => ({ ok: true, device: 'cpu', known: {} })); hook('voice-stop', () => ({ ok: true }));
  await ui("localStorage.setItem('lumenBodycamIntro','1');localStorage.setItem('lumenDevHooks','1');localStorage.setItem('lumenServer','orlando');1");
  main.setSize(1040, 720); await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await until(() => ui("!!document.querySelector('.navitem')"), 8000);
  await ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Bodycam')===0})[0].click();1");
  ok(await until(() => ui("!!(window.__bcDev&&window.__bcDev.brain())"), 6000), 'вкладка открылась');
  let n = 0; const say = async (t, track) => { n++; await ui(`(function(){var d=window.__bcDev;d.brain().feed({n:${n},track:'${track || 'you'}',spk:${track ? "'S2'" : 'undefined'},t0:${n * 5},t1:${n * 5 + 3},text:${JSON.stringify(t)},sure:true});d.tick()})()`); await wait(120); };
  const T = (s) => ui(`[].map.call(document.querySelectorAll('${s}'),function(x){return x.textContent.trim()}).join(' | ')`);
  const tab = (t) => ui(`(function(){var b=[].filter.call(document.querySelectorAll('.bcpage button'),function(b){return b.textContent.trim().indexOf('${t}')===0})[0];if(b)b.click();return !!b})()`).then(async (r) => { await wait(250); return r; });
  const shot = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); for (const th of ['dark', 'light']) { await ui(`document.documentElement.setAttribute('data-theme','${th}');1`); await wait(350); for (let k = 0, g = 0; k < 6 && g < 2; k++) try { const p = (await main.webContents.capturePage()).toPNG(); if (++g === 2) fs.writeFileSync(path.join(SHOT, name + '-' + th + '.png'), p); await wait(200); } catch (e) { await wait(400); } } };
  hook('game-eyes', () => ({ ok: true }));
  const btns = () => ui("[].filter.call(document.querySelectorAll('.cxready button,.cxhead button'),function(b){return b.offsetParent&&!b.classList.contains('bxref')&&!b.closest('[aria-hidden=true]')&&!b.closest('.cxmenu')}).map(function(b){return b.textContent.trim()})");
  const menu = async () => { await ui("document.querySelector('.cxmbtn').click();1"); await wait(150); return T('.cxmenu b'); }, item = async (k) => { await ui(`document.querySelector('[data-m=${k}]').click();1`); await wait(200); };
  const esc = () => ui("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));1").then(() => wait(150));
  // невидимое окно кадров не рисует: размер не меняется, а появление застывает на середине. Снимок своего окна заставляет его рисовать
  const frame = async () => { for (let k = 0; k < 8; k++) { try { await main.webContents.capturePage(); } catch (e) {} if (await ui("document.visibilityState==='visible'&&Math.abs(innerWidth-"+main.getContentSize()[0]+")<2&&!document.getAnimations().some(function(a){var t=a.effect&&a.effect.getComputedTiming();return a.playState==='running'&&t&&isFinite(t.endTime)})")) return; await wait(120); } };
  const inside = async () => { await frame(); return inside0(); }, inside0 = () => ui("(function(){var r=document.querySelector('.cxmenu').getBoundingClientRect(),p=document.querySelector('.bcpage').getBoundingClientRect(),x=[].every.call(document.querySelectorAll('.cxmenu button'),function(b){var q=b.getBoundingClientRect(),e=document.elementFromPoint(q.left+12,q.top+q.height/2);return e&&b.contains(e)});return x&&r.left>=p.left-1&&r.right<=p.right+1&&r.top>=0&&r.bottom<=innerHeight})()");
  await main.webContents.executeJavaScript("(function(){var b=[].filter.call(document.querySelectorAll('.modal button'),function(b){return /Понятно/.test(b.textContent)})[0];b&&b.click()})()"); await wait(200);

  console.log('до записи:');
  let b = await btns(); ok(b.length <= 7, 'кнопок на виду ' + b.length + ': ' + b.join(' | ')); const P = await T('.cxready > p'); ok(/Этапы по.*ПК ст\.17.*Звук не уходит с компьютера/.test(P) && !/ПК ст\.17/.test(await T('.cxordin')), 'под заголовком — прежний текст, статья порядка названа один раз');
  ok(/Обычное задержание.*этапов 9/.test(await T('.cxord')) && !(await ui("document.querySelector('.cxchips').offsetHeight&&getComputedStyle(document.querySelector('.cxchips')).visibility!=='hidden'")), 'порядок — одной строкой: ' + await T('.cxord')); await shot('1-ready');
  ok(await ui("(function(){var a=document.querySelector('.cxord').getBoundingClientRect(),b=document.querySelector('.cxmark').getBoundingClientRect();return b.top-a.bottom>=8&&getComputedStyle(document.querySelector('.cxord')).backgroundImage!=='none'})()"), 'строка порядка — кнопка с фоном, к рамке под ней не прилипает');
  await ui("document.querySelector('.cxord').click();1"); await wait(600); ok(await ui("getComputedStyle(document.querySelector('.cxchips')).visibility==='visible'&&document.querySelectorAll('.cxchips span').length===9"), 'щелчок — этапы, сроки, кого задерживаете'); await shot('2-order');
  await ui("document.querySelectorAll('.cxordin .bxchoice button')[1].click();1"); await wait(500); await ui("document.querySelector('.cxord').click();1"); await wait(400); ok(/Задержание: госслужащий/.test(await T('.cxord')), 'режим виден и в свёрнутой строке');
  await ui("document.querySelectorAll('.cxordin .bxchoice button')[0].click();1"); await wait(200);
  let m = await menu(); ok(/На двоих.*Текст прав/.test(m) && await inside(), '«Ещё»: ' + m); await shot('3-ready-menu'); await esc(); ok(await until(() => ui("!document.querySelector('.cxmenu')"), 1500) && await ui("!!document.querySelector('.cxready')"), 'Escape закрывает меню, а не Protocol');

  console.log('во время записи:');
  // клавиши назначены — кнопки шире
  await ui("localStorage.setItem('lumenHotkeys',JSON.stringify({stage:'Alt+E',voiceStop:'Alt+Shift+S'}));1"); await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await until(() => ui("!!document.querySelector('.navitem')").catch(() => false), 8000);
  await ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Bodycam')===0})[0].click();1"); await until(() => ui("!!(window.__bcDev&&window.__bcDev.brain()&&document.querySelector('.cxready'))"), 6000); await wait(300);
  await ui('window.__bcDev.t0(Date.now()-60000);window.__bcDev.on(true);1'); await wait(200);
  // скрин автора: длинное название этапа — «Ещё» отрывалась от остальных кнопок и её меню уходило под боковую панель
  await ui("(function(){var d=window.__bcDev,b=d.brain();b.stage(1);b.stage(2);d.tick()})()"); await wait(250);
  for (const w of [860, 1040]) { main.setSize(w, 720); await frame(); const l = await T('.cxnow'); await menu(); ok(l.length > 25 && await inside() && await ui("(function(){var k=[].map.call(document.querySelector('.cxacts').children,function(x){var r=x.getBoundingClientRect();return r.top+r.height/2});return Math.max.apply(0,k)-Math.min.apply(0,k)<3})()"), w + ': «' + l + '» — кнопки вместе, меню внутри вкладки'); if (w === 1040) await shot('8-long'); await ui("document.querySelector('.cxmbg').click();1"); await wait(150); }
  await ui("(function(){var d=window.__bcDev,b=d.brain();b.stageBack();b.stageBack();d.tick()})()"); await wait(150);
  await say('Руки за спину. Вы задержаны за нападение на сотрудника.'); await say('Да за что?!', 'around');
  b = await btns(); ok(await ui("document.querySelectorAll('.cxsg.cur').length") === 1, 'текущий этап на полоске — один'); ok(b.length <= 4 && /^Сделано/.test(b[0]) && /^Стоп/.test(b[2]), 'на виду только: ' + b.join(' | ')); await shot('4-live');
  m = await menu(); ok(/Госслужащий.*По ордеру.*На двоих.*Очевидец/.test(m) && await inside(), '«Ещё»: ' + m); await shot('5-live-menu');
  await item('gov'); ok(await ui('window.__bcDev.brain().state().mode.gov') && /Режим: госслужащий/.test(await T('.cxmbtn')), 'госслужащий включён, и это видно на кнопке: ' + await T('.cxmbtn'));
  await item('gov'); ok(!(await ui('window.__bcDev.brain().state().mode.gov')) && await T('.cxmbtn') === 'Ещё', 'второй щелчок выключает');
  await item('eyes'); ok(await until(() => ui("!!document.querySelector('.cxsheet.eyes,.cxsheet .bxeyes')"), 2000) && !(await ui("!!document.querySelector('.cxmenu')")), '«Очевидец» открывает свою страницу, меню закрылось'); await esc(); await until(() => ui("!document.querySelector('.cxsheet')"), 2000);
  ok(await tab('Подробнее') && await until(() => ui("document.querySelectorAll('.cxshtabs button').length===4"), 2000), '«Подробнее о сцене» — четыре вкладки'); await esc(); await until(() => ui("!document.querySelector('.cxsheet')"), 2000);
  for (const mode of ['', 'warrant']) for (const [w, h] of [[700, 560], [780, 640], [860, 640], [940, 700], [1500, 900], [1040, 720]]) { main.setSize(w, h); await frame(); await ui(`window.__bcDev.brain().setMode({gov:${!!mode},warrant:${!!mode}});window.__bcDev.tick();1`); await wait(150); const row = await ui("(function(){var a=document.querySelector('.cxacts'),k=[].map.call(a.children,function(x){var r=x.getBoundingClientRect();return Math.round(r.top+r.height/2)}),p=document.querySelector('.cxhead').getBoundingClientRect(),m=a.lastElementChild.getBoundingClientRect();return Math.max.apply(0,k)-Math.min.apply(0,k)<3&&p.right-m.right<20})()"); ok(row, w + (mode ? ', оба режима' : '') + ': кнопки вместе, «Ещё» справа'); await menu(); if (mode && w === 780) await shot('7-mode'); const o = await inside() && await ui("(function(){var p=document.querySelector('.cxhead').getBoundingClientRect();return [].every.call(document.querySelectorAll('.cxhead .cxrow>*'),function(x){var r=x.getBoundingClientRect();return r.right<=p.right+1&&r.left>=p.left-1})})()"); ok(o, w + '×' + h + (mode ? ', оба режима' : '') + ': шапка и меню помещаются'); await ui("document.querySelector('.cxmbg').click();1"); await wait(120); }
  await ui("window.__bcDev.brain().setMode({gov:false,warrant:false});window.__bcDev.tick();1"); await wait(150);

  console.log('после «Стоп»:');
  await ui('window.__bcDev.on(false);window.__bcDev.tick();1'); await until(() => ui("!!document.querySelector('.cxres')"), 3000);
  b = await btns(); ok(b.length <= 2, 'на виду: ' + b.join(' | ')); await shot('6-review');
  m = await menu(); ok(/Настройки.*Сбросить сцену/.test(m), '«Ещё»: ' + m); await item('reset'); ok(/Точно сбросить/.test(await T('.cxmenu b')) && await ui("!!document.querySelector('.cxres')"), 'сброс переспрашивает');
  await item('reset'); ok(await until(() => ui("!!document.querySelector('.cxready')"), 2000) && !(await ui("!!document.querySelector('.cxmenu')")), 'второе нажатие — сцена стёрта');
  ok(!errs.length, 'ошибок на странице нет', errs.slice(0, 3));
} catch (e) { bad++; console.log('  ПРОВАЛ  ' + (e && e.stack || e)); }
console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'всё прошло'); try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {} app.exit(bad ? 1 : 0); });

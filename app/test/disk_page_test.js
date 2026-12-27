/**
 * «На диске» в настройках и «Диск» в Bodycam (25.12.2026, просьба автора): что скачано, что можно скачать, что убрать — и ничего не налезает.
 *   npm run test:disk        (настоящий main.js, невидимый рабочий стол; ответы о диске подставлены, ничего не скачивается и не удаляется; SHOT=<папка>)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const UD = path.join(os.tmpdir(), 'protocol_disk_' + process.pid), SHOT = process.env.SHOT;
fs.mkdirSync(path.join(UD, 'local'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1' });
delete process.env.PROTOCOL_VOICE_ENV; delete process.env.PROTOCOL_BODYCAM_DIR;
process.chdir(path.join(__dirname, '..')); app.setAppPath(path.join(__dirname, '..'));
require('../main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 110000);
const GB = 1073741824, MB = 1048576, ROOT = 'C:\\Users\\ОченьДлинноеИмяПользователя\\AppData\\Local\\Protocol\\Voice';
let full = null, bst = null, pst = null, models = [];
const calls = [];
const set = (on) => {
  bst = Object.assign({}, full, on ? { installed: true, custom: true, root: ROOT, free: 16.6 * GB, bytes: 4.6 * GB, voice: 0.8 * GB, whisper: 160 * MB, cuda: false, leftover: 300 * MB, models: ['gigaam-v3'] } : { installed: false, custom: false, root: ROOT, free: 16.6 * GB, bytes: 0, voice: 0, whisper: 0, cuda: false, leftover: 0, models: [] });
  models = on ? [{ dir: 'bodycam:gigaam-v3', id: 'gigaam-v3', name: 'gigaam', bytes: 230 * MB, partial: false }, { dir: 'bodycam:large-v3-turbo', id: 'large-v3-turbo', name: 'turbo', bytes: 700 * MB, partial: true }] : [];
  pst = { supported: true, ready: on, bytes: on ? 0.8 * GB : 0, dl: 270 * MB, disk: 0.8 * GB, free: 16.6 * GB, root: ROOT, custom: on, env: on, speakers: [], gpu: { nvidia: true }, details: null, live: { supported: true, ready: false, dl: 2.5 * GB, disk: 2.6 * GB, free: 16.6 * GB, bytes: 0, voices: [] } };
};
const hook = (ch, f) => { try { ipcMain.removeHandler(ch); } catch (e) {} ipcMain.handle(ch, (e, a) => f(a)); };

app.whenReady().then(async () => { try {
  const win = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => win() && win().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = win(), ui = (c) => main.webContents.executeJavaScript(c);
  const errs = []; main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  full = await ui('window.winAPI.bodycamStatus()');
  if (!full.sizes) { console.log('  Bodycam не в этой сборке — пропущено'); app.exit(0); return; }
  set(true);
  hook('voice-available', () => ({ ok: bst.installed, supported: true })); hook('bodycam-status', () => bst); hook('voice-models', () => models); hook('persona-status', () => pst);
  for (const [ch, name] of [['bodycam-add-model', 'model'], ['bodycam-install', 'install'], ['persona-install', 'voice'], ['persona-drop', 'drop'], ['bodycam-remove', 'remove'], ['voice-model-delete', 'del'], ['bodycam-choose-dir', 'dir'], ['bodycam-drop', 'free']]) hook(ch, (a) => { calls.push(name + ':' + (a && typeof a === 'object' ? a.engine || a.model || '' : a === undefined ? '' : a)); return name === 'dir' ? { ok: false, cancelled: true } : { ok: true, freed: 1 }; });
  await ui("localStorage.setItem('lumenVoiceExp','1');localStorage.setItem('lumenVoiceIntro','1');localStorage.setItem('lumenBodycamIntro','1');1");
  const page = async (w, h) => { main.setSize(w, h); await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await until(() => ui("!!document.querySelector('.navitem')").catch(() => false)); await wait(500);
    await ui("(function(){if(document.querySelector('.settile'))return;var b=[].filter.call(document.querySelectorAll('.footbtn'),function(b){return b.title==='Настройки'})[0];b&&b.click()})()"); await until(() => ui("!!document.querySelector('.settile')"), 3000); await ui("[].filter.call(document.querySelectorAll('.settile'),function(b){return /Данные/.test(b.textContent)})[0].click();1"); await until(() => ui("!!document.querySelector('.sdk')"), 4000); await until(() => ui("document.querySelectorAll('.sdkr').length>2")); await wait(350); };
  const rows = () => ui("[].map.call(document.querySelectorAll('.sdkr'),function(r){return r.querySelector('b').firstChild.textContent.trim()+'|'+r.querySelector('em').textContent+'|'+r.querySelector('.sz').textContent+'|'+[].map.call(r.querySelectorAll('button'),function(b){return b.textContent.trim()}).join('+')})");
  const click = async (name, text) => { const r = await ui(`(function(){var r=[].filter.call(document.querySelectorAll('.sdkr'),function(r){return r.querySelector('b').textContent.indexOf(${JSON.stringify(name)})===0})[0],b=r&&[].filter.call(r.querySelectorAll('button'),function(b){return b.textContent.trim()===${JSON.stringify(text)}})[0];if(b)b.click();return !!b})()`); await wait(150); return r; };
  // налезания: соседние куски строки не пересекаются, ничего не вылезает из строки и страницы
  const over = (sel, kids) => ui(`(function(){var o=[];[].forEach.call(document.querySelectorAll('${sel}'),function(r){var R=r.getBoundingClientRect(),k=[].filter.call(r.querySelectorAll('${kids}'),function(e){return e.getClientRects().length&&e.textContent.trim()}).map(function(e){var g=document.createRange();g.selectNodeContents(e);var q=g.getBoundingClientRect(),b=e.getBoundingClientRect();if(getComputedStyle(e).overflowX!=='visible')q={left:Math.max(q.left,b.left),right:Math.min(q.right,b.right),top:q.top,bottom:q.bottom};return {t:e.textContent.trim().slice(0,24),l:e.tagName==='BUTTON'?b.left:q.left,r:e.tagName==='BUTTON'?b.right:q.right,a:e.tagName==='BUTTON'?b.top:q.top,b:e.tagName==='BUTTON'?b.bottom:q.bottom}});
    k.forEach(function(x,i){if(x.r>R.right+1||x.l<R.left-1||x.b>R.bottom+6)o.push('вылез «'+x.t+'»');k.slice(i+1).forEach(function(y){if(Math.min(x.r,y.r)-Math.max(x.l,y.l)>1&&Math.min(x.b,y.b)-Math.max(x.a,y.a)>1)o.push('«'+x.t+'» на «'+y.t+'»')})})});var m=document.querySelector('.main');if(m.scrollWidth>m.clientWidth+1)o.push('страница шире окна');[].forEach.call(document.querySelectorAll('${sel}'),function(r){if(r.offsetHeight>('${sel}'==='.sdkr'?110:84))o.push('строка в столбик: '+r.offsetHeight+' px')});return o.slice(0,3).join('; ')})()`);
  const shot = async (n) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); for (const th of ['dark', 'light']) { await ui(`document.documentElement.setAttribute('data-theme','${th}');1`); await wait(350); fs.writeFileSync(path.join(SHOT, n + '-' + th + '.png'), (await main.webContents.capturePage()).toPNG()); } await ui("document.documentElement.setAttribute('data-theme','dark');1"); };

  console.log('настройки → данные, всё стоит:');
  await page(1040, 900); const a = await rows(), T = await ui("document.querySelector('.sdk').textContent"); console.log('    ' + a.join('\n    '));
  ok(/4,6 ГБ/.test(T) && /диск C: — свободно 16,6 ГБ/.test(T) && /Основа/.test(T) && /Voice 819 МБ/.test(T) && /По умолчанию/.test(T), 'сводка: занято, чем, свободно, папка');
  const has = (re) => a.some((r) => re.test(r));
  ok(has(/^Основа\|установлена/) && has(/^GigaAM-v3 ★\|скачана.*\|230 МБ\|Удалить$/) && has(/^Whisper turbo\|не докачана.*Докачать\+Удалить$/) && has(/^Whisper large-v3\|не скачана\|.*\|Скачать$/) && has(/^Недокачанное.*Убрать$/), 'речь: что есть, что докачать, что скачать, что убрать');
  ok(has(/^Живой\|не скачан\|2,5 ГБ\|Скачать$/) && has(/^Быстрый\|установлен\|819 МБ\|Удалить$/), 'Voice: оба, со своими кнопками');
  await shot('1-full');
  await click('Whisper large-v3', 'Скачать'); await click('Живой', 'Скачать'); await wait(200); await click('GigaAM', 'Удалить'); const before = calls.join(); await click('GigaAM', 'Точно?'); await click('Быстрый', 'Удалить'); await click('Быстрый', 'Точно?'); await click('Недокачанное', 'Убрать');
  ok(before === 'model:large-v3,voice:live' && calls.slice(2).join() === 'del:bodycam:gigaam-v3,drop:,free:leftover', 'кнопки делают своё; удаление — вторым нажатием: ' + calls.join()); calls.length = 0;
  main.webContents.send('bodycam-progress', { kind: 'model', model: 'large-v3', phase: 'download', done: 1.2 * GB, total: 3 * GB }); await wait(250);
  ok((await rows()).some((r) => /^Whisper large-v3\|скачиваю — 40%\|.*\|Отменить$/.test(r)) && await ui("document.querySelectorAll('.sdkr .mbtn:not(:disabled)').length") === 1 && !(await over('.sdkr', 'b,i,.sz,button')), 'идёт скачивание — процент и «Отменить», остальное ждёт'); await shot('2-dl');
  main.webContents.send('bodycam-progress', { kind: 'move', phase: 'move', done: 1.2 * GB, total: 3 * GB }); await wait(200); ok(/Переношу: 1,2 ГБ из 3,0 ГБ/.test(await ui("document.querySelector('.sdkw').textContent")), 'перенос на другой диск — видно'); main.webContents.send('bodycam-progress', null);

  console.log('ничего не стоит и ширина окна:');
  set(false); await page(1040, 900); const b = await rows(); console.log('    ' + b.join('\n    '));
  ok(b.length === 3 && /^Распознавание речи\|не установлено\|.*\|Скачать$/.test(b[0]) && b.slice(1).every((r) => /не скачан\|.*Скачать$/.test(r)) && /пока ничего не скачано/.test(await ui("document.querySelector('.sdk').textContent")), 'всё можно скачать прямо отсюда'); await shot('3-none');
  await click('Распознавание речи', 'Скачать'); ok(calls.join() === 'install:gigaam-v3', 'ставится основа с GigaAM'); calls.length = 0;
  set(true); const wide = [];
  const calm = () => until(() => ui("!document.querySelector('.cxsheetwrap.out')&&!document.getAnimations().some(function(a){var t=a.effect&&a.effect.getComputedTiming();return a.playState==='running'&&t&&isFinite(t.endTime)})"), 4000);   // анимации кончились
  for (const w of [700, 860, 1040, 1500]) { await page(w, 800); await calm(); const all = async () => await over('.sdkr', 'b,i,.sz,button') || await over('.sdkw', 'span,button') || await over('.sdkt', 'b,span'); let o = await all(); if (o) { await wait(600); o = await all(); }   /* на занятом ПК раздел ещё раскрывается: ошибка — то, что осталось */ if (o) wide.push(w + ': ' + o); if (w === 700) await shot('4-700'); }
  ok(!wide.length, 'ничего не налезает в окне от 700 до 1500' + (wide.length ? ' — ' + wide.join(' | ') : ''));

  console.log('Bodycam → Диск:');
  const cam = [];
  for (const w of [700, 1040, 1500]) { main.setSize(w, 900); await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(1200); await ui("(function(){var b=document.querySelector('.setback');b&&b.click()})()"); const nav = "[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Bodycam')===0})[0]"; await until(() => ui('!!' + nav), 3000); await ui(nav + '.click();1'); await wait(700);
    await ui("(function(){var b=[].filter.call(document.querySelectorAll('.modal button'),function(b){return /Понятно/.test(b.textContent)})[0];b&&b.click()})()"); await wait(300);
    if (!(await ui("(function(){var b=[].filter.call(document.querySelectorAll('.bcpage .cxghost'),function(b){return /^Настройки/.test(b.textContent)})[0];b&&b.click();return !!b})()"))) { cam.push(w + ': нет кнопки настроек'); continue; } await wait(500);
    await ui("(function(){var b=document.querySelector('[data-bx=disk]');b&&b.click()})()"); if (!(await until(() => ui("document.querySelectorAll('.bxdrow').length>3"), 2500))) { cam.push(w + ': список не открылся'); continue; } await wait(300);
    const o = await over('.bxdrow', 'b,.bxdst,i,button'), t = await ui("[].filter.call(document.querySelectorAll('.bxdrow'),function(r){return /^Папка/.test(r.textContent)})[0].textContent"); if (o) cam.push(w + ': ' + o); if (!/диск C: — свободно 16,6 ГБ/.test(t)) cam.push('подпись: ' + t); if (w === 1040) await shot('5-cam'); }
  ok(!cam.length, 'строка «Папка» и остальные — без налезаний' + (cam.length ? ' — ' + cam.join(' | ') : ''));
  ok(!errs.length, 'ошибок в окне нет' + (errs.length ? ': ' + errs.slice(0, 2).join(' | ').slice(0, 300) : ''));
  } catch (e) { bad++; console.log('ОШИБКА', e && e.stack || e); }
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'диск в настройках и в Bodycam: всё в порядке'); app.exit(bad ? 1 : 0);
});
app.on('will-quit', (e) => { e.preventDefault(); setTimeout(() => { try { fs.rmSync(UD, { recursive: true, force: true }); } catch (x) {} app.exit(bad ? 1 : 0); }, 600); });

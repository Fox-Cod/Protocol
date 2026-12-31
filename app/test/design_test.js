/**
 * Вид и удобство (27.12.2026): шрифт едет в сборке, пометки форума — плашками, кнопки статьи с подписями, шаг по статьям,
 * Ctrl+F и ✕ в поиске; ничего не вылезает за край ни в 1040×720, ни в узком окне.
 *   npm run test:design
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
// окна соседних проверок закрывают это: перекрытая страница «скрыта» и о смене ширины узнаёт только при показе
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const ROOT = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_design_' + process.pid);
fs.mkdirSync(path.join(UD, 'local'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(ROOT); app.setAppPath(ROOT);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 60000);

// окна поверх игры: чужого шрифта «Inter» нет ни у кого — вместо него выходил жирный Segoe UI Black
for (const f of ['ai-overlay', 'memo', 'scene-overlay', 'scene-cue', 'ptt', 'sticker', 'screen-pick']) {
  const h = fs.readFileSync(path.join(ROOT, 'windows', f + '.html'), 'utf8');
  ok(/href="fonts\/ui\.css"/.test(h) && !/'Inter'/.test(h), f + ': шрифт из сборки');
}

require('../main.js');
app.whenReady().then(async () => { try {
  const win = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => win() && win().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = win(), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  const open = async (o) => {
    await ui(`localStorage.setItem('lumenUI',${JSON.stringify(JSON.stringify(Object.assign({ server: 'orlando', navOpen: true, clp: {}, special: null, activeLaw: null, activeSrc: 'server' }, o)))});localStorage.setItem('lumenServer','orlando');localStorage.setItem('lumenBodycamIntro','1');1`);
    await main.loadFile(path.join(ROOT, 'lumen.html')); await until(() => ui("!!document.querySelector('.navitem')").catch(() => false)); await wait(500);
  };
  const T = (s) => ui(`(document.querySelector(${JSON.stringify(s)})||{textContent:''}).textContent.trim()`);
  // что торчит вправо из своей области (строки с многоточием — не в счёт)
  const wide = () => ui(`(function(){var m=document.querySelector('.app').getBoundingClientRect(),o=[];[].forEach.call(document.querySelectorAll('.app button,.app h1,.app h2,.app h3,.app input'),function(e){var r=e.getBoundingClientRect();if(r.width&&r.right>m.right+1&&!e.closest('.hidden'))o.push((e.className||e.tagName)+' '+Math.round(r.right-m.right))});return o.slice(0,4).join(', ')})()`);

  main.setSize(1040, 720); await open({ activeLaw: 'uk' });
  ok(await ui("document.fonts.ready.then(function(){return document.fonts.check('700 14px Manrope','Статья')&&/Manrope/.test(getComputedStyle(document.querySelector('.navitem')).fontFamily)})"), 'Manrope загружен, меню набрано им');
  ok(await ui("[].every.call(document.querySelectorAll('.card'),function(c){var p=c.querySelector('p.cardprev');return !p||c.getBoundingClientRect().bottom-p.getBoundingClientRect().bottom<16})"), 'под текстом карточки нет пустой полосы');

  await ui("[].filter.call(document.querySelectorAll('.card'),function(x){return x.querySelector('.artno')})[3].click();1");
  ok(await until(() => ui("!!document.querySelector('.artstep')")), 'статья открыта, есть шаг по статьям');
  const step = () => T('.artstep'), s0 = await step(), a0 = await T('.rhead h1, h1');
  ok(/^4 из \d+$/.test(s0), 'счётчик: ' + s0);
  await ui("document.querySelector('.artstep').querySelectorAll('button')[1].click();1");
  ok(await until(async () => /^5 из/.test(await step())) && (await T('.rhead h1, h1')) !== a0, 'вправо — следующая статья');
  await ui("document.querySelector('.artstep').querySelectorAll('button')[0].click();1");
  ok(await until(async () => (await step()) === s0) && (await T('.rhead h1, h1')) === a0, 'влево — прежняя');
  const acts = await ui("[].map.call(document.querySelectorAll('.artacts .aact'),function(b){return b.textContent.trim()}).join('|')");
  ok(/В избранное\|В памятку\|В рапорт\|На экран\|Копировать\|Сравнить/.test(acts), 'кнопки статьи подписаны: ' + acts);

  await ui("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'а',code:'KeyF',ctrlKey:true,bubbles:true}));1");
  ok(await until(() => ui("document.activeElement===document.querySelector('.cmd input')")), 'Ctrl+F в русской раскладке — курсор в поиске');
  await ui("(function(){var i=document.querySelector('.cmd input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'угон');i.dispatchEvent(new Event('input',{bubbles:true}))})();1");
  ok(await until(() => ui("!!document.querySelector('.cmdx')")), 'есть чем очистить поиск');
  ok(await until(() => ui("[].some.call(document.querySelectorAll('.card .amk'),function(m){return /★/.test(m.textContent)})")) && await ui("![].some.call(document.querySelectorAll('.card h3'),function(h){return /★|\\[F/.test(h.textContent)})"), 'звёзды — плашками, в названии их нет');
  await ui("document.querySelector('.cmdx').click();1");
  ok(await until(() => ui("document.querySelector('.cmd input').value===''&&!document.querySelector('.cmdx')")), '✕ очищает');

  for (const [w, h] of [[1040, 720], [760, 600], [480, 440]]) {
    main.setSize(w, h); const out = [];
    for (const o of [{}, { activeLaw: 'uk' }, { special: 'ai' }, { special: 'audit' }, { special: 'fav' }, { special: 'report' }, { special: 'scene' }, { special: 'settings' }]) { await open(o); const x = await wide(); if (x) out.push((o.special || o.activeLaw || 'главная') + ': ' + x); }
    ok(!out.length, w + '×' + h + ': ничего не вылезает за край' + (out.length ? ' — ' + out.join('; ') : ''));
  }
  ok(await ui("document.querySelector('.nav').classList.contains('closed') && JSON.parse(localStorage.getItem('lumenUI')).navOpen===true"), 'в узком окне меню спрятано, но выбор «показывать» сохранён');
  // окно расширили, пока оно скрыто: страница узнаёт ширину при показе
  main.hide(); await wait(200); main.setSize(1040, 720); await wait(200); main.showInactive(); ok(await until(() => ui("!document.querySelector('.nav').classList.contains('closed')")), 'окно шире — меню вернулось: ' + await ui("[innerWidth,matchMedia('(max-width:640px)').matches,document.visibilityState,document.querySelector('.nav').className,localStorage.getItem('lumenUI').slice(0,60)].join(' ')") + ' окно ' + main.getSize());
  ok(!errs.length, 'без ошибок в окне' + (errs.length ? ': ' + errs.slice(0, 2).join(' | ') : ''));
} catch (e) { bad++; console.log('  ПРОВАЛ  сбой проверки: ' + (e && e.stack)); }
console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0); });

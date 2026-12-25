/** Виды Селектора (24.12.2026): круг, сектора, дуга, полоса, список, у края — на самой странице windows/selector.html, без main.js.
 *  npm run test:selviews   Для каждого вида: мышь на значке выбирает именно его, щелчок выполняет, начальная точка мыши — ничего,
 *  всё целиком на экране (900×480 … 3440×1440, размеры XS–XL, 1–10 действий), Bodycam ни на что не налезает и не обрезан. */
'use strict';
const path = require('path'), os = require('os'), fs = require('fs');
const { app, BrowserWindow, ipcMain } = require('electron');
const APP = path.join(__dirname, '..'), LOOK = require('../ui/selector_look.js'), VIEWS = LOOK.VIEWS.map((v) => v[0]);
app.setPath('userData', path.join(os.tmpdir(), 'protocol_selviews_userdata'));
let fails = 0; const ok = (c, w) => { if (!c) fails++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + w); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const end = () => { console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'виды Селектора: всё в порядке'); app.exit(fails ? 1 : 0); };
process.on('unhandledRejection', (e) => { fails++; console.log('  ОШИБКА ' + (e && e.stack || e)); end(); });
setTimeout(() => { fails++; console.log('ПРЕРВАНО'); end(); }, 170000);

const NAMES = ['Protocol', 'Памятка', 'Стоп записи', 'Быстрый ИИ', 'Статья с экрана', 'Субтитры', 'Административный кодекс', 'Процессуальный кодекс', 'Показать удостоверение', 'Блокнот'], ICON = ['main', 'memo', 'cam', 'ai', 'pick', 'subs', 'law', 'law', 'badge', 'pad'];
const items = (n) => NAMES.slice(0, n).map((l, i) => ({ id: i === 2 ? 'cam' : 'x' + i, icon: ICON[i], label: l, key: i < 6 ? 'Alt+Q' : '', sub: i === 0 ? 'окно поверх игры' : '', on: i === 2 }));
const scene = (miss) => ({ wall: Date.now(), stage: 5, stages: 9, title: 'Предъявите обвинение и назовите статьи, по которым задержан гражданин', ref: 'ПК ст.22 ч.4', dots: ['on', 'on', 'miss', 'on', 'cur', '', '', '', ''], missed: miss ? ['Основание задержания', 'Права'] : [], bad: '',
  timers: [['detention', 1860], ['lawyerWait', 40], ['lawyerAnswer', 100], ['call', -5]].map((t) => ({ id: t[0], title: 'x', minutes: 60, left: t[1] })) });
// в странице: что вылезло за экран, на что налезла карточка Bodycam, что в ней обрезано
const LOOKUP = `(function(){
  var R=function(e){return e.getBoundingClientRect()},vis=function(e){return e&&e.offsetParent!==null&&R(e).width>0&&e.textContent.trim()!==''||e&&e.classList.contains('seg')},W=innerWidth,H=innerHeight,edge=document.body.classList.contains('v-edge');
  var c=document.getElementById('cam'),camOn=getComputedStyle(c).display!=='none',S=[].map.call(document.querySelectorAll('.seg span'),function(e){return e}),T=['mt','ms','mk','hint'].map(function(i){return document.getElementById(i)}).filter(vis);
  var text=function(e){var r=document.createRange();r.selectNodeContents(e);return r.getBoundingClientRect()};
  var bad=[];S.concat(T,camOn?[c]:[],[].filter.call(document.querySelectorAll('.nm'),vis)).forEach(function(e){var r=e.classList.contains('nm')||T.indexOf(e)>=0?text(e):R(e);if(r.left<-1||r.top<-1||r.right>W+1||r.bottom>H+1)bad.push((e.id||e.className||e.parentNode.title)+':'+[r.left,r.top,r.right,r.bottom].map(Math.round))});
  var hit=function(a,b){return Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2},over=[];
  var round=function(r,s){var q=R(s),x=(q.left+q.right)/2,y=(q.top+q.bottom)/2;return Math.hypot(x-Math.max(r.left,Math.min(r.right,x)),y-Math.max(r.top,Math.min(r.bottom,y)))<q.width/2-1};   // значки круглые
  var center=/v-(ring|sectors)/.test(document.body.className)&&!document.body.classList.contains('small');
  if(camOn){var parts=edge?[].filter.call(c.querySelectorAll('#cs,#cm b,#cm span'),vis):center?[].filter.call(c.children,vis):[c];parts.forEach(function(p){S.forEach(function(s){if(edge?round(R(p),s):hit(R(p),R(s)))over.push('cam/'+s.parentNode.title)});T.forEach(function(t){if(hit(R(p),text(t)))over.push('cam/'+t.id)})})}
  if(!edge)T.forEach(function(t){S.forEach(function(s){if(hit(text(t),R(s))&&!document.body.classList.contains('v-sectors'))over.push(t.id+'/'+s.parentNode.title)})});
  if(edge&&pickOn())over.push('карточка/подсказка');
  function pickOn(){var t=document.getElementById('text'),h=document.getElementById('hint');return vis(t)&&vis(h)&&hit(R(t),text(h))}
  // выбранный кружок крупнее остальных: значок и цифру соседа он закрывать не должен
  var pick=document.querySelector('.seg.sel span');if(pick)S.forEach(function(s){if(s!==pick)[].forEach.call(s.querySelectorAll('svg,em'),function(e){if(/v-(bar|list)/.test(document.body.className)?hit(R(e),R(pick)):round(R(e),pick))over.push('выбранный/'+s.parentNode.title)})});
  [].forEach.call(document.querySelectorAll('.nm'),function(e){if(vis(e)&&(e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+2)&&!edge)over.push('обрезано: '+e.textContent)});
  if(camOn){var q=document.getElementById('cm'),z=R(c);[].forEach.call(q.children,function(e){var r=R(e);if(r.left<z.left-1||r.right>z.right+1||r.top<z.top-1||r.bottom>z.bottom+1)over.push('срок вне карточки: '+e.textContent)})}
  return {bad:bad,over:over,n:document.querySelectorAll('.seg').length,b:camOn?Math.min.apply(null,[].map.call(document.querySelectorAll('#cm b'),function(e){return R(e).height})):0,k:document.querySelectorAll('#cm b').length}})()`;

app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1920, height: 1080, useContentSize: true, frame: false, enableLargerThanScreen: true, webPreferences: { preload: path.join(APP, 'preload.js'), contextIsolation: true, backgroundThrottling: false } });
  const errs = [], did = []; w.webContents.on('console-message', (e, l, m) => { if (l >= 2) errs.push(m); });
  ipcMain.on('selector-run', (e, id) => did.push(id)); ipcMain.on('selector-close', () => did.push(null));
  await w.loadFile(path.join(APP, 'windows', 'selector.html'));
  const js = (s) => w.webContents.executeJavaScript(s), send = (c, d) => w.webContents.send(c, d);
  const open = async (view, n, o) => { o = o || {}; const b = w.getContentBounds(); send('selector-open', { items: items(n), key: 'Колёсико', cfg: Object.assign({ view, anim: false }, o.cfg), scene: o.cam ? scene(o.cam > 1) : null, cur: o.cur || { x: b.width / 2, y: b.height / 2 } }); await wait(25); };
  const st = () => js('window.__selectorState()');
  const ran = async () => { for (let i = 0; i < 40 && !did.length; i++) await wait(10); };
  const key = (code) => send('selector-key', { type: 'down', key: code, code });

  console.log('мышь и щелчки:');
  for (const v of VIEWS) for (const n of [1, 3, 8, 10]) {
    const wrong = [];
    await open(v, n);
    const pts = await js("[].map.call(document.querySelectorAll('.seg span'),function(e){var r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})");
    const C = { x: 960, y: 540 };
    send('selector-move', C); send('selector-move', { x: C.x + 7, y: C.y });
    await wait(15); if ((await st()).sel != null) wrong.push('у начальной точки что-то выбрано');
    for (let i = 0; i < n; i++) { send('selector-move', { x: pts[i][0], y: pts[i][1] }); await wait(8); const s = (await st()).sel; if (s !== i) wrong.push('на «' + NAMES[i] + '» выбрано ' + s); }
    did.length = 0; send('selector-click', { x: pts[n - 1][0], y: pts[n - 1][1] }); await ran();
    if (did.join() !== items(n)[n - 1].id) wrong.push('щелчок: ' + did);
    await open(v, n); did.length = 0; send('selector-click', C); await ran(); if (did.length !== 1 || did[0] !== null) wrong.push('щелчок в начальной точке: ' + did);
    await open(v, n); did.length = 0; key('Digit' + n % 10); await ran(); if (did.join() !== items(n)[n - 1].id) wrong.push('цифра: ' + did);
    ok(!wrong.length, v + ', действий ' + n + (wrong.length ? ': ' + wrong.join('; ') : ''));
  }

  console.log('«Отпусканием»: выбрать и передумать:');
  for (const [W, H] of [[1920, 1080], [900, 480]]) { w.setContentSize(W, H); await wait(250);
    for (const v of VIEWS) for (const cam of [0, 1]) {
      const wrong = [], C = { x: W / 2, y: H / 2 }, cfg = { pick: 'release' };
      const go = async () => { await open(v, 3, { cfg, cam }); return js("[].map.call(document.querySelectorAll('.seg span'),function(e){var r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})"); };
      const mv = async (x, y) => { send('selector-move', { x, y }); await wait(12); }, off = async () => { did.length = 0; send('selector-release'); await ran(); return did.join(); };
      for (let i = 0; i < 3; i++) { const p = await go(); await mv(C.x, C.y); await mv(p[i][0], p[i][1]); const g = await off(); if (g !== items(3)[i].id) wrong.push('отпустили на «' + NAMES[i] + '»: ' + (g || 'ничего')); }
      // передумали: правая кнопка — закрыть, и отпускание после неё уже ничего не выполняет; отпустили в середине — тоже ничего
      { const p = await go(); await mv(C.x, C.y); await mv(p[1][0], p[1][1]); if ((await st()).sel !== 1) wrong.push('не выбралось'); did.length = 0;
        w.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(p[1][0]), y: Math.round(p[1][1]), button: 'right', clickCount: 1 }); await ran(); send('selector-release'); await wait(40);
        if (did.length !== 1 || did[0] !== null) wrong.push('ПКМ: ' + did); }
      { const p = await go(); await mv(C.x, C.y); await mv(p[1][0], p[1][1]); await mv(C.x, C.y); const g = await off(); if (g) wrong.push('в середине — выполнено ' + g); }
      if (!/ПКМ — отмена/.test(await js("document.getElementById('hint').textContent"))) wrong.push('в подсказке нет ПКМ');
      ok(!wrong.length, W + '×' + H + ' ' + v + (cam ? ', Bodycam' : '') + (wrong.length ? ': ' + wrong.join('; ') : ''));
    } }

  console.log('помещается, и Bodycam читается:');
  for (const [W, H] of [[1920, 1080], [900, 480], [1366, 768], [3440, 1440]]) {
    w.setContentSize(W, H); await wait(250);
    const real = await js('[innerWidth,innerHeight]'); if (real[0] !== W || real[1] !== H) ok(false, 'окно не того размера: ' + real);
    for (const v of VIEWS) {
      const wrong = []; let small = 99;
      for (const size of ['auto', 'xs', 's', 'm', 'l', 'xl']) for (const n of [3, 8, 10]) for (const cam of [0, 1, 2]) for (const sel of [null, n - 1]) {
        if (size !== 'auto' && (sel == null) !== (cam === 2)) continue;   // у остальных размеров — без повторов
        await open(v, n, { cam, cfg: { size } }); if (sel != null) { key('ArrowLeft'); await wait(8); }
        const r = await js(LOOKUP), tag = [size, n, cam, sel].join('/');
        if (r.n !== n || r.bad.length || r.over.length) wrong.push(tag + ' ' + r.bad.concat(r.over).join(' '));
        if (cam && r.k !== 4) wrong.push(tag + ' сроков ' + r.k);
        if (cam) small = Math.min(small, r.b);
      }
      ok(!wrong.length && small >= 11, W + '×' + H + ' ' + v + ': сроки не мельче ' + Math.round(small) + ' px' + (wrong.length ? ' — ' + wrong.length + ': ' + wrong.slice(0, 3).join(' | ') : ''));
    }
  }

  console.log('у курсора, в углах экрана:');
  w.setContentSize(1920, 1080); await wait(250);
  for (const v of VIEWS) { const wrong = []; for (const cur of [{ x: 2, y: 2 }, { x: 1917, y: 1077 }, { x: 1917, y: 2 }]) for (const cam of [0, 1]) { await open(v, 10, { cam, cur, cfg: { at: 'cursor', size: 'm' } }); const r = await js(LOOKUP); if (r.bad.length || r.over.length) wrong.push(cur.x + ',' + cur.y + '/' + cam + ' ' + r.bad.concat(r.over).join(' ')); }
    ok(!wrong.length, v + (wrong.length ? ': ' + wrong.slice(0, 3).join(' | ') : '')); }

  console.log('фон позади значков:');
  for (const bg of ['', '#3a3457', '#17121f', '#74edae', '#ffd35c', '#ffffff', '#808080']) {
    const wrong = [];
    for (const v of VIEWS) { await open(v, 3, { cfg: { bg } }); key('ArrowRight'); await wait(20);
      const c = await js("(function(){var g=getComputedStyle,s=document.querySelectorAll('.seg span'),d=document.querySelectorAll('#deco path'),e=document.querySelector('#deco circle:nth-of-type(2)');return {bg:document.body.classList.contains('v-sectors')?d[1].getAttribute('fill'):document.body.classList.contains('v-edge')?e.getAttribute('stroke'):g(s[1]).backgroundColor,ink:g(s[1]).color,sel:document.body.classList.contains('v-sectors')?d[0].getAttribute('fill'):g(s[0]).backgroundColor,selInk:g(s[0]).color}})()");
      const hex = (x) => /^#/.test(x) ? x : '#' + x.match(/\d+/g).slice(0, 3).map((k) => ('0' + (+k).toString(16)).slice(-2)).join('');
      if (hex(c.bg) !== (bg || LOOK.BG)) wrong.push(v + ' фон ' + c.bg);
      if (LOOK.contrast(hex(c.ink), hex(c.bg)) < 2.2 || LOOK.contrast(hex(c.selInk), hex(c.sel)) < 4.5 || LOOK.contrast(hex(c.sel), hex(c.bg)) < 2.2) wrong.push(v + ' не читается ' + JSON.stringify(c)); }
    ok(!wrong.length, (bg || 'по умолчанию, цвет Protocol') + (wrong.length ? ': ' + wrong.join(' | ') : ''));
  }

  await open('ring', 3); await open('edge', 3); await open('ring', 3);
  ok(await js("document.body.classList.contains('v-ring')&&!document.body.classList.contains('v-edge')&&document.getElementById('deco').innerHTML===''"), 'сменили вид туда и обратно — от прежнего ничего не осталось');
  await open('нет-такого', 3); ok(await js("document.body.classList.contains('v-ring')"), 'неизвестный вид — «Круг»');
  ok(!errs.length, 'ошибок на странице нет' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  end();
});

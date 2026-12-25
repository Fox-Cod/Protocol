/**
 * «Мои заметки» в Селекторе (25.12.2026, просьба автора): отметить в Избранном, навести — окошко в стиле вида, щелчок — заметка на экране.
 *
 *   PART=pick|views|blind — только часть (по умолчанию все)
 *   npm run test:selnotes        (настоящий main.js, невидимый рабочий стол; SHOT=<папка> — снимки)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const el = require('electron'), { app, BrowserWindow, globalShortcut, ipcMain } = el;
el.desktopCapturer.getSources = async () => [];
const GK = new Map();
globalShortcut.register = (a, f) => { if (GK.has(a)) return false; GK.set(a, f); return true; };
globalShortcut.unregister = (a) => { GK.delete(a); }; globalShortcut.unregisterAll = () => GK.clear(); globalShortcut.isRegistered = (a) => GK.has(a);
const UD = path.join(os.tmpdir(), 'protocol_selnotes_' + process.pid), SHOT = process.env.SHOT;
fs.mkdirSync(path.join(UD, 'lad'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'lad'), PROTOCOL_MOUSE_DRY: '1' });
process.chdir(path.join(__dirname, '..')); app.setAppPath(path.join(__dirname, '..'));
const M = require('../main.js'), S = M._selector, LOOK = require('../ui/selector_look.js');
const part = (p) => !process.env.PART || process.env.PART === p;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(30); } return !!(await f()); };
let fails = 0; const ok = (c, m) => { console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + m); if (!c) fails++; };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 300000);
const js = (c) => S.win().webContents.executeJavaScript(c), send = (c, d) => S.win().webContents.send(c, d);
const mid = (sel) => js(`(function(){var r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
const menu = () => js("document.body.classList.contains('menu')"), stick = () => js("document.body.classList.contains('stick')");
const picked = () => js("(function(){var e=document.querySelector('#notes .nr.sel b');return e?e.textContent:''})()");
const REL = { mode: 'hold', pick: 'release' }, num = () => js("+((document.querySelector('#notes .nr.sel')||{dataset:{n:-1}}).dataset.n)");
const st = () => js('window.__selectorState().sel');
const notesW = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && /sticker\.html/.test(w.webContents.getURL()) && w.isVisible());
const shot = async (n) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await js("document.body.style.background='linear-gradient(#5b5570,#6d6a66 45%,#4a4d52)';1"); await wait(300); await S.win().webContents.capturePage(); fs.writeFileSync(path.join(SHOT, n + '.png'), (await S.win().webContents.capturePage()).resize({ width: 960 }).toPNG()); };
// мышь идёт по прямой, как настоящая: шагами
const go = async (a, b, n, ms) => { for (let i = 1; i <= n; i++) { send('selector-move', { x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n }); await wait(ms || 6); } };
app.whenReady().then(async () => { try {
  const main = () => BrowserWindow.getAllWindows().find((w) => /lumen\.html/.test(w.webContents.getURL())), ui = (c) => main().webContents.executeJavaScript(c);
  await until(() => main() && ui("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const open = async () => { if (S.shown()) { S.close(); await wait(100); } for (let i = 0; i < 3; i++) { S.press(true); if (await until(() => S.shown() && S.win().getOpacity() === 1, 2500)) break; console.log('  (кадр не пришёл вовремя — нажали ещё раз)'); await wait(300); } await wait(40); const b = S.win().getBounds(); return { x: Math.round(b.width / 2), y: Math.round(b.height / 2) }; };
  const hover = async (i) => { const c = await open(), p = await mid('.seg:nth-child(' + (i + 1) + ') span'); await js('1'); send('selector-move', c); await go(c, p, 8); await wait(160); return p; };
  const gone = () => until(() => !S.shown(), 1500);

  if (part('pick')) {
  console.log('отметить в Избранном:');
  const F = { 'custom:1': { type: 'custom', title: 'Рация: волна 5', text: '' }, 'note:2': { type: 'note', title: 'Порядок обыска', text: 'Перчатки\nКарманы\nМашина', html: '' }, 'note:3': { type: 'note', title: 'Заметка', text: 'Позвонить адвокату\nномер в планшете' },
    'orlando:uk:1': { s: 'orlando', law: 'uk', num: '1.1', title: 'статья', sel: 5 } };
  for (let i = 4; i <= 11; i++) F['custom:' + i] = { type: 'custom', title: 'Запись ' + i, text: '' };
  await ui(`localStorage.setItem('lumenFavs', ${JSON.stringify(JSON.stringify(F))}); 1`); main().webContents.reload(); await wait(500); await until(() => ui("!!document.querySelector('.navitem')").catch(() => false)); await wait(600);
  ok(!S.items().some((x) => x.id === 'notes'), 'по умолчанию «Моих заметок» в Селекторе нет');
  main().webContents.send('scene-action', { type: 'goto', page: 'fav' }); await until(() => ui("!!document.querySelector('.fsel')"));
  const mark = async (t) => { await ui(`(function(){var c=[].filter.call(document.querySelectorAll('.fnote'),function(e){return e.querySelector('.ft').textContent===${JSON.stringify(t)}})[0];c.querySelector('.fsel').click()})()`); await wait(80); };
  await mark('Порядок обыска'); await wait(150);
  ok(S.items().map((x) => x.id).join() === 'main,memo,cam,notes', 'первая отметка — в Селекторе появилось «Мои заметки»');
  await mark('Рация: волна 5'); await mark('Заметка'); for (let i = 4; i <= 9; i++) await mark('Запись ' + i);
  const saved = () => ui("(function(){var f=JSON.parse(localStorage.getItem('lumenFavs'));return Object.keys(f).filter(function(k){return f[k].sel&&f[k].type}).length})()");
  ok(await saved() === 8 && await ui("[].filter.call(document.querySelectorAll('.fsel.insel'),function(e){return true}).length") === 8, 'не больше восьми');
  for (let i = 4; i <= 8; i++) await mark('Запись ' + i); await wait(200); ok(await saved() === 3, 'повторное нажатие — убрать');
  await ui("(function(){var r=0;[].forEach.call(document.querySelectorAll('.facts'),function(f){if(f.scrollWidth>f.clientWidth+1||[].some.call(f.children,function(b){return b.offsetHeight>34}))r++});return r})()").then((r) => ok(r === 0, 'кнопки записи помещаются'));
  if (SHOT) { fs.mkdirSync(SHOT, { recursive: true }); await main().webContents.capturePage(); fs.writeFileSync(path.join(SHOT, 'fav.png'), (await main().webContents.capturePage()).toPNG()); }

  console.log('навести и выбрать:');
  const seg = 3;   // «Мои заметки» — четвёртое действие
  let p = await hover(seg);
  ok(await menu() && await js("[].map.call(document.querySelectorAll('#notes b'),function(e){return e.textContent}).join('|')") === 'Порядок обыска|Рация: волна 5|Позвонить адвокату', 'навели — окошко: заметки по порядку отметки, без заголовка — первая строка');
  await shot('ring');
  let r = await mid('#notes .nr:nth-child(2)'); await go(p, r, 20); ok(await picked() === 'Рация: волна 5' && await st() === seg, 'довели мышь до заметки — она выделена, окошко не пропало');
  send('selector-click', r); ok(await gone() && await until(() => notesW().length === 1, 3000), 'щелчок — заметка на экране, Селектор закрыт'); await wait(200);
  ok(!notesW()[0].isFocused() && notesW()[0].isAlwaysOnTop(), 'фокус заметка не забирает');
  await hover(seg); ok(await js("document.querySelector('#notes .nr:nth-child(2)').classList.contains('on') && !document.querySelector('#notes .nr:nth-child(1)').classList.contains('on')"), 'видно, какая уже на экране');
  send('selector-click', await mid('#notes .nr:nth-child(2)')); ok(await until(() => notesW().length === 0, 2000), 'выбрали её ещё раз — убрана');
  p = await hover(seg); { const q = await mid('.seg:nth-child(2) span'); await go(p, q, 20); await wait(350); ok(!(await menu()) && await st() === 1, 'увели мышь на другое действие — окошко ушло'); send('selector-click', q); await gone(); }

  console.log('клавиши и «Отпусканием»:');
  await open(); ok(GK.has('4') && GK.has('8') && !GK.has('9'), 'цифры заняты и для заметок'); GK.get('4')(); await until(stick, 1000);
  ok(S.shown() && await stick() && await js("getComputedStyle(document.querySelector('#notes em')).display") !== 'none', 'цифра действия — окошко остаётся, у заметок номера');
  S.release(); await wait(120); ok(S.shown(), 'отпустили клавишу — открыто'); GK.get('1')(); ok(await gone() && await until(() => notesW().length === 1, 3000), 'цифра 1 — первая заметка'); notesW().forEach((w) => w.close());
  await open(); send('selector-key', { type: 'down', key: '4', code: 'Digit4' }); await until(stick, 1000); for (const k of ['ArrowDown', 'ArrowDown', 'Enter']) { send('selector-key', { type: 'down', key: k, code: k }); await wait(30); }
  ok(await gone() && await until(() => notesW().length === 1, 3000) && notesW()[0]._stickerTitle === 'Рация: волна 5', 'стрелки и Enter'); notesW().forEach((w) => w.close());
  await open(); GK.get('4')(); await until(stick, 1000); GK.get('Escape')(); ok(await gone() && !notesW().length, 'Esc — закрыть, ничего не вешая');
  ipcMain.emit('set-selector-cfg', {}, { mode: 'hold', pick: 'release' });
  p = await hover(seg); r = await mid('#notes .nr:nth-child(1)'); await go(p, r, 20); S.release(); ok(await gone() && await until(() => notesW().length === 1, 3000), '«Отпусканием»: отпустили на заметке — она на экране'); notesW().forEach((w) => w.close());
  p = await hover(seg); S.release(); await wait(200); ok(S.shown() && await stick(), '«Отпусканием» на самом действии — окошко остаётся'); S.close(); ipcMain.emit('set-selector-cfg', {}, null);

  console.log('«Отпусканием» — вслепую, курсора в игре не видно:');
  ipcMain.emit('set-selector-cfg', {}, REL);
  // «Мои заметки» — четвёртое из четырёх: слева от середины
  let c0 = await open(), q0 = { x: c0.x - 260, y: c0.y }; send('selector-move', c0); await go(c0, q0, 8); await wait(230);
  ok(await menu() && await num() === -1, 'подвели к действию — окошко, ничего не выделено'); send('selector-move', { x: q0.x + 3, y: q0.y + 3 }); await wait(40); ok(await num() === -1, 'рука дрогнула — тоже');
  await go(q0, { x: q0.x, y: q0.y + 14 }, 4); const a1 = await num(); await go({ x: q0.x, y: q0.y + 14 }, { x: q0.x, y: q0.y + 34 }, 5); const a2 = await num(); await go({ x: q0.x, y: q0.y + 34 }, { x: q0.x, y: q0.y - 40 }, 12); const a3 = await num();
  ok(a1 === 1 && a2 === 2 && a3 === 0, 'мышь вниз и вверх — выделение едет по заметкам, в строку не целятся: ' + [a1, a2, a3]);
  const nm = await picked(); S.release(); ok(await gone() && await until(() => notesW().length === 1, 3000) && notesW()[0]._stickerTitle === nm, 'отпустили — на экране выделенная'); notesW().forEach((w) => w.close());
  c0 = await open(); send('selector-move', c0); await go(c0, { x: c0.x - 420, y: c0.y + 40 }, 7, 5); S.release(); await wait(250); ok(S.shown() && await stick() && !notesW().length, 'резко и сразу отпустили — случайная заметка не вешается, окошко ждёт'); S.close();
  c0 = await open(); send('selector-move', c0); await go(c0, q0, 8); await wait(230); await go(q0, { x: q0.x, y: q0.y + 20 }, 4); await go({ x: q0.x, y: q0.y + 20 }, c0, 14); await wait(60); ok(!(await menu()) && await st() === null, 'обратно к середине — окошко ушло'); S.release(); ok(await gone() && !notesW().length, 'отпустили — ничего');
  c0 = await open(); send('selector-move', c0); await go(c0, q0, 6); for (let i = 0; i <= 40; i++) { const t = Math.PI + i / 40 * Math.PI * 0.75; send('selector-move', { x: c0.x + 260 * Math.cos(t), y: c0.y + 260 * Math.sin(t) }); await wait(14); } await wait(60); ok(await st() === 0 || await st() === 1, 'провели мимо не останавливаясь — следующие действия'); ok(!(await menu()), 'и окошка нет'); S.close();

  }

  console.log('все виды:');
  const F2 = {}; for (let i = 0; i < 8; i++) F2['note:' + i] = { type: 'note', title: 'Очень длинное название заметки, которое не влезает целиком ' + i, text: 'и текст под ним тоже длинный, на две строки не переносится', sel: i + 1 };
  const F3 = { 'note:1': { type: 'note', title: 'Рация', text: 'волна 5', sel: 1 }, 'note:2': { type: 'note', title: 'Порядок обыска', text: 'Перчатки\nКарманы', sel: 2 }, 'note:3': { type: 'note', title: 'Адвокат', text: '', sel: 3 } };
  const acts = ['main', 'memo', 'cam', 'ai', 'pick', 'subs', 'focus', 'hide', 'p:uk', 'p:pk'], wrong = [], lost = [];
  if (part('views')) for (const [view] of LOOK.VIEWS) {
    for (const [n, at] of [[1, 0], [4, 0], [4, 2], [10, 0], [10, 4], [10, 9]]) {
      const ids = acts.slice(0, n); ids[at] = 'notes'; ipcMain.emit('set-selector-items', {}, ids);
      for (const [many, size, wh] of [[1, 'auto', null], [0, 'xs', [900, 480]], [1, 'xl', [1366, 768]]]) {
        await ui(`localStorage.setItem('lumenFavs', ${JSON.stringify(JSON.stringify(many ? F2 : F3))}); 1`);
        ipcMain.emit('set-selector-cfg', {}, { view, size }); const tag = [view, n + '/' + at, size].join(' ');
        await open(); if (wh) { S.win().setBounds({ x: 0, y: 0, width: wh[0], height: wh[1] }); await wait(60); }
        const c = { x: Math.round((await js('innerWidth')) / 2), y: Math.round((await js('innerHeight')) / 2) }, q = await mid('.seg:nth-child(' + (at + 1) + ') span');
        send('selector-move', c); await go(c, q, 5, 4); if (!(await until(menu, 500))) { lost.push(tag + ': не открылось'); continue; }
        const b = await js("(function(){var o=[],W=innerWidth,H=innerHeight,s=document.querySelector('.seg.sel span').getBoundingClientRect();[].forEach.call(document.querySelectorAll('#notes .nr'),function(e){var r=e.getBoundingClientRect();if(r.left<0||r.top<0||r.right>W||r.bottom>H)o.push('за экраном '+[r.left,r.top,r.right,r.bottom].map(Math.round));var x=(s.left+s.right)/2,y=(s.top+s.bottom)/2;if(Math.hypot(Math.max(r.left-x,0,x-r.right),Math.max(r.top-y,0,y-r.bottom))<s.width*.3)o.push('на своём значке');[].forEach.call(document.querySelectorAll('.seg:not(.sel) span'),function(q){var c=q.getBoundingClientRect(),dx=(c.left+c.right)/2,dy=(c.top+c.bottom)/2;if(Math.hypot(Math.max(r.left-dx,0,dx-r.right),Math.max(r.top-dy,0,dy-r.bottom))<c.height*.35)o.push('на чужом значке')});if(e.nextElementSibling&&e.nextElementSibling.className&&e.nextElementSibling.classList.contains('nr')&&e.nextElementSibling.getBoundingClientRect().top<r.bottom-1)o.push('строки друг на друге');if(r.width<110)o.push('узко');if(parseFloat(getComputedStyle(e.querySelector('b')).fontSize)*(r.height/e.offsetHeight)<10)o.push('мелко')});return o.slice(0,2).join()})()"); if (b) wrong.push(tag + ' ' + b);
        // дорога до первой и последней заметки: окошко не должно пропасть
        for (const k of [1, many ? 8 : 3]) { const t = await mid('#notes .nr:nth-child(' + k + ')'); send('selector-move', q); await wait(20); await go(q, t, 16, 5); if (!(await menu()) || await js("(document.querySelector('#notes .nr.sel')||{dataset:{}}).dataset.n") !== String(k - 1)) { lost.push(tag + ' → ' + k); break; } }
        if (many && size === 'auto' && n === 10 && at === 4) { await shot('v-' + view); }
        S.close(); await wait(20);
      } } }
  const blind = []; await ui(`localStorage.setItem('lumenFavs', ${JSON.stringify(JSON.stringify(F2))}); 1`);
  if (part('blind')) for (const [view] of LOOK.VIEWS) for (const [n, at] of [[1, 0], [4, 0], [4, 1], [4, 2], [10, 0], [10, 4], [10, 9]]) for (const far of [0, 1]) {
    const ids = acts.slice(0, n), tag = [view, n + '/' + at, far ? 'у края экрана' : ''].join(' '); ids[at] = 'notes'; ipcMain.emit('set-selector-items', {}, ids); ipcMain.emit('set-selector-cfg', {}, Object.assign({ view }, REL));
    const c = await open(), q = await mid('.seg:nth-child(' + (at + 1) + ') span'), [W, H] = await js('[innerWidth,innerHeight]'), cl = (p) => ({ x: Math.max(0, Math.min(W - 1, p.x)), y: Math.max(0, Math.min(H - 1, p.y)) });
    let p = q; if (far) { const dx = q.x - c.x, dy = q.y - c.y, k = view === 'bar' ? 1 : Math.min(dx ? (dx > 0 ? W - 1 - c.x : c.x) / Math.abs(dx) : 99, dy && view !== 'list' ? (dy > 0 ? H - 1 - c.y : c.y) / Math.abs(dy) : 99); p = cl({ x: c.x + dx * k, y: view === 'list' ? q.y : c.y + dy * k }); if (view === 'bar') p.y = H - 1; if (view === 'edge') p = { x: W - 1, y: q.y }; }
    send('selector-move', c); await go(c, p, 6, 4); await wait(210); if (!(await until(async () => await st() === at && await menu(), 1500))) { blind.push(tag + ': действие не то ' + await st()); S.close(); continue; }
    // до каждой: мышь идёт в сторону нужной заметки, пока её не выделят; выйти за экран она не может
    const bad = await js(`(function(){var x=${p.x},y=${p.y},W=innerWidth,H=innerHeight,rows=document.querySelectorAll('#notes .nr');
      for(var t of [0,7,3,4]){for(var i=0;i<90;i++){if(!document.body.classList.contains('menu'))return (t+1)+' ушло';var a=document.querySelector('#notes .nr.sel'),b=rows[t];if(a===b)break;
        var dy=a?Math.sign(b.offsetTop-a.offsetTop):y>H-20?-1:1,dx=a&&!dy?Math.sign(b.offsetLeft-a.offsetLeft):0;x=Math.max(0,Math.min(W-1,x+dx*7));y=Math.max(0,Math.min(H-1,y+dy*7));
        window.dispatchEvent(new MouseEvent('mousemove',{clientX:x,clientY:y}))}if(i>=90)return (t+1)+' не дошла'}return ''})()`);
    if (bad) blind.push(tag + ' → ' + bad);
    if (n === 4 && at === 1 && !far) await shot('b-' + view);
    S.close(); await wait(20);
  }
  ok(!blind.length, '«Отпусканием»: до любой из восьми — движением, во всех видах, и от края экрана' + (blind.length ? ' — ' + blind.length + ': ' + blind.slice(0, 6).join(' | ') : ''));
  ok(!wrong.length, 'окошко целиком на экране, не на значках, читается' + (wrong.length ? ' — ' + wrong.length + ': ' + wrong.slice(0, 4).join(' | ') : ''));
  ok(!lost.length, 'до любой заметки можно довести мышь' + (lost.length ? ' — ' + lost.length + ': ' + lost.slice(0, 6).join(' | ') : ''));
  await ui("localStorage.setItem('lumenFavs', '{}'); 1"); ipcMain.emit('set-selector-cfg', {}, null); ipcMain.emit('set-selector-items', {}, ['main', 'notes']);
  await hover(1); ok(!(await menu()) && /отметьте заметки/.test(await js("document.getElementById('ms').textContent")), 'ни одной не отмечено — сказано, где отметить');
  await ui("localStorage.setItem('lumenFavs', '{битое'); 1"); await open(); ok(S.shown() && !(await menu()), 'битое хранилище не мешает'); S.close();
  } catch (e) { console.log('ОШИБКА', e && e.stack || e); fails++; }
  console.log(fails ? '\nПРОВАЛОВ: ' + fails : '\n«Мои заметки»: всё в порядке'); app.exit(fails ? 1 : 0);
});
app.on('will-quit', (e) => { e.preventDefault(); setTimeout(() => { try { fs.rmSync(UD, { recursive: true, force: true }); } catch (x) {} app.exit(fails ? 1 : 0); }, 800); });

/**
 * Раздел «Видео»: формат кадра (9:16, 1:1, свой) и «Найти моменты» в правой части окна (31.12.2026).
 *   npm run test:videoframe   (настоящий main.js, невидимый рабочий стол; SHOT=<папка> — снимки)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, dialog, globalShortcut, desktopCapturer, nativeImage } = require('electron');
desktopCapturer.getSources = async () => [];
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const ROOT = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_vframe_' + process.pid), VID = path.join(UD, 'Видео'), SHOT = process.env.SHOT;
const VM = require('../video/video_main.js'), FIT = require('../video/fit.js');
for (const d of ['local', 'Видео', 'Готово']) fs.mkdirSync(path.join(UD, d), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(ROOT); app.setAppPath(ROOT); app.setPath('videos', VID);
app.on('browser-window-created', (e, w) => w.webContents.setAudioMuted(true));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 110000);
const SRC = path.join(VID, 'Задержание.mp4'), OUT = path.join(UD, 'Готово'); fs.copyFileSync(path.join(__dirname, 'fixtures', 'record_two_tracks.mp4'), SRC);
let saveTo = null; dialog.showSaveDialog = async () => saveTo ? { canceled: false, filePath: saveTo } : { canceled: true };

console.log('размер кадра:');
{
  const p = (w, h, o) => { const r = FIT.plan(Object.assign({ w, h, fps: 60, rate: 6e7, len: 30, up: true }, o)); return r.w + '×' + r.h; };
  const got = [p(607.5, 1080), p(607.5, 1080, { top: 720 }), p(1080, 1080), p(864, 1080), p(1440, 1080), p(1920, 823), p(2560, 1440), p(101, 180)].join(' ');
  ok(got === '1080×1920 720×1280 1080×1080 1080×1350 1440×1080 1920×824 1920×1080 202×360', '9:16 — 1080×1920, остальные не растягиваются: ' + got);
  ok(p(1080, 1920, { up: false }) === '1080×1920' && p(1920, 1080, { up: false }) === '1920×1080', 'вертикальная запись без формата остаётся целой');
}

require('../main.js');
app.whenReady().then(async () => { try {
  const find = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => find() && find().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = find(), ui = (c) => main.webContents.executeJavaScript(c), errs = [], V = 'ProtocolVideo._';
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  main.setSize(1040, 720); await wait(200);
  const T = (s) => ui(`[].map.call(document.querySelectorAll('${s}'),function(x){return x.textContent.trim()}).join(' | ')`);
  const press = (s, t) => ui(`(function(){var b=[].filter.call(document.querySelectorAll('${s}'),function(b){return ((b.getAttribute('aria-label')||'')+'|'+b.textContent.trim()).indexOf(${JSON.stringify(t || '')})>=0&&!b.disabled})[0];if(b)b.click();return !!b})()`);
  const snap = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await wait(350); const i = await main.webContents.capturePage(); if (!i.isEmpty()) fs.writeFileSync(path.join(SHOT, name + '.png'), i.toPNG()); };
  const fits = () => ui("(function(){var m=document.querySelector('.main'),b=m.getBoundingClientRect(),out=[].filter.call(document.querySelectorAll('.vep *'),function(e){if(e.closest('.vebar')||e.closest('svg')||e.closest(':is(.vechips,.velist,.veaskb,.velks)')||e.closest('.vecov'))return false;var r=e.getBoundingClientRect();return r.width&&(r.right>b.right+1||r.left<b.left-1||r.bottom>b.bottom+1||r.top<b.top-1)}).map(function(e){return e.className||e.tagName});return out.concat(m.scrollHeight>m.clientHeight+1?['прокрутка']:[]).join()})()");
  const rect = (s) => ui(`(function(){var e=document.querySelector('${s}');if(!e)return null;var r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`);
  const key = (code) => ui(`(document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:'${code}',code:'${code}',bubbles:true,cancelable:true}));1`);
  const drag = async (x0, y0, x1, y1) => {
    const r = await rect('.vecv'), at = (x, y) => ({ x: Math.round(r[0] + x * r[2]), y: Math.round(r[1] + y * r[3]) }), send = (type, p, o) => main.webContents.sendInputEvent(Object.assign({ type, button: 'left', clickCount: 1 }, p, o));
    send('mouseMove', at(x0, y0), { button: undefined }); send('mouseDown', at(x0, y0)); for (let k = 1; k <= 4; k++) { send('mouseMove', at(x0 + (x1 - x0) * k / 4, y0 + (y1 - y0) * k / 4), { modifiers: ['leftButtonDown'] }); await wait(25); } send('mouseUp', at(x1, y1)); await wait(120);
  };
  const crop = () => ui(`(function(){var q=${V}.crop(${V}.P.clips[0]);return q&&[q.x,q.y,q.w,q.h].map(function(n){return Math.round(n*1000)/1000})})()`);
  /** Кадр t файла: at(x, y) — цвет места, доли картинки. */
  const grab = async (file, t, o) => { const was = saveTo; saveTo = path.join(OUT, 'кадр.png'); await ui(`(async function(){var o=await winAPI.videoOpen({path:${JSON.stringify(file)}});var r=await winAPI.videoFrame(Object.assign({id:o.id,t:${t}},${JSON.stringify(o || {})}));winAPI.videoClose(o.id);return r})()`); const im = nativeImage.createFromPath(saveTo), s = im.getSize(), b = im.toBitmap(); saveTo = was; return { w: s.width, h: s.height, at: (x, y) => { const c = [0, 0, 0]; let n = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const i = (Math.max(0, Math.min(s.height - 1, Math.floor(y * s.height) + dy)) * s.width + Math.max(0, Math.min(s.width - 1, Math.floor(x * s.width) + dx))) * 4; for (let k = 0; k < 3; k++) c[k] += b[i + k]; n++; } return c.map((v) => v / n); } }; };
  const same = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / 3;
  const saved = () => until(async () => /Готово|не /.test(await T('.vedone b, .veerr')), 40000);
  const pick = async (f) => { if (!(await ui("!!document.querySelector('.vefmt')"))) await press('.vesz.frm'); await wait(80); await press('.vefmt .vefg button', f); await wait(120); };

  console.log('выбор формата:');
  await ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Видео')===0})[0].click();1"); await until(() => ui("!!document.querySelector('.veli button')")); await ui("document.querySelector('.veli button').click();1"); await until(() => ui("(document.querySelector('.vepic video')||{}).readyState>=2"), 10000);
  ok(await crop() === null && !(await ui(V + '.small()')) && await T('.vesz.frm') === 'Формат', 'сначала — как в ролике, без сжатия');
  await press('.vesz.frm'); await wait(100); ok(await ui("document.querySelectorAll('.vefmt .vefg button').length") === 8 && await fits() === '', 'восемь форм и свой: ' + await T('.vefmt .vefg b'), await fits()); await snap('1-pick');
  await pick('16:9'); ok(await crop() === null && !(await ui(V + '.small()')), 'ролик и так 16:9 — ничего не пережимается');
  await pick('9:16'); let q = await crop(); ok(q && Math.abs(q[2] - 0.316) < 0.002 && Math.abs(q[0] - 0.342) < 0.002 && q[3] === 1, '9:16 — рамка посередине', q);
  ok(await ui(V + '.small()') && /Формат 9:16, 202×360/.test(await T('.vesum i')) && await fits() === '', 'сказано, что выйдет: ' + await T('.vesum i'), await fits()); await key('Escape'); await wait(80); await snap('2-916');
  const fr = await rect('.vecrop i'), pic = await rect('.vecv'); ok(Math.abs(fr[2] / fr[3] - 9 / 16) < 0.01 && Math.abs(fr[0] - pic[0] - pic[2] * q[0]) < 1.5, 'рамка видна на картинке, остальное затемнено', [fr, pic]);

  console.log('рамку двигают мышью:');
  const h0 = await ui(V + '.P.hist.length'); await drag(0.5, 0.5, 0.25, 0.5); q = await crop(); ok(Math.abs(q[0] - 0.092) < 0.01 && await ui(V + '.P.hist.length') === h0 + 1 && await ui("document.querySelector('.vepic video').paused"), 'потянули — поехала, видео не включилось', q);
  await drag(0.3, 0.5, -0.4, 0.5); q = await crop(); ok(q[0] === 0, 'за край картинки не выходит', q);
  await ui(V + '.undo();' + V + '.undo();1'); await wait(80); q = await crop(); ok(Math.abs(q[0] - 0.342) < 0.002, 'Ctrl+Z — на прежнее место', q);
  const clk = async () => { const r = await rect('.vecv'), p = { x: Math.round(r[0] + r[2] * 0.15), y: Math.round(r[1] + r[3] * 0.8), button: 'left', clickCount: 1 }; main.webContents.sendInputEvent(Object.assign({ type: 'mouseDown' }, p)); main.webContents.sendInputEvent(Object.assign({ type: 'mouseUp' }, p)); }; await clk(); ok(await until(() => ui("!document.querySelector('.vepic video').paused"), 3000) && await ui("!!document.querySelector('.vecrop.play')"), 'щелчок — смотреть, по краям чёрное: видно то, что выйдет'); await wait(200); await snap('3-play'); await clk(); await wait(150);
  await ui(`${V}.set({cur:20});1`); await key('Home'); await wait(300);

  console.log('подпись, приближение, замазанное:');
  await press('.vepx button', 'Подпись'); await wait(150); await ui("(function(){var e=document.querySelector('.vect');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Обыск у банка');e.dispatchEvent(new Event('input',{bubbles:true}))})();1"); await wait(150);
  let c1 = await rect('.vecov.text'), f1 = await rect('.vecrop i'); ok(c1[0] >= f1[0] && c1[0] + c1[2] <= f1[0] + f1[2] + 1 && c1[2] > f1[2] * 0.8, 'подпись — внутри рамки', [c1, f1]); await snap('4-text'); const foot = () => ui("(function(){var c=document.querySelector('.veset').getBoundingClientRect(),f=document.querySelector('.veset .vefoot').getBoundingClientRect();return Math.round(c.bottom-f.bottom)})()"); ok(await foot() >= 6, 'кнопки правки не налезают на сохранение', await foot()); main.setSize(1040, 640); await wait(300); ok(await foot() >= 6 && await fits() === '', 'и в окне 1040×640', [await foot(), await fits()]); await snap('4-text-640'); main.setSize(1040, 720); await wait(300);
  await drag(0.5, 0.83, 0.5, 0.5); const ty = await ui(`${V}.P.covers[0].y`); ok(Math.abs(ty - 0.45) < 0.03, 'двигается вместе с мышью', ty); await key('Escape');
  await press('.vepx button', 'Приблизить'); await wait(80); await drag(0.4, 0.2, 0.55, 0.7); let z = await ui(`(function(){var v=${V}.P.covers[1];return [v.w*320,v.h*180]})()`); ok(Math.abs(z[0] / z[1] - 9 / 16) < 0.01, 'приближаемое место — той же формы, что кадр', z); await snap('5-zoom');
  await pick('1:1'); z = await ui(`(function(){var v=${V}.P.covers[1];return [v.w*320,v.h*180,v.x>=0&&v.x+v.w<=1&&v.y>=0&&v.y+v.h<=1]})()`); ok(Math.abs(z[0] / z[1] - 1) < 0.01 && z[2], 'сменили формат — и она сменилась', z);
  await ui(V + '.undo();1'); ok(await T('.vesz.frm') === '9:16', 'Ctrl+Z возвращает и формат'); await ui(`${V}.set({covers:[],pick:0});1`); await key('Escape'); await wait(80);

  console.log('в файле — ровно рамка:');
  await drag(0.5, 0.5, 0.62, 0.5); q = await crop(); await ui(`${V}.trim(6,true);${V}.set({cur:1,covers:[{n:1,c:${V}.P.clips[0].id,a:0,b:90,k:'',blur:false,x:${q[0]}+0.05,y:0.2,w:0.1,h:0.2}]});1`); await wait(100);
  saveTo = path.join(OUT, 'вертикаль.mp4'); await press('.veft .vebtn', 'Сохранить'); await saved(); const r = VM.read(saveTo); ok(r.video.w === 202 && r.video.h === 360 && Math.abs(r.duration - 6) < 0.3 && r.audio.length === 1, 'вертикальный файл ' + r.video.w + '×' + r.video.h + ', ' + r.duration.toFixed(1) + ' с, со звуком', await T('.veerr'));
  { const a = await grab(SRC, 3), b = await grab(saveTo, 3); let d = 0, w = 0, n = 0; for (const x of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const y of [0.5, 0.6, 0.7, 0.8, 0.9]) { d += same(b.at(x, y), a.at(q[0] + x * q[2], y)); w += same(b.at(x, y), a.at(x * q[2], y)); n++; } ok(d / n < 9 && w > d * 2, 'картинка — из рамки, а не с края: разница ' + (d / n).toFixed(1) + ' против ' + (w / n).toFixed(1));
    const m = b.at(0.3, 0.3); ok(m.every((v) => v < 34), 'замазанное — на своём месте', m); }
  await press('.vedone .cxghost'); const g = await grab(SRC, 3, { crop: { x: q[0], y: 0, w: q[2], h: 1 } }); ok(g.w === 101 && g.h === 180, 'и «Сохранить кадр» — в этом формате', [g.w, g.h]);

  { const z = { id: 0, a: 0, b: 90, k: 'zoom', t: '', blur: false, x: 0.6, y: 0.3, w: q[2] / 2, h: 0.5 }, a = await grab(SRC, 3), b = await ui(`${V}.P.clips.length`) && await (async () => { const was = saveTo; saveTo = path.join(OUT, 'лупа.png'); await ui(`(async function(){var o=await winAPI.videoOpen({path:${JSON.stringify(SRC)}});var r=await winAPI.videoFrame({id:o.id,t:3,crop:${JSON.stringify({ x: q[0], y: 0, w: q[2], h: 1 })},covers:[Object.assign(${JSON.stringify(z)},{id:o.id})]});winAPI.videoClose(o.id);return r})()`); const im = nativeImage.createFromPath(saveTo), s = im.getSize(), m = im.toBitmap(); saveTo = was; return { w: s.width, h: s.height, at: (x, y) => { const i = (Math.floor(y * s.height) * s.width + Math.floor(x * s.width)) * 4; return [m[i], m[i + 1], m[i + 2]]; } }; })();
    let d = 0, n = 0; for (const x of [0.2, 0.5, 0.8]) for (const y of [0.2, 0.5, 0.8]) { d += same(b.at(x, y), a.at(z.x + x * z.w, z.y + y * z.h)); n++; } ok(b.w === 101 && d / n < 25, 'приближенное занимает всю рамку: разница ' + (d / n).toFixed(1), [b.w, b.h]); }
  { // второй ролик — вертикальный: у каждого своя рамка, файл один
    await ui(`(async function(){var r=await winAPI.videoOpen({path:${JSON.stringify(path.join(OUT, 'вертикаль.mp4'))}});await ${V}.add(r);${V}.setFrame('1:1')})()`); await wait(200); const all = await ui(`${V}.P.clips.map(function(c){var q=${V}.crop(c);return Math.round(q.w*c.w)+'×'+Math.round(q.h*c.h)}).join(' ')`); saveTo = path.join(OUT, 'квадрат.mp4'); await press('.veft .vebtn', 'Сохранить'); await saved(); const r = VM.read(saveTo);
    ok(all === '180×180 202×202' && r.video.w === 202 && r.video.h === 202 && Math.abs(r.duration - 12) < 0.5, 'горизонтальный и вертикальный ролики — одним квадратным файлом: ' + r.duration.toFixed(1) + ' с', [all, r.video.w, r.video.h, await T('.veerr')]);
    const a = await grab(SRC, 3), b = await grab(saveTo, 3), f = await grab(path.join(OUT, 'вертикаль.mp4'), 2), e = await grab(saveTo, 8); let d = 0, d2 = 0, n = 0; const u = await ui(`${V}.crop(${V}.P.clips[0])`); for (const x of [0.2, 0.5, 0.8]) for (const y of [0.7, 0.85]) { d += same(b.at(x, y), a.at(u.x + x * u.w, y)); d2 += same(e.at(x, y), f.at(x, (1 - 202 / 360) / 2 + y * 202 / 360)); n++; } ok(d / n < 12 && d2 / n < 12, 'и каждый — из своей рамки: ' + (d / n).toFixed(1) + ', ' + (d2 / n).toFixed(1));
    await press('.vedone .cxghost'); await ui(`${V}.P.hist.length;1`); await ui("[].filter.call(document.querySelectorAll('.veclips button'),function(b){return b.getAttribute('aria-label')==='Убрать ролик'})[1].click();1"); await wait(100); await ui(`${V}.setFrame('9:16');1`); await wait(80); }

  console.log('свой формат, «Продолжить монтаж»:');
  await press('.vesz.frm'); await wait(80); const own = (v) => ui(`(function(){var e=document.querySelector('.vefmt input');e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'${v}');e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))})();1`);
  await own('ерунда'); await wait(80); ok(await T('.vesz.frm') === '9:16', 'не формат — ничего не меняется'); await own('1000х1500'); await wait(100); ok(await T('.vesz.frm') === '2:3' && await ui("document.querySelector('.vefmt input').value") === '2:3', '«1000х1500» — это 2:3', await T('.vesz.frm'));
  q = await crop(); await wait(600); await main.webContents.reload(); await wait(400); await until(() => ui("!!document.querySelector('.navitem')").catch(() => false), 9000); await ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Видео')===0})[0].click();1"); await until(() => ui("!!document.querySelector('.work .veli button')")); await press('.work .veli button'); await until(() => ui("(document.querySelector('.vepic video')||{}).readyState>=2"), 10000);
  ok(await T('.vesz.frm') === '2:3' && JSON.stringify(await crop()) === JSON.stringify(q), 'формат и место рамки — на месте', [q, await crop()]);
  await pick('Исходный'); ok(await crop() === null && await T('.vesz.frm') === 'Формат', 'и обратно — «Исходный»'); await key('Escape');

  console.log('«Найти моменты» — в правой части:');
  await press('.vefnd button', 'Найти моменты'); await wait(120); const card = await rect('.veask'), side = await rect('.veside');
  ok(card && Math.abs(card[0] - side[0]) < 1 && Math.abs(card[2] - side[2]) < 1 && !(await ui("!!document.querySelector('.vekeys.vefind,.velist')")) && await fits() === '', 'карточкой во всю правую часть, без окошка поверх', [card, side, await fits()]); await snap('6-find');
  await ui("document.querySelector('.vebar').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));1"); await press('.vectl button', 'Разрезать'); await wait(80); ok(await ui("!!document.querySelector('.veask')"), 'щелчок по полосе её не закрывает');
  ok(await ui("(function(){var b=document.querySelector('.veaskb'),i=b.querySelector('input').getBoundingClientRect(),r=b.getBoundingClientRect();return b.scrollHeight<=b.clientHeight+1&&i.bottom<=r.bottom})()"), 'ник и пояснения видны целиком, без прокрутки');
  await key('Escape'); await wait(80); ok(await ui("!document.querySelector('.veask')") && main.isVisible() && !main.isMinimized() && await ui("!!document.querySelector('.vebar')"), 'Esc — назад к моментам, Protocol на месте');
  for (const [w, h] of [[1040, 640], [1500, 900], [720, 560]]) { main.setSize(w, h); await wait(300); await press(':is(.vehd,.vefnd) button', 'Найти моменты'); await wait(100); const a = await fits(), go = await rect('.vefgo .cxdone'); await snap('7-find-' + w + 'x' + h); await key('Escape'); await wait(60); await press('.vesz.frm'); await wait(100); const b = await fits(); await snap('8-pick-' + w + 'x' + h); await key('Escape'); if (w === 720) { await ui(V + ".setFrame('21:9');1"); await wait(100); ok(await fits() === '', '720: с выбранным форматом строка не переносится', await fits()); await snap('8-set-720'); await ui(V + '.undo();1'); } ok(a === '' && b === '' && go && go[3] > 20, w + '×' + h + ': поиск и форматы помещаются', [a, b, go]); }
  main.setSize(1040, 720); await wait(300); await ui("document.documentElement.setAttribute('data-theme','light');1"); await press('.vefnd button', 'Найти моменты'); await snap('9-light-find'); await key('Escape'); await pick('4:5'); await snap('9-light-pick');
  ok(!errs.length, 'ошибок в окне нет', errs);
} catch (e) { bad++; console.log('  ПРОВАЛ  ' + (e && e.stack || e)); }
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0);
});

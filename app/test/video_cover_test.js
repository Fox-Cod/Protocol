/**
 * Раздел «Видео»: «Замазать», «Подпись», «Приблизить» и громкость дорожек (28.12.2026).
 *   npm run test:videocover   (настоящий main.js, невидимый рабочий стол; SHOT=<папка> — снимки)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, dialog, globalShortcut, nativeImage, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const ROOT = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_vcover_' + process.pid), VID = path.join(UD, 'Видео'), SHOT = process.env.SHOT;
const VM = require('../video/video_main.js'), MP4 = require('../video/mp4.js');
for (const d of ['local', 'Видео', 'Готово']) fs.mkdirSync(path.join(UD, d), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(ROOT); app.setAppPath(ROOT); app.setPath('videos', VID);
app.on('browser-window-created', (e, w) => w.webContents.setAudioMuted(true));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 170000);
const SRC = path.join(VID, 'Задержание.mp4'), OUT = path.join(UD, 'Готово'); fs.copyFileSync(path.join(__dirname, 'fixtures', 'record_two_tracks.mp4'), SRC);
{ const b = Buffer.alloc(2e7); b.writeUInt32BE(2e7, 0); b.write('free', 4); fs.appendFileSync(SRC, b); }   // пустое место в конце: ролик «весит» 20 МБ, как настоящий
let saveTo = null; dialog.showSaveDialog = async () => saveTo ? { canceled: false, filePath: saveTo } : { canceled: true };

console.log('что сжимать заново:');
{
  const v = VM.read(SRC).video, all = MP4.pieces(v, 0, 90, [{ a: 0, b: Infinity }]), mid = MP4.pieces(v, 0, 90, [{ a: 30, b: 32 }]), none = MP4.pieces(v, 0, 90, []), out = MP4.pieces(v, 40, 50, [{ a: 10, b: 20 }]);
  ok(all.length === 1 && all[0].enc && all[0].a === 0 && Math.abs(all[0].b - v.end) < 0.01, 'замазано везде — сжимается всё, одним куском', all);
  ok(mid.length === 3 && !mid[0].enc && mid[1].enc && !mid[2].enc && mid[1].a <= 30 && mid[1].b >= 32 && mid[0].to < mid[2].from, 'замазано 2 секунды — заново только их группы кадров: ' + mid[1].a.toFixed(1) + '…' + mid[1].b.toFixed(1), mid);
  ok(JSON.stringify(none) === JSON.stringify(MP4.pieces(v, 0, 90)) && JSON.stringify(out) === JSON.stringify(MP4.pieces(v, 40, 50)), 'не задевает кусок — всё как было');
}

require('../main.js');
app.whenReady().then(async () => { try {
  const find = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => find() && find().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = find(), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) { errs.push(e.message); console.log('  в окне: ' + String(e.message).slice(0, 300)); } });
  main.setSize(1040, 720); await wait(200);
  const T = (s) => ui(`[].map.call(document.querySelectorAll('${s}'),function(x){return x.textContent.trim()}).join(' | ')`);
  const press = (s, t) => ui(`(function(){var b=[].filter.call(document.querySelectorAll('${s}'),function(b){return ((b.getAttribute('aria-label')||'')+'|'+b.textContent.trim()).indexOf(${JSON.stringify(t || '')})>=0&&!b.disabled})[0];if(b)b.click();return !!b})()`);
  const nav = () => ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Видео')===0})[0].click();1");
  const snap = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await wait(350); const i = await main.webContents.capturePage(); if (!i.isEmpty()) fs.writeFileSync(path.join(SHOT, name + '.png'), i.toPNG()); };
  const fits = () => ui("(function(){var m=document.querySelector('.main'),b=m.getBoundingClientRect(),out=[].filter.call(document.querySelectorAll('.vep *'),function(e){if(e.closest('.vebar')||e.closest('svg')||e.closest(':is(.vechips,.velist)')||e.closest('.vecov'))return false;var r=e.getBoundingClientRect();return r.width&&(r.right>b.right+1||r.left<b.left-1||r.bottom>b.bottom+1||r.top<b.top-1)}).map(function(e){return e.className||e.tagName});[].forEach.call(document.querySelectorAll('.veplr>*,.vepc>*,.veft>*,.vepx>*,.vecard>*,.vecard p>*,.vefoot>*'),function(e){var r=e.getBoundingClientRect(),q=e.parentNode.getBoundingClientRect();if(r.width&&r.right>q.right+1)out.push('обрезано '+(e.className||e.tagName))});return out.concat(m.scrollHeight>m.clientHeight+1?['прокрутка']:[]).join()})()");
  const saved = () => until(async () => /Готово|не /.test(await T('.vedone b, .veerr')), 40000);
  // мышь — событиями своего окна (webContents), настоящую не трогаем
  const pic = () => ui("(function(){var r=document.querySelector('.vecv').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  const jumped = [];
  const drag = async (x0, y0, x1, y1) => {
    const r = await pic(), at = (x, y) => ({ x: Math.round(r[0] + x * r[2]), y: Math.round(r[1] + y * r[3]) }), send = (type, p, o) => main.webContents.sendInputEvent(Object.assign({ type, button: 'left', clickCount: 1 }, p, o));
    send('mouseMove', at(x0, y0), { button: undefined }); send('mouseDown', at(x0, y0)); for (let k = 1; k <= 4; k++) { send('mouseMove', at(x0 + (x1 - x0) * k / 4, y0 + (y1 - y0) * k / 4), { modifiers: ['leftButtonDown'] }); await wait(25); } const r2 = await pic(); if (Math.abs(r2[3] - r[3]) > 1) jumped.push([r[3], r2[3]]); send('mouseUp', at(x1, y1)); await wait(120);
  };
  const cov = () => ui("JSON.stringify(ProtocolVideo._.P.covers.map(function(v){return [v.a,v.b,v.x,v.y,v.w,v.h].map(function(n){return Math.round(n*100)/100}).concat(!!v.blur)}))").then(JSON.parse);
  const key = (code) => ui(`(document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:'${code}',code:'${code}',bubbles:true,cancelable:true}));1`);
  /** Цвет места (доли картинки) в кадре t файла: [r, g, b]. */
  const px = async (file, t, x, y, covers) => { const was = saveTo; saveTo = path.join(OUT, 'кадр.png'); const r = await ui(`(async function(){var o=await winAPI.videoOpen({path:${JSON.stringify(file)}});var r=await winAPI.videoFrame({id:o.id,t:${t}});winAPI.videoClose(o.id);return r})()`); const im = nativeImage.createFromPath(saveTo), s = im.getSize(), b = im.toBitmap(), i = (Math.floor(y * s.height) * s.width + Math.floor(x * s.width)) * 4; saveTo = was; return r.ok ? [b[i + 2], b[i + 1], b[i]] : [r.error]; };
  /** Сколько резких переходов внутри клеток размытия (клетка 8 точек, края клеток не в счёт) — на замазанном месте 64…161 × 36…107. */
  const steps = async (file, t) => { await px(file, t, 0, 0); const im = nativeImage.createFromPath(path.join(OUT, 'кадр.png')), s = im.getSize(), b = im.toBitmap(); let n = 0; for (let y = 40; y < 100; y++) for (let x = 66; x < 158; x++) { const c = (x - 64) % (97 / 12); if (c < 2 || c > 6) continue; const i = (y * s.width + x) * 4; if (Math.abs(b[i] - b[i + 4]) + Math.abs(b[i + 1] - b[i + 5]) + Math.abs(b[i + 2] - b[i + 6]) > 90) n++; } return n; };
  const black = (c) => c.length === 3 && c.every((v) => v < 34), near = (a, b, d) => a.length === 3 && a.every((v, i) => Math.abs(v - b[i]) <= d);

  console.log('обвести:');
  await nav(); await until(() => ui("!!document.querySelector('.veli button')")); await press('.veli button', ''); await until(() => ui("(document.querySelector('.vepic video')||{}).readyState>=2"), 10000);
  const r0 = await pic(); ok(Math.abs(r0[2] / r0[3] - 320 / 180) < 0.02, 'слой лежит точно по картинке', r0);
  const winks = () => ui("[].filter.call(document.querySelectorAll('.cov .veib2,.cov .vetm,.cov .vect'),function(e){return e.getAnimations().some(function(a){return /vewink/.test(a.animationName)&&a.effect.getTiming().iterations===2})}).map(function(e){return e.getAttribute('aria-label')||e.textContent}).join('|')");
  await press('.vepx button', 'Замазать'); await wait(80); ok(/Обведите мышью/.test(await T('.vecvh')), 'сказано, что делать'); await snap('1-draw');
  await key('Escape'); await wait(80); ok(!(await T('.vecvh')) && main.isVisible() && !main.isMinimized(), 'Esc — передумал, Protocol на месте');
  await press('.vepx button', 'Замазать'); await wait(60); await drag(0.5, 0.5, 0.501, 0.501); ok((await cov()).length === 0 && !(await winks()) && /Обведите/.test(await T('.vecvh')), 'случайный щелчок — не область');
  await drag(0.1, 0.2, 0.4, 0.6); ok(/Весь ролик.*Готово/.test(await winks()), 'обвели — подмигивают', await winks()); let c = await cov(); ok(c.length === 1 && Math.abs(c[0][2] - 0.1) < 0.02 && Math.abs(c[0][3] - 0.2) < 0.02 && Math.abs(c[0][4] - 0.3) < 0.02 && Math.abs(c[0][5] - 0.4) < 0.02 && c[0][0] === 0 && c[0][1] >= 89.9, 'обвели — замазано на всём ролике', c);
  ok(c[0][6] === true && /Сделать чёрным/.test(await T('.cov')), 'сразу размыто; чёрным — по кнопке');
  ok(/^Замазано/.test(await T('.cov')) && !(await ui('ProtocolVideo._.small()')) && /сожмутся заново/.test(await T('.vesum i')) && await ui("document.querySelector('.vepic video').paused"), 'время и вид — в той же строке; сжимать весь ролик не нужно: ' + await T('.vesum i'));
  ok(await fits() === '', '1040×720: ничего не вылезло', await fits()); await snap('2-on');
  main.setSize(720, 560); await wait(300); ok(await fits() === '', '720×560: тоже', await fits()); await snap('2-720'); main.setSize(1040, 720); await wait(300);
  await drag(0.25, 0.4, 0.35, 0.4); c = await cov(); ok(Math.abs(c[0][2] - 0.2) < 0.02 && Math.abs(c[0][4] - 0.3) < 0.02, 'подвинули', c);
  await drag(0.5, 0.6, 0.6, 0.8); c = await cov(); ok(Math.abs(c[0][4] - 0.4) < 0.02 && Math.abs(c[0][5] - 0.6) < 0.02, 'потянули за угол', c);
  await ui('ProtocolVideo._.undo();1'); c = await cov(); ok(Math.abs(c[0][4] - 0.3) < 0.02, 'Ctrl+Z — одно движение', c);
  await drag(0.8, 0.9, 0.8, 0.9); ok(await ui("ProtocolVideo._.P.pick===0&&document.querySelector('.vepic video').paused"), 'щелчок мимо — выбор снят, просмотр не начался');
  await drag(0.35, 0.4, 0.35, 0.4); ok(await ui('ProtocolVideo._.P.pick') === 1, 'щелчок по замазанному — снова выбрано');

  console.log('время и файл:');
  await ui("ProtocolVideo._.setCover(1,{blur:false});ProtocolVideo._.coverEdge(1,'a',10.05);ProtocolVideo._.coverEdge(1,'b',20.05);1"); await wait(80); c = await cov(); ok(c[0][0] === 10 && c[0][1] === 20, 'края времени — на начало кадра', c); ok(await ui("document.querySelector('.vecov').classList.contains('away')"), 'вне своего времени — пунктиром'); await snap('3-part');
  await key('Escape'); await wait(80); ok(await ui("document.querySelector('.vecov').style.display") === 'none', 'не выбрано и не его время — не видно');
  const X = 0.35, Y = 0.4, src15 = await px(SRC, 15, X, Y), src30 = await px(SRC, 30, X, Y); ok(!black(src15) && !black(src30), 'в исходнике там картинка', [src15, src30]);
  saveTo = path.join(OUT, 'часть.mp4'); await press('.veft .vebtn', ''); await saved(); ok(/Готово/.test(await T('.vedone b')), 'сохранилось: ' + await T('.vedone b') + await T('.veerr'));
  const F = saveTo, at = {}; for (const t of [9.8, 10, 15, 19.8, 20, 30]) at[t] = await px(F, t + 0.05, X, Y);
  ok(black(at[10]) && black(at[15]) && black(at[19.8]) && !black(at[9.8]) && !black(at[20]), 'чёрное ровно с 10-й по 20-ю секунду — до кадра', at);
  ok(near(at[30], src30, 3) && near(await px(F, 15.05, 0.8, 0.4), await px(SRC, 15.05, 0.8, 0.4), 14), 'остальная картинка — прежняя');
  const V = VM.read(F), S0 = VM.read(SRC); ok(V.video.n === S0.video.n && Math.abs(V.duration - S0.duration) < 0.05 && V.video.w === 320, 'кадры не потеряны, размер прежний: ' + V.video.n, [V.video.n, S0.video.n]);
  ok(fs.readdirSync(OUT).filter((f) => /protocol-/.test(f)).length === 0, 'временных файлов не осталось');

  console.log('сжатие, размытие, кадр, файл без точного реза:');
  await press('.vedone .cxghost', ''); await ui("(function(){var P=ProtocolVideo._.P;P.covers[0].a=0;P.covers[0].b=P.clips[0].duration;P.covers[0].blur=true;P.small=true;ProtocolVideo._.set({})})();1"); await wait(100); await snap('4-blur');
  saveTo = path.join(OUT, 'сжато.mp4'); await press('.veft .vebtn', ''); await saved(); const G = saveTo, b1 = await px(G, 15.05, X, Y), near0 = await steps(G, 15.05), was0 = await steps(SRC, 15.05);
  ok(/Готово/.test(await T('.vedone b')) && !black(b1) && was0 > 60 && near0 < was0 * 0.3, 'сжатый ролик — размыто: мелкого внутри клеток не осталось (' + was0 + ' → ' + near0 + ')', [b1, near0, was0, await T('.veerr')]);
  await press('.vedone .cxghost', ''); await ui("ProtocolVideo._.P.covers[0].blur=false;ProtocolVideo._.P.small=false;ProtocolVideo._.set({cur:15});1"); await wait(60);
  saveTo = path.join(OUT, 'снимок.png'); await press('.veplr button', 'Сохранить кадр'); await until(() => fs.existsSync(saveTo)); await wait(150); { const im = nativeImage.createFromPath(saveTo), s = im.getSize(), b = im.toBitmap(), i = (Math.floor(Y * s.height) * s.width + Math.floor(X * s.width)) * 4; ok(black([b[i], b[i + 1], b[i + 2]]), 'кадр картинкой — тоже замазан', [b[i], b[i + 1], b[i + 2]]); }
  await ui('ProtocolVideo._.P.clips[0].exact=false;ProtocolVideo._.set({});1'); await wait(80); ok(await ui('ProtocolVideo._.small()') && /только со сжатием/.test(await T('.vesum i')) && await ui("document.querySelector('.veopt .sw').disabled"), 'точно не разрезать — включается сжатие, и сказано почему'); await ui('ProtocolVideo._.P.clips[0].exact=true;ProtocolVideo._.set({});1');
  // даже если страница ошибётся — незамазанным не сохраняем
  saveTo = path.join(OUT, 'страховка.mp4'); { const r = await ui(`winAPI.videoSave({parts:[{id:ProtocolVideo._.P.clips[0].id,a:0,b:12}],small:false,exact:false,name:'x',covers:[{id:ProtocolVideo._.P.clips[0].id,a:0,b:90,x:.2,y:.2,w:.3,h:.4}]})`); ok(r.ok && black(await px(saveTo, 5.05, X, Y)), 'просили без сжатия, а вклеить нельзя — всё равно замазано', r); }

  console.log('подпись:');
  await ui('(function(){var P=ProtocolVideo._.P;ProtocolVideo._.set({covers:[],pick:0,small:false});return 1})()'); await ui("(function(){ProtocolVideo._.P.cur=40;ProtocolVideo._.set({})})();1"); await wait(60);
  await press('.vepx button', 'Подпись'); await wait(100); ok(await ui("document.activeElement.className") === 'vect' && await ui("!!document.querySelector('.vecov.text canvas.dim')"), 'курсор уже в поле, на картинке — где будет'); { const w = await winks(); ok(/Текст подписи/.test(w) && /Готово/.test(w) && !/Ближе/.test(w), 'поле и кнопки подмигивают: ' + w, w); if (SHOT) { await wait(170); fs.writeFileSync(path.join(SHOT, '9-wink.png'), (await main.webContents.capturePage()).toPNG()); } ok(await until(async () => !(await winks()) && !(await ui("!!document.querySelector('.wink0,.wink1')")), 2500) && await ui('document.activeElement.className') === 'vect', 'два раза — и всё, курсор на месте'); }
  await key('Escape'); await wait(80); ok((await cov()).length === 0 && main.isVisible() && !main.isMinimized(), 'передумали, не написав, — ничего не осталось');
  await press('.vepx button', 'Подпись'); await wait(80); main.webContents.insertText('Здесь меня ударили'); await wait(120); c = await cov();
  ok(c.length === 1 && c[0][0] === 40 && c[0][1] === 45 && await ui('ProtocolVideo._.P.covers[0].t') === 'Здесь меня ударили', 'на 5 секунд с места ползунка', c); ok(await fits() === '', 'помещается', await fits()); await snap('5-text');
  main.setSize(720, 560); await wait(300); ok(await fits() === '', '720×560: тоже', await fits()); await snap('5-720'); main.setSize(1040, 720); await wait(300);
  await key('Enter'); await wait(60); ok(await ui('ProtocolVideo._.P.pick') === 0 && (await cov()).length === 1, 'Enter — готово'); ok(/правками на картинке/.test(await T('.vesum i')), await T('.vesum i'));
  const line = async (file, t) => { await px(file, t, 0, 0); const im = nativeImage.createFromPath(path.join(OUT, 'кадр.png')), s = im.getSize(), b = im.toBitmap(); let white = 0, dark = 0, n = 0; for (let y = 152; y < 168; y++) for (let x = 68; x < 252; x++) { const i = (y * s.width + x) * 4; n++; if (b[i] > 190 && b[i + 1] > 190 && b[i + 2] > 190) white++; if (b[i] < 95 && b[i + 1] < 95 && b[i + 2] < 95) dark++; } return [white / n, dark / n]; };
  saveTo = path.join(OUT, 'подпись.mp4'); await press('.veft .vebtn', ''); await saved(); { const F2 = saveTo, i = await line(F2, 42.05), o = await line(F2, 39.8), o2 = await line(F2, 45.05); ok(i[0] > 0.05 && i[1] > 0.4 && o[1] < 0.2 && o2[1] < 0.2, 'в файле — белым по тёмному, ровно с 40-й по 45-ю', [i, o, o2]); } await press('.vedone .cxghost', '');

  console.log('приблизить:');
  await ui('ProtocolVideo._.set({covers:[],pick:0});1'); await ui("(function(){ProtocolVideo._.P.cur=20;ProtocolVideo._.set({})})();1"); await press('.vepx button', 'Приблизить'); await wait(60); ok(/приблизить/.test(await T('.vecvh')), 'сказано, что делать');
  await drag(0.1, 0.1, 0.5, 0.3); ok(/Готово/.test(await winks()), '«Приблизить» — тоже'); c = await cov(); ok(c.length === 1 && c[0][4] === c[0][5] && Math.abs(c[0][4] - 0.4) < 0.02 && c[0][0] === 20 && c[0][1] === 25, 'место — той же формы, что картинка, на 5 секунд', c); await snap('6-zoom');
  await drag(0.5, 0.5, 0.95, 0.99); c = await cov(); ok(c[0][4] === c[0][5] && c[0][2] + c[0][4] <= 1.001 && c[0][3] + c[0][5] <= 1.001 && c[0][4] > 0.6, 'за угол — форма та же, за край не вылезает', c); await ui('ProtocolVideo._.undo();1');
  await ui("ProtocolVideo._.P.covers.push({n:9,c:ProtocolVideo._.P.clips[0].id,a:0,b:90,x:.1,y:.1,w:.1,h:.4,blur:false});ProtocolVideo._.set({pick:0});1"); await wait(250);
  ok(await ui("document.querySelector('.vezm').style.display") === '' && await ui("document.querySelector('.vecov').style.display") === 'none', 'в просмотре — уже крупно'); await snap('6-look');
  saveTo = path.join(OUT, 'крупно.mp4'); await press('.veft .vebtn', ''); await saved(); { const F3 = saveTo, z = (await ui('JSON.stringify(ProtocolVideo._.P.covers[0])').then(JSON.parse)), big = [], src = []; for (const [x, y] of [[0.7, 0.2], [0.9, 0.5], [0.6, 0.85]]) { big.push(await px(F3, 22.05, x, y)); src.push(await px(SRC, 22.05, z.x + x * z.w, z.y + y * z.h)); }
    ok(big.every((v, i) => near(v, src[i], 45)), 'в файле — тот же кусок, крупно', [big, src]); ok(black(await px(F3, 22.05, 0.12, 0.5)) && !black(await px(F3, 22.05, 0.4, 0.5)) && black(await px(F3, 30.05, 0.15, 0.3)), 'замазанное — на своём месте и крупно, и после'); }
  await press('.vedone .cxghost', '');

  console.log('громкость дорожек:');
  await ui('ProtocolVideo._.set({covers:[],pick:0});1'); await press('.vesz.snd', ''); await wait(80); ok((await ui("document.querySelectorAll('.vesnd input[type=range]').length")) === 2 && /микрофон/.test(await T('.vesnd')), 'две дорожки — два ползунка'); ok(await fits() === '', 'окошко помещается', await fits()); await snap('7-sound');
  const loudness = async (file, g) => { saveTo = file; await ui(`ProtocolVideo._.set({gain:${JSON.stringify(g)}});1`); await press('.veft .vebtn', ''); await saved(); await press('.vedone .cxghost', ''); const src = VM.read(file); return ui(`(async function(){var o=await winAPI.videoOpen({path:${JSON.stringify(file)}}),b=await (await fetch(o.url).catch(function(){return null}))
    ;winAPI.videoClose(o.id);if(!b)return null;var x=new OfflineAudioContext(1,48000,48000),d=await x.decodeAudioData(await b.arrayBuffer()),a=d.getChannelData(0),s=0;for(var i=0;i<a.length;i++)s+=a[i]*a[i];return [Math.sqrt(s/a.length),${src.audio.length}]})()`); };
  const both = await loudness(path.join(OUT, 'з1.mp4'), [1, 1]), one = await loudness(path.join(OUT, 'з2.mp4'), [1, 0]), two = await loudness(path.join(OUT, 'з3.mp4'), [0, 1]), half = await loudness(path.join(OUT, 'з4.mp4'), [0.5, 0]);
  ok(both && one && two && half && [both, one, two, half].every((v) => v[1] === 1) && Math.abs(Math.hypot(one[0], two[0]) - both[0]) < both[0] * 0.15 && Math.abs(half[0] / one[0] - 0.5) < 0.05, 'каждая дорожка — отдельно, 50 % — вдвое тише', [both, one, two, half]);
  ok(/Звук изменён/.test(await T('.vesz.snd')) && /вашей громкостью/.test(await T('.vesum i')), 'видно, что громкость своя: ' + await T('.vesum i')); await ui('ProtocolVideo._.set({gain:[1,1]});1');

  await ui("ProtocolVideo._.set({covers:[{n:1,c:ProtocolVideo._.P.clips[0].id,a:0,b:90,x:.2,y:.2,w:.3,h:.4,blur:false}],pick:0});1");
  console.log('продолжить, убрать:');
  await ui('ProtocolVideo._.set({});1'); await wait(600); await main.webContents.reload(); await wait(400); await until(() => ui("!!document.querySelector('.navitem')").catch(() => false), 9000); await nav(); await until(() => ui("!!document.querySelector('.work .veli button')")); await press('.work .veli button', ''); await until(() => ui("(document.querySelector('.vepic video')||{}).readyState>=2"), 10000);
  ok((await cov()).length === 1 && Math.abs((await cov())[0][4] - 0.3) < 0.02, 'после перезапуска замазанное на месте', await cov());
  // плашки под кадрами: мышью — выбрать, подвинуть, потянуть за край
  const bar = async (n, x0, dx, edge) => {
    const r = await ui(`(function(){var r=document.querySelector('.vecvb[data-cv="${n}"]').getBoundingClientRect(),b=document.querySelector('.vebar').getBoundingClientRect();return [r.left,r.top,r.width,r.height,b.width,b.height]})()`), X0 = Math.round(edge === 'a' ? r[0] + 3 : edge === 'b' ? r[0] + r[2] - 3 : r[0] + r[2] * x0), y = Math.round(r[1] + r[3] / 2), send = (type, x, o) => main.webContents.sendInputEvent(Object.assign({ type, x: Math.round(x), y, button: 'left', clickCount: 1 }, o));
    send('mouseMove', X0, { button: undefined }); send('mouseDown', X0); for (let k = 1; k <= 4 && dx; k++) { send('mouseMove', X0 + dx * r[4] * k / 4, { modifiers: ['leftButtonDown'] }); await wait(25); } send('mouseUp', X0 + dx * r[4]); await wait(120); return r;
  };
  await ui("ProtocolVideo._.set({pick:0});1"); let br = await bar(1, 0.5, 0); ok(await ui('ProtocolVideo._.P.pick') === 1 && br[3] >= 18, 'плашка под кадрами — выбрать щелчком, высота ' + br[3], br);
  await ui("(function(){var P=ProtocolVideo._.P,c=P.clips[0].id;P.covers=P.covers.concat([{n:2,c:c,a:20,b:40,x:.2,y:.8,w:.6,h:.1,k:'text',t:'Здесь меня ударили'},{n:3,c:c,a:30,b:50,x:.2,y:.2,w:.4,h:.4,k:'zoom'},{n:4,c:c,a:60,b:70,x:.2,y:.8,w:.6,h:.1,k:'text',t:'Вторая'}]);ProtocolVideo._.set({pick:0,cur:0})})();1"); await wait(150);
  const tops = await ui("[].map.call(document.querySelectorAll('.vecvb'),function(e){return e.dataset.cv+':'+Math.round(e.getBoundingClientRect().top)}).sort().join()"); const tp = Object.fromEntries(tops.split(',').map((x) => x.split(':'))); ok(new Set([tp[1], tp[2], tp[3]]).size === 3 && tp[4] === tp[2], 'одновременные — на разных строках, остальные — на той же', tops); ok(/ударили/.test(await T('.vecvb')) && await fits() === '', 'на плашке — текст подписи; всё помещается', await fits()); await snap('9-bars'); if (SHOT) { await ui("document.documentElement.setAttribute('data-theme','light');ProtocolVideo._.set({pick:2});1"); await snap('9-light'); await ui("document.documentElement.setAttribute('data-theme','dark');ProtocolVideo._.set({pick:0});1"); await wait(200); }
  main.setSize(720, 560); await wait(300); ok(await fits() === '', '720×560: тоже', await fits()); await snap('9-720'); main.setSize(1040, 720); await wait(300); ok(!jumped.length, 'пока обводят, картинка под мышкой не меняет размер', jumped);
  const at2 = async (n) => (await ui(`(function(){var v=ProtocolVideo._.cover(${n});return [v.a,v.b]})()`)).map((x) => Math.round(x * 100) / 100), H0 = await ui('ProtocolVideo._.P.hist.length');
  await bar(2, 0.5, 0.2); let m2 = await at2(2); ok(Math.abs(m2[0] - 38) < 0.5 && Math.abs(m2[1] - m2[0] - 20) < 0.21 && await ui('ProtocolVideo._.P.pick') === 2, 'потянули — подвинулась, длина та же', m2); ok(await ui('ProtocolVideo._.P.hist.length') === H0 + 1, 'одно движение — один Ctrl+Z');
  await bar(2, 0, 0.1, 'b'); m2 = await at2(2); ok(Math.abs(m2[0] - 38) < 0.5 && Math.abs(m2[1] - 67) < 0.6, 'за правый край — длиннее', m2); await bar(2, 0, 0.05, 'a'); m2 = await at2(2); ok(Math.abs(m2[0] - 42.5) < 0.6 && Math.abs(m2[1] - 67) < 0.6, 'за левый — короче', m2); await bar(2, 0.5, 0.9); m2 = await at2(2); ok(m2[1] === 90 && m2[0] > 60, 'за конец ролика не уходит', m2);
  await ui("ProtocolVideo._.set({pick:1,covers:ProtocolVideo._.P.covers.filter(function(v){return v.n===1})});1"); await wait(80);
  await key('Delete'); await wait(80); ok((await cov()).length === 0 && await ui('ProtocolVideo._.P.segs.length===1&&!ProtocolVideo._.P.segs[0].off'), 'Delete — убрано замазанное, а не кусок'); await ui('ProtocolVideo._.undo();1'); ok((await cov()).length === 1, 'Ctrl+Z вернул');
  console.log('развернуть Protocol:');
  {
    const { screen } = require('electron'), navW = () => ui("Math.round((function(){var r=document.querySelector('.nav').getBoundingClientRect();return Math.max(0,r.right)})())"), b0 = main.getBounds(), a = screen.getDisplayMatching(b0).workArea, st = path.join(UD, 'window-state.json');
    await press('.vehd button', 'Развернуть'); await wait(600); let b = main.getBounds();
    ok(b.width >= a.width - 2 && b.height >= a.height - 3 && await navW() < 30, 'окно — на весь экран, боковая панель спрятана', [b, a, await navW()]); ok(await fits() === '' && /Обычный размер/.test(await T('.vehd')), 'всё на месте', await fits()); await snap('8-wide');
    await wait(400); ok(JSON.parse(fs.readFileSync(st, 'utf8')).width === b0.width, 'запомнен обычный размер, а не развёрнутый'); ok(await ui("JSON.parse(localStorage.lumenUI).navOpen") === true, 'и открытая панель');
    await ui("[].filter.call(document.querySelectorAll('.navitem'),function(x){return x.textContent.trim().indexOf('Избранное')===0})[0].click();1"); await wait(600); b = main.getBounds(); ok(b.width === b0.width && b.height === b0.height && b.x === b0.x && await navW() > 150, 'ушли в другой раздел — как было', [b, b0]);
    await nav(); await wait(600); ok(main.getBounds().width >= a.width - 2 && await navW() < 30, 'вернулись к монтажу — снова развёрнуто');
    await press('.vehd button', 'Обычный размер'); await wait(600); ok(main.getBounds().width === b0.width && await navW() > 150, 'второе нажатие — обратно');
    await press('.vehd button', 'Развернуть'); await wait(500); await press('.vehd button', 'Закрыть'); await wait(600); b = main.getBounds(); ok(b.width === b0.width && b.y === b0.y && await navW() > 150 && await ui("!!document.querySelector('.work .veli button')"), 'закрыли видео — окно и панель прежние, монтаж ждёт в «Продолжить»', [b, b0]);
  }
  ok(!errs.length, 'ошибок в окне нет', errs);
} catch (e) { bad++; console.log('  ПРОВАЛ  ' + (e && e.stack || e)); }
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0);
});

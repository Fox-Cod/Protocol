/**
 * Раздел «Видео»: короткий ролик из моментов, «не больше … МБ», «Продолжить монтаж» (28.12.2026).
 *   npm run test:videoshort   (настоящий main.js, невидимый рабочий стол; SHOT=<папка> — снимки)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, dialog, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const ROOT = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_vshort_' + process.pid), VID = path.join(UD, 'Видео'), SHOT = process.env.SHOT;
const VM = require('../video/video_main.js'), FIT = require('../video/fit.js');
for (const d of ['local', 'Видео', 'Готово']) fs.mkdirSync(path.join(UD, d), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(ROOT); app.setAppPath(ROOT); app.setPath('videos', VID);
app.on('browser-window-created', (e, w) => w.webContents.setAudioMuted(true));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 100000);
const SRC = path.join(VID, 'Задержание.mp4'), OUT = path.join(UD, 'Готово'); fs.copyFileSync(path.join(__dirname, 'fixtures', 'record_two_tracks.mp4'), SRC);
{ const b = Buffer.alloc(2e7); b.writeUInt32BE(2e7, 0); b.write('free', 4); fs.appendFileSync(SRC, b); }   // пустое место в конце: ролик «весит» 20 МБ, как настоящий
let saveTo = null; dialog.showSaveDialog = async () => saveTo ? { canceled: false, filePath: saveTo } : { canceled: true };

console.log('расчёт размера:');
{
  const p = (len, fit) => FIT.plan({ w: 3440, h: 1440, fps: 60, rate: 6e7, len, fit, sound: true }), a = p(20, 0), b = p(60, 2e7), c = p(240, 2e7), d = p(3000, 2e7);
  ok(a.w === 1920 && a.h === 804 && a.fps === 60 && a.bitrate > 8e6 && !a.cap, '«до 1080p» — как раньше', a);
  ok(b.w === 1920 && b.fps === 30 && b.cap && !b.level && b.bytes <= 2e7, 'минута в 20 МБ — кадров вдвое меньше, а чат читается', b);
  ok(c.level === 'low' && c.good > 60 && c.good < 200 && d.level === 'no', '4 минуты — мутно, 50 минут — никак; сказано, сколько выйдет хорошо: ' + Math.round(c.good) + ' с', [c, d]);
  const q7 = FIT.plan({ w: 1920, h: 1080, fps: 60, rate: 6e7, len: 60, top: 720 }), q4 = FIT.plan({ w: 1920, h: 1080, fps: 60, rate: 6e7, len: 60, top: 480 }), q1 = FIT.plan({ w: 1920, h: 1080, fps: 60, rate: 6e7, len: 60, top: 1080 });
  ok(q7.w === 1280 && q7.h === 720 && q4.w === 854 && q4.h === 480 && q4.bytes < q7.bytes && q7.bytes < q1.bytes, '720p и 480p — меньше картинка и файл: ' + [q1, q7, q4].map((x) => Math.round(x.bytes / 1e6)).join(' / ') + ' МБ за минуту', [q7, q4]);
  ok(FIT.plan({ w: 640, h: 360, fps: 30, len: 9, top: 480 }).w === 640, 'мелкий ролик не растягивается');
  for (const len of [5, 45, 90, 200, 400]) for (const fit of [2e7, 5e7, 1e8]) { const q = p(len, fit); if (q.bytes > fit || q.w % 2 || q.h % 2) ok(false, 'не больше предела', [len, fit, q]); }
}

require('../main.js');
app.whenReady().then(async () => { try {
  const find = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => find() && find().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = find(), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  main.setSize(1040, 720); await wait(200);
  const T = (s) => ui(`[].map.call(document.querySelectorAll('${s}'),function(x){return x.textContent.trim()}).join(' | ')`);
  const press = (s, t) => ui(`(function(){var b=[].filter.call(document.querySelectorAll('${s}'),function(b){return (b.textContent.trim()||b.getAttribute('aria-label')||'').indexOf(${JSON.stringify(t || '')})===0&&!b.disabled})[0];if(b)b.click();return !!b})()`);
  const nav = () => ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Видео')===0})[0].click();1");
  const segs = () => ui("ProtocolVideo._.P.segs.map(function(s){return (s.off?'-':'')+Math.round(s.a*10)/10+'…'+Math.round(s.b*10)/10}).join(' ')");
  const snap = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await wait(350); for (let k = 0; k < 6; k++) try { const i = await main.webContents.capturePage(); if (!i.isEmpty()) { fs.writeFileSync(path.join(SHOT, name + '.png'), i.toPNG()); return; } } catch (e) { await wait(200); } };
  // всё в окне и ничего не вылезло; окошко — тоже целиком на странице
  const fits = () => ui("(function(){var m=document.querySelector('.main'),b=m.getBoundingClientRect(),out=[].filter.call(document.querySelectorAll('.vep *'),function(e){if(e.closest('.vebar')||e.closest('svg')||e.closest(':is(.vechips,.velist)'))return false;var r=e.getBoundingClientRect();return r.width&&(r.right>b.right+1||r.left<b.left-1||r.bottom>b.bottom+1||r.top<b.top-1)}).map(function(e){return e.className||e.tagName});return out.concat(m.scrollHeight>m.clientHeight+1?['прокрутка']:[]).join()})()");
  const saved = () => until(async () => /Готово|не /.test(await T('.vedone b, .veerr')), 40000);
  const open = async () => { await until(() => ui("!!document.querySelector('.verec:not(.work) .veli button')")); await press('.verec:not(.work) .veli button'); await until(() => ui("(document.querySelector('.vepic video')||{}).readyState>=2"), 10000); };

  console.log('короткий ролик из моментов:');
  await nav(); await open(); ok(/Найти моменты/.test(await T('.vefnd')) && !/Собрать/.test(await T('.vefnd')), 'отметок нет — собирать нечего', await T('.vefnd'));
  await until(() => ui("(function(){var P=ProtocolVideo._,s=P.strips[P.P.clips[0].id];return !!(s&&s.peaks)})()"), 12000);
  // тихие места ролика мешали бы считать — звук подменён ровным
  await ui("(function(){var P=ProtocolVideo._,s=P.strips[P.P.clips[0].id];s.peaks=new Uint8Array(9000).fill(100);P.P.clips[0].marks=[{t:20,label:'Надеты наручники'},{t:40,end:55,label:'Зачитаны права'},{t:58,label:'Обыск'},{t:80,label:'Доставка'}];P.set({})})();1");
  ok(/^Моменты · 4/.test(await T('.vefnd')) && !(await ui("!!document.querySelector('[aria-label=\"Убрать найденные отметки\"]')")), 'отметки сцены Bodycam — тоже в строке, без «Найти моменты»');
  await press('.vefnd .cxghost', 'Собрать ролик'); await wait(100);
  ok(/Получится 0:57 из 1:30/.test(await T('.vearo')) && await fits() === '', 'сколько выйдет — видно сразу: ' + await T('.vearo .vefgo i'), [await T('.vearo'), await fits()]); await snap('1-around');
  for (const [w, h] of [[720, 560], [1500, 900], [1040, 720]]) { main.setSize(w, h); await wait(300); ok(await fits() === '', w + '×' + h + ': окошко помещается', await fits()); if (w === 720) await snap('1-720'); }
  await press('.vearo .veib2', 'После него — меньше'); await press('.vearo .veib2', 'После него — меньше'); await press('.vearo .veib2', 'После него — меньше'); ok(/После него5 с/.test(await T('.vearo')) && /Получится 0:48/.test(await T('.vearo')), 'секунды меняются: ' + await T('.vearo .vefgo i'));
  await press('.vearo .cxdone'); await wait(150);
  ok(await segs() === '-0…15 15…25 -25…35 35…63 -63…75 75…85 -85…90', 'права — целиком, соседние моменты — одним куском: ' + await segs()); ok(Math.abs(await ui('ProtocolVideo._.P.cur') - 15) < 0.01, 'ползунок — на первом куске'); await snap('2-short');
  await ui("(function(){var P=ProtocolVideo._;P.toggle(5);P.gather()})();1"); ok(await segs() === '-0…15 15…25 -25…35 35…63 -63…90', 'убранное руками обратно не приходит', await segs());
  await ui('ProtocolVideo._.undo();ProtocolVideo._.undo();1'); ok(await segs() === '-0…15 15…25 -25…35 35…63 -63…75 75…85 -85…90', 'Ctrl+Z возвращает', await segs());
  await ui("(function(){var P=ProtocolVideo._,s=P.strips[P.P.clips[0].id];for(var i=2640;i<2720;i++)s.peaks[i]=0;P.gather()})();1"); ok(/15…26\.[6-9] /.test(await segs()), 'конец куска — в паузе рядом, а не посреди фразы: ' + await segs()); await ui('ProtocolVideo._.undo();1');

  console.log('насколько сжать:');
  await press('.vesz:not(.snd):not(.frm)'); await wait(80); ok(/1080p.*720p.*480p.*Свой размерМБЧем меньше МБ, тем хуже качество$/.test(await T('.vefit')) && !/Discord/.test(await T('.vefit')) && await fits() === '', 'на выбор — 1080p, 720p, 480p, свой размер', [await T('.vefit'), await fits()]); await snap('3-fit');
  for (const [w, h] of [[720, 560], [1040, 720]]) { main.setSize(w, h); await wait(300); ok(await fits() === '', w + '×' + h + ': размеры помещаются', await fits()); if (w === 720) await snap('3-720'); }
  const own = (v) => ui(`(function(){var e=document.querySelector('.vefit input');e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'${v}');e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}))})();1`);
  await press('.vefit>button', '480p'); await wait(80); ok(await T('.vesz:not(.snd):not(.frm)') === 'до 480p' && await ui('ProtocolVideo._.small()') && /чат и ники могут не читаться/.test(await T('.vesum i')), '480p — сказано, чем платим'); await snap('3-480');
  await press('.vesz:not(.snd):not(.frm)'); await wait(60); await own(20); await wait(80); ok(/^до 20 МБ/.test(await T('.vesz:not(.snd):not(.frm)')) && await ui("document.querySelector('.veopt .sw').getAttribute('aria-checked')") === 'true' && /И так меньше 20 МБ/.test(await T('.vesum i')), 'ролик и так меньше — сжимать не станет: ' + await T('.vesum i'));
  ok(await ui('ProtocolVideo._.small()') === false, 'и правда без сжатия');
  await press('.vesz:not(.snd):not(.frm)'); await wait(60); await own(2); await wait(120);
  ok(/^до 2 МБ/.test(await T('.vesz:not(.snd):not(.frm)')) && await ui('ProtocolVideo._.small()'), 'свой размер: ' + await T('.vesum i')); await snap('3-own');
  saveTo = path.join(OUT, 'мало.mp4'); await press('.veft .vebtn'); await saved();
  const r = VM.read(saveTo), size = fs.statSync(saveTo).size; ok(size <= 2e6 && size > 2e5 && Math.abs(r.duration - 48) < 0.4 && r.audio.length === 1, 'вошло: ' + Math.round(size / 1000) + ' КБ, ' + r.duration.toFixed(1) + ' с, ' + r.video.w + '×' + r.video.h + ', ' + (r.video.n / r.duration).toFixed(0) + ' к/с', [size, r.duration, await T('.veerr')]);
  await press('.vedone .cxghost'); await ui("ProtocolVideo._.P.clips[0].fps=60;ProtocolVideo._.P.fit=1e5;ProtocolVideo._.set({});1"); await wait(60); ok(/столько не уместить\. Оставьте до/.test(await T('.vesum i')) && await ui("document.querySelector('.veft .vebtn').disabled"), 'не уместить — сказано до сжатия: ' + await T('.vesum i')); await ui("ProtocolVideo._.P.clips[0].fps=5;ProtocolVideo._.P.fit=0;ProtocolVideo._.P.top=720;ProtocolVideo._.P.small=true;ProtocolVideo._.set({});1");

  console.log('продолжить монтаж:');
  await ui("(function(){var e=document.querySelector('.vetitle input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Погоня у банка');e.dispatchEvent(new Event('input',{bubbles:true}))})();1"); await wait(600);
  const S0 = await segs(); await main.webContents.reload(); await wait(400); await until(() => ui("!!document.querySelector('.navitem')").catch(() => false), 9000); await nav(); await until(() => ui("!!document.querySelector('.verec')"));
  ok(/^Погоня у банкасегодня, \d\d:\d\d0:48 из 1:30/.test(await T('.work .veli span')), 'после перезапуска монтаж ждёт: ' + await T('.work .veli span')); await snap('4-work');
  await press('.work .veli button'); ok(await until(() => ui("(document.querySelector('.vepic video')||{}).readyState>=2"), 10000) && await segs() === S0 && /^Моменты · 4/.test(await T('.vefnd')) && await ui("document.querySelector('.vetitle input').value") === 'Погоня у банка' && await ui("ProtocolVideo._.P.clips[0].marks[1].end") === 55 && await T('.vesz:not(.snd):not(.frm)') === 'до 720p' && await ui('ProtocolVideo._.small()'), 'всё на месте: куски, отметки, название, качество', [await segs(), await T('.vefnd')]);
  await press('.vehd button', 'Закрыть'); await until(() => ui("!!document.querySelector('.vehero')")); await open(); await press('.vehd button', 'Закрыть'); await until(() => ui("!!document.querySelector('.vehero')"));
  ok(await ui("ProtocolVideo._.works().length") === 1, 'открыл и закрыл без правок — лишнего монтажа нет, прежний цел');
  for (let k = 0; k < 6; k++) { await open(); await ui(`ProtocolVideo._.split(${10 + k});1`); await press('.vehd button', 'Закрыть'); await until(() => ui("!!document.querySelector('.vehero')")); }
  ok(await ui("ProtocolVideo._.works().length") === 5 && await ui("document.querySelectorAll('.work .veli>span').length") === 3, 'хранятся пять последних, на виду — три');
  fs.appendFileSync(SRC, 'x'); await press('.work .veli button'); ok(await until(async () => /Монтаж не открылся: файл «Задержание\.mp4» изменился/.test(await T('.veerr'))) && await ui('ProtocolVideo._.P.clips.length') === 0, 'файл поменялся — отказ словами: ' + await T('.veerr'));
  fs.unlinkSync(SRC); await press('.work .veli button'); ok(await until(async () => /больше нет на месте/.test(await T('.veerr'))), 'файл удалили — тоже: ' + await T('.veerr'));
  await press('.work .veli .x', 'Забыть'); await wait(80); ok(await ui("ProtocolVideo._.works().length") === 4, '✕ — забыть монтаж');
  await ui("localStorage.setItem('lumenVideoWork','[{\"id\":\"a\",\"clips\":[null],\"segs\":[]},5,{\"id\":\"b\"}]');ProtocolVideo._.set({});1"); await wait(80); ok(!(await T('.work')) && await ui("!!document.querySelector('.vehero')"), 'испорченная запись страницу не роняет');
  ok(!errs.length, 'ошибок в окне нет', errs);
} catch (e) { bad++; console.log('  ПРОВАЛ  ' + (e && e.stack || e)); }
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0);
});

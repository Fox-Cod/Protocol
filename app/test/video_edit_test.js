/**
 * Раздел «Видео»: разрезать, убрать, соединить, сжать, сохранить (28.12.2026).
 *   npm run test:videoedit   (настоящий main.js, невидимый рабочий стол; видео — картинка-таблица и тоны, звук окон выключен;
 *   SHOT=<папка> — снимки)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const { app, BrowserWindow, ipcMain, dialog, shell, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const ROOT = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_vedit_' + process.pid), VID = path.join(UD, 'Видео'), SHOT = process.env.SHOT;
const MP4 = require('../video/mp4.js'), VM = require('../video/video_main.js');
for (const d of ['local', 'Видео/Grand Theft Auto V', 'Готово']) fs.mkdirSync(path.join(UD, d), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(ROOT); app.setAppPath(ROOT); app.setPath('videos', VID);
app.on('browser-window-created', (e, w) => w.webContents.setAudioMuted(true));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 110000);
const FIX = path.join(__dirname, 'fixtures', 'record_two_tracks.mp4');   // 90 с, 5 кадров/с, ключевой раз в 5 с, две дорожки звука
const SRC = path.join(VID, 'Grand Theft Auto V', 'Grand Theft Auto V 2026.12.28 - 10.00.00.01.mp4'), OUT = path.join(UD, 'Готово');
fs.copyFileSync(FIX, SRC); fs.writeFileSync(path.join(VID, 'обс.mkv'), 'x'); fs.writeFileSync(path.join(VID, 'битое.mp4'), 'не видео');
const sum = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'), SUM = sum(SRC);
let pick = null, saveTo = null, offered = '', revealed = '';
dialog.showOpenDialog = async () => pick ? { canceled: false, filePaths: [pick] } : { canceled: true, filePaths: [] };
dialog.showSaveDialog = async (w, o) => { offered = o.defaultPath; return saveTo ? { canceled: false, filePath: saveTo } : { canceled: true }; };
shell.showItemInFolder = (p) => { revealed = p; };

console.log('резка без окна:');
{
  const s = VM.read(SRC), v = s.video, p = MP4.plan([{ src: s, a: 12, b: 21 }, { src: s, a: 60, b: 70 }]);
  ok(p.parts.map((x) => x.t0).join() === '10,60' && Math.abs(p.duration - 21) < 0.45, 'кусок начинается с ближайшего ключевого кадра', p.parts);
  const all = MP4.plan([{ src: s, a: 0, b: 90 }]); ok(Math.abs(all.duration - 90) < 0.01 && s.audio.length === 2 && Math.abs(all.runs.reduce((n, r) => n + r.len, 0) - [v, ...s.audio].reduce((n, t) => n + t.size.reduce((a, b) => a + b, 0), 0)) < 1500, 'целиком — все кадры и весь звук (без кадра-другого звука за концом видео)');
  let e = ''; try { MP4.plan([{ src: s, a: 95, b: 99 }]); } catch (x) { e = x.message; } ok(/Нечего/.test(e), 'кусок за концом — отказ словами', e);
  e = ''; try { MP4.open(() => Buffer.alloc(16), 100); } catch (x) { e = x.message; } ok(/не MP4/.test(e), 'не видео — тоже', e);
}

require('../main.js');
app.whenReady().then(async () => { try {
  const find = (re) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && re.test(w.webContents.getURL()));
  await until(() => find(/lumen\.html/) && find(/lumen\.html/).webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = find(/lumen\.html/), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  main.setSize(1040, 720); await wait(200);
  const T = (s) => ui(`[].map.call(document.querySelectorAll('${s}'),function(x){return x.textContent.trim()}).join(' | ')`);
  const press = (t) => ui(`(function(){var n=function(b){return b.textContent.trim()||b.getAttribute('aria-label')||''},l=[].filter.call(document.querySelectorAll('.vep button'),function(b){return n(b).indexOf('${t}')===0&&!b.disabled}),b=l.filter(function(b){return n(b)==='${t}'})[0]||l[0];if(b)b.click();return !!b})()`);
  const nav = (t) => ui(`[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('${t}')===0})[0].click();1`);
  const key = (code, o) => ui(`document.body.dispatchEvent(new KeyboardEvent('keydown',Object.assign({code:'${code}',key:'${code}',bubbles:true,cancelable:true},${JSON.stringify(o || {})})));1`);
  const go = async (t) => { await ui(`(function(){var b=document.querySelector('.vebar'),r=b.getBoundingClientRect(),x=r.left+r.width*ProtocolVideo._.toU(${t})/ProtocolVideo._.pieces().len,o={clientX:x,clientY:r.top+20,button:0,pointerId:1,bubbles:true};b.dispatchEvent(new PointerEvent('pointerdown',o));b.dispatchEvent(new PointerEvent('pointerup',o))})();1`); await wait(60); };
  const segs = () => ui("ProtocolVideo._.P.segs.map(function(s){return (s.off?'-':'')+Math.round(s.a*1000)/1000+'…'+Math.round(s.b*1000)/1000}).join(' ')");
  const type = (label, v, k) => ui(`(function(){var e=document.querySelector('.vep [aria-label="${label}"]');e.focus();var d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;d.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));setTimeout(function(){e.dispatchEvent(new KeyboardEvent('keydown',{key:'${k || 'Enter'}',code:'${k || 'Enter'}',bubbles:true,cancelable:true}))},60);return new Promise(function(r){setTimeout(function(){r(1)},260)})})()`);
  /** Потянуть край куска i так, чтобы он встал на время T записи. */
  const drag = async (i, side, T) => { await ui(`(function(){var b=document.querySelector('.vebar'),u=b.querySelector('[data-edge="${side}"][data-i="${i}"]'),r=b.getBoundingClientRect(),q=u.getBoundingClientRect(),P=ProtocolVideo._.P,z=P.view?P.view[1]-P.view[0]:ProtocolVideo._.pieces().len,s=P.segs[${i}],X=q.left+4+(${T}-s.${side})/z*r.width,ev=function(t,x,el){(el||b).dispatchEvent(new PointerEvent(t,{clientX:x,clientY:q.top+20,button:0,pointerId:1,bubbles:true}))};ev('pointerdown',q.left+4,u);ev('pointermove',(q.left+X)/2);ev('pointermove',X);window.__edge=-999;setTimeout(function(){var w=b.querySelector('[data-edge="${side}"].x,.veseg.cur [data-edge="${side}"]');if(w)window.__edge=w.getBoundingClientRect().${side === 'a' ? 'left' : 'right'}-X;ev('pointerup',X)},60);return new Promise(function(f){setTimeout(f,120)})})()`); await wait(80); };
  const cur = () => ui('ProtocolVideo._.P.cur'), vt = () => ui("document.querySelector('.vepic video').currentTime");
  const saved = () => until(async () => /Готово|не /.test(await T('.vedone b, .veerr')), 25000);
  const snap = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await wait(350); for (let k = 0; k < 6; k++) try { const i = await main.webContents.capturePage(); if (!i.isEmpty()) { fs.writeFileSync(path.join(SHOT, name + '.png'), i.toPNG()); return; } } catch (e) { await wait(200); } };
  const fits = () => ui("(function(){var m=document.querySelector('.main'),out=[].filter.call(document.querySelectorAll('.vep *'),function(e){if(e.closest('.vebar')||e.closest('svg'))return false;var r=e.getBoundingClientRect(),b=m.getBoundingClientRect();return r.width&&(r.right>b.right+1||r.left<b.left-1||r.bottom>b.bottom+1)}).map(function(e){return e.className||e.tagName});return out.concat(m.scrollHeight>m.clientHeight+1?['прокрутка']:[]).join()})()");
  const clean = () => fs.readdirSync(OUT).concat(fs.readdirSync(path.dirname(SRC))).filter((f) => /protocol-/.test(f)).join();

  console.log('без Bodycam, пустая страница:');
  await nav('Видео');
  ok(await until(async () => /Grand Theft Auto V 2026/.test(await T('.veli b'))) && !/битое|обс/.test(await T('.veli b')), 'раздел в боковой панели; последние записи — сами, битых нет: ' + await T('.veli button'));
  ok(await fits() === '', 'помещается без прокрутки', await fits()); await snap('1-empty');
  ok(!(await ui("!!document.querySelector('.vemo')")), 'записей мало — кнопки «Показать остальные» нет');
  fs.utimesSync(SRC, new Date(), new Date());   // копия хранит дату образца: вечером он оказывался бы старше «Ролика 7»
  const many = []; for (let i = 1; i <= 7; i++) { const f = path.join(VID, 'Ролик ' + i + '.mp4'), t = new Date(Date.now() - i * 3600000); fs.copyFileSync(FIX, f); fs.utimesSync(f, t, t); many.push(f); }
  const rows = () => ui("document.querySelectorAll('.verec:not(.work) .veli button').length"), last = () => ui("[].slice.call(document.querySelectorAll('.veli b'),-1)[0].textContent");
  await nav('Избранное'); await nav('Видео'); ok(await until(async () => await T('.vemo') === 'Показать остальные') && await rows() === 5, 'много записей — на виду последние пять', await rows()); const over = await ui("(function(){var e=document.querySelector('.vep.empty');return e.scrollHeight-e.clientHeight})()"); ok(await fits() === '' && over <= 0, 'и без прокрутки', over); await snap('1-five');
  await press('Показать остальные'); ok(await until(async () => await rows() === 8) && /Ролик 7/.test(await last()) && await T('.vemo') === 'Свернуть', 'кнопка открывает остальные', await T('.veli b')); await ui("document.querySelector('.vemo').scrollIntoView();1"); await snap('1-all');
  await press('Свернуть'); await wait(60); ok(await rows() === 5 && await T('.vemo') === 'Показать остальные · 3', 'и сворачивает: ' + await T('.vemo')); await press('Показать остальные'); await wait(60);
  await ui("[].slice.call(document.querySelectorAll('.veli button'),-1)[0].click();1"); ok(await until(async () => /Ролик 7/.test(await ui("(ProtocolVideo._.P.clips[0]||{}).name||''"))), 'открывается тот, по которому щёлкнули'); await press('Закрыть'); await until(() => ui("!!document.querySelector('.vehero')"));
  many.forEach((f) => fs.unlinkSync(f)); await nav('Избранное'); await nav('Видео'); await until(async () => await rows() === 1);
  pick = path.join(VID, 'обс.mkv'); await press('Открыть файл'); ok(await until(async () => /Ремультиплексировать/.test(await T('.veerr'))), 'MKV — понятный совет: ' + (await T('.veerr')).slice(0, 60) + '…');
  pick = path.join(VID, 'битое.mp4'); await press('Открыть файл'); ok(await until(async () => /не MP4/.test(await T('.veerr'))), 'битый файл — словами');

  console.log('разрезать и убрать:');
  await ui("document.querySelector('.veli button').click();1");
  ok(await until(() => ui("(document.querySelector('.vepic video')||{}).readyState>=2"), 10000), 'ролик показывается');
  await go(31.23); ok(await until(async () => Math.abs(await vt() - 31.2) < 0.01) && Math.abs(await cur() - 31.2) < 1e-3, 'щелчок по полосе — ровно к началу кадра', [await vt(), await cur()]);
  await press('Разрезать'); ok(await segs() === '0…31.2 31.2…90' && Math.abs(await cur() - 31.2) < 1e-3, 'разрез — на этом же кадре, а не на ключевом: ' + await segs());
  await go(61); await key('KeyS'); await go(40); await key('Delete');
  ok(await segs() === '0…31.2 -31.2…61 61…90' && /Останется 1:00 из 1:30/.test(await T('.vesum b')) && await ui("document.querySelectorAll('.veseg').length===2&&document.querySelectorAll('.vegap').length===1") && /1:00/.test(await T('.vetime i')) && Math.abs(await cur() - 61) < 1e-3, 'S и Delete; середина исчезла с дорожки, ползунок — на следующем куске: ' + await T('.vesum b'), await segs());
  await ui("(function(){var v=document.querySelector('.vepic video');window.__mt=null;v.requestVideoFrameCallback&&v.requestVideoFrameCallback(function(n,m){window.__mt=m.mediaTime})})();1"); await go(20.1);
  ok(await until(async () => Math.abs(await ui('window.__mt') - 20) < 0.02), 'кадр на экране — тот, где ползунок', await ui('window.__mt'));
  ok(/Качество то же/.test(await T('.vesum i')), 'точный рез — без оговорок: ' + await T('.vesum i'));
  ok(await until(() => ui("(function(){var P=ProtocolVideo._,s=P.strips[P.P.clips[0].id];return !!s&&s.count()>4&&!!s.peaks&&s.peaks.some(function(x){return x>10})})()"), 12000), 'на полосе — кадры и волна звука', await ui("(function(){var P=ProtocolVideo._,s=P.strips[P.P.clips[0].id];return s&&[s.count(),!!s.peaks]})()")); await snap('2-cut');
  await ui("document.querySelector('.vegap').click();1"); await wait(80); ok(/^Вернуть убранное · 0:30$/.test(await T('.vectx button span')), 'знак на стыке — что убрано: ' + await T('.vectx button span')); await ui("document.querySelector('.vectx button').click();1"); await wait(80); ok(await segs() === '0…31.2 31.2…61 61…90', 'и возвращает'); await key('KeyZ', { ctrlKey: true }); ok(await segs() === '0…31.2 -31.2…61 61…90', 'Ctrl+Z — снова убран');
  await key('KeyY', { ctrlKey: true }); ok(await segs() === '0…31.2 31.2…61 61…90', 'Ctrl+Y — повторил'); await key('KeyZ', { ctrlKey: true });
  await go(30); await press('Смотреть'); ok(await until(async () => await cur() > 61.3, 8000) && await ui("ProtocolVideo._.P.cur<67"), 'проигрывание перескакивает убранное', await cur());
  await key('Space'); ok(await until(() => ui("document.querySelector('.vepic video').paused")), 'Пробел — пауза');

  console.log('точность:');
  await go(10); await key('Period'); const c1 = await cur(); await key('Comma'); await key('Comma'); ok(Math.abs(c1 - 10.2) < 1e-3 && Math.abs(await cur() - 9.8) < 1e-3, '< и > — ровно кадр', [c1, await cur()]);
  await type('Место в видео', '0:12.450'); ok(Math.abs(await cur() - 12.4) < 1e-3 && await ui("document.querySelector('.vestage .vetm').value") === '0:12.400', 'время вписано — показан кадр, который в этот миг на экране', [await cur(), await ui("document.querySelector('.vestage .vetm').value")]);
  await type('Место в видео', 'абв'); ok(Math.abs(await cur() - 12.4) < 1e-3, 'не время — ничего не меняется');
  await type('Место в видео', '0:44', 'Escape'); ok(Math.abs(await cur() - 12.4) < 1e-3 && !main.isMinimized() && main.isVisible(), 'Esc в поле — отменить ввод, а не свернуть Protocol', await cur());
  await type('Конец куска', '25,6'); ok(/^0…25\.6 -25\.6…61 61…90$/.test(await segs()), 'конец куска числом: ' + await segs());
  await drag(0, 'b', 31.2); ok(await segs() === '0…31.2 -31.2…61 61…90', 'край куска мышью', await segs()); ok(Math.abs(await ui('window.__edge')) < 6, 'край всё время под мышкой', await ui('window.__edge'));
  await drag(0, 'a', 4); ok(/^-0…(3\.8|4|4\.2) /.test(await segs()), 'левый край — убранное само стало куском: ' + await segs()); await key('KeyZ', { ctrlKey: true });
  await drag(2, 'a', 50); ok(Math.abs(await ui('window.__edge')) < 6 && await segs() === '0…31.2 -31.2…50 50…90', 'и левый край, когда возвращают убранное', [await ui('window.__edge'), await segs()]); await key('KeyZ', { ctrlKey: true }); await drag(2, 'a', 20); ok(await segs() === '0…31.2 31.2…90', 'край до упора — убранное возвращается целиком', await segs()); await drag(1, 'a', 0); ok(await segs() === '0…0.2 0.2…90', 'соседний оставленный кусок целиком не съедается — остаётся кадр', await segs()); await key('KeyZ', { ctrlKey: true }); await key('KeyZ', { ctrlKey: true });
  ok(await segs() === '0…31.2 -31.2…61 61…90', 'перетаскивание отменяется одним Ctrl+Z', await segs());
  await go(31.2); for (let k = 0; k < 6; k++) await press('Ближе'); const vw = await ui('ProtocolVideo._.P.view'); ok(vw && vw[1] - vw[0] < 3 && vw[0] < 31.2 && vw[1] > 31.2 && /31\.\d/.test(await T('.verul span')), 'полоса ближе — видны доли секунды: ' + await T('.verul span'), vw); await snap('2-zoom');
  await ui(`(function(){var b=document.querySelector('.vebar'),r=b.getBoundingClientRect();for(var i=0;i<30;i++)b.dispatchEvent(new WheelEvent('wheel',{deltaY:120,clientX:r.left+200,clientY:r.top+30,bubbles:true,cancelable:true}));return new Promise(function(f){setTimeout(function(){f(1)},100)})})()`); ok(await ui('ProtocolVideo._.P.view===null'), 'колесо от себя — снова весь ролик');
  await key('KeyM'); ok(await ui("document.querySelector('.vepic video').muted"), 'M — без звука'); await key('KeyM'); await press('1×'); ok(await ui("document.querySelector('.vepic video').playbackRate") === 1.5, 'скорость просмотра'); await press('1,5×'); await press('2×'); await press('0,25×'); await press('0,5×');
  await press('Клавиши'); ok(/разрезать/.test(await T('.vekeys')), 'подсказка с клавишами'); await snap('2-keys'); await ui("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}));1"); ok(await until(async () => !(await T('.vekeys'))) && !main.isMinimized(), 'Esc закрывает подсказку, а не Protocol');
  saveTo = path.join(OUT, 'кадр'); await go(12.4); await press('Сохранить кадр картинкой'); ok(await until(() => fs.existsSync(saveTo + '.png'), 9000) && (() => { const i = require('electron').nativeImage.createFromPath(saveTo + '.png').getSize(); return i.width === 320; })(), 'кадр — картинкой в полном размере'); ok(/— кадр\.png$/.test(offered), 'имя кадра: ' + path.basename(offered));

  console.log('весь экран:');
  const b0 = main.getBounds();
  await main.webContents.executeJavaScript("document.querySelector('[aria-label=\"На весь экран\"]').click();1", true);
  const big = await until(() => ui('!!document.fullscreenElement'), 4000); ok(big && await ui("document.querySelector('.vestage').getBoundingClientRect().width===innerWidth"), 'открылся'); await wait(500); await snap('2-full');
  await ui("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}));1");
  ok(await until(() => ui('!document.fullscreenElement'), 4000) && !main.isMinimized() && main.isVisible(), 'Esc — только выйти, Protocol не свернулся'); await until(() => main.getBounds().width === b0.width, 3000);
  ok(JSON.stringify(main.getBounds()) === JSON.stringify(b0), 'окно того же размера и на том же месте', [b0, main.getBounds()]);
  await nav('Избранное'); await wait(200); await nav('Видео'); ok(await until(() => ui("(document.querySelector('.vepic video')||{}).readyState>=2")) && await segs() === '0…31.2 -31.2…61 61…90', 'ушёл в другой раздел и вернулся — всё на месте');

  console.log('сохранить:');
  saveTo = SRC; await press('Сохранить'); ok(await until(async () => /исходное видео/.test(await T('.veerr'))) && sum(SRC) === SUM, 'поверх исходника — отказ: ' + await T('.veerr'));
  saveTo = null; await press('Сохранить'); ok(await until(async () => !(await T('.veprog'))) && !(await T('.veerr')) && /обрезка\.mp4$/.test(offered), 'передумал — ничего; имя предложено: ' + path.basename(offered));
  await type('Название видео', 'Погоня: 17.1 / 12.8?'); await press('Сохранить'); ok(await until(() => path.basename(offered) === 'Погоня 17.1 12.8.mp4'), 'своё название — имя файла, запретное для Windows убрано: ' + path.basename(offered)); await until(async () => !(await T('.veprog')));
  saveTo = path.join(OUT, 'первое.mp4'); await press('Сохранить'); await saved();
  let r = VM.read(saveTo);
  ok(/Готово · 1:00/.test(await T('.vedone b')) && Math.abs(r.duration - 60.2) < 0.02 && r.video.n === 301 && r.video.w === 320 && r.audio.length === 1, 'готово: ' + await T('.vedone b') + ', две дорожки сведены в одну', [r.duration, r.video.n, r.audio.length]); await snap('3-done');
  ok(Math.abs(r.audio[0].end - 60.2) < 0.1 && !clean(), 'звук той же длины; временных файлов нет', [r.audio[0].end, clean()]);
  await press('Показать в папке'); ok(await until(() => revealed === saveTo), '«Показать в папке»');
  await press('Править дальше'); await ui("ProtocolVideo._.set({mute:true});document.querySelector('.veopt .sw').click();1"); await wait(80);
  await go(12.4); await press('Начать отсюда'); ok(/^-0…12\.4 12\.4…31\.2 -31\.2/.test(await segs()), '«Начать отсюда»: ' + await segs());
  saveTo = path.join(OUT, 'второе'); await press('Сохранить'); await saved(); saveTo += '.mp4';
  r = VM.read(saveTo); ok(Math.abs(r.duration - 47.8) < 0.3 && !r.audio.length && r.video.codec === 'avc1' && !clean(), 'сжато и без звука; «.mp4» дописано: ' + r.duration.toFixed(1) + ' с, ' + r.video.w + '×' + r.video.h, [r.duration, r.audio.length, clean()]);
  await press('Править дальше'); saveTo = path.join(OUT, 'третье.mp4'); await press('Сохранить'); await until(async () => /Сжимаю/.test(await T('.veprog'))); await press('Отменить');
  ok(await until(async () => !(await T('.veprog')) && !clean()) && !fs.existsSync(saveTo) && !(await T('.veerr')) && BrowserWindow.getAllWindows().every((w) => w.isDestroyed() || !/worker\.html/.test(w.webContents.getURL())), 'отмена: ни файла, ни остатков, скрытое окно закрыто');
  ok(sum(SRC) === SUM, 'исходник не изменился');

  console.log('два ролика:');
  await ui("document.querySelector('.veopt .sw').click();1"); ok(/^-0…12\.4 12\.4…31\.2/.test(await segs()), 'сжатие выключили — разрезы на месте: ' + await segs());
  pick = SRC; await press('Добавить ролик'); await until(() => ui('ProtocolVideo._.P.clips.length===2')); await wait(150);
  ok(!/по-разному/.test(await T('.vesum i')) && /из 3:00/.test(await T('.vesum b')) && await fits() === '', 'одинаковые — без сжатия: ' + await T('.vesum b'), await fits()); await snap('4-two');
  await go(100); ok(await until(async () => Math.abs(await vt() - 10) < 0.5), 'щелчок по второму — его место');
  saveTo = path.join(OUT, 'вместе.mp4'); await press('Сохранить'); await saved(); r = VM.read(saveTo); ok(Math.abs(r.duration - 137.8) < 0.05, 'соединено: ' + r.duration.toFixed(1) + ' с', r.duration); await press('Править дальше');
  await ui("document.querySelectorAll('.veclips span')[1].querySelector('[aria-label=\"Убрать ролик\"]').click();1"); await wait(80);
  // сжатый 1-й ролик снят «по-другому»: другой кодек-профиль
  pick = path.join(OUT, 'второе.mp4'); await press('Добавить ролик'); await until(() => ui('ProtocolVideo._.P.clips.length===2')); await wait(150);
  ok(/сняты по-разному/.test(await T('.vesum i')) && await ui("document.querySelector('.veopt .sw').disabled"), 'разные — честно: ' + await T('.vesum i'));
  saveTo = path.join(OUT, 'разные.mp4'); await ui("ProtocolVideo._.set({mute:false});1"); await press('Сохранить'); await saved();
  r = VM.read(saveTo); ok(Math.abs(r.duration - (47.8 + 47.8)) < 0.5 && r.audio.length === 1 && Math.abs(r.audio[0].end - r.duration) < 0.2, 'соединены со сжатием; где звука не было — тишина: ' + r.duration.toFixed(1) + ' с', [r.duration, r.audio.length]);
  await press('Закрыть'); await until(() => ui("!!document.querySelector('.vehero')"));

  console.log('файл, который точно не разрезать (HEVC, AV1), и перетаскивание:');
  const dt = "(function(){var d=new DataTransfer();d.items.add(new File(['x'],'x.mp4'));return d})()";
  await ui(`document.querySelector('.vep').dispatchEvent(new DragEvent('drop',{dataTransfer:${dt},bubbles:true,cancelable:true}));1`); ok(await until(async () => (await T('.veerr')) !== '') && !/undefined|\[object/.test(await T('.veerr')), 'перетащили не файл с диска — словами: ' + await T('.veerr'));
  await ui("document.querySelector('.verec:not(.work) .veli button').click();1"); await until(() => ui('ProtocolVideo._.P.clips.length===1')); await ui("ProtocolVideo._.P.clips[0].exact=false;ProtocolVideo._.setSmall(false);1"); await go(31.2); await press('Разрезать');
  ok(await segs() === '0…30 30…90' && /шагом до 5 с/.test(await T('.vesum i')), 'режется по ключевым кадрам, и об этом сказано: ' + await T('.vesum i'), await segs()); await press('Закрыть'); await until(() => ui("!!document.querySelector('.vehero')"));

  console.log('из Bodycam:');
  const w0 = Date.now() - 60000; fs.utimesSync(SRC, new Date(w0 + 80000), new Date(w0 + 80000));
  const f = await ui(`window.winAPI.recordFind({wall0:${w0},end:${w0 + 50000}})`);
  await ui("ProtocolVideo.fromScene(window.winAPI,[{t:14,label:'Наручники'},{t:35,label:'Зачитаны права'}],'x');1");
  ok(f.ok && await until(async () => await ui("document.querySelectorAll('.vemk').length") === 2) && /0:35 — Зачитаны права/.test(await ui("document.querySelectorAll('.vemk')[1].title")), 'открылось видео сцены, этапы — точками на полосе');
  for (const [a, b] of [[1040, 720], [720, 560], [1500, 900]]) { main.setSize(a, b); await wait(350); ok(await ui('innerWidth') === a && await fits() === '', a + '×' + b + ': всё помещается', [await ui('innerWidth'), await fits()]); await snap('5-' + a); }
  main.setSize(1040, 720); await ui("document.documentElement.setAttribute('data-theme','light');1"); await go(20); await press('Разрезать'); await go(40); await snap('6-light');
  ok(await ui("ProtocolVideo.fromScene(window.winAPI,[],'другое.mp4')") === false && /другое видео с вашими разрезами/.test(await T('.veerr')), 'начатую обрезку другого ролика «Обрезать» не стирает');

  console.log('Protocol закрыли посреди сохранения:');
  await ui("(function(){var s=document.querySelector('.veopt .sw');if(s.getAttribute('aria-checked')!=='true')s.click()})();1"); saveTo = path.join(OUT, 'обрыв.mp4'); await press('Сохранить'); await until(() => clean() !== '', 8000);
  ok(!errs.length, 'ошибок в окне нет', errs);
  app.removeAllListeners('window-all-closed'); app.on('window-all-closed', () => {});
  main.close(); ok(await until(() => !clean()) && !fs.existsSync(saveTo), 'недописанное убрано', clean());
} catch (e) { bad++; console.log('  ПРОВАЛ  ' + (e && e.stack || e)); }
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0);
});

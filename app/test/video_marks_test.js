/**
 * Раздел «Видео»: момент можно поправить — название, время, свой, перетащить, отменить (28.12.2026).
 *   npm run test:videomarks   (настоящий main.js, невидимый рабочий стол; SHOT=<папка> — снимки)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, dialog, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const ROOT = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_vmarks_' + process.pid), VID = path.join(UD, 'Видео'), SHOT = process.env.SHOT;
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

  console.log('своя отметка:');
  const P = 'ProtocolVideo._.P', marks = () => ui(`JSON.stringify(${P}.clips[0].marks.concat(${P}.clips[0].found||[]).sort(function(a,b){return a.t-b.t}).map(function(m){return Math.round(m.t)+' '+m.label}))`).then(JSON.parse);
  const type = async (s, v) => { await ui(`(function(){var e=document.querySelector('${s}');e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}))})();1`); await wait(80); };
  const key = async (k, code, o) => { await ui(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',Object.assign({key:'${k}',code:'${code || k}',bubbles:true,cancelable:true},${JSON.stringify(o || {})})));1`); await wait(100); };
  const done = async () => { for (let k = 0; k < 3 && await ui("!!document.querySelector('.vemked')"); k++) await key('Escape'); };   // узко — первый Esc закрывает список названий
  const go = async (t) => { await ui(`(function(){var e=document.querySelector('.vestage .vetm');e.focus()})();1`); await wait(60); await type('.vestage .vetm', String(t)); await ui('document.activeElement.blur();1'); await wait(150); };
  await nav(); await open(); ok(/^МоментыОтметьте важное.*Найти моменты.*Отметить самому/.test(await T('.vefnd')), 'отметок нет — справа «Найти моменты» и «Отметить самому»', await T('.vefnd'));
  await go(30); await key('n', 'KeyN');
  ok(/^30 Момент$/.test((await marks()).join()) && await ui("document.activeElement.getAttribute('aria-label')") === 'Название момента' && await ui("document.querySelectorAll('.venames button').length") === 10, 'N — отметка под ползунком, название сразу пишется, рядом список', await marks());
  ok(await fits() === '', 'строка правки и список помещаются', await fits()); await snap('1-add');
  await press('.venames button', 'Зачитаны права'); await wait(100); ok((await marks()).join() === '30 Зачитаны права' && await T('.venames .on') === 'Зачитаны права', 'название — из списка');
  await key('Enter'); ok(!(await ui("!!document.querySelector('.vemked')")) && /^Моменты · 1/.test(await T('.vefnd')), 'Enter — готово: ' + await T('.vefnd'));
  await ui(`ProtocolVideo._.undo();1`); await wait(80); ok(!(await marks()).length && /Отметить самому/.test(await T('.vefnd')), 'Ctrl+Z — своей отметки нет, одним шагом'); await ui(`ProtocolVideo._.redo();1`); await wait(80); ok((await marks()).join() === '30 Зачитаны права', 'Ctrl+Y — вернулась');
  await go(50); await press('.vefnd button', 'Добавить момент'); await wait(100); await key('Escape'); ok((await marks()).length === 1 && !(await ui("!!document.querySelector('.vemked')")) && await ui("!!document.querySelector('.vebar')"), 'Esc — передумали: отметки нет, Protocol на месте', await marks());
  await go(60); await press('.vefnd button', 'Добавить момент'); await wait(80); await press('.venames button', 'Названа статья'); await wait(50); await type('.vemked input', 'Названа статья: УК 10.5'); await press('.vemked button', 'Готово'); await wait(80);
  await go(70); await press('.vefnd button', 'Добавить момент'); await wait(80); await type('.vemked input', '  '); await press('.vemked button', 'Готово'); await wait(80);
  ok((await marks()).join(' | ') === '30 Зачитаны права | 60 Названа статья: УК 10.5 | 70 Момент', 'своё название; пустое — «Момент»', await marks());

  console.log('исправить найденное:');
  await ui(`(function(){var c=${P}.clips[0];c.marks=[{t:12,label:'Надеты наручники'}];c.touch=false;c.found=[{t:20,label:'Обыск'},{t:40,end:55,label:'Зачитаны права'}];c.note='';${P}.hist=[];${P}.redo=[];ProtocolVideo._.set({})})();1`);
  await ui("document.querySelectorAll(':is(.vechips,.velist) .ed')[1].click();1"); await wait(150);
  ok(Math.abs(await ui(P + '.cur') - 20) < 0.1 && await ui("document.querySelector('.vemked input').value") === 'Обыск' && await ui("document.querySelectorAll('.vemk.on').length") === 1, 'карандаш — к этому месту, отметка выделена'); await snap('2-edit');
  await type('.vemked input', 'Представился'); await go(24); await press('.vemked button', 'Это сейчас'); await wait(80);
  ok((await marks()).join(' | ') === '12 Надеты наручники | 24 Представился | 40 Зачитаны права', 'название и «Это сейчас»', await marks());
  await ui("document.querySelector('.vemked .vetm').focus();1"); await wait(60); await type('.vemked .vetm', '0:26'); await key('Enter'); await wait(120); ok((await marks())[1] === '26 Представился' && Math.abs(await ui(P + '.cur') - 26) < 0.1, 'время числом — картинка там же', await marks());
  await press('.vemked button', 'Готово'); await wait(60); await ui('ProtocolVideo._.undo();1'); await wait(80);
  ok((await marks()).join(' | ') === '12 Надеты наручники | 20 Обыск | 40 Зачитаны права', 'вся правка — один шаг отмены', await marks()); await ui('ProtocolVideo._.redo();1'); await wait(60);
  await ui("[].filter.call(document.querySelectorAll(':is(.vechips,.velist) span'),function(s){return /прав/.test(s.textContent)})[0].querySelector('.x').click();1"); await wait(60); const less = (await marks()).length; await ui('ProtocolVideo._.undo();1'); await wait(60);
  ok(less === 2 && (await marks()).length === 3, '✕ — тоже отменяется');

  console.log('перетащить:');
  const dot = (i) => ui(`(function(){var r=document.querySelectorAll('.vemk')[${i}].getBoundingClientRect(),b=document.querySelector('.vebar').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,w:b.width}})()`);
  const mouse = (type, x, y) => main.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] });
  let d = await dot(2); mouse('mouseDown', d.x, d.y); await wait(60); mouse('mouseUp', d.x, d.y); await wait(120);
  ok((await marks())[2] === '40 Зачитаны права' && Math.abs(await ui(P + '.cur') - 40) < 0.1, 'щелчок — к месту, отметка не сдвинулась', await marks());
  const h0 = await ui(P + '.hist.length'); mouse('mouseDown', d.x, d.y); await wait(40); for (const k of [0.02, 0.06, 0.1]) { mouse('mouseMove', d.x + d.w * k, d.y); await wait(60); } await snap('3-drag'); mouse('mouseUp', d.x + d.w * 0.1, d.y); await wait(120);
  const m = await ui(`JSON.stringify(${P}.clips[0].marks.filter(function(m){return /прав/.test(m.label)})[0])`).then(JSON.parse);
  ok(Math.abs(m.t - 49) < 0.6 && Math.abs(m.end - m.t - 15) < 0.01 && Math.abs(await ui(P + '.cur') - m.t) < 0.1 && await ui(P + '.hist.length') === h0 + 1, 'потянули — едет вместе с картинкой, длина та же, шаг один', m);

  console.log('разрезы, новый поиск, монтаж на потом:');
  await ui(`ProtocolVideo._.undo();1`); await ui('ProtocolVideo._.split(5);1'); await ui(`${P}.clips[0].found=(${P}.clips[0].found||[]).concat([{t:80,label:'Доставка'}]);ProtocolVideo._.undo();1`); await wait(60);
  ok((await marks()).some((x) => /Доставка/.test(x)), 'отменили разрез — найденное после него на месте', await marks());
  await ui(`window.__api={videoMoments:function(){return Promise.resolve({ok:true,utts:[],eyes:[],notes:[]})}};ProtocolVideo._.seekMoments(window.__api,{nick:'John Carter',find:function(){return Promise.resolve([{t:12.4,label:'Надеты наручники'},{t:20.5,label:'Обыск'},{t:41,label:'Зачитаны права'},{t:75,label:'Обыск'}])}},${P}.clips[0].id);1`); await wait(200);
  ok((await marks()).join(' | ') === '12 Надеты наручники | 26 Представился | 41 Зачитаны права | 75 Обыск', 'поиск заново: исправленное осталось, прежнее неверное не вернулось', await marks());
  const n0 = (await marks()).length; await ui(`for(var i=0;i<9;i++)ProtocolVideo._.undo();1`); await wait(60); ok((await marks()).length === n0, 'отмена не стирает найденное заново');
  await press('.vefnd button', 'Убрать найденные'); await wait(60); ok((await marks()).join(' | ') === '12 Надеты наручники | 26 Представился', '«Убрать найденные» — исправленные вами остаются', await marks());
  await press('.vefnd .cxghost', 'Собрать ролик'); await wait(80); ok(/Получится/.test(await T('.vearo')), 'в «Собрать ролик» своё попадает: ' + await T('.vearo .vefgo i')); await key('Escape');
  await wait(600); await press('.vehd button', 'Закрыть'); await until(() => ui("!!document.querySelector('.work .veli button')")); await press('.work .veli button'); await until(() => ui(`${P}.clips.length===1`)); await wait(300);
  ok((await marks()).join(' | ') === '12 Надеты наручники | 26 Представился' && await ui(`${P}.clips[0].marks.filter(function(m){return m.my&&m.was.label==='Обыск'}).length`) === 1, '«Продолжить монтаж» — правки на месте', await marks());

  console.log('размеры:');
  for (const [a, b] of [[720, 560], [1040, 720], [1500, 900]]) { main.setSize(a, b); await wait(350); await ui("document.querySelector(':is(.vechips,.velist) .ed').click();1"); await wait(200); ok(await fits() === '' && await ui("document.querySelector('.vemked input').getBoundingClientRect().width") > 150, a + '×' + b + ': правка помещается', await fits()); await snap('4-' + a); await done(); ok(await fits() === '', 'и строка отметок', await fits()); }
  main.setSize(1040, 720); await wait(300); await press('.vefnd button', 'Найти моменты'); await wait(120); ok(/Отметить самому/.test(await T('.vefind')) && await fits() === '', 'в окошке поиска — и свой момент', await fits()); await snap('5-find');
  await ui("document.documentElement.setAttribute('data-theme','light');1"); await press('.vefgo.two button', 'Отметить самому'); await wait(200); await snap('6-light'); await done();
  ok(!errs.length, 'ошибок в окне нет', errs);
} catch (e) { bad++; console.log('  ПРОВАЛ  ' + (e && e.stack || e)); }
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0);
});

/**
 * Вкладка Bodycam до записи: «Проверить звук», простые настройки, чем отмечать этапы без слов (26.12.2026, удобство).
 *   npm run test:campage   (настоящий main.js, невидимый рабочий стол; служба подставлена, микрофон не открывается; SHOT=<папка>)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const UD = path.join(os.tmpdir(), 'protocol_campage_' + process.pid), SHOT = process.env.SHOT;
fs.mkdirSync(path.join(UD, 'local'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(path.join(__dirname, '..')); app.setAppPath(path.join(__dirname, '..'));
require('../main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 100000);
const hook = (ch, f) => { try { ipcMain.removeHandler(ch); } catch (e) {} ipcMain.handle(ch, (e, a) => f(a)); };

app.whenReady().then(async () => { try {
  const win = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => win() && win().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = win(), ui = (c) => main.webContents.executeJavaScript(c);
  const errs = []; main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  const full = await ui('window.winAPI.bodycamStatus()'), starts = []; let stops = 0, answer = { ok: true, device: 'cpu', known: {} }, delay = 0;
  hook('voice-available', () => ({ ok: true, supported: true })); hook('bodycam-status', () => Object.assign({}, full, { installed: true, bytes: 900e6, models: ['gigaam-v3'], root: 'C:\\X' })); hook('voice-models', () => []);
  hook('voice-start', async (a) => { starts.push(a); await wait(delay); return answer; }); hook('voice-stop', () => { stops++; return { ok: true }; });
  await ui("localStorage.setItem('lumenBodycamIntro','1');localStorage.setItem('lumenDevHooks','1');localStorage.setItem('lumenServer','orlando');1");
  const nav = "[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Bodycam')===0})[0]";
  const page = async (w, h) => { main.setSize(w, h); await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await until(() => ui("!!document.querySelector('.navitem,.setback')").catch(() => false)); await wait(300); await ui("(function(){var b=document.querySelector('.setback');b&&b.click()})()"); await until(() => ui('!!' + nav).catch(() => false)); await wait(500); await ui(nav + '.click();1'); await wait(600);
    await ui("(function(){var b=[].filter.call(document.querySelectorAll('.modal button'),function(b){return /Понятно/.test(b.textContent)})[0];b&&b.click()})()"); return until(() => ui("!!document.querySelector('.cxready')"), 2500); };
  const shot = async (n) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); for (const th of ['dark', 'light']) { await ui(`document.documentElement.setAttribute('data-theme','${th}');1`); await wait(350); for (let k = 0; k < 4; k++) try { fs.writeFileSync(path.join(SHOT, n + '-' + th + '.png'), (await main.webContents.capturePage()).toPNG()); break; } catch (e) { await wait(400); } } await ui("document.documentElement.setAttribute('data-theme','dark');1"); };
  const click = async (re, sel) => { const r = await ui(`(function(){var b=[].filter.call(document.querySelectorAll('${sel || '.bcpage button,.cxsheet button'}'),function(b){return ${re}.test(b.textContent)})[0];if(b)b.click();return !!b})()`); await wait(250); return r; };
  const ev = async (items, running) => { main.webContents.send('voice-event', { items, running: running !== false }); await wait(80); };
  const lv = (you, game, source) => ({ kind: 'level', you, game, mic: 'Микрофон Проба', source: source === undefined ? 'game' : source });
  const rows = () => ui("[].map.call(document.querySelectorAll('.bxchkr'),function(r){return r.className.replace('bxchkr ','')+'|'+r.querySelector(':scope>div>span').textContent})");
  const calm = () => until(() => ui("!document.querySelector('.cxsheetwrap.out')&&!document.getAnimations().some(function(a){var t=a.effect&&a.effect.getComputedTiming();return a.playState==='running'&&t&&isFinite(t.endTime)})"), 4000);   // анимации кончились: на занятом ПК панель ещё едет, и её край «вылезает»
  const T = (sel) => ui(`(document.querySelector('${sel}')||{textContent:''}).textContent`);

  console.log('чем отмечать этапы без слов:');
  ok(await page(1040, 720), 'вкладка открылась');
  ok(await ui("!!document.querySelector('.cxmark')&&!document.querySelector('.cxmarkby')"), 'ни клавиши, ни «Очевидца» — предлагает выбрать'); await shot('1-ready');
  ok(await ui("(function(){var r=document.querySelector('.cxready');return r.scrollHeight<=r.clientHeight+1})()"), 'в 1040×720 всё без прокрутки');
  await click('/^Клавишей Alt\\+E/'); ok(/отмечает: Alt\+E/.test(await T('.cxmarkby')) && await ui("JSON.parse(localStorage.getItem('lumenHotkeys')).stageBack==='Alt+Shift+E'"), 'одно нажатие — Alt+E и Alt+Shift+E назначены: ' + await T('.cxmarkby'));
  await ui("(function(){var h=JSON.parse(localStorage.getItem('lumenHotkeys'));h.stage='';h.stageBack='';h.memo='Alt+E';localStorage.setItem('lumenHotkeys',JSON.stringify(h))})()"); await page(1040, 720);
  ok(await click('/^Своей клавишей/') && await until(() => ui("!!document.querySelector('.hkrow')"), 2000), 'Alt+E занята другим действием — открываются «Горячие клавиши»');
  await ui("(function(){var h=JSON.parse(localStorage.getItem('lumenHotkeys'));h.memo='Alt+M';localStorage.setItem('lumenHotkeys',JSON.stringify(h))})()"); await page(1040, 720);
  await click('/^Включить Очевидца/'); await wait(300); ok(await ui("localStorage.getItem('lumenBodycamEyes')==='1'&&!!document.querySelector('.bxeyi')"), '«Включить Очевидца» — включён, рядом поле имени');
  await ui("(function(){var i=document.querySelector('.bxeyi');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'John Carter');i.dispatchEvent(new Event('input',{bubbles:true}))})()"); await wait(150);   // без ника запись не начнётся

  console.log('настройки:');
  ok(await ui("document.querySelectorAll('.bxmores .bxmore').length===5&&!document.querySelector('.bxmod')&&!document.querySelector('.cxshtabs')"), 'на виду — главное, остальное пятью строками');
  const more = await ui("(function(){var b=document.querySelector('.cxshb');return b.scrollHeight-b.clientHeight})()"); ok(more <= 1, 'и с включённым «Очевидцем» — без прокрутки в 1040×720' + (more > 1 ? ': лишних ' + more + ' px' : '')); await shot('2-set');
  for (const [id, sel] of [['eyes', '.bxchs'], ['hints', '[data-hint=cue]'], ['model', '.bxmod'], ['voices', '.bxseg'], ['disk', '.cxloadtog']]) { await ui(`document.querySelector('[data-bx=${id}]').click();1`); await wait(150); const a = await ui(`!!document.querySelector('.cxsheet ${sel}')`); if (id === 'voices') { ok(await ui("!/★/.test(document.querySelector('.cxsheet .bxseg').textContent)&&!/Рекоменд/.test(document.querySelector('.cxsheet .bxseg').parentNode.textContent)"), 'деление реплик — без рекомендации'); await shot('3-voices'); } await click('/Все настройки/'); ok(a && await ui("document.querySelectorAll('.bxmores .bxmore').length===5"), id + ': открывается, «Все настройки» возвращает'); }

  const low = []; for (const [w, h] of [[700, 560], [1040, 560], [700, 420]]) { main.setSize(w, h); await wait(250); const r = await ui("(function(){var b=document.querySelector('.cxshb');b.scrollTop=1e6;var d=document.querySelector('[data-bx=disk]').getBoundingClientRect(),B=b.getBoundingClientRect(),m=document.querySelector('.bxmores');var bad=[].filter.call(b.children,function(e){return e.scrollHeight>e.clientHeight+2}).length;return {see:d.height>20&&d.bottom<=B.bottom+1&&d.top>=B.top-1,bad:bad}})()"); if (!r.see || r.bad) low.push(w + '×' + h + ' ' + JSON.stringify(r)); if (h === 560 && w === 700) await shot('8-low'); }
  main.setSize(1040, 720); await wait(250); ok(!low.length, 'низкое окно — настройки листаются до «Места на диске»' + (low.length ? ': ' + low.join(', ') : ''));

  console.log('проверка звука:');
  delay = 400; await click('/^Проверить звук/', '.cxsheet button'); let R = await rows();
  ok(starts.length === 1 && starts[0].check === true && /Загружаю модель/.test(R[0]), 'запустилась как проверка, модель грузится'); await wait(500);
  await ev([lv(0, 0)]); R = await rows(); ok(/^ok\|.*готова/.test(R[0]) && /^wait\|Скажите пару слов/.test(R[1]) && /^wait\|GTA5 пока молчит/.test(R[2]), 'тихо — просит сказать фразу и зайти в игру'); await shot('4-check');
  await ev([lv(0.05, 0.0001)]); R = await rows(); ok(/Звук есть/.test(R[1]), 'шум без слов — ещё не «слышу»');
  await ev([lv(0, 0.2), { kind: 'utt', track: 'around', text: 'Стой, руки вверх', t0: 1, t1: 2 }]); R = await rows(); ok(/^ok\|Слышу игру и речь/.test(R[2]) && !/Всё слышно/.test(await T('.cxsheet')), 'игра слышна, микрофона ещё нет — не «готово»');
  await ev([{ kind: 'utt', track: 'you', text: 'Проверка связи', t0: 2, t1: 3 }]); R = await rows(); ok(/^ok\|Слышу: «Проверка связи»/.test(R[1]) && /Всё слышно/.test(await T('.cxsheet')), 'сказал фразу — всё слышно'); await shot('5-good');
  ok(await until(() => Promise.resolve(stops === 1), 3000) && /Проверить ещё раз/.test(await T('.cxsheet')) && /Всё слышно/.test(await T('.cxsheet')), 'микрофон закрылся сам, итог остался');
  ok(await ui("(function(){var s=window.__bcDev.brain().state();return s.line.length===0&&s.startAt==null})()"), 'в сцену ничего не попало');
  delay = 0; await click('/Проверить ещё раз/'); await ev([lv(0, 0.2, 'pc'), { kind: 'fault', source: 'микрофон', text: 'выключен «Доступ к микрофону»', fix: 'Включите в Windows' }]); R = await rows();
  ok(/^bad\|Выключен.*Включите в Windows/.test(R[1]) && /^bad\|GTA5 не запущена/.test(R[2]), 'закрытый микрофон и игра не запущена — сказано, что делать'); await shot('6-bad');
  await ui("document.querySelector('.cxshx').click();1"); ok(await until(() => Promise.resolve(stops === 2), 2000), 'закрыли панель — микрофон закрыт');
  await click('/^Проверить звук/'); await wait(100); await ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return /Избранное/.test(b.textContent)})[0].click();1"); ok(await until(() => Promise.resolve(stops === 3), 2000), 'ушли на другую вкладку — тоже');
  await ui(nav + '.click();1'); await wait(500); await ui("(function(){var x=document.querySelector('.cxshx');x&&x.click()})()"); await calm();
  await click('/^Проверить звук/'); await ev([lv(0, 0)]); await ev([{ kind: 'state', running: false }], false); ok(/Проверить ещё раз/.test(await T('.cxsheet')), 'служба остановилась сама — проверка кончилась');
  answer = { ok: false, error: 'служба распознавания не запустилась' }; await click('/Проверить ещё раз/'); R = await rows(); ok(/^bad\|Служба распознавания не запустилась/.test(R[0]), 'не запустилась — так и сказано');
  answer = { ok: true, device: 'cpu', known: {} }; await click('/Проверить ещё раз/'); const n = starts.length, st = stops; const btnOk = await until(() => click('/^Начать запись/', '.cxsheet button'), 4000); await until(() => ui("!!document.querySelector('.cxhead.live')&&!document.querySelector('.cxsheet')"), 5000);
  ok(btnOk && stops === st + 1 && starts.length === n + 1 && !starts[n].check && await ui("!!document.querySelector('.cxhead.live')&&!document.querySelector('.cxsheet')"), '«Начать запись» посреди проверки — проверка закрыта, запись пошла' + ' (остановок ' + (stops - st) + ', запусков ' + (starts.length - n) + ')');

  await page(1040, 720); await click('/^Настройки/', '.cxlinks button'); await calm();
  await ui("(function(){document.querySelector('.cxshx').click();setTimeout(function(){[].filter.call(document.querySelectorAll('.cxlinks button'),function(b){return /^Настройки/.test(b.textContent)})[0].click()},30)})()"); await wait(700); await calm();
  ok(await ui("!!document.querySelector('.cxsheet.set')"), 'закрыли и сразу открыли снова — панель осталась открытой');

  console.log('ширина:'); const over = [];
  for (const w of [700, 860, 1500]) { await ui("localStorage.setItem('lumenBodycamEyes','0');1"); await page(w, 760);
    const look = async () => await calm() && ui("(function(){var o=[];[].forEach.call(document.querySelectorAll('.cxmark,.cxmark button,.cxlinks button,.cxsheet,.bxmore,.bxchkr,.bxchkb button'),function(e){var b=e.getBoundingClientRect();var P=e.closest('.cxsheet')?{left:0,right:innerWidth}:document.querySelector('.cxready').getBoundingClientRect();if(b.width&&(b.right>P.right+1||b.left<P.left-1||e.scrollWidth>e.clientWidth+2))o.push((e.className||e.tagName)+' '+Math.round(b.right))});var m=document.querySelector('.main');if(m.scrollWidth>m.clientWidth+1)o.push('страница шире окна');return o.slice(0,3).join(', ')})()");
    let o = await look(); if (o) over.push(w + ': ' + o); if (w === 700) await shot('7-700'); await click('/^Настройки/', '.cxlinks button'); o = await look(); if (o) over.push(w + ' настройки: ' + o); await click('/^Проверить звук/', '.cxsheet button'); o = await look(); if (o) over.push(w + ' проверка: ' + o); }
  ok(!over.length, 'ничего не вылезает от 700 до 1500' + (over.length ? ' — ' + over.join(' | ') : ''));
  ok(!errs.length, 'ошибок в окне нет' + (errs.length ? ': ' + errs.slice(0, 2).join(' | ').slice(0, 300) : ''));
  } catch (e) { bad++; console.log('ОШИБКА', e && e.stack || e); }
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'вкладка Bodycam до записи: всё в порядке'); app.exit(bad ? 1 : 0);
});
app.on('will-quit', (e) => { e.preventDefault(); setTimeout(() => { try { fs.rmSync(UD, { recursive: true, force: true }); } catch (x) {} app.exit(bad ? 1 : 0); }, 600); });

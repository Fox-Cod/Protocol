/**
 * «Показать запись» (28.12.2026): Protocol сам находит видео сцены и открывает его с отметками — для демонстрации экрана.
 *   npm run test:record   (настоящий main.js, невидимый рабочий стол; видео — картинка-таблица и тоны, звук окон выключен;
 *   REC_EXTRA=<папка> — открыть ещё и файлы оттуда, SHOT=<папка> — снимки)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, dialog, shell, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const ROOT = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_record_' + process.pid), VID = path.join(UD, 'Видео'), SHOT = process.env.SHOT;
for (const d of ['local', 'Видео/Grand Theft Auto V', 'Свои']) fs.mkdirSync(path.join(UD, d), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(ROOT); app.setAppPath(ROOT); app.setPath('videos', VID);
const protect = new Map();
app.on('browser-window-created', (e, w) => { w.webContents.setAudioMuted(true); const f = w.setContentProtection.bind(w); w.setContentProtection = (v) => { protect.set(w, v); f(v); }; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 80000);
const FIX = path.join(__dirname, 'fixtures', 'record_two_tracks.mp4');   // 90 с, H.264, две звуковые дорожки
const put = (p, endMs) => { fs.copyFileSync(FIX, p); fs.utimesSync(p, new Date(endMs), new Date(endMs)); return p; };
const hook = (ch, f) => { try { ipcMain.removeHandler(ch); } catch (e) {} ipcMain.handle(ch, (e, a) => f(a)); };
let picks = [], opened = [];
dialog.showOpenDialog = async (w, o) => { picks.push(o.defaultPath); const f = picks.next; return f ? { canceled: false, filePaths: [f] } : { canceled: true, filePaths: [] }; };
shell.openPath = async (p) => { opened.push(p); return ''; };

require('../main.js');
app.whenReady().then(async () => { try {
  const find = (re) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && re.test(w.webContents.getURL()));
  await until(() => find(/lumen\.html/) && find(/lumen\.html/).webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = find(/lumen\.html/), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  const watch = (w) => w.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  watch(main);
  const full = await ui('window.winAPI.bodycamStatus()');
  hook('voice-available', () => ({ ok: true, supported: true })); hook('bodycam-status', () => Object.assign({}, full, { installed: true, bytes: 900e6, models: ['gigaam-v3'] }));
  hook('voice-start', async () => ({ ok: true, device: 'cpu', known: {} })); hook('voice-stop', () => ({ ok: true })); hook('game-eyes', () => ({ ok: true }));
  await ui("localStorage.setItem('lumenBodycamIntro','1');localStorage.setItem('lumenDevHooks','1');localStorage.setItem('lumenServer','orlando');1");
  main.setSize(1040, 720); await main.loadFile(path.join(ROOT, 'lumen.html')); await until(() => ui("!!document.querySelector('.navitem')"), 8000);
  await ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Bodycam')===0})[0].click();1");
  await until(() => ui('!!(window.__bcDev&&window.__bcDev.brain())'));
  const T0 = Date.now() - 60000; let n = 0;
  await ui(`window.__bcDev.t0(${T0});window.__bcDev.brain().setWall(${T0});window.__bcDev.on(true);1`); await wait(150);
  const say = async (t, at, track) => { n++; await ui(`(function(){var d=window.__bcDev;d.brain().feed({n:${n},track:'${track || 'you'}',spk:${track ? "'S2'" : 'undefined'},t0:${at},t1:${at + 3},text:${JSON.stringify(t)},sure:true});d.tick()})()`); await wait(80); };
  await say('Руки за спину. Вы задержаны за нападение на сотрудника.', 5); await say('Полиция штата, моё удостоверение.', 14);
  await say('Вы имеете право хранить молчание. Всё, что вы скажете, может быть использовано против вас в суде. Вы имеете право на телефонный звонок и на адвоката. Вы понимаете свои права?', 25);
  await say('За что меня задержали?', 40, 'around');
  await ui('window.__bcDev.on(false);window.__bcDev.tick();1');
  const T = (s) => ui(`[].map.call(document.querySelectorAll('${s}'),function(x){return x.textContent.trim()}).join(' | ')`);
  const press = (t) => ui(`(function(){var b=[].filter.call(document.querySelectorAll('.tccard button'),function(b){return b.textContent.trim().indexOf('${t}')===0})[0];if(b)b.click();return !!b})()`);
  ok(await until(() => ui("!!document.querySelector('.tccard')")), 'после «Стоп» — карточка: ' + await T('.tccard'));
  const wall0 = await ui('window.__bcDev.brain().state().wall0');
  const VOK = () => T('.cxvidt b');
  const snap = async (w, name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await wait(400); for (let k = 0; k < 6; k++) try { const i = await w.webContents.capturePage(); if (!i.isEmpty()) { fs.writeFileSync(path.join(SHOT, name + '.png'), i.toPNG()); return; } } catch (e) { await wait(200); } };
  await snap(main, '1-card');

  console.log('видео нет:');
  put(path.join(VID, 'старое.mp4'), wall0 - 3600000);
  ok(await until(async () => /не нашлось/.test(await VOK())) && !find(/record\.html/) && !(await press('Показать запись')), 'искал сам и честно сказал: ' + await VOK());
  ok(await press('Выбрать файл') && await until(() => picks.length === 1) && picks[0] === VID, 'можно выбрать самому; окно выбора — в «Видео»');

  await ui('window.winAPI.setPrivacy({hideCapture:true});1'); await wait(150);
  console.log('видео NVIDIA в папке игры, рядом — чужие:');
  // видео началось за 10 с до «Начать запись»; второе задевает только конец сцены
  const nv = put(path.join(VID, 'Grand Theft Auto V', 'Grand Theft Auto V 2026.12.28 - 10.00.00.01.mp4'), wall0 + 80000);
  put(path.join(VID, 'Grand Theft Auto V', 'другое.mp4'), wall0 + 125000);
  fs.writeFileSync(path.join(VID, 'не видео.mp4'), 'текст');
  await ui("window.dispatchEvent(new Event('focus'));1");
  ok(await until(async () => /^Видео готово · с \d\d:\d\d, 1 мин 30 с$/.test(await VOK())) && !find(/record\.html/), 'вернулся в Protocol — видео нашлось само, окно без спроса не открылось: ' + await VOK()); await snap(main, '1-found');
  for (const x of [720, 860, 1500, 1040]) { main.setSize(x, 720); await wait(300); ok(await ui("(function(){var c=document.querySelector('.cxvid'),r=c.getBoundingClientRect();return [].every.call(c.querySelectorAll('button,b,p'),function(e){var q=e.getBoundingClientRect();return q.right<=r.right+1&&q.bottom<=r.bottom+1})})()"), x + ': кнопки карточки помещаются'); await snap(main, '1-card-' + x); }
  await press('Обрезать');
  ok(await until(() => ui("document.querySelectorAll('.vep .vemk').length>2")) && /10\.00\.00\.01/.test(await ui("document.querySelector('.vetitle input').value")), '«Обрезать» — то же видео в разделе «Видео», этапы на полосе: ' + await ui("[].map.call(document.querySelectorAll('.vemk'),function(x){return x.title}).slice(0,3).join(' | ')"));
  await ui("[].filter.call(document.querySelectorAll('.vep button'),function(b){return b.textContent.trim()==='Закрыть'})[0].click();[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Bodycam')===0})[0].click();1");
  ok(await until(async () => /^Видео готово/.test(await VOK())), 'вернулся в Bodycam — сцена на месте');
  await press('Показать запись');
  ok(await until(() => find(/record\.html/), 8000), 'окно открылось');
  const w = find(/record\.html/), rec = (c) => w.webContents.executeJavaScript(c); watch(w);
  ok(await until(() => rec("document.querySelector('#v').readyState>=2&&document.querySelectorAll('.mk').length>2").catch(() => false), 10000), 'видео загружено, отметки на месте');
  const R = (s) => rec(`[].filter.call(document.querySelectorAll('${s}'),function(x){return x.offsetParent}).map(function(x){return x.textContent.trim()}).join(' | ')`);
  ok(await rec("decodeURIComponent(document.querySelector('#v').src)").then((x) => x.endsWith('Grand Theft Auto V 2026.12.28 - 10.00.00.01.mp4')), 'выбрано то, где вся сцена');
  ok(w.getTitle() === 'Запись задержания' && protect.get(w) === false && protect.get(main) === true, 'имя окна понятное; окно видно в Discord и при «Скрывать от записи»', [w.getTitle(), protect.get(w), protect.get(main)]);
  const list = await R('.mk .go'); console.log('    ' + list);
  ok(/0:35.*Зачитаны права/.test(list) && /ПК ст\.17/.test(list), 'время — по видео (сцена +10 с), рядом статья ПК');
  ok(!/За что меня|Слышно/.test(list), 'вопросы и догадки Bodycam на показе не видны');
  const t = () => rec("document.querySelector('#v').currentTime");
  await rec("[].filter.call(document.querySelectorAll('.mk .go'),function(b){return /Зачитаны права/.test(b.textContent)})[0].click();1");
  ok(await until(async () => Math.abs(await t() - 34) < 0.3), 'щелчок по отметке — к этому месту, на секунду раньше', await t());
  ok(await until(async () => /Зачитаны права/.test(await R('.mk.cur .l'))) && (await R('.mk.cur .law')).length > 40, 'отметка подсвечена, под ней текст закона');
  ok(await rec("(function(){var k=document.querySelectorAll('#ticks .tk:not(.rng)').length;return k===[].filter.call(document.querySelectorAll('.mk'),function(m){return !m.classList.contains('off')}).length})()"), 'отметки — и на шкале');
  await snap(w, '2-show');

  console.log('звук двумя дорожками (NVIDIA: игра и микрофон):');
  ok(await until(async () => /обе дорожки/.test(await R('#track'))), 'играют обе: ' + await R('#track'));
  await rec("document.querySelector('#play').click();1"); const t1 = await t(); ok(await until(async () => await t() > t1 + 1.5), 'видео идёт');
  await rec("document.querySelector('#play').click();document.querySelector('#track').click();1"); ok(/дорожка 1 из 2/.test(await R('#track')), 'вторую можно выключить');

  console.log('поправка:');
  await rec("document.querySelector('#edit').click();1"); ok(/За что меня/.test(await R('.mk .l')), '«Править» показывает и скрытое'); await snap(w, '3-edit');
  await rec("document.querySelector('#v').currentTime=50;1"); await until(async () => Math.abs(await t() - 50) < 0.1);
  await rec("(function(){var m=[].filter.call(document.querySelectorAll('.mk'),function(b){return /Зачитаны права/.test(b.textContent)})[0];m.querySelector('.ed button').click()})();1");
  ok(/0:50.*Зачитаны права/.test(await R('.mk .go')), '«Это сейчас» сдвигает отметки');
  await rec("(function(){var m=document.querySelector('.mk:not(.off)');m.querySelectorAll('.ed button')[1].click();document.querySelector('#edit').click()})();1");
  const l2 = await R('.mk .go'); ok(l2.split(' | ').length === list.split(' | ').length - 1, 'скрытая отметка на показе не видна');
  await press('Тайм-коды'); ok(await until(async () => /0:50.*Зачитаны права/.test(await T('.tcprev'))), '«Тайм-коды» в Protocol — с той же поправкой: ' + (await T('.tcprev')).replace(/\n/g, ' / '));
  ok((await T('.tcfile b')).startsWith('Grand Theft Auto V 2026'), 'и с тем же видео');

  console.log('свой файл, время не определилось:');
  const own = put(path.join(UD, 'Свои', 'ролик.mp4'), wall0 + 9e8); picks.next = own;
  await rec("document.querySelector('#edit').click();[].filter.call(document.querySelectorAll('#notes button'),function(b){return /Другой файл/.test(b.textContent)})[0].click();1");
  ok(await until(async () => /Время видео не определилось/.test(await R('#notes .note'))) && /^—/.test(await R('.mk .go .t')), 'просит поставить одну отметку, время не выдумывает');
  await rec("document.querySelector('.mk .ed button').click();1"); ok(!/не определилось/.test(await R('#notes .note')) && /0:00/.test(await R('.mk .t')), 'после «Это сейчас» остальные встали: ' + await R('.mk .t'));
  ok(JSON.parse(fs.readFileSync(path.join(UD, 'record.json'), 'utf8')).dir === path.join(UD, 'Свои'), 'папка запомнена');
  for (const [a, b] of [[720, 440], [1180, 720]]) { w.setSize(a, b); await wait(300); ok(await rec("(function(){return document.documentElement.scrollWidth<=innerWidth&&[].every.call(document.querySelectorAll('.ctl>*,.ah>*'),function(e){var r=e.getBoundingClientRect();return !r.width||r.right<=innerWidth+1})})()"), a + '×' + b + ': всё помещается'); }

  if (process.env.REC_EXTRA) for (const f of fs.readdirSync(process.env.REC_EXTRA).filter((x) => /\.(mp4|mkv|webm)$/.test(x))) {
    picks.next = path.join(process.env.REC_EXTRA, f); await rec("document.body.classList.contains('edit')||document.querySelector('#edit').click();[].filter.call(document.querySelectorAll('#notes button'),function(b){return /Другой файл/.test(b.textContent)})[0].click();1");
    await until(() => rec(`decodeURIComponent(document.querySelector('#v').src).endsWith('${f}')&&(document.querySelector('#v').readyState>=2||document.querySelector('#fail').classList.contains('on'))`), 6000);
    console.log('    ' + f + ': ' + await rec("(function(){var v=document.querySelector('#v');return document.querySelector('#fail').classList.contains('on')?'не играет — '+document.querySelector('#failT').textContent:'играет '+v.videoWidth+'×'+v.videoHeight+', дорожек '+(v.audioTracks?v.audioTracks.length:'?')})()"));
  }
  // одна дорожка — выбирать нечего (скрин автора 28.12: «дорожка 1 из 1»)
  const one = await rec("(function(){var b=document.querySelector('#track');b.hidden=true;return b.offsetParent===null})()"); ok(one, 'одна звуковая дорожка — кнопки «Звук» нет');
  // не видео — сообщение и свой плеер
  picks.next = path.join(VID, 'битое.mp4'); fs.writeFileSync(picks.next, Buffer.concat([fs.readFileSync(FIX).subarray(0, 200), Buffer.alloc(5000)]));
  await rec("document.body.classList.contains('edit')||document.querySelector('#edit').click();[].filter.call(document.querySelectorAll('#notes button'),function(b){return /Другой файл/.test(b.textContent)})[0].click();1");
  ok(await until(() => rec("document.querySelector('#fail').classList.contains('on')"), 8000), 'не открылось — сказано прямо'); await rec("document.querySelector('#player').click();1");
  ok(await until(() => opened.length === 1) && opened[0].endsWith('битое.mp4'), 'и открывается в плеере человека'); await snap(w, '4-fail');
  await ui('window.__bcDev.brain().reset&&1'); w.close(); await wait(200); ok(!main.isDestroyed() && main.webContents, 'окно закрыто — Protocol работает');
  ok(!errs.length, 'без ошибок в окнах' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
} catch (e) { bad++; console.log('  ПРОВАЛ  сбой проверки: ' + (e && e.stack)); }
console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0); });

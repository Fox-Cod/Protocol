/** OBS вместе с Bodycam в окне: настройки, плашка, «Стоп» → видео, предупреждения.   npm run test:obspage   (SHOT=<папка> — снимки) */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, dialog, shell, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const ROOT = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_obsui_' + process.pid), VID = path.join(UD, 'Видео'), SHOT = process.env.SHOT;
for (const d of ['local', 'Видео/Grand Theft Auto V', 'Свои']) fs.mkdirSync(path.join(UD, d), { recursive: true });
fs.writeFileSync(path.join(UD, 'obs.json'), '{"port":9}');   // заведомо закрытый порт: на 4455 может работать настоящий OBS
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(ROOT); app.setAppPath(ROOT); app.setPath('videos', VID);
const protect = new Map();
app.on('browser-window-created', (e, w) => { w.webContents.setAudioMuted(true); const f = w.setContentProtection.bind(w); w.setContentProtection = (v) => { protect.set(w, v); f(v); }; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 80000);
const FIX = path.join(__dirname, 'fixtures', 'record_two_tracks.mp4'), OBSDIR = path.join(UD, 'Записи OBS');
fs.mkdirSync(OBSDIR, { recursive: true });
const hook = (ch, f) => { try { ipcMain.removeHandler(ch); } catch (e) {} ipcMain.handle(ch, (e, a) => f(a)); };
require('../main.js');
app.whenReady().then(async () => { try {
  const file = path.join(OBSDIR, 'сцена.mp4');
  const O = await require('./fake_obs.js')({ pass: 'щъпароль7', dir: OBSDIR, path: file, format: 'mkv', slow: 80, onstop: () => { fs.copyFileSync(FIX, file); const t = new Date(Date.now() + 60000); fs.utimesSync(file, t, t); } }).listen();
  const find = (re) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && re.test(w.webContents.getURL()));
  await until(() => find(/lumen\.html/) && find(/lumen\.html/).webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = find(/lumen\.html/), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) { errs.push(e.message); console.log('в окне:', e.message); } });
  const full = await ui('window.winAPI.bodycamStatus()'); let fail = false, pushed = null;
  hook('voice-available', () => ({ ok: true, supported: true })); hook('bodycam-status', () => Object.assign({}, full, { installed: true, needsUpdate: false, bytes: 900e6, models: ['gigaam-v3'] }));
  hook('voice-start', async () => { await wait(150); return fail ? { ok: false, error: 'микрофон не открылся' } : { ok: true, device: 'cpu', known: {} }; }); hook('voice-stop', () => ({ ok: true })); hook('game-eyes', () => ({ ok: true }));
  ipcMain.on('scene-push', (e, d) => { pushed = d; });
  await ui("localStorage.setItem('lumenBodycamIntro','1');localStorage.setItem('lumenDevHooks','1');localStorage.setItem('lumenServer','orlando');1");
  const load = async () => { main.setSize(1040, 720); await main.loadFile(path.join(ROOT, 'lumen.html')); await until(() => ui("!!document.querySelector('.navitem')"), 8000);
    await ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Bodycam')===0})[0].click();1"); await until(() => ui("!!(window.__bcDev&&window.__bcDev.brain())&&!!document.querySelector('.cxstart')")); };
  await load();
  const T = (s) => ui(`[].map.call(document.querySelectorAll('${s}'),function(x){return x.textContent.trim()}).join(' | ')`);
  const press = (s, t) => ui(`(function(){var b=[].filter.call(document.querySelectorAll('${s}'),function(b){return b.textContent.trim().indexOf('${t}')===0&&!b.disabled})[0];if(b)b.click();return !!b})()`);
  const put = (s, v) => ui(`(function(){var e=document.querySelector('${s}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'${v}');e.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
  const snap = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); for (const th of ['dark', 'light']) { await ui(`document.documentElement.setAttribute('data-theme','${th}');1`); await wait(350); for (let k = 0; k < 6; k++) try { const i = await main.webContents.capturePage(); if (!i.isEmpty()) { fs.writeFileSync(path.join(SHOT, name + '-' + th + '.png'), i.toPNG()); break; } } catch (e) { await wait(200); } } await ui("document.documentElement.setAttribute('data-theme','dark');1"); };
  const tall = () => ui("(function(){var b=document.querySelector('.cxsheet .cxshb')||document.querySelector('.cxsheet');return b.scrollHeight-b.clientHeight})()");
  const run = async () => { await press('.cxstart,.cxrecbtn', await ui("document.querySelector('.cxstart')?'Начать запись':'Новая запись'")); return until(() => ui("!!document.querySelector('.cxstop')")); };
  let n = 0; const say = () => ui(`(function(){var d=window.__bcDev;d.brain().feed({n:${++n},track:'you',t0:1,t1:3,text:'Руки за спину. Вы задержаны за нападение на сотрудника.',sure:true});d.tick();return 1})()`);
  const stop = async () => { await press('.cxstop', 'Стоп'); return until(() => ui("!!document.querySelector('.cxvid')")); };

  console.log('по умолчанию выключено:');
  ok(!(await T('.cxobs')), 'на странице об OBS ни слова'); await run(); await wait(300); ok(O.log.length === 0 && !(await T('.cxobsv')), 'и к OBS не обращались', O.log); await stop();

  console.log('настройка:');
  await load(); await press('.cxlinks button', 'Настройки'); ok(await until(() => ui("!!document.querySelector('[data-bx=rec]')")), 'пункт «Запись видео»: ' + await T('[data-bx=rec]')); ok(await tall() <= 0, 'настройки — без прокрутки', await tall()); await snap('1-list');
  await ui("document.querySelector('[data-bx=rec]').click();1"); await wait(100); ok(await ui("document.querySelector('[data-obs=on]').getAttribute('aria-checked')") === 'false' && !(await ui("!!document.querySelector('.bxobsl')")), 'выключено — шагов не видно'); await snap('2-off');
  await ui("document.querySelector('[data-obs=on]').click();1"); await until(() => ui("!!document.querySelector('.bxobst')")); ok(/OBS не отвечает/.test(await T('.bxobst')), 'включили, а OBS не настроен — сказано: ' + await T('.bxobst')); ok(await tall() <= 0, 'помещается', await tall()); await snap('3-steps');
  await put('.bxeyi.port', O.port); await put('.bxobs input[type=password]', 'щъпароль7'); await press('.bxobs button', 'Подключить');
  ok(await until(async () => /Связь есть · OBS 32\.0\.1 · пишет в MKV/.test(await T('.bxobst'))), 'подключился: ' + await T('.bxobst')); ok(/Гибридный MP4/.test(await T('.bxobs .warn')), 'MKV — подсказано, что поменять'); await snap('4-ok');
  ok(await ui("document.querySelector('.bxobs input[type=password]').value") === '' && !/щъпароль7/.test(await ui('JSON.stringify(localStorage)')) && !/щъпароль7/.test(fs.readFileSync(path.join(UD, 'obs.json'), 'utf8')), 'пароля нет ни в поле, ни в копии данных, ни открытым текстом на диске');

  console.log('запись:');
  O.o.format = 'mp4'; await load(); ok(/Видео запишет OBS/.test(await T('.cxobs')), 'на странице видно, что OBS включён (и после перезапуска)'); await snap('5-ready');
  O.log.length = 0; await run(); ok(await until(async () => O.active && /OBS пишет/.test(await T('.cxobsv'))), 'начали Bodycam — OBS пишет: ' + await T('.cxobsv')); await say(); await snap('6-live');
  await stop(); ok(await until(async () => !O.active), '«Стоп» — OBS остановлен'); ok(await until(async () => /Видео готово/.test(await T('.cxvidt b')), 8000), 'видео нашлось само, хоть папка и чужая: ' + await T('.cxvidt b')); await snap('7-card');

  console.log('уже писал сам:');
  O.start(); O.log.length = 0; await run(); ok(await until(async () => /уже писал/.test(await T('.cxobsv'))), 'сказано: ' + await T('.cxobsv')); await snap('8-already'); await say(); await stop(); await wait(500); ok(O.active && !O.log.some((x) => /StartRecord|StopRecord/.test(x)), 'и не тронуто', O.log); ok(await until(async () => /Запись ещё идёт|Видео готово/.test(await T('.cxvidt b'))), 'карточка: ' + await T('.cxvidt b')); O.active = false;

  console.log('не вышло:');
  O.o.refuse = 'Папка записи недоступна'; await run(); ok(await until(async () => /Видео не пишется/.test(await T('.scwarn'))), 'предупреждение во вкладке: ' + await T('.scwarn')); await until(() => pushed && pushed.video); ok(pushed && pushed.video === 'OBS не начал запись' && pushed.running, 'и поверх игры; Bodycam при этом работает', pushed && pushed.video); await snap('9-error'); O.o.refuse = ''; await stop();
  fail = true; await press('.cxrecbtn', 'Новая запись'); await wait(900); ok(!O.active, 'Bodycam не запустился — OBS не остаётся писать'); fail = false;

  console.log('выключили и сбросили:');
  await run(); await until(() => O.active); main.webContents.reload(); ok(await until(() => !O.active, 8000), 'окно перезагрузилось посреди записи — OBS остановлен');
  await ui('window.winAPI.resetWindow?1:0').catch(() => 0); ipcMain.emit('reset-app-state', { sender: main.webContents }); ok(await until(() => !fs.existsSync(path.join(UD, 'obs.json'))), 'сброс стирает пароль');
  ok(!errs.length, 'ошибок в окне нет', errs);
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'Все проверки пройдены'); await O.close();
} catch (e) { bad++; console.log('  ПРОВАЛ  ERR ' + (e && e.stack || e)); } finally { setTimeout(() => app.exit(bad ? 1 : 0), 200); } });
app.on('quit', () => { try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {} });

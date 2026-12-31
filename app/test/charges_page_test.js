/**
 * Bodycam: статьи обвинения на странице — у «Основания» и во вкладке «Услышано», «ослышались», права своими словами (27.12.2026).
 *   npm run test:chargespage   (настоящий main.js, невидимый рабочий стол; реплики подложены, микрофон не открывается; SHOT=<папка>)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const UD = path.join(os.tmpdir(), 'protocol_chargespage_' + process.pid), SHOT = process.env.SHOT;
fs.mkdirSync(path.join(UD, 'local'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(path.join(__dirname, '..')); app.setAppPath(path.join(__dirname, '..'));
require('../main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 60000);
const hook = (ch, f) => { try { ipcMain.removeHandler(ch); } catch (e) {} ipcMain.handle(ch, (e, a) => f(a)); };

app.whenReady().then(async () => { try {
  const win = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => win() && win().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = win(), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  const full = await ui('window.winAPI.bodycamStatus()');
  hook('voice-available', () => ({ ok: true, supported: true })); hook('bodycam-status', () => Object.assign({}, full, { installed: true, bytes: 900e6, models: ['gigaam-v3'] }));
  hook('voice-start', async () => ({ ok: true, device: 'cpu', known: {} })); hook('voice-stop', () => ({ ok: true }));
  // база «вышла» — докачается, когда скажет проверка: посреди записи
  let baseDone = null; hook('data-check-update', () => ({ ok: true, hasUpdate: true, stale: ['orlando'], remoteDate: 'x', localDate: 'y' })); hook('data-download', () => new Promise((r) => { baseDone = () => r({ ok: true }); }));
  await ui("localStorage.setItem('lumenBodycamIntro','1');localStorage.setItem('lumenDevHooks','1');localStorage.setItem('lumenServer','orlando');1");
  main.setSize(1040, 720); await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await until(() => ui("!!document.querySelector('.navitem')"), 8000);
  await ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Bodycam')===0})[0].click();1");
  ok(await until(() => ui("!!(window.__bcDev&&window.__bcDev.brain())"), 6000), 'вкладка открылась');
  let n = 0; const say = async (t, track) => { n++; await ui(`(function(){var d=window.__bcDev;d.brain().feed({n:${n},track:'${track || 'you'}',spk:${track ? "'S2'" : 'undefined'},t0:${n * 5},t1:${n * 5 + 3},text:${JSON.stringify(t)},sure:true});d.tick()})()`); await wait(120); };
  const T = (s) => ui(`[].map.call(document.querySelectorAll('${s}'),function(x){return x.textContent.trim()}).join(' | ')`);
  const tab = (t) => ui(`(function(){var b=[].filter.call(document.querySelectorAll('.bcpage button,.cxshtabs button'),function(b){return b.textContent.trim().indexOf('${t}')===0})[0];if(b)b.click();return !!b})()`).then(async (r) => { await wait(250); return r; });
  const shot = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); for (const th of ['dark', 'light']) { await ui(`document.documentElement.setAttribute('data-theme','${th}');1`); await wait(350); fs.writeFileSync(path.join(SHOT, name + '-' + th + '.png'), (await main.webContents.capturePage()).toPNG()); } };
  await ui('window.__bcDev.t0(Date.now()-60000);window.__bcDev.on(true);1');
  await say('Руки за спину. Вы задержаны за нападение на сотрудника.');
  ok(/похоже/.test(await T('.bxfab')), 'номер не звучал — статья подписана «похоже»', await T('.bxfab'));
  await say('Статья No 17.1 Уголовного кодекса и 12:8 часть 3.');
  let f = await T('.bxfab .bxart'); ok(f === 'УК ст.17.1 | УК ст.12.8 ч.3', 'у «Основания» — обе названные статьи', f);
  await say('А также по статье 99.9 УК.');
  await say('Лучше молчите, всё что скажете, будет против вас. Адвокат вам положен, звонок тоже. Поняли права?');
  await say('Да ты мусор продажный!', 'around');
  ok(await until(() => !!baseDone, 5000), 'новая база нашлась'); baseDone && baseDone(); await wait(1200); ok(await T('.bxfab .bxart') !== '' && /база обновлена/.test(await ui('document.body.textContent')), 'база обновилась посреди записи — сцена цела', await T('.bxfab .bxart'));
  ok(await tab('Подробнее') && await until(() => ui("!!document.querySelector('.cxshtabs')"), 2000) && await tab('Услышано'), 'вкладка «Услышано»');
  f = await T('.bxchi .schh'); ok(/17\.1/.test(f) && /12\.8 ч\.3/.test(f) && /99\.9/.test(f), 'в ней — всё обвинение, и чего нет в кодексе', f);
  ok(/такой статьи нет/.test(await T('.bxchi.miss')), 'несуществующая подписана', await T('.bxchi.miss'));
  const wide = []; for (const [w, h] of [[700, 560], [1500, 900], [1040, 720]]) { main.setSize(w, h); await wait(300); const o = await ui("[].filter.call(document.querySelectorAll('.bxchi,.bxfab,.bxchi *'),function(x){var r=x.getBoundingClientRect(),p=(x.closest('.bxpane')||x.parentElement).getBoundingClientRect();return r.width&&(r.right>p.right+1||r.right>innerWidth)}).length"); if (o) wide.push(w + ': ' + o); }
  ok(!wide.length, 'в узком и широком окне ничего не вылезает', wide);
  await ui("document.querySelector('.bxchi').scrollIntoView({block:'center'});1"); await shot('heard');
  await ui("document.querySelectorAll('.bxchi .bxchx')[2].click();1"); await wait(200);
  ok(!/99\.9/.test(await T('.bxchi .schh')) && await ui("window.__bcDev.brain().state().charges.length===2"), 'крестик убирает ослышку');
  await tab('Права'); ok(/Права засчитаны/.test(await T('.bxpane')), 'права своими словами — засчитаны, и это сказано', (await T('.bxpane')).slice(0, 160)); await shot('rights');
  ok(!errs.length, 'ошибок на странице нет', errs.slice(0, 3));
} catch (e) { bad++; console.log('  ПРОВАЛ  ' + (e && e.stack || e)); }
console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'всё прошло'); try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {} app.exit(bad ? 1 : 0); });

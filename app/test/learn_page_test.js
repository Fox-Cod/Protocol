/**
 * Bodycam: «Что это было?» у своей реплики, «Ваши фразы» в настройках, итог после «Стоп» (27.12.2026).
 *   npm run test:learnpage   (настоящий main.js, невидимый рабочий стол; реплики подложены, микрофон не открывается; SHOT=<папка>)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const UD = path.join(os.tmpdir(), 'protocol_learnpage_' + process.pid), SHOT = process.env.SHOT;
fs.mkdirSync(path.join(UD, 'local'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(path.join(__dirname, '..')); app.setAppPath(path.join(__dirname, '..'));
require('../main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 80000);
const hook = (ch, f) => { try { ipcMain.removeHandler(ch); } catch (e) {} ipcMain.handle(ch, (e, a) => f(a)); };

app.whenReady().then(async () => { try {
  const win = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => win() && win().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = win(), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  const full = await ui('window.winAPI.bodycamStatus()');
  hook('voice-available', () => ({ ok: true, supported: true })); hook('bodycam-status', () => Object.assign({}, full, { installed: true, bytes: 900e6, models: ['gigaam-v3'] }));
  hook('voice-start', async () => ({ ok: true, device: 'cpu', known: {} })); hook('voice-stop', () => ({ ok: true }));
  await ui("localStorage.setItem('lumenBodycamIntro','1');localStorage.setItem('lumenDevHooks','1');localStorage.setItem('lumenServer','orlando');1");
  main.setSize(1040, 720); await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await until(() => ui("!!document.querySelector('.navitem')"), 8000);
  await ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Bodycam')===0})[0].click();1");
  ok(await until(() => ui("!!(window.__bcDev&&window.__bcDev.brain())"), 6000), 'вкладка открылась');
  let n = 0; const say = async (t, track) => { n++; await ui(`(function(){var d=window.__bcDev;d.brain().feed({n:${n},track:'${track || 'you'}',spk:${track ? "'S2'" : 'undefined'},t0:${n * 5},t1:${n * 5 + 3},text:${JSON.stringify(t)},sure:true});d.tick()})()`); await wait(120); };
  const T = (s) => ui(`[].map.call(document.querySelectorAll('${s}'),function(x){return x.textContent.trim()}).join(' | ')`);
  const tab = (t) => ui(`(function(){var b=[].filter.call(document.querySelectorAll('.bcpage button'),function(b){return b.textContent.trim().indexOf('${t}')===0})[0];if(b)b.click();return !!b})()`).then(async (r) => { await wait(250); return r; });
  const shot = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); for (const th of ['dark', 'light']) { await ui(`document.documentElement.setAttribute('data-theme','${th}');1`); await wait(350); fs.writeFileSync(path.join(SHOT, name + '-' + th + '.png'), (await main.webContents.capturePage()).toPNG()); } };
  await ui('window.__bcDev.t0(Date.now()-60000);window.__bcDev.on(true);1');
  console.log('«Что это было?»:');
  const open = async (i, sel) => { await ui(`document.querySelectorAll('${sel || '.bcmsg.me .bcpin.teach'}')[${i}].click();1`); await wait(180); };
  const topic = async (k) => { await ui(`document.querySelector('[data-teach=${k}]').click();1`); await wait(220); };
  const type = async (sel, v) => { await ui(`(function(){var i=document.querySelector('${sel}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(120); };
  const has = (t) => ui(`window.__bcDev.brain().state().steps.some(function(s){return s.got['${t}']!=null})`), saved = () => ui("JSON.parse(localStorage.getItem('lumenBodycamPhrases')||'[]')");
  await say('Украшения тебе сейчас подарим.'); ok(!(await has('cuffs')), 'фразу не понял');
  await open(0); const names = await T('.bxteach [data-teach]'); ok(/Задержание.*Обыск.*Права.*Дал позвонить.*Вызвал адвоката/.test(names), 'меню этапов этого сервера', names);
  ok(await ui("document.querySelector('.bxteach .bxtck input').checked && document.querySelectorAll('.bxtci')[1].value==='Украшения тебе сейчас подарим.'"), 'фраза подставлена, «Запомнить» включено'); await shot('1-menu');
  await topic('cuffs'); ok(await has('cuffs') && !(await ui("!!document.querySelector('.bxteach')")), 'выбрали — этап отмечен, меню закрылось');
  let s = await saved(); ok(s.length === 1 && s[0].k === 'cuffs', 'фраза запомнена', s); ok(/вы: задержание/.test(await T('.scmark')), 'у реплики метка');
  await say('Поедем кататься по городу вместе.'); await open(1); await type('.bxteach .bxtci:not(.art)', 'Да'); ok(/Коротко/.test(await T('.bxteach em')), 'слишком короткую — предупреждает заранее', await T('.bxteach em'));
  await ui("document.querySelector('.bxtck input').click();1"); await wait(120); await topic('deliver'); ok(await has('deliver') && (await saved()).length === 1, '«Запомнить» снято — этап есть, фразы нет');
  await say('Там у тебя двенадцать и восемь.'); await open(2); await type('.bxtci.art', '99.9'); await ui("document.querySelector('.bxtcr button').click();1"); await wait(150); ok(/Такой статьи/.test(await T('.bxteach em')), 'нет такой статьи — говорит', await T('.bxteach em'));
  await type('.bxtci.art', '12.8'); await ui("document.querySelector('.bxtcr button').click();1"); await wait(200); ok(/12\.8/.test(await T('.bxfab .bxart')), 'статья попала в обвинение', await T('.bxfab .bxart'));
  await say('Мне холодно вообще-то.', 'around'); ok(!(await ui("!!document.querySelector('.bcmsg:not(.me) .bcpin.teach')")), 'у чужой реплики кнопки нет');
  n++; await ui(`(function(){var d=window.__bcDev;d.brain().feed({n:${n},track:'mix',spk:'S5',t0:${n * 5},t1:${n * 5 + 3},text:'Ну что там с карманами сегодня.',sure:true});d.tick()})()`); await wait(150);
  await open(0, '.bcmsg:not(.me) .bcpin.teach'); ok(/только на вашем микрофоне/.test(await T('.bxteach em')) && !(await ui("!!document.querySelector('.bxtck')")), '«Видео на ПК»: сказано, что не запомнит');
  await topic('search'); ok(await has('search') && (await saved()).length === 1, 'этап из видео отмечен, фраза не сохранена');

  console.log('итог после «Стоп»:');
  ok(!(await ui("!!document.querySelector('.cxres')")), 'пока идёт запись, итога нет');
  await ui('window.__bcDev.on(false);window.__bcDev.tick();1'); await until(() => ui("!!document.querySelector('.cxres')"), 3000);
  const head1 = await T('.cxres .cxbig'), left = await ui("document.querySelectorAll('.cxleftr').length"); ok(/Сделано \d+ из \d+/.test(head1) && left > 0, head1 + ', не отмечено: ' + await T('.cxleftr span')); await shot('2-result');
  const tc = await ui('JSON.stringify(window.__bcDev.brain().timecodes())');
  await ui("document.querySelector('.cxleftr .cxghost').click();1"); await wait(250);
  ok(await ui("document.querySelectorAll('.cxleftr').length") === left - 1 && await T('.cxres .cxbig') !== head1 && /сделано, не услышано/.test(await T('.cxres .cxsum')), '«Сделал» — засчитано: ' + await T('.cxres .cxbig'));
  ok(await ui('JSON.stringify(window.__bcDev.brain().timecodes())') === tc, 'в тайм-коды выдуманное время не попало');
  await ui("document.querySelector('.cxback').click();1"); await wait(200); ok(await T('.cxres .cxbig') === head1, '↶ — вернулось');
  while (await ui("(function(){var b=document.querySelector('.cxleftr .cxghost');if(b)b.click();return !!b})()")) await wait(150);
  ok(/Весь порядок пройден/.test(await T('.cxres')), 'всё отмечено — так и написано'); await shot('3-all');
  await ui("document.querySelector('.cxback').click();1"); await wait(200); await open(0);
  const wide = []; for (const [w, h] of [[700, 560], [1500, 900], [1040, 720]]) { main.setSize(w, h); await wait(300); const o = await ui("[].filter.call(document.querySelectorAll('.cxres *,.bxteach,.bxteach *'),function(x){var p=x.closest('.cxres,.cxfeed').getBoundingClientRect(),r=x.getBoundingClientRect();return r.width&&(r.right>p.right+1||r.left<p.left-1)}).map(function(x){return x.className||x.tagName}).slice(0,4)"); if (o.length) wide.push([w, o]); }
  ok(!wide.length, 'в узком и широком окне ничего не вылезает', wide); await open(0);

  console.log('«Ваши фразы» в настройках:');
  await ui("document.querySelector('.cxmbtn').click();1"); await wait(150); await ui("document.querySelector('[data-m=set]').click();1"); await wait(400);
  ok(await ui("(function(){var b=[].filter.call(document.querySelectorAll('.cxsheet button'),function(b){return /Голоса и фразы/.test(b.textContent)})[0];if(b)b.click();return !!b&&/фраз: 1/.test(b.textContent)})()"), 'строка «Голоса и фразы» с числом'); await wait(350);
  ok(/Украшения тебе сейчас подарим.*Задержание/.test(await T('.bxphr .bxknownr')), 'список', await T('.bxphr .bxknownr'));
  const over = await ui("(function(){var b=document.querySelector('.cxshb');return b.scrollHeight-b.clientHeight})()"); ok(over <= 0, '1040×720 — без прокрутки', over); await shot('4-settings');
  await ui("document.querySelector('.bxphr .bxknownr button').click();1"); await wait(200); ok(!(await saved()).length && !(await ui("!!document.querySelector('.bxphr .bxknownr')")), '«Забыть» — стёрта');
  ok(!errs.length, 'ошибок на странице нет', errs.slice(0, 3));
} catch (e) { bad++; console.log('  ПРОВАЛ  ' + (e && e.stack || e)); }
console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'всё прошло'); try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {} app.exit(bad ? 1 : 0); });

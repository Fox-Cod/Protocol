/**
 * Знакомство с Bodycam: пример сцены, проверка звука, чем отмечать молчаливое (27.12.2026), что после «Стоп» (28.12.2026).
 *   npm run test:guide   (настоящий main.js, невидимый рабочий стол; реплики подложены, микрофон не открывается; SHOT=<папка>)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const UD = path.join(os.tmpdir(), 'protocol_guide_' + process.pid), SHOT = process.env.SHOT;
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
  let starts = [], stops = 0; hook('voice-start', async (a) => { starts.push(a); return { ok: true, device: 'cpu', known: {} }; }); hook('voice-stop', () => { stops++; return { ok: true }; });
  await ui("localStorage.removeItem('lumenBodycamIntro');localStorage.setItem('lumenDevHooks','1');localStorage.setItem('lumenServer','orlando');1");
  main.setSize(1040, 720); await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await until(() => ui("!!document.querySelector('.navitem')"), 8000);
  const T = (s) => ui(`[].map.call(document.querySelectorAll('${s}'),function(x){return x.textContent.trim()}).join(' | ')`), has = (s) => ui(`!!document.querySelector('${s}:not([data-appear-ghost])')`);
  const click = (s, t) => ui(`(function(){var b=[].filter.call(document.querySelectorAll('${s}'),function(b){return b.textContent.trim().indexOf(${JSON.stringify(t || '')})===0})[0];if(b)b.click();return !!b})()`).then(async (r) => { await wait(250); return r; });
  const esc = async () => { await ui("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));1"); await wait(250); };
  const shot = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); for (const th of ['dark', 'light']) { await ui(`document.documentElement.setAttribute('data-theme','${th}');1`); await wait(350); let p; for (let k = 0; k < 4; k++) try { p = (await main.webContents.capturePage()).toPNG(); } catch (e) {} if (p) fs.writeFileSync(path.join(SHOT, 'guide-' + name + '-' + th + '.png'), p); } await ui("document.documentElement.setAttribute('data-theme','dark');1"); };
  // целиком в окне и без прокрутки
  const fits = () => ui("(function(){var m=document.querySelector('.bcg'),b=m.querySelector('.modalbody'),r=m.getBoundingClientRect();return [Math.round(r.top),Math.round(innerHeight-r.bottom),b.scrollHeight-b.clientHeight]})()"), okFit = async (t) => { const f = await fits(); ok(f[0] >= 0 && f[1] >= 0 && f[2] <= 1, t + ': помещается без прокрутки', f); };

  await click('.navitem', 'Bodycam');
  ok(await until(() => has('.bcg'), 5000) && !(await has('.bci')), 'первый заход — знакомство, а не длинный текст');
  await okFit('шаг 1');
  ok(await until(async () => (await ui("document.querySelectorAll('.bcgl > div').length")) === 6, 14000), 'пример доигран: ' + await T('.bcgl em'));
  ok(/Наручники.*пошёл срок: \d+ мин.*Удостоверение.*Обыск.*Основание.*Права.*Ответ вам: .*угон/.test(await T('.bcgl em')) && (await ui("document.querySelectorAll('.bcgs .on').length")) === 4 && /Orlando/.test(await T('.bcgs h4')), 'этапы отмечены, ответ показан', await T('.bcgs'));
  ok(await ui("(function(){var b=document.querySelector('.bcgl').getBoundingClientRect(),l=[].slice.call(document.querySelectorAll('.bcgl > div')).pop().getBoundingClientRect();return l.bottom<=b.bottom+1&&l.top>=b.top})()"), 'последняя реплика с ответом видна целиком');
  await okFit('пример доигран'); await shot('1');
  await click('.bcg button', 'Ещё раз'); ok((await ui("document.querySelectorAll('.bcgl > div').length")) < 2, '«Ещё раз» — сначала');
  ok(await click('.bcg button', 'Подробно') && await has('.bci') && !(await has('.bcg')), '«Подробно» — полный текст');
  await click('.bci button', 'Закрыть'); ok(await has('.bcg') && await ui("localStorage.getItem('lumenBodycamIntro')") === null, 'закрыли — снова знакомство; согласия ещё нет');
  await esc(); ok(await until(async () => !(await has('.bcg')), 3000) && await ui("localStorage.getItem('lumenBodycamIntro')") === null, 'Escape закрывает знакомство');
  await click('.cxstart', ''); ok(await has('.bcg') && !starts.length, 'запись без согласия не начинается — опять знакомство');
  await click('.bcg .modalft button', 'Понятно, дальше'); ok(await ui("localStorage.getItem('lumenBodycamIntro')") === '1' && /Слышно ли/.test(await T('.bcg h3')) && !starts.length, 'шаг 2; микрофон сам не включился');
  await okFit('шаг 2');
  await click('.bcg button', 'Проверить звук'); ok(await until(() => has('.bcg .bxchk'), 2000) && starts.length === 1 && starts[0].check === true && !/Начать запись/.test(await T('.bcg .bxchkb')), 'проверка звука — здесь же: ' + await T('.bcg .bxchkr b'));
  await okFit('идёт проверка'); await shot('2');
  await click('.bcg .modalft button', 'Дальше'); ok(await until(() => stops > 0, 2000) && /молча/.test(await T('.bcg h3')), 'шаг 3, микрофон закрыт');
  await ui("document.querySelector('.bcg .sw').click();1"); await wait(250);
  ok(await has('.bcg .bxeyi') && await ui("localStorage.getItem('lumenBodycamEyes')") === '1' && /запись с Очевидцем не начнётся/.test(await T('.bcg .bxsetnote')), 'Очевидец включается, ник спрошен');
  await ui("(function(){var e=document.querySelector('.bcg .bxeyi');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'John Carter');e.dispatchEvent(new Event('input',{bubbles:true}))})();1"); await wait(200);
  ok(/Ник сохранён/.test(await T('.bcg .bxsetnote')), 'ник принят'); await okFit('шаг 3'); await shot('3');
  if (await click('.bcg button', 'Назначить')) ok(/прямо в игре/.test(await T('.bcg .bxsetnote')), 'клавиша назначена здесь же'); else ok(/прямо в игре/.test(await T('.bcg .bxsetnote')), 'клавиша уже есть');
  await click('.bcg .modalft button', 'Назад'); ok(/Слышно ли/.test(await T('.bcg h3')), '«Назад»'); await click('.bcg .modalft button', 'Дальше');
  ok(!(await click('.bcg .modalft button', 'Готово')) && await click('.bcg .modalft button', 'Дальше') && /После «Стоп»/.test(await T('.bcg h3')) && (await ui("document.querySelectorAll('.bcgn i.on').length")) === 4, 'шаг 4 — что после записи');
  ok(/Наручники.*Удостоверение.*Обыск.*Основание.*Права/.test(await T('.bcgvr button')) && /Показать запись.*Обрезать.*Тайм-коды/.test(await T('.bcgw b')) && /OBS/.test(await T('.bcg .bxsetnote')), 'окно с отметками и три кнопки', await T('.bcgvr button'));
  await okFit('шаг 4');
  ok(await until(async () => /Удостоверение/.test(await T('.bcgvr .on')), 4000), 'запись идёт сама');
  await click('.bcgvr button', '0:20'); ok(/^0:20Основание.*УК 10\.5 — /.test(await T('.bcgvr .on')) && /угон/.test(await T('.bcgvs p')) && /^0:20 /.test(await T('.bcgvs small')), 'щелчок по отметке — это место и статья', await T('.bcgvr .on'));
  await wait(2300); ok(/Основание/.test(await T('.bcgvr .on')), 'после щелчка сама не убегает'); await okFit('статья раскрыта'); await shot('5');
  await click('.bcg .modalft button', 'Готово'); ok(await until(async () => !(await has('.bcg')) && await has('.cxready'), 3000), '«Готово» — обычная вкладка');
  await click('.navitem', 'Избранное'); await click('.navitem', 'Bodycam'); await wait(400); ok(!(await has('.bcg')), 'второй раз само не открывается'); await shot('4-tab');
  await ui("document.querySelector('.bcgq').click();1"); await wait(300);
  ok(await ui("(function(){var q=document.querySelector('.bcgq').getBoundingClientRect(),h=document.querySelector('.bxhowlink:not(.bcgq):not(.subsb)').getBoundingClientRect();return q.left>=h.right-1&&Math.abs((q.top+q.bottom)/2-(h.top+h.bottom)/2)<2&&q.width>=20})()"), '«?» — справа от «Как это работает», на одной линии');
  ok(await has('.bcg') && /как это выглядит/.test(await T('.bcg h3')), 'открыть снова — значок «?» в шапке'); await esc();
  await click('.bxhowlink', 'Как это работает'); ok(await has('.bci'), '«Как это работает» — полный текст'); await click('.bci button', 'Закрыть'); ok(!(await has('.bcg')), 'закрыли — знакомство не выскочило');
  main.setSize(860, 640); await wait(300); await ui("document.querySelector('.bcgq').click();1"); await wait(300);
  { const f = await fits(); ok(f[0] >= 0 && f[1] >= 0, 'низкое окно 860×640: окно целиком на экране', f); }
  ok(!errs.length, 'ошибок в окне нет', errs.slice(0, 3));
  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nвсё прошло'); app.exit(bad ? 1 : 0);
} catch (e) { console.log('ОШИБКА ' + (e && e.stack || e)); app.exit(1); } });

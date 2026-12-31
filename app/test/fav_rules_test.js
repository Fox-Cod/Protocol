/**
 * Правила проекта в «Избранном», памятке и рапорте (27.12.2026): лежат отдельно от законов сервера, и звёздочка у ПГО 1.18
 * попадала в «Нет в текущей базе» — не открыть, не повесить на экран, в памятке — «нет в базе».
 *   npm run test:favrules
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const UD = path.join(os.tmpdir(), 'protocol_favrules_' + process.pid);
fs.mkdirSync(path.join(UD, 'local'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(path.join(__dirname, '..')); app.setAppPath(path.join(__dirname, '..'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 60000);

// первая статья ПГО и УК — из встроенной базы: номера меняются с обновлениями
const first = (file, id) => { const l = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', file), 'utf8'))[id]; const a = []; l.parts.forEach((p) => p.chapters.forEach((c) => c.articles.forEach((x) => a.push(x.num)))); return { short: l.short, num: String(a[0]) }; };
const R = first('rules.json', 'pgo'), U = first('orlando.json', 'uk');

require('../main.js');
app.whenReady().then(async () => { try {
  const win = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => win() && win().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = win(), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  // прежнее избранное: звёздочки, поставленные в 6.2.1 и раньше, чинятся сами
  const favs = { ['orlando:pgo:' + R.num]: { s: 'orlando', law: 'pgo', num: R.num, title: 'Правило', short: 'ПГО' },
    ['orlando:uk:' + U.num]: { s: 'orlando', law: 'uk', num: U.num, title: 'Статья', short: 'УК' },
    'orlando:pgo:999.9': { s: 'orlando', law: 'pgo', num: '999.9', title: 'Убранное правило', short: 'ПГО' } };
  await ui(`localStorage.setItem('lumenServer','orlando');localStorage.setItem('lumenFavs',${JSON.stringify(JSON.stringify(favs))});1`);
  main.setSize(1200, 800); await main.loadFile(path.join(__dirname, '..', 'lumen.html'));
  const press = (sel, re) => until(() => ui(`(function(){var b=[].filter.call(document.querySelectorAll('${sel}'),function(b){return ${re}.test(b.textContent)})[0];if(b)b.click();return !!b})()`).catch(() => false));
  const row = (no) => `[].filter.call(document.querySelectorAll('.frow'),function(r){return r.querySelector('.no').textContent.indexOf(${JSON.stringify(no)})===0})[0]`;
  const rule = row(R.short + ' ' + R.num), law = row(U.short + ' ' + U.num);

  await press('.navitem', '/Избранное/');
  ok(await until(() => ui(`!!(${rule}) && !(${rule}).classList.contains('gone')`)), 'правило проекта в избранном — обычная строка, не «Нет в текущей базе»');
  ok(await ui(`!!(${rule}).querySelector('.fa.memo') && !(${rule}).querySelector('.fa.rpt') && !!(${law}).querySelector('.fa.rpt')`), 'у правила есть «В памятку», «Рапорт» — только у законов');
  ok(await ui(`(${row('ПГО 999.9')}).classList.contains('gone')`), 'правила, которого больше нет, — по-прежнему с пометкой');
  await ui(`(${rule}).querySelector('.fa.memo').click();1`);
  ok(await until(() => ui(`(${rule}).querySelector('.fa.memo').classList.contains('on')`)), 'правило добавлено в памятку');
  await ui(`(${rule}).click();1`);
  ok(await until(() => ui(`/Правила проекта/.test((document.querySelector('.crumbs')||{}).textContent||'') && !!document.querySelector('.rhead')`)), 'щелчок открывает правило');
  ok(await ui(`!document.querySelector('.artacts [title="В рапорт"]') && !!document.querySelector('.artacts [title="Убрать из памятки офицера"]')`), 'на странице правила нет «В рапорт», памятка отмечена');
  await ui(`document.querySelector('.artacts [title="Убрать из избранного"]').click();1`); await wait(150);
  await press('.navitem', '/Избранное/');
  ok(await until(() => ui(`!!(${law}) && !(${rule})`)), 'звёздочка на странице правила убирает его из избранного');
  await ui(`(${law}).click();1`);
  ok(await until(() => ui(`!!document.querySelector('.artacts [title="В рапорт"]')`)), 'у статьи закона «В рапорт» на месте');
  ok(!errs.length, 'без ошибок в окне' + (errs.length ? ': ' + errs.slice(0, 2).join(' | ') : ''));
} catch (e) { bad++; console.log('  ПРОВАЛ  сбой проверки: ' + (e && e.stack)); }
console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0); });

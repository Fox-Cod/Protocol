/**
 * Раздел «Видео»: куда выложить — YouTube и свои ссылки кнопками (28.12.2026).
 *   npm run test:videolinks   (настоящий main.js, невидимый рабочий стол; SHOT=<папка> — снимки)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, dialog, globalShortcut, desktopCapturer, shell } = require('electron');
desktopCapturer.getSources = async () => [];
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const ROOT = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_vlinks_' + process.pid), VID = path.join(UD, 'Видео'), SHOT = process.env.SHOT;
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
const opened = []; shell.openExternal = async (u) => { opened.push(u); };   // настоящий браузер не открываем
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
  const fits = () => ui("(function(){var m=document.querySelector('.main'),b=m.getBoundingClientRect(),out=[].filter.call(document.querySelectorAll('.vep *'),function(e){if(e.closest('.vebar')||e.closest('svg')||e.closest(':is(.vechips,.velist)')||e.closest('.velks>*'))return false;var r=e.getBoundingClientRect();return r.width&&(r.right>b.right+1||r.left<b.left-1||r.bottom>b.bottom+1||r.top<b.top-1)}).map(function(e){return e.className||e.tagName});return out.concat(m.scrollHeight>m.clientHeight+1?['прокрутка']:[]).join()})()");
  const saved = () => until(async () => /Готово|не /.test(await T('.vedone b, .veerr')), 40000);
  const open = async () => { await until(() => ui("!!document.querySelector('.verec:not(.work) .veli button')")); await press('.verec:not(.work) .veli button'); await until(() => ui("(document.querySelector('.vepic video')||{}).readyState>=2"), 10000); };

  const L = (u, n) => ui(`JSON.stringify(ProtocolVideo._.link(${JSON.stringify(u)},${JSON.stringify(n || '')}))`).then(JSON.parse);
  const type = async (s, v) => { await ui(`(function(){var e=document.querySelector('${s}');e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}))})();1`); await wait(80); };
  const key = async (k) => { await ui(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',code:'${k}',bubbles:true,cancelable:true}));1`); await wait(120); };
  const url = '.velkf [aria-label="Ссылка"]', nm = '.velkf [aria-label="Название кнопки"]', plus = () => press('.velks button', 'Своя ссылка').then((x) => x || ui("(function(){var b=document.querySelector('.velk.add');if(b)b.click();return !!b})()")).then(() => wait(120));

  console.log('какая ссылка годится:');
  ok((await L('forum.example.com/threads/1')).u === 'https://forum.example.com/threads/1' && (await L('http://www.example.com')).n === 'example.com' && (await L('https://example.com/a', ' Жалобы ')).n === 'Жалобы', 'без https — допишем; имя — сайт или своё');
  for (const u of ['', 'просто слова', 'javascript:alert(1).com', 'file:///c:/a.b', 'https://user:pass@example.com', 'data:text/html,a.b', 'https://localhost']) ok(await L(u) === null, 'не годится: «' + u + '»');

  console.log('кнопки:');
  await nav(); await open(); ok(/^YouTube/.test(await T('.velks .velk')) && /Своя ссылка/.test(await T('.velks')), 'справа внизу — YouTube и «Своя ссылка»', await T('.velks'));
  await press('.velks button', 'YouTube'); await wait(100); ok(opened.join() === 'https://www.youtube.com/upload', 'YouTube — страница загрузки в браузере', opened); await snap('1-first');
  await plus(); ok(await ui("document.activeElement.getAttribute('aria-label')") === 'Ссылка' && await fits() === '', 'курсор в поле, окошко помещается', await fits());
  await type(url, 'просто слова'); await key('Enter'); ok(/Не похоже/.test(await T('.velkf em')) && await fits() === '', 'не ссылка — сказано, ничего не добавлено'); await snap('2-bad');
  await type(url, 'https://forum.example.com/forums/7'); await type(nm, 'Жалобы'); ok(!(await T('.velkf em')), 'начали править — ошибка ушла'); await snap('2-form'); await key('Enter');
  ok(/YouTube \| Жалобы/.test(await T('.velks .velk')) && !(await ui("!!document.querySelector('.velkf')")), 'стала кнопкой', await T('.velks .velk'));
  await press('.velks button', 'Жалобы'); await wait(80); ok(opened[1] === 'https://forum.example.com/forums/7', 'кнопка открывает свою ссылку', opened);
  await plus(); await type(url, 'forum.example.com/forums/7'); await key('Enter'); ok((await T('.velks .velk')).match(/Жалобы/g).length === 1, 'вторая такая же не добавится'); await key('Escape'); ok(!(await ui("!!document.querySelector('.velkf')")) && await ui("!!document.querySelector('.vebar')"), 'Esc — закрыть окошко, видео на месте');
  for (let i = 0; i < 7; i++) { await plus(); if (await ui(`!!document.querySelector('${url}')`)) { await type(url, 'https://example.com/ochen-dlinnaya/' + i); await type(nm, i ? 'Очень длинное название номер ' + i : ''); await press('.velkf .cxdone', 'Добавить'); await wait(100); } }
  const n = () => ui("document.querySelectorAll('.velks span.velk').length"); ok(await n() === 8 && !(await ui("!!document.querySelector('.velk.add')")) && await fits() === '', 'восемь своих — и хватит', await n());
  const row = await ui("(function(){var e=document.querySelector('.velks');return {h:e.clientHeight,x:e.scrollWidth<=e.clientWidth,y:e.scrollHeight>e.clientHeight}})()"); ok(row.h <= 58 && row.x && row.y, 'много — прокручиваются, «Сохранить» и моменты на месте', row); await snap('3-many');
  await ui("document.querySelectorAll('.velks span.velk .x')[1].click();1"); await wait(80); ok(await n() === 7 && JSON.parse(await ui('localStorage.lumenVideoLinks')).length === 7, 'крестик убирает');
  main.webContents.reload(); await wait(600); await until(() => ui("!!document.querySelector('.navitem')").catch(() => false), 12000); await nav(); await open(); ok(await n() === 7, 'после перезапуска — на месте', await n());

  console.log('размеры:');
  await ui(`localStorage.lumenVideoLinks=JSON.stringify([{u:'https://forum.example.com/7',n:'Жалобы'},{u:'javascript:alert(1)',n:'чужое'},{u:'https://example.com/d',n:'Диск'}]);1`); main.webContents.reload(); await wait(600); await until(() => ui("!!document.querySelector('.navitem')").catch(() => false), 12000); await nav(); await open();
  ok(await n() === 2, 'испорченная запись в памяти — не кнопка', await T('.velks .velk'));
  for (const [a, b] of [[1500, 900], [1040, 720], [720, 560]]) { main.setSize(a, b); await wait(350); const f = await fits(); if (a === 720) { ok(!(await ui("!!document.querySelector('.velks')")), '720: спрятаны за одной кнопкой'); await press('.vectl button', 'Куда выложить'); await wait(120); ok(/YouTube \| Жалобы \| Диск/.test(await T('.velks .velk')) && await fits() === '', 'в окошке — все кнопки', [await T('.velks .velk'), await fits()]); await snap('4-720-list'); await press('.velk.add', ''); await wait(120); await type(url, 'ой'); await key('Enter'); ok(/Не похоже/.test(await T('.velkf em')) && await fits() === '', 'и ошибка помещается', await fits()); } else await plus(); ok(f === '' && await ui("!!document.querySelector('.velkf input')") && await fits() === '', a + '×' + b + ': помещается', [f, await fits()]); await snap('4-' + a); if (a > 720) await key('Escape'); else { await type(url, 'https://example.com/new'); await type(nm, 'Новая'); await key('Enter'); } }
  await press('.velks button', 'Диск'); await wait(80); ok(opened[opened.length - 1] === 'https://example.com/d', 'добавили — список снова виден, и отсюда открывается', opened.length); await key('Escape');
  main.setSize(1040, 720); await wait(300); await ui("document.documentElement.setAttribute('data-theme','light');1"); await plus(); await snap('5-light'); await key('Escape');
  ok(!errs.length, 'ошибок в окне нет', errs);
} catch (e) { bad++; console.log('  ПРОВАЛ  ' + (e && e.stack || e)); }
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0);
});

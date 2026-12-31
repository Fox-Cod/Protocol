/**
 * Верх боковой панели (28.12.2026): «Спросить ИИ» — новый чат, рядом — заметка; порядок пунктов.
 *   npm run test:sidebar   (SHOT=<папка> — снимки)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
// окна соседних проверок закрывают это: перекрытая страница «скрыта» и о смене ширины узнаёт только при показе
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const ROOT = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_sidebar_' + process.pid);
fs.mkdirSync(path.join(UD, 'local'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(ROOT); app.setAppPath(ROOT);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 60000);

require('../main.js');
app.whenReady().then(async () => { try {
  const win = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => win() && win().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = win(), ui = (c) => main.webContents.executeJavaScript(c), errs = [], SHOT = process.env.SHOT;
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  const open = async (o) => {
    await ui(`localStorage.setItem('lumenUI',${JSON.stringify(JSON.stringify({ server: 'orlando', navOpen: true, clp: {}, special: null, activeLaw: null, activeSrc: 'server' }))});localStorage.setItem('lumenVoiceExp','1');${Object.keys(o).map((k) => `localStorage.setItem(${JSON.stringify(k)},${JSON.stringify(o[k])});`).join('')}1`);
    await main.loadFile(path.join(ROOT, 'lumen.html')); await until(() => ui("!!document.querySelector('.navitem')").catch(() => false)); await wait(500);
  };
  const shot = async (n) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await wait(400); fs.writeFileSync(path.join(SHOT, n + '.png'), (await main.webContents.capturePage()).toPNG()); };
  const names = () => ui("[].map.call(document.querySelectorAll('.nav > .navitem .navttl'),function(x){return x.textContent.trim()}).join('|')");
  const chats = () => ui("JSON.stringify((JSON.parse(localStorage.getItem('lumenChats'))||[]).map(function(c){return c.id+':'+c.msgs.length}))"), cur = () => ui("(document.querySelector('.nm')||{textContent:''}).textContent.trim()");
  const ask = async () => { await ui("document.querySelector('.navtop .makenote').click();1"); await wait(350); };
  const go = (n) => ui(`[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('${n}')===0})[0].click();1`);
  const type = (t) => ui(`(function(){var e=document.querySelector('.main textarea.chatin');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'${t}');e.dispatchEvent(new Event('input',{bubbles:true}))})();1`);
  const OLD = JSON.stringify([{ id: 'c1', title: 'Прежний вопрос', ts: 1, srv: 'orlando', msgs: [{ role: 'user', text: 'Прежний вопрос' }, { role: 'ai', text: 'ГЛАВНОЕ: ответ' }] }]);

  main.setSize(1040, 720); await open({ lumenChats: OLD, lumenChatId: 'c1' });
  const n = await names(); ok(/^(Bodycam BETA\|)?Избранное\|Рапорт\|Видео\|(Voice[^|]*\|)?Аудит законов$/.test(n), 'порядок пунктов: ' + n);
  ok(await ui("document.querySelector('.navtop .makenote').textContent.trim()") === 'Спросить ИИ' && !/ИИ-ассистент|Создать заметку/.test(await ui("document.querySelector('.nav').textContent")), 'сверху «Спросить ИИ», отдельного пункта ИИ больше нет'); await shot('side-dark');

  await ask(); ok(/^Новый чат/.test(await cur()) && await ui("document.activeElement===document.querySelector('.main textarea.chatin')") && await ui("document.querySelector('.navtop .makenote').classList.contains('on')"), 'открылся новый чат, курсор в поле, кнопка отмечена'); await shot('side-ai');
  await until(async () => /c1:2/.test(await chats())); ok(/c1:2/.test(await chats()) && JSON.parse(await chats()).length === 2, 'прежний чат цел: ' + await chats());
  await type('недописанное'); await go('Рапорт'); await wait(150); await ask(); ok(await ui("document.querySelector('.main textarea.chatin').value") === 'недописанное', 'набранное не пропало');
  for (let i = 0; i < 4; i++) await ask(); await wait(300); ok(JSON.parse(await chats()).length === 2, 'пустые чаты не копятся');

  await open({ lumenChats: OLD, lumenChatId: 'c1', lumenNoChats: '1' }); await ask(); await type('черновик'); await go('Рапорт'); await wait(150); await ask();
  ok(await ui("document.querySelector('.main textarea.chatin').value") === 'черновик', '«Не вести чаты» — к текущему разговору');

  const before = BrowserWindow.getAllWindows().length; await ui("document.querySelector('.mknote2').click();1");
  ok(await until(() => BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && /sticker\.html/.test(w.webContents.getURL()))), 'вторая кнопка — заметка поверх игры: ' + (BrowserWindow.getAllWindows().length - before));
  for (const w of BrowserWindow.getAllWindows()) if (/sticker\.html/.test(w.webContents.getURL())) w.destroy();

  await open({ lumenNoChats: '0' }); await ui("document.querySelector('[title=\"Светлая тема\"]').click();1"); await shot('side-light');
  ok(await ui("(function(){var n=document.querySelector('.nav').getBoundingClientRect(),a=document.querySelector('.navtop .makenote'),b=document.querySelector('.mknote2').getBoundingClientRect();return b.right<=n.right&&a.scrollWidth<=a.clientWidth+1&&Math.abs(a.getBoundingClientRect().height-b.height)<1})()"), 'кнопки одной высоты, ничего не вылезло');
  ok(!errs.length, 'без ошибок в окне' + (errs.length ? ': ' + errs.slice(0, 2).join(' | ') : ''));
} catch (e) { bad++; console.log('  ПРОВАЛ  сбой проверки: ' + (e && e.stack)); }
try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0); });

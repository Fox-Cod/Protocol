/** Bodycam без окна на настоящем main.js: подсказка, точка записи, середина Селектора, переключение вида.
 *  npm run test:cue   (SHOT=<папка> — снимки) Сцена подставлена сообщением scene-push, микрофон не открывается. */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, globalShortcut, ipcMain, screen } = require('electron');
require('electron').desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true;
process.env.PROTOCOL_MOUSE_DRY = '1';
const APP = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_cue_userdata');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
app.setPath('userData', UD); process.chdir(APP); app.setAppPath(APP);
const M = require(path.join(APP, 'main.js'));
const SHOT = process.env.SHOT || '';
let fails = 0;
const ok = (c, w) => { if (!c) fails++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + w); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const end = Date.now() + (ms || 5000); for (;;) { let v = false; try { v = await f(); } catch (e) {} if (v || Date.now() > end) return v; await wait(80); } };
const chk = async (f, w, ms) => ok(await until(f, ms), w);
const end = () => { console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'Bodycam без окна: всё в порядке'); app.exit(fails ? 1 : 0); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 100000);

app.whenReady().then(async () => {
  try {
    await wait(1500);
    const main = BrowserWindow.getAllWindows().find((w) => /lumen\.html/.test(w.webContents.getURL())), fake = { sender: main.webContents };
    await main.loadFile(path.join(APP, 'lumen.html')); await wait(1800);
    const cfg = (o) => { ipcMain.emit('set-selector-cfg', fake, o); };
    const errs = [];
    app.on('browser-window-created', (e, w) => w.webContents.on('console-message', (ev, lv, msg) => { if (lv >= 3) errs.push(msg); }));
    let D = null;
    const push = (o) => { D = Object.assign({ wall: Date.now(), running: true, starting: false, server: 'Orlando', mode: {},
      next: { id: 'cuff', title: 'Представьтесь и покажите удостоверение', stage: 2, stages: 9, ref: 'ПК ст.22', lines: [] },
      stages: ['done', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending'].map((s, i) => ({ id: i === 1 ? 'cuff' : 's' + i, status: s })),
      timers: [], missed: [], questions: [], warns: [], feed: [], detainedAt: '21:30:10' }, o); ipcMain.emit('scene-push', fake, D); };
    const cue = () => M._sceneWin();
    const seen = () => !!(cue() && cue()._cue && cue().isVisible());
    const text = () => cue().webContents.executeJavaScript("document.getElementById('box').innerText");
    const snap = async (w, name, bg) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await w.webContents.executeJavaScript(`document.documentElement.style.background=${JSON.stringify(bg || '#5d6b58')};1`); await wait(250); fs.writeFileSync(path.join(SHOT, name + '.png'), (await w.webContents.capturePage()).toPNG()); await w.webContents.executeJavaScript("document.documentElement.style.background='';1"); };

    ipcMain.emit('scene-open', fake); push({ running: false, starting: true });
    ok(!!cue()._cue, 'по умолчанию — без окна Bodycam');
    await chk(async () => seen() && /запускается/.test(await text()), 'запуск — строка внизу экрана');
    ok(M._recDot() === 'boot', 'точка — жёлтая, пока запускается');
    push(); await chk(() => !seen(), 'запись пошла, сказать нечего — на экране пусто');
    ok(M._recDot() === 'rec', 'точка — красная');
    const rights = 'Вы имеете право хранить молчание. Всё, что вы скажете, может и будет использовано против вас в суде. Вы имеете право на адвоката. Если вы не можете оплатить услуги адвоката, он будет предоставлен вам государством. Вы имеете право на один телефонный звонок. Вы понимаете свои права?';
    push({ next: { id: 'mir', title: 'Зачитайте права', stage: 3, stages: 9, ref: 'ПК ст.17', lines: rights.split('. ') } });
    await chk(async () => seen() && /право на адвоката/.test(await text()), 'права — текстом на экране');
    const scr = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds;
    await chk(async () => { const h = await cue().webContents.executeJavaScript("Math.ceil(document.getElementById('box').getBoundingClientRect().height)"); return Math.abs(cue().getBounds().height - h) <= 1; }, 'окно подсказки — ровно по тексту');
    { const b = cue().getBounds(); ok(Math.abs(b.x + b.width / 2 - scr.x - scr.width / 2) <= 1 && b.y > scr.y + scr.height / 2 && b.y + b.height <= scr.y + scr.height * 0.85, 'внизу по центру: ' + JSON.stringify(b)); }
    ok(!cue().isFocusable() && cue().isAlwaysOnTop(), 'фокус у игры не берёт, поверх всех');
    await snap(cue(), 'read');
    push({ questions: [{ id: 'q1', who: 'Адвокат', text: 'Когда моему клиенту зачитали права?', answer: 'Права зачитаны в 21:34, задержанный подтвердил, что понял их.', aiState: '', tip: 'дальше — беседа с адвокатом' }],
      timers: [{ id: 'detention', title: 'Срок задержания', minutes: 60, left: 42, ref: 'ПК ст.20' }] });
    await chk(async () => /21:34/.test(await text()) && /Задержание — осталось/.test(await text()), 'вопрос адвоката с ответом и конец срока');
    await snap(cue(), 'ask');
    await snap(cue(), 'ask_light', '#e9e6df');

    M.hideAllToggle(); await wait(150);
    ok(!seen() && M._recDot() === '', 'Alt+H — подсказки и точки нет');
    push(D); await wait(700);
    ok(!seen(), 'и новая сводка их не возвращает');
    M.hideAllToggle(); await chk(() => seen() && M._recDot() === 'rec', 'ещё раз Alt+H — вернулись');
    cfg({ cue: 'top', cueSize: 'l' }); await chk(() => cue().getBounds().y < scr.y + scr.height * 0.2, 'настройка «Вверху» — переехала');
    cfg({});

    // середина Селектора
    push({ missed: [{ title: 'Основание задержания', key: 'x', ref: 'ПК ст.22' }], next: { id: 'mir', title: 'Зачитайте права', stage: 3, stages: 9, ref: 'ПК ст.17', lines: [] },
      timers: [{ id: 'detention', title: 'Срок задержания', minutes: 60, left: 1860, ref: 'ПК ст.20' }, { id: 'lawyerAnswer', title: 'Ответ', minutes: 3, left: 25, ref: 'ПК ст.18' }, { id: 'call', title: 'Звонок', minutes: 5, left: 200, paused: true, ref: 'ПК' }] });
    M._selector.press(); await until(() => M._selector.win() && M._selector.win().isVisible()); await wait(700);
    const sel = M._selector.win(), page = (js) => sel.webContents.executeJavaScript(js);
    await chk(() => page("document.body.classList.contains('cam') && /Этап 3 из 9/.test(document.getElementById('cs').textContent) && document.getElementById('ct').textContent==='Зачитайте права'"), 'в середине — этап');
    await chk(() => page("/3[01]:\\d\\dзадержание/.test(document.getElementById('cm').textContent) && document.querySelectorAll('#cm b').length===3 && /Не прозвучало: Основание/.test(document.getElementById('ms').textContent)"), 'в середине — и сроки, под кругом — что не прозвучало');
    const fits = () => page("(function(){var c=document.getElementById('cam'),b=c.getBoundingClientRect(),r=b.width/2;return [].every.call(c.children,function(e){var q=e.getBoundingClientRect();return !q.width||[[q.left,q.top],[q.right,q.top],[q.left,q.bottom],[q.right,q.bottom]].every(function(p){return Math.hypot(p[0]-b.left-r,p[1]-b.top-r)<=r+2})})})()");
    ok(await fits(), 'всё — внутри круга');
    ok(await page("document.querySelectorAll('.seg').length") === 3, 'в круге — те же три действия, ничего не добавлено');
    await snap(sel, 'selector'); await snap(sel, 'selector_light', '#e9e6df');
    push({ next: { id: 's4', title: 'Доставьте в участок', stage: 4, stages: 9, ref: 'ПК ст.22', lines: [] }, timers: [{ id: 'detention', title: 'Срок задержания', minutes: 60, left: 1860, ref: 'ПК ст.20' }] });
    await chk(() => page("document.getElementById('ct').textContent==='Доставьте в участок'"), 'этап сменился, пока Селектор открыт, — видно сразу');
    { const b = sel.getBounds(); sel.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(b.width / 2), y: Math.round(b.height / 2) }); await wait(60); sel.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(b.width / 2), y: Math.round(b.height / 2) - 170 }); }
    await chk(() => page("document.getElementById('mt').textContent==='Protocol' && /3[01]:\\d\\dзадержание/.test(document.getElementById('cm').textContent) && document.getElementById('cm').offsetHeight>0"), 'навели на действие — под кругом его название, сроки на месте');
    { const a = await page("document.getElementById('cm').textContent"); await wait(1600); ok(a !== await page("document.getElementById('cm').textContent"), 'и сроки идут'); }
    await snap(sel, 'selector_item');
    push({ next: { id: 's5', title: 'Предъявите обвинение и назовите статьи, по которым задержан гражданин', stage: 5, stages: 9, ref: 'ПК ст.22 ч.4', lines: [] }, timers: ['detention', 'lawyerAnswer', 'lawyerWait', 'call'].map((id, i) => ({ id, title: 'Срок', minutes: 60, left: i ? 100 * i : -5, ref: 'ПК' })) });
    await chk(async () => await page("document.querySelectorAll('#cm b').length===4 && /истёк/.test(document.getElementById('cm').textContent)") && await fits(), 'четыре срока и длинный этап — помещаются');
    await snap(sel, 'selector_full');
    // маленький круг (XS, S): этап и сроки — карточкой над ним, крупно и на экране
    const reopen = async (c) => { M._selector.win().webContents.send('selector-key', { type: 'down', key: 'Escape', code: 'Escape' }); await until(() => !M._selector.win().isVisible()); cfg(c); M._selector.press(); await until(() => M._selector.win().isVisible()); await wait(700); };
    for (const size of ['xs', 's']) {
      await reopen({ size });
      const v = await M._selector.win().webContents.executeJavaScript("(function(){var R=function(s){return document.querySelector(s).getBoundingClientRect()},c=R('#cam'),b=R('#cm b');return {over:c.bottom<=Math.min.apply(null,[].map.call(document.querySelectorAll('.seg span'),function(e){return e.getBoundingClientRect().top}))+1,top:c.top>=0,h:b.height,n:document.querySelectorAll('#cm b').length,hid:[].some.call(document.getElementById('cam').children,function(e){return e.scrollWidth>e.offsetWidth+1})}})()");
      ok(v.over && v.top && v.n === 4 && v.h >= 13 && !v.hid, size.toUpperCase() + ': четыре срока — карточкой над кругом, читаются: ' + JSON.stringify(v));
      await snap(M._selector.win(), 'selector_' + size);
    }
    // виды: этап и сроки есть в каждом, действий столько же; строка подсказки на это время уходит и возвращается
    const S5 = Object.assign({}, D);
    for (const [view] of require('../ui/selector_look.js').VIEWS) {
      await reopen({ view });
      const v = await M._selector.win().webContents.executeJavaScript("(function(){var c=document.getElementById('cam'),r=c.getBoundingClientRect();return {view:document.body.classList.contains('v-" + view + "'),seg:document.querySelectorAll('.seg').length,n:[].filter.call(document.querySelectorAll('#cm b'),function(e){return e.getBoundingClientRect().height>=11}).length,stage:/Этап 5 из 9/.test(c.innerText),in:r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1}})()");
      ok(v.view && v.seg === 3 && v.n === 4 && v.stage && v.in, 'вид «' + view + '»: этап и сроки на месте ' + JSON.stringify(v));
      await snap(M._selector.win(), 'view_' + view);
    }
    push(Object.assign({}, S5, { questions: [{ id: 'q9', who: 'Адвокат', text: 'Где мой клиент?', answer: 'В участке.', aiState: '', tip: '' }] })); await wait(500);
    ok(cue() && !seen(), 'Селектор на экране — строки подсказки под ним нет');
    M._selector.win().webContents.send('selector-key', { type: 'down', key: 'Escape', code: 'Escape' });
    await chk(async () => seen() && /Где мой клиент/.test(await text()), 'закрыли — подсказка вернулась');
    M._selector.press(); await until(() => M._selector.win().isVisible()); await wait(300);
    await reopen({});
    push({ next: { id: 's1', title: 'Наденьте наручники', stage: 1, stages: 9, ref: 'ПК ст.22', lines: [] }, timers: [] });
    await chk(() => page("document.getElementById('cm').textContent==='сроков пока нет' && document.getElementById('cm').offsetHeight>0"), 'срок ещё не пошёл — так и сказано');
    await snap(sel, 'selector_none');
    sel.webContents.send('selector-key', { type: 'down', key: 'Escape', code: 'Escape' }); await until(() => !sel.isVisible());

    // вид — окном и обратно посреди записи
    cfg({ cam: 'win' }); await chk(() => cue() && !cue()._cue && cue().isVisible(), 'выбрали «Окном» посреди записи — прежнее окно');
    ok(M._recDot() === '', 'точки нет — запись видно в окне');
    M._selector.press(); await until(() => sel.isDestroyed() || sel.isVisible()); await wait(400);
    ok(!(await M._selector.win().webContents.executeJavaScript("document.body.classList.contains('cam')")), 'и середина Селектора пустая');
    M._selector.win().webContents.send('selector-key', { type: 'down', key: 'Escape', code: 'Escape' }); await wait(300);
    cfg({}); await chk(() => cue() && cue()._cue && M._recDot() === 'rec', 'обратно — без окна, точка на месте'); await wait(600);
    ok(cue() && cue()._cue, 'закрывшееся прежнее окно не забрало с собой новое');

    push({ running: false }); await chk(async () => seen() && /Запись остановлена/.test(await text()), 'остановили — короткий итог');
    ok(M._recDot() === '', 'точка погасла');
    await chk(() => !cue(), 'и окна подсказки больше нет', 12000);
    ok(!errs.length, 'ошибок в окнах нет' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
    ipcMain.emit('scene-open', fake); push(); await wait(500);
    ok(M._recDot() === 'rec', 'новая запись — точка снова');
    app.once('will-quit', () => { ok(!M._recDot() && !cue(), 'Protocol закрыли — ни подсказки, ни точки, приложение выходит'); end(); });
    main.close(); await wait(4000);
    ok(false, 'Protocol закрыли, а приложение не вышло');
  } catch (e) { fails++; console.log('  ОШИБКА ' + (e && e.stack || e)); }
  end();
});

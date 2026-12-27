/** Окно «Статья с экрана» (windows/screen-pick.html): выделение, щелчок без выделения, «Выделить снова».  npm run test:pick */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow } = require('electron');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'protocol_pick_'));
app.setPath('userData', T);
fs.writeFileSync(path.join(T, 'pre.js'), `window.asked = []; window.shutN = 0; window.opened = [];
window.pickAPI = { onImage: function () {}, close: function () { window.shutN++; }, open: function (r) { window.opened.push(r); },
  ocr: function (r) { window.asked.push(r); return Promise.resolve({ lines: ['ст. 12.8 УК'], found: [{ ref: 'УК ст.12.8', short: 'УК', num: '12.8', title: 'Проба', how: 'ref' }] }); } };`);
let fails = 0;
const ok = (c, w) => { if (!c) fails++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + w); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    const w = new BrowserWindow({ width: 900, height: 600, show: false, webPreferences: { preload: path.join(T, 'pre.js'), contextIsolation: false, sandbox: false } }), wc = w.webContents, errs = [];
    wc.on('console-message', (e, lv, m) => { if (lv >= 3) errs.push(m); });
    await w.loadFile(path.join(__dirname, '..', 'windows', 'screen-pick.html'));
    const ui = (js) => wc.executeJavaScript(js);
    const m = (t, x, y) => ui(`document.elementFromPoint(${x},${y}).dispatchEvent(new MouseEvent('${t}',{bubbles:true,button:0,clientX:${x},clientY:${y}}));1`);
    const drag = async (a, b, c, d) => { await m('mousedown', a, b); await m('mousemove', c, d); await m('mouseup', c, d); await wait(80); };
    const asked = () => ui('window.asked');
    await m('mousedown', 50, 50); await m('mouseup', 50, 50); await wait(50);
    ok(!(await asked()).length, 'щелчок без выделения — ничего не распознаётся');
    await drag(100, 100, 300, 180);
    let a = await asked();
    ok(a.length === 1 && a[0].x === 100 && a[0].w === 200 && a[0].h === 80, 'выделили — распознаётся выделенное');
    ok(await ui("!!document.querySelector('.card[data-ref=\"УК ст.12.8\"]')"), 'статья показана карточкой');
    await m('mousedown', 60, 500); await m('mouseup', 60, 500); await wait(80);
    ok((await asked()).length === 1 && await ui("document.getElementById('sel').style.display==='none'&&document.getElementById('hint').style.display===''"), 'щелчок мимо после выделения — сброс, прежнее заново не распознаётся');
    await drag(700, 400, 600, 300); a = await asked();
    ok(a.length === 2 && a[1].x === 600 && a[1].y === 300 && a[1].w === 100, 'новое выделение — справа налево тоже');
    await ui("document.querySelector('[data-act=again]').click()"); await m('mousedown', 60, 500); await m('mouseup', 60, 500); await wait(50);
    ok((await asked()).length === 2, '«Выделить снова» и щелчок — ничего лишнего');
    await ui("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));1"); await wait(80); a = await asked();
    ok(a.length === 3 && a[2] === null, 'Enter — весь экран');
    await ui("document.querySelector('.card').click();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));1");
    ok(await ui("window.opened[0]==='УК ст.12.8'&&window.shutN===1"), 'карточка открывает статью, Esc закрывает');
    ok(!errs.length, 'ошибок в окне нет' + (errs.length ? ': ' + errs[0] : ''));
  } catch (e) { ok(false, 'ERR ' + (e.stack || e)); }
  console.log(fails ? '\nПРОВАЛОВ: ' + fails : '\nстатья с экрана: всё в порядке');
  app.exit(fails ? 1 : 0);
});

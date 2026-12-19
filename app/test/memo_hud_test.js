// Памятка «На весь экран» (16.12.2026, без кнопки «Закрепить»): текст выделяется и копируется, щелчок по
// карточке не уходит в игру, пустое место — игре; двигают за заголовок. «Фокус игры» отдаёт игре всё и прячет пульт. Окно настоящее (memo.html + preload), за экраном; мышь — событиями отладчика.
// Запуск: npx electron test/memo_hud_test.js
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), zlib = require('zlib');
const { app, BrowserWindow, ipcMain } = require('electron');
const APP = path.join(__dirname, '..');
app.setPath('userData', path.join(os.tmpdir(), 'protocol_memohud_' + Date.now()));
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg, extra) => { console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + msg + (c || extra === undefined ? '' : '\n          ' + extra)); if (!c) fails++; };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 60000);

global.window = {};
['ai_engine.js', 'bodycam/voice_procedure.js', 'bodycam/voice_brain.js', 'laws/memo_data.js'].forEach((f) => require(path.join(APP, f)));
const doc = JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(APP, 'data', 'orlando.json.br'))).toString('utf8'));
const laws = Object.keys(doc).map((k) => Object.assign({ id: k }, doc[k])).filter((l) => l && l.parts);
const memo = require('../laws/memo_data.js').build({ server: 'orlando', serverName: 'Orlando', laws, pins: [], VP: window.VoiceProcedure, VB: window.VoiceBrain, engine: window.ProtocolAI });

app.whenReady().then(async () => {
  let through = null, copied = '', ref = '';
  ipcMain.on('memo-through', (e, v) => { through = v; });
  ipcMain.on('memo-copy', (e, t) => { copied = t; });
  ipcMain.on('memo-ref', (e, r) => { ref = r; });
  const w = new BrowserWindow({ x: -4000, y: 50, width: 1400, height: 900, show: false, frame: false,
    webPreferences: { contextIsolation: true, preload: path.join(APP, 'preload.js'), backgroundThrottling: false } });
  const ev = (js) => w.webContents.executeJavaScript(js, true);
  const open = async () => {
    await w.loadURL('about:blank');            // тот же адрес с хешем страницу не перечитывает
    await w.loadFile(path.join(APP, 'windows', 'memo.html'), { hash: 'hud' });
    w.webContents.send('memo-data', memo); w.webContents.send('memo-nofocus', false);
    await wait(500);
  };
  await open(); w.showInactive();
  await ev(`localStorage.setItem('lumenMemoNotes', JSON.stringify([{ id: 'a1', title: 'Своя', text: 'Позывной Сокол и канал связи', color: '#f472b6' }])); localStorage.setItem('lumenMemoHud', JSON.stringify({ fixed: 1, seen: 1 })); 1`);
  await open();
  w.webContents.debugger.attach('1.3');
  const mouse = (type, x, y, o) => w.webContents.debugger.sendCommand('Input.dispatchMouseEvent', Object.assign({ type, x, y, button: 'none' }, o));
  const down = (x, y, n) => mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: n || 1 });
  const up = (x, y, n) => mouse('mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: n || 1 });
  const drag = async (a, b) => { await mouse('mouseMoved', a.x, a.y); await down(a.x, a.y); for (let i = 1; i <= 6; i++) await mouse('mouseMoved', a.x + (b.x - a.x) * i / 6, a.y + (b.y - a.y) * i / 6, { button: 'left', buttons: 1 }); await up(b.x, b.y); await wait(120); };
  const at = (sel) => ev(`(() => { var r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const NOTE = '.card.own .ntx .x, .card.own .ntx';
  const places = () => ev(`JSON.stringify([].map.call(document.querySelectorAll('#cols > .card'), function (c) { var r = c.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; }))`);

  await wait(1000);
  ok(/Закрепить/.test(await ev(`document.getElementById('tip').textContent`)) && await ev(`!('fixed' in JSON.parse(localStorage.getItem('lumenMemoHud'))) && !document.getElementById('hudFix')`), 'было закреплено раньше — подсказка один раз, кнопки нет');
  const p0 = await places();
  const t = await at(NOTE);
  await ev(`getSelection().removeAllRanges(); 1`);
  await drag({ x: t.x + 2, y: t.y + 8 }, { x: t.x + 90, y: t.y + 8 });
  const sel = await ev(`String(getSelection())`);
  ok(sel.length > 3 && await places() === p0 && await ev(`document.getElementById('cpyb').classList.contains('show')`), 'текст выделяется, карточка на месте, над ним «Копировать» («' + sel + '»)');
  const b = await at('#cpyb');
  await mouse('mouseMoved', b.x + 10, b.y + 10); await down(b.x + 10, b.y + 10); await up(b.x + 10, b.y + 10); await wait(120);
  ok(copied === sel.trim() && through === false, 'скопировано выделенное', copied);

  // выделение увели за край карточки — посреди жеста мышь игре не отдаётся
  const c = await at('.card.own');
  await mouse('mouseMoved', t.x + 2, t.y + 8); await down(t.x + 2, t.y + 8);
  await mouse('mouseMoved', c.x - 60, c.y + c.h + 40, { button: 'left', buttons: 1 }); await wait(60);
  ok(through === false, 'выделяют и вышли за карточку — щелчок всё ещё наш');
  await up(c.x - 60, c.y + c.h + 40);
  const e0 = await ev(`(() => { for (var y = 880; y > 100; y -= 20) for (var x = 20; x < 1380; x += 20) { var t = document.elementFromPoint(x, y); if (!t || !t.closest('.card,#bar,#cpyb')) return { x: x, y: y }; } })()`);
  await mouse('mouseMoved', e0.x, e0.y); await wait(80);
  ok(through === true, 'пустое место — игре');

  await mouse('mouseMoved', t.x + 10, t.y + 8); await wait(250);
  const cb = await at('.card.own .cact .cpy');
  await mouse('mouseMoved', cb.x + 8, cb.y + 8); await down(cb.x + 8, cb.y + 8); await up(cb.x + 8, cb.y + 8); await wait(100);
  ok(/Позывной Сокол и канал связи/.test(copied), 'карточка копируется целиком', copied);
  const rf = await ev(`(() => { var a = [].filter.call(document.querySelectorAll('.card .ref'), function (b) { var r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + 4, r.top + 4) === b; }); var r = a[0].getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
  await mouse('mouseMoved', rf.x + 4, rf.y + 4); await down(rf.x + 4, rf.y + 4); await up(rf.x + 4, rf.y + 4); await wait(100);
  ok(!!ref, 'номер статьи открывается (' + ref + ')');

  const strip = () => ev(`(() => { var f = document.querySelector('#focusmark > i'); if (!f) return { show: false }; var c = getComputedStyle(f), r = f.getBoundingClientRect(); return { show: c.display !== 'none' && +c.opacity > .9, w: Math.round(r.width), mid: Math.round(r.left + r.width / 2), y: Math.round(r.top), over: !!document.elementFromPoint(r.left + r.width / 2, r.top + 1).closest('#focusmark'), left: document.querySelectorAll('#focusmark > *').length }; })()`);
  const shot = async (n) => { if (process.env.SHOT) fs.writeFileSync(path.join(process.env.SHOT, n + '.png'), (await w.webContents.capturePage({ x: 600, y: 0, width: 200, height: 60 })).toPNG()); };
  let f = await strip(); await shot('foc_off');
  ok(!f.show && await ev(`document.getElementById('bar').offsetWidth > 0`), 'фокус выключен — виден пульт, язычка нет');
  w.webContents.send('memo-nofocus', true); await wait(1500);
  f = await strip(); await shot('foc_on');
  ok(!f.show, '«Фокус игры» — в самом окне знака нет: полоска у верхнего края экрана общая для всех окон (focus_tab.js, test/focus_test.js)', JSON.stringify(f));
  ok(await ev(`getComputedStyle(document.getElementById('cpyb')).display === 'none' && getComputedStyle(document.getElementById('bar')).display === 'none'`), '«Фокус игры»: служебного не видно');
  w.webContents.send('memo-nofocus', false); await wait(80);
  const h = await at('.card.own .ch');
  await drag({ x: h.x + 20, y: h.y + h.h / 2 }, { x: h.x - 250, y: h.y + 200 }); await wait(300);
  ok(await places() !== p0, 'за заголовок карточка двигается');

  console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'памятка на весь экран: всё в порядке');
  app.exit(fails ? 1 : 0);
}).catch((e) => { console.log('ошибка', e); app.exit(1); });

// Памятка: номера в своём тексте — ссылками, «Частые статьи» УК / АК / ДК — карточками (24.12.2026, просьба пользователя).
// Запуск: node tools/quiet.js test/memo_links_test.js   (снимок окна — SHOT=<папка>)
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), zlib = require('zlib');
const { app, BrowserWindow, ipcMain } = require('electron');
const APP = path.join(__dirname, '..');
app.setPath('userData', path.join(os.tmpdir(), 'protocol_memolinks_' + Date.now()));
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg, extra) => { console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + msg + (c || extra === undefined ? '' : '\n          ' + extra)); if (!c) fails++; };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 40000);
global.window = {};
['ai_engine.js', 'bodycam/voice_procedure.js', 'bodycam/voice_brain.js', 'laws/memo_data.js', 'laws/report_calc.js', 'laws/server_diff.js', 'laws/common_arts.js'].forEach((f) => require(path.join(APP, f)));
window.ReportCalc = require('../laws/report_calc.js');   // в окне он сам ложится в window
const MD = require('../laws/memo_data.js');
const load = (s) => { const d = JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(APP, 'data', s + '.json.br'))).toString('utf8')); return Object.keys(d).map((k) => Object.assign({ id: k }, d[k])).filter((l) => l && l.parts); };
const memo = (s) => { const laws = load(s); return Object.assign(MD.build({ server: s, serverName: s, laws, pins: [], VP: window.VoiceProcedure, VB: window.VoiceBrain, engine: window.ProtocolAI }), { arts: MD.artIndex(laws, load('rules')) }); };

const TEXT = ['Угнал — УК 10.5', 'ук ст.12.8 ч. 3 и ст. 6.2 УК', 'АК 5.1 и 8 ДК', 'смотри УК и ПК', 'УК 99.9, 15 мин, сук 10.5, дк', 'залог 10.5 УК, пункт 3'].join('\n');

app.whenReady().then(async () => {
  const refs = []; let copied = '';
  ipcMain.on('memo-ref', (e, r) => refs.push(r));
  ipcMain.on('memo-copy', (e, t) => { copied = t; });
  const w = new BrowserWindow({ width: 1100, height: 900, show: true, frame: false, backgroundColor: '#14141c', webPreferences: { contextIsolation: true, preload: path.join(APP, 'preload.js'), backgroundThrottling: false } });
  const ev = (js) => w.webContents.executeJavaScript(js, true);
  const errs = []; w.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(e.message); });
  const open = async (s) => { await w.loadFile(path.join(APP, 'windows', 'memo.html')); w.webContents.send('memo-data', memo(s)); await wait(500); };
  await open('orlando');
  await ev(`localStorage.setItem('lumenMemoNotes', JSON.stringify([{ id: 'a1', title: 'Своя', text: ${JSON.stringify(TEXT)}, color: '#f472b6' },
    { id: 'a2', title: 'Цветная', text: 'УК 12.8', html: '<div>бей <span style="color:#f87171">УК 12.8</span> и <b>УК 6.2</b></div>', color: '#4ee0a0' }])); 1`);
  await open('orlando');

  const links = (id) => ev(`[].map.call(document.querySelectorAll('[data-id="n:${id}"] .lnk'), function (a) { return a.textContent + ' → ' + a.title.split(' — ')[0]; }).join(' | ')`);
  const L = await links('a1');
  ok(L === ['УК 10.5 → УК ст.10.5', 'ук ст.12.8 ч. 3 → УК ст.12.8', 'ст. 6.2 УК → УК ст.6.2', 'АК 5.1 → АКШS ст.5.1', '8 ДК → ДК ст.8', 'УК → УК', 'ПК → ПК', '10.5 УК → УК ст.10.5'].join(' | '), 'номера в любом виде — ссылками; чего нет в базе и посторонние числа — нет', L);
  ok(await links('a2') === 'УК 12.8 → УК ст.12.8 | УК 6.2 → УК ст.6.2', 'и в оформленном тексте', await links('a2'));
  await ev(`document.querySelectorAll('[data-id="n:a1"] .lnk')[1].click(); document.querySelectorAll('[data-id="n:a1"] .lnk')[5].click(); 1`); await wait(80);
  ok(refs.join() === 'УК ст.12.8,УК', 'щелчок — открыть статью и кодекс', refs.join());
  await ev(`document.querySelector('[data-id="n:a1"] .cact .cpy').click(); 1`); await wait(80);
  ok(copied === 'Своя\n' + TEXT, 'копируется обычным текстом', copied);
  await ev(`(function(){ var r = document.createRange(); r.selectNodeContents(document.querySelector('[data-id="n:a1"] .ntx')); getSelection().removeAllRanges(); getSelection().addRange(r); document.querySelector('[data-id="n:a1"] .lnk').click(); getSelection().removeAllRanges(); })(); 1`); await wait(60);
  ok(refs.length === 2, 'выделяли текст — статья не открывается');

  const tops = await ev(`['top-uk','top-ak','top-dk'].map(function (id) { var c = document.querySelector('.card.' + id); return c ? c.querySelector('.ch b').textContent + ' ' + c.querySelectorAll('li').length + ' ' + c.querySelectorAll('li .ref').length : id + ' нет'; }).join(' | ')`);
  ok(/^Частые статьи · УК (\d+) \1 \| Частые статьи · АК (\d+) \2 \| Частые статьи · ДК (\d+) \3$/.test(tops), 'три карточки частых статей, у каждой строки — номер: ' + tops);
  ok(/Угон — 3 года/.test(await ev(`document.querySelector('.card.top-uk').innerText`)), 'рядом — наказание этого сервера');
  refs.length = 0; await ev(`document.querySelector('.card.top-dk li .ref').click(); 1`); await wait(60);
  ok(/^ДК ст\.\d/.test(refs[0] || ''), 'номер в карточке открывается (' + refs[0] + ')');
  if (process.env.SHOT) { const { width, height } = w.getBounds(); fs.writeFileSync(path.join(process.env.SHOT, 'memo_links.png'), (await w.webContents.capturePage({ x: 0, y: 0, width, height })).toPNG());
    await ev(`document.querySelector('.card.top-uk').scrollIntoView(); 1`); await wait(200); fs.writeFileSync(path.join(process.env.SHOT, 'memo_top.png'), (await w.webContents.capturePage()).toPNG()); }

  // правка карточки: своя строка с другим номером — тоже ссылка
  await ev(`localStorage.setItem('lumenMemoEdits', JSON.stringify({ orlando: { 'top-uk': { title: '', html: '<ul><li>Угон (УК ст.10.5)</li><li>Моё: УК 6.1 и ДК 9</li></ul>', src: 'x' } } })); 1`);
  await open('orlando');
  ok(await ev(`document.querySelector('.card.top-uk li, .card.top-uk .it') && [].map.call(document.querySelectorAll('.card.top-uk .lnk'), function (a) { return a.textContent; }).join()`) === 'УК 6.1,ДК 9', 'исправленная карточка: свои номера — ссылками, исходные — кнопкой');
  // сокращение со строчными буквами (в базе таких нет, но парсер или своя правка могут дать) — памятка не падает
  await w.webContents.send('memo-data', Object.assign(memo('orlando'), { arts: { 'УК': ['10.5'], 'КоАП': ['3'] } })); await wait(400);
  ok(/УК 10\.5/.test(await links('a1')) && !errs.length, 'сокращение «КоАП» памятку не роняет', errs.join());

  // сервер сменился — ссылки по его базе
  await open('lasvegas');
  ok(/УК 10\.5 → УК ст\.10\.5/.test(await links('a1')) && !/АК 5\.1 →.*undefined/.test(await links('a1')), 'другой сервер — по его базе: ' + await links('a1'));
  w.webContents.send('memo-data', Object.assign(memo('orlando'), { arts: null })); await wait(200);
  ok(await links('a1') === '' && !errs.length, 'списка статей нет — просто текст, без ошибок', errs.join('\n'));
  console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'ссылки памятки: всё в порядке');
  app.exit(fails ? 1 : 0);
}).catch((e) => { console.log('ошибка', e); app.exit(1); });

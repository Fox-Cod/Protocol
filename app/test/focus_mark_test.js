// Знак «Фокус игры» (focus_mark.js) во всех окнах: рамка уходит, линия обходит окно и остаётся чёрточкой внизу.
// Настоящие страницы с preload, за экраном. Запуск: npm run test:focusmark; снимки — SHOT=<папка>.
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain } = require('electron');
const APP = path.join(__dirname, '..');
app.setPath('userData', path.join(os.tmpdir(), 'protocol_focusmark_' + Date.now()));
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg, extra) => { console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + msg + (c || extra === undefined ? '' : '\n          ' + JSON.stringify(extra))); if (!c) fails++; };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 240000);   // с занятым ПК кадры идут реже

const WINS = [
  { n: 'заметка', f: 'windows/sticker.html', ch: 'sticker-nofocus', w: 280, h: 200, box: '#card', line: 26 },
  { n: 'Bodycam', f: 'windows/scene-overlay.html', ch: 'scene-nofocus', w: 360, h: 430, box: '#panel', line: 26 },
  { n: 'субтитры', f: 'windows/subs.html', ch: 'subs-nofocus', w: 760, h: 200, line: 26, subs: true },
  { n: 'памятка', f: 'windows/memo.html', ch: 'memo-nofocus', w: 640, h: 420, box: '#panel', line: 26 },
  { n: 'Protocol', f: 'lumen.html', ch: 'nofocus-restored', w: 1040, h: 720, box: '.app', line: 64, logo: true },
];
const STATE = `(() => { var h = document.getElementById('focusmark'), i = h && h.querySelector(':scope > i'); if (!i) return { on: false }; var c = getComputedStyle(i), r = i.getBoundingClientRect();
  return { on: c.display !== 'none', op: +c.opacity, w: Math.round(r.width), mid: Math.round(r.left + r.width / 2), bot: Math.round(innerHeight - r.bottom), y: Math.round(r.top), see: +getComputedStyle(h).opacity, kids: h.children.length,
    svg: h.querySelectorAll(':scope > svg').length, tab: h.querySelectorAll(':scope > span').length, anim: h.getAnimations({ subtree: true }).length, ghosts: h.querySelectorAll('[data-appear-ghost]').length, mouse: getComputedStyle(h).pointerEvents }; })()`;

app.whenReady().then(async () => {
  // страницы спрашивают главный процесс, которого здесь нет
  ['get-nofocus'].forEach((c) => ipcMain.handle(c, () => false));
  ipcMain.on('net-off', (e) => { e.returnValue = false; }); ipcMain.on('stats-off', (e) => { e.returnValue = false; });   // синхронный вопрос окна: без ответа оно ждало бы вечно
  const only = (process.env.WIN || '').split(',').filter(Boolean);   // WIN=Bodycam,памятка — только эти окна
  for (const W of WINS.filter((x) => !only.length || only.includes(x.n))) {
    const w = new BrowserWindow({ x: -4000, y: 50, width: W.w, height: W.h, show: false, frame: false, transparent: true, hasShadow: false, resizable: true,
      webPreferences: { contextIsolation: true, preload: path.join(APP, 'preload.js'), backgroundThrottling: false } });
    const ev = (js) => w.webContents.executeJavaScript(js, true);
    const send = (v) => w.webContents.send(W.ch, v);
    const border = () => W.box ? ev(`getComputedStyle(document.querySelector('${W.box}')).borderTopColor`) : 'rgba(0, 0, 0, 0)';
    const open = async () => { await w.loadURL('about:blank'); await w.loadFile(path.join(APP, W.f), W.hash ? { hash: W.hash } : {}); };
    const shot = async (n) => { if (process.env.SHOT) fs.writeFileSync(path.join(process.env.SHOT, W.ch + (W.hash || '') + '_' + n + '.png'), (await w.webContents.capturePage()).toPNG()); };
    const edge = (s) => s.bot === 0;
    console.log(W.n);
    await open(); w.showInactive();
    await wait(W.logo ? 1500 : 300);

    // окно открыли, когда «Фокус» уже включён — линия бежит сразу (субтитры без текста — нет)
    if (!W.logo) {
      send(true); await wait(120);
      let s = await ev(STATE);
      ok(s.on && s.svg === (W.subs ? 0 : 1), 'только что открытое окно — ' + (W.subs ? 'текста нет, линии нет' : 'линия бежит'), s);
      await wait(1400);
      await ev('FocusMark.again(); 1'); await wait(100);
      s = await ev(STATE);
      ok(s.svg === (W.subs ? 0 : 1), 'показали снова — ' + (W.subs ? 'тоже' : 'бежит снова'), s);
      send(false); await wait(400);
    }
    await wait(2100);
    if (W.subs) {
      const say = (t) => w.webContents.send('subs-state', t ? { phase: 'error', error: t, src: 'game' } : { phase: 'off', src: 'game' });
      say(''); send(true); await wait(500);
      let s = await ev(STATE);
      ok(s.see === 0 && !s.svg, 'текста нет — чёрточки нет, линия не бежит', s);
      say('что-то на экране'); await wait(500); s = await ev(STATE);
      ok(s.on && s.see === 1 && !s.svg, 'появился текст — появилась и чёрточка', s);
      say(''); await wait(500); s = await ev(STATE);
      ok(s.see === 0, 'текст ушёл — ушла и она', s);
      w.webContents.send('subs-items', [{ kind: 'utt', t: 1, seg: 1, src: 'game', spk: 'S1', text: 'проверка субтитров' }, { kind: 'partend', seg: 1 }]); await wait(900); s = await ev(STATE);
      ok(s.see === 1 && await ev(`document.querySelectorAll('.ln').length === 1`), 'реплика на экране — чёрточка под ней', s);
      for (let i = 0; i < 100 && await ev(`!!document.querySelector('.ln')`); i++) await wait(100);
      s = await ev(STATE);
      ok(s.see === 0 && await ev(`!document.querySelector('.ln')`), 'реплика погасла — чёрточки нет', s);
      send(false); await wait(300); say('текст слева'); await ev(`document.getElementById('al').click(); 1`); send(true); await wait(1500); s = await ev(STATE);
      ok(s.mid === 27, 'текст слева — чёрточка под ним, а не посреди окна', s);
      await ev(`document.getElementById('al').click(); 1`); send(false); await wait(300); send(true); await wait(1500); s = await ev(STATE);
      ok(s.mid === W.w - 27, 'текст справа — справа', s);
      await ev(`document.getElementById('al').click(); 1`);
      send(false); await wait(400); say('строка, чтобы было что читать'); await wait(300);
    }
    await shot('0off');
    const b0 = await border();

    send(true); await wait(250);
    let s = await ev(STATE);
    ok(s.svg === 1 && s.tab === 0 && s.mouse === 'none', 'линия бежит, логотипа нет', s);
    if (W.logo) {
      const d = await ev(`(() => { var l = document.querySelector('.brand .logo').getBoundingClientRect(), p = document.querySelector('#focusmark path').getAttribute('d'); return [l.left + l.width / 2, parseFloat(p.slice(1))]; })()`);
      ok(Math.abs(d[0] - d[1]) < 1, 'начало линии — над логотипом', d);
    }
    await wait(1300);
    s = await ev(STATE);
    ok(s.on && s.op === 1 && s.w === W.line && Math.abs(s.mid - W.w / 2) <= 1 && edge(s) && s.kids === 1 && !s.anim && !s.ghosts, 'осталась чёрточка снизу по центру, анимаций нет', s);
    ok(/, 0\)$/.test(await border()), 'рамки окна нет', await border());

    // быстро туда-обратно — ничего не накапливается, итог верный
    for (let i = 0; i < 7; i++) { send(i % 2 === 1); await wait(60); }
    await wait(1600);
    s = await ev(STATE);
    ok(!s.on && s.kids === 1 && !s.anim, 'семь переключений подряд — выключено, лишнего нет', s);
    ok(await border() === b0, 'рамка вернулась');

    // размер окна сменился — чёрточка по-прежнему снизу по центру
    send(true); await wait(1500);
    w.setSize(W.w + 120, W.h + 60); await wait(300);
    s = await ev(STATE);
    const iw = await ev('innerWidth');
    ok(Math.abs(s.mid - iw / 2) <= 1 && edge(s), 'окно растянули — чёрточка на месте', s);
    w.setSize(W.w, W.h); send(false); await wait(500);

    if (process.env.SHOT) for (const t of [60, 250, 500, 800, 1090]) {
      // замереть на нужном миге: уборку отложить, анимации поставить на время t
      await ev(`window.__st = window.setTimeout; window.setTimeout = function (f, ms) { return ms === FocusMark.MS ? 0 : window.__st(f, ms); }; 1`);
      send(true); await wait(60);
      await ev(`document.getElementById('focusmark').getAnimations({ subtree: true }).forEach(function (a) { a.pause(); a.currentTime = ${t}; }); window.setTimeout = window.__st; 1`);
      await wait(450); await shot('t' + t); send(false); await wait(400);
    }
    send(true); await wait(1500); await shot('9on');
    w.destroy();
  }
  console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'знак «Фокус игры»: всё в порядке');
  app.exit(fails ? 1 : 0);
}).catch((e) => { console.log('ошибка', e); app.exit(1); });
app.on('window-all-closed', () => {});

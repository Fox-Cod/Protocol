/**
 * Знакомые голоса целиком: настоящий main.js и окно, служба — подставной HTTP-сервер (микрофон не открывается).
 *   npm run test:knownpage
 * Отметили голос → «Стоп» → отпечаток в файле → следующая запись его узнаёт. И в «Видео на ПК», своим списком (26.12.2026).
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http');
const { app, BrowserWindow, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
// voice-env есть только у автора: main.js достаточно, что python «лежит рядом», — служба здесь поддельная, его не запустят
const exists = fs.existsSync; fs.existsSync = (p) => /voice-env[\\/]Scripts[\\/]python\.exe$/.test(String(p)) || exists(p);
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const UD = path.join(os.tmpdir(), 'protocol_knownpage_' + process.pid), PORT = 21000 + process.pid % 20000;
fs.mkdirSync(path.join(UD, 'local'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1',
  PROTOCOL_VOICE_ENV: '1', PROTOCOL_VOICE_PORT: String(PORT) });
process.chdir(path.join(__dirname, '..')); app.setAppPath(path.join(__dirname, '..'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 90000);

// ── подставная служба: голоса сцены — готовые отпечатки ──
const vec = (k) => Array.from({ length: 192 }, (x, i) => Math.sin((i + 1) * (k + 1) * 1.7));
const S = { items: [], seq: 0, running: false, starts: [], voices: {}, known: [] };
const add = (it) => { S.seq++; S.items.push(Object.assign({ seq: S.seq }, it)); };
const srv = http.createServer((q, r) => {
  let b = ''; q.on('data', (c) => { b += c; }); q.on('end', async () => {
    const u = new URL(q.url, 'http://x'), send = (o) => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(o)); };
    if (u.pathname === '/health') return send({ ok: true, api: 8, running: S.running });
    if (u.pathname === '/start') {
      const o = JSON.parse(b || '{}'); S.starts.push(o); S.running = true; S.known = o.known || [];
      const map = {}; S.known.forEach((k, i) => { map['S' + (i + 1)] = k.id; });
      return send({ ok: true, device: 'cpu', mode: o.mode, since: S.seq, known: map });
    }
    if (u.pathname === '/stop') { S.running = false; return send({ ok: true }); }
    if (u.pathname === '/voice') { const s = u.searchParams.get('spk'); return send(s ? S.voices[s] || { ok: false } : { ok: true, voices: S.voices }); }
    if (u.pathname === '/events') { const n = Number(u.searchParams.get('since')) || 0; await wait(60); return send({ ok: true, running: S.running, seq: S.seq, items: S.items.filter((x) => x.seq > n) }); }
    send({ ok: true });
  });
});

srv.listen(PORT, '127.0.0.1', () => { require('../main.js'); });
app.whenReady().then(async () => { try {
  const win = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => win() && win().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = win(), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  await ui("localStorage.setItem('lumenBodycamIntro','1');localStorage.setItem('lumenServer','orlando');1");
  main.setSize(1200, 800); await main.loadFile(path.join(__dirname, '..', 'lumen.html'));
  const press = (sel, re) => until(() => ui(`(function(){var b=[].filter.call(document.querySelectorAll('${sel}'),function(b){return ${re}.test(b.textContent)&&!b.disabled})[0];if(b)b.click();return !!b})()`).catch(() => false), 6000);
  const file = path.join(UD, 'bodycam_voices.json'), saved = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).voices; } catch (e) { return []; } };
  await press('.navitem', '/^\\s*Bodycam/');
  ok(await until(() => ui("!!document.querySelector('.cxready')"), 6000), 'вкладка открылась');

  const mark = async (role) => {
    const opened = await until(() => ui("(function(){if(document.querySelector('.bxrole'))return true;var b=[].filter.call(document.querySelectorAll('.bcpage button'),function(b){return /чей это голос|Догадка|голос/i.test(b.title||'')})[0];b&&b.click();return !!document.querySelector('.bxrole')})()"), 4000);
    ok(opened, 'щелчок по подписи — меню голоса'); ok(await press('.bxrole button', '/^' + role + '$/'), 'роль «' + role + '» есть в меню');
  };
  // одна запись: голос spk говорит, ему ставят роль role, потом «Стоп»
  const scene = async (spk, role, src, mid) => {
    S.voices = {}; const n = S.starts.length;
    await press('.cxready button', '/^Начать запись/'); await until(() => S.starts.length > n); await until(() => ui("!!document.querySelector('.cxhead.live')"));
    S.voices[spk] = { ok: true, vec: vec(mid), n: 5 };
    for (let i = 0; i < 3; i++) add({ kind: 'utt', track: src === 'pc' ? 'mix' : 'around', spk, text: 'Машину я поставлю за углом, подожди меня здесь', t0: 1 + i * 3, t1: 3 + i * 3, words: [] });
    if (role) {
      await until(() => ui("!!document.querySelector('.cxhead.live')")); await wait(400);
      await mark(role);
    }
  };
  const stop = async () => { await press('.cxhead button, .bcpage button', '/^\\s*(Стоп|Остановить)/'); await until(() => !S.running); await until(() => ui("!document.querySelector('.cxhead.live')")); await wait(400); };
  const fresh = async () => { if (await ui("!!document.querySelector('.cxready')")) return; await press('.cxmbtn', '/./'); for (let i = 0; i < 2; i++) { await press('[data-m=reset]', '/сбросить/i'); await wait(200); } await until(() => ui("!!document.querySelector('.cxready')"), 3000); };

  console.log('игра:');
  await scene('S1', 'Напарник', 'game', 3); await stop();
  ok(await until(() => saved().length === 1, 3000) && !saved()[0].src, 'отметили «Напарник», «Стоп» — голос запомнен');
  await fresh(); await scene('S1', '', 'game', 3);
  ok(S.starts[S.starts.length - 1].known.length === 1, 'следующая запись — отпечаток отдан службе');
  ok(await until(() => ui("/Напарник/.test(document.querySelector('.bcpage').textContent)"), 4000), 'и голос подписан «Напарник» без щелчков'); await stop();
  ok(await until(() => saved().length === 1 && saved()[0].scenes === 2, 3000), 'узнанный — уточнён, второй записи нет');

  console.log('видео на ПК:');
  await fresh(); await press('.cxlinks button', '/^Настройки/'); ok(await press('.cxsheet .bxopt', '/Видео на ПК/'), 'источник — «Видео на ПК»'); await ui("document.querySelector('.cxshx').click();1"); await until(() => ui("!document.querySelector('.cxsheet')"));
  await scene('S1', 'Офицер', 'pc', 8);
  ok(S.starts[S.starts.length - 1].mode === 'pc' && S.starts[S.starts.length - 1].known.length === 0, 'напарников из игры в видео не ищет'); await stop();
  ok(await until(() => saved().length === 2 && saved().some((x) => x.src === 'pc'), 3000), 'отметили «Офицер» — запомнен отдельно, для видео');
  await fresh(); await scene('S1', '', 'pc', 8);
  ok(S.starts[S.starts.length - 1].known.length === 1, 'следующее видео — узнаётся'); await stop();

  console.log('отметили уже после «Стоп»:');
  await fresh(); await scene('S2', '', 'pc', 15); await wait(400); await stop(); ok(saved().length === 2, 'не отметили — не запомнен'); await mark('Офицер');
  ok(await until(() => saved().length === 3, 3000), 'отметили после остановки — запомнен');
  await fresh(); await press('.cxlinks button', '/^Настройки/'); await press('.bxmore', '/Голоса/'); await wait(300);
  const list = await ui("[].map.call(document.querySelectorAll('.bxknownr b'),function(b){return b.textContent.trim().replace(/ \\d+$/,'')}).sort().join()");
  ok(list === 'Напарник,Офицер из видео,Офицер из видео', 'в настройках видно, кто откуда: ' + list);
  ok(!errs.length, 'ошибок в окне нет' + (errs.length ? ': ' + errs.slice(0, 2).join(' | ') : ''));
} catch (e) { bad++; console.log('  ОШИБКА  ' + (e && e.stack || e)); }
console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'знакомые голоса: всё в порядке'); srv.close(); app.exit(bad ? 1 : 0); });

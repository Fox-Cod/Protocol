/**
 * «Полная приватность»: включена — наружу не уходит ничего, даже в обход кнопок окна; выключена — только то,
 * что перечислено в настройках.  npm run test:privacy  (SHOT=<папка> — снимки)
 * В сеть проверка не выходит: соединения Node перехвачены ниже запрета и только записываются.
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), net = require('net'), http = require('http');
const { app, BrowserWindow, globalShortcut, netLog } = require('electron');
require('electron').desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true;
const T0 = Date.now(), seen = [], held = [];
let hold = false;
const real = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) {
  let o = Array.isArray(a[0]) ? a[0][0] : a[0];
  if (typeof o !== 'object') o = typeof o === 'string' && !/^\d+$/.test(o) ? { path: o } : { port: a[0], host: typeof a[1] === 'string' ? a[1] : '' };
  if ((o.path && !o.port) || /^(|localhost|127\..*|::1)$/.test(o.host || '')) return real.apply(this, a);
  seen.push(o.host);
  if (hold) held.push(this); else process.nextTick(() => this.destroy(Object.assign(new Error('проверка: сети нет'), { code: 'ENOTFOUND' })));
  return this;
};
const APP = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_privacy_userdata');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ offline: true, stats: false }));
app.setPath('userData', UD); process.chdir(APP); app.setAppPath(APP);
const LOG = path.join(UD, 'net.json');
app.whenReady().then(() => netLog.startLogging(LOG, { captureMode: 'default' }));
process.env.PROTOCOL_DUO_URL = 'wss://duo.example';   // комнаты «На двоих»: в открытой версии своего адреса нет, а соединение здесь подставное
const M = require(path.join(APP, 'main.js')); void M;
const NET = require('../system/net_gate.js');
const SHOT = process.env.SHOT || '';
let fails = 0;
const ok = (c, w) => { if (!c) fails++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + w); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const priv = () => JSON.parse(fs.readFileSync(path.join(UD, 'privacy.json'), 'utf8'));
app.whenReady().then(async () => {
  try {
    await wait(1200);
    const main = BrowserWindow.getAllWindows().find((w) => /lumen\.html/.test(w.webContents.getURL())), errs = [];
    main.webContents.on('console-message', (e) => { const lv = e.level, msg = e.message; if (lv === 'error' && !/ERR_BLOCKED_BY_CLIENT/.test(msg)) errs.push(msg); });
    const ui = (js) => main.webContents.executeJavaScript(js);
    const shot = async (n) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await wait(400); for (let i = 0; i < 5; i++) { try { fs.writeFileSync(path.join(SHOT, n + '.png'), (await main.webContents.capturePage()).toPNG()); return; } catch (e) { await wait(500); } } };
    const row = (t) => `[].filter.call(document.querySelectorAll('.setpage .swrow'),function(r){return r.querySelector('b').textContent.indexOf(${JSON.stringify(t)})===0})[0]`;
    const sw = async (t) => { await ui(`${row(t)}.querySelector('.sw').click();1`); await wait(200); };
    const st = (t) => ui(`(function(){var b=${row(t)}.querySelector('.sw');return (b.classList.contains('on')?'вкл':'выкл')+(b.disabled?' заперт':'')})()`);
    const go = async () => { await ui("(function(){if(!document.querySelector('.nav .setback'))document.querySelector('.footbtn[title=\"Настройки\"]').click()})()"); await wait(500); await ui("[].filter.call(document.querySelectorAll('.nav .navitem'),function(e){return /Приватность/.test(e.textContent)})[0].click();1"); await wait(450); };
    const auto = ['ИИ-запросы', 'Автопроверка базы', 'Автопроверка обновлений', 'Анонимный счётчик'], ask = ['«Сцена на двоих»', 'Скачивание Bodycam', 'Отправка автору'];

    console.log('запуск с включённой приватностью (хранилище окна пустое — как после сбоя или сброса):');
    await main.loadFile(path.join(APP, 'lumen.html')); await wait(1500);
    await wait(Math.max(0, 13500 - (Date.now() - T0)));   // счётчик запусков уходит на 12-й секунде
    ok(priv().stats === false, 'счётчик был выключен — сам не включился');
    ok(!seen.length, 'за 13 секунд после запуска — ни одного запроса' + (seen.length ? ': ' + seen.join() : ''));
    // мимо кнопок окна — прямо в главный процесс и из страницы
    const r = await ui(`(async function(){var o={};var t=async function(n,f){try{o[n]=JSON.stringify(await f())}catch(e){o[n]='отказ '+e.message}};
      winAPI.checkUpdate();await t('base',function(){return winAPI.dataCheckUpdate()});await t('load',function(){return winAPI.dataDownload({all:true})});
      await t('duo',function(){return winAPI.duoJoin({code:'ABCDEF',create:true,server:'orlando'})});await t('install',function(){return winAPI.bodycamInstall({model:'gigaam-v3'})});
      await t('voice',function(){return winAPI.personaInstall({engine:'fast'})});await t('upd',function(){return winAPI.updateDownload()});
      await t('ai',function(){return fetch('https://example.com/')});return o})()`);
    await wait(600);
    ok(!seen.length, 'обход кнопок (обновления, база, двоих, модели) — тоже ничего' + (seen.length ? ': ' + seen.join() : ''));
    ok(/отказ/.test(r.ai), 'страница (ИИ) не достучалась: ' + r.ai);
    ok([r.duo, r.install, r.voice].every((x) => /"ok":false/.test(x) && /Полная приватность/.test(x)), 'причина сказана словами');
    const f = await new Promise((res) => fetch('https://example.com/').then(() => res('ушло'), (e) => res(String(e.cause && e.cause.code || e.code || e.message)))); ok(f === 'NET_OFF' && !seen.length, 'fetch главного процесса: ' + f);
    const srv = http.createServer((q, a) => a.end('свой')).listen(0, '127.0.0.1'); await wait(100);
    const loc = await new Promise((res) => http.get({ host: '127.0.0.1', port: srv.address().port }, (a) => { let s = ''; a.on('data', (c) => { s += c; }); a.on('end', () => res(s)); }).on('error', (e) => res(e.message)));
    srv.close(); ok(loc === 'свой', 'своя служба на этом компьютере (Bodycam, Voice) доступна');

    console.log('настройки:');
    require('electron').ipcMain.removeHandler('voice-available'); require('electron').ipcMain.handle('voice-available', async () => ({ ok: true, supported: true })); await main.loadFile(path.join(APP, 'lumen.html')); await wait(1300);
    await go(); const a = []; for (const t of auto.concat(ask)) a.push(await st(t));
    ok(a.every((x) => x === 'выкл заперт') && await st('Полная приватность') === 'вкл', 'все выключатели показывают «выключено»: ' + a.length); await shot('priv-on');
    ok(await ui("/Полная приватность/.test(document.querySelector('.netind').title)"), 'точка внизу окна — «Полная приватность»');
    await ui("[].filter.call(document.querySelectorAll('.vchip'),function(e){return /v\\d/.test(e.textContent)})[0].click();1"); await wait(300);
    ok(await ui("/Включена «Полная приватность»/.test(document.body.textContent)"), 'кнопка «Проверить» — объясняет, почему нет');

    console.log('выключили:');
    hold = false; await sw('Полная приватность'); await wait(700);
    { const b = []; for (const t of auto.concat(ask)) b.push(await st(t)); ok(b.every((x, i) => x === (i === 3 ? 'выкл' : 'вкл')) && priv().offline === false, 'прежний выбор вернулся: ' + b.join()); }
    await wait(4600); await shot('priv-off'); if (SHOT) { await ui("(function(){var r=document.querySelectorAll('.setpage .swrow');r[r.length-1].scrollIntoView({behavior:'instant',block:'end'});return 1})()"); await shot('priv-low'); } seen.length = 0;
    await ui('winAPI.checkUpdate();1'); await wait(400); ok(seen.includes('api.github.com'), 'сеть снова есть: проверка обновлений ушла');
    await sw('Скачивание Bodycam'); await sw('«Сцена на двоих»'); await sw('Отправка автору'); seen.length = 0;
    const d = await ui("Promise.all([winAPI.bodycamInstall({model:'gigaam-v3'}),winAPI.personaInstall({engine:'fast'}),winAPI.duoJoin({code:'ABCDEF',create:true,server:'orlando'})])"); await wait(300);
    ok(!seen.length && d.every((x) => !x.ok && /выключен/.test(x.error)), 'по отдельности тоже: ' + d.map((x) => x.error).join(' · '));
    await main.loadFile(path.join(APP, 'lumen.html')); await wait(1300); await go();
    { const c = []; for (const t of ask) c.push(await st(t)); ok(c.every((x) => x === 'выкл') && await st('ИИ-запросы') === 'вкл', 'после перезапуска помнится'); }
    ok(await ui("(function(){var s=document.querySelector('.setpage').textContent;return !/слушает микрофон/.test(s)})()"), 'заголовков «… слушает микрофон» больше нет');

    console.log('посреди скачивания:');
    for (const t of ask) await sw(t);
    hold = true; held.length = 0; const j = ui("winAPI.duoJoin({code:'ABCDEF',create:true,server:'orlando'})"); await j; await ui('winAPI.checkUpdate();1'); await wait(500);
    const was = held.length; await sw('Полная приватность'); await wait(400);
    ok(was >= 2 && held.every((s) => s.destroyed), 'открытые соединения оборваны сразу: ' + was); hold = false; seen.length = 0; await wait(3500);
    ok(!seen.length, '«Сцена на двоих» не пробует подключиться снова' + (seen.length ? ': ' + seen.join() : ''));
    await netLog.stopLogging(); { const s = fs.readFileSync(LOG, 'utf8'), h = [...new Set((s.match(/"host":"[^"]+"/g) || []).map((x) => x.slice(8, -1)))].filter((x) => !/^(127\.|localhost)/.test(x)); ok(!h.some((x) => !/wpad/.test(x)), 'Chromium сам никуда не ходил' + (h.length ? ' (' + h.join() + ')' : '')); }
    ok(!errs.length, 'ошибок в окне нет' + (errs.length ? ': ' + errs.slice(0, 2).join(' | ').slice(0, 300) : ''));
  } catch (e) { ok(false, 'сбой: ' + (e && e.stack || e)); }
  void NET;
  console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'приватность: всё в порядке'); app.exit(fails ? 1 : 0);
});

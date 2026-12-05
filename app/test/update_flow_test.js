// Скачивание обновления в main.js — настоящим кодом, без GitHub (30.11.2026).
//
//   npx electron test/update_flow_test.js      (npm run test:updateflow)
//
// Локальный HTTPS-сервер с самоподписанным сертификатом (нужен openssl — есть в
// Git for Windows). Проверяется то, что ломалось молча:
//   - обрыв посреди файла: раньше промис не завершался, окно навсегда «загружается»;
//   - два вызова сразу (автозагрузка + кнопка): одна загрузка, а не две в один файл;
//   - папка обновлений не копит старые версии и недокачанные куски;
//   - чужая сумма SHA-256 — файл удаляется.
// Плюс второй экземпляр приложения: выходит сам, первый остаётся.
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const https = require('https');
const { spawnSync, spawn } = require('child_process');
const { app } = require('electron');

const UD = path.join(os.tmpdir(), 'protocol_updflow_' + Date.now());
fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
process.env.PROTOCOL_USER_DATA = UD;
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';   // только этот процесс и свой сервер
const M = require(path.join(__dirname, '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg) => { console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + msg); if (!c) fails++; };
setTimeout(() => { console.log('ПРЕРВАНО по времени'); app.exit(1); }, 90000);

function cert() {
  const d = path.join(UD, 'tls');
  fs.mkdirSync(d, { recursive: true });
  const r = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
    '-keyout', path.join(d, 'k.pem'), '-out', path.join(d, 'c.pem')], { stdio: 'ignore' });
  if (r.status !== 0) return null;
  return { key: fs.readFileSync(path.join(d, 'k.pem')), cert: fs.readFileSync(path.join(d, 'c.pem')) };
}

app.whenReady().then(async () => {
  const tls = cert();
  if (!tls) { console.log('нет openssl — проверка пропущена'); app.exit(0); return; }
  const body = crypto.randomBytes(3 * 1024 * 1024);
  const sha = crypto.createHash('sha256').update(body).digest('hex');
  let hits = 0;
  const srv = https.createServer(tls, (req, res) => {
    hits++;
    if (req.url === '/redir') { res.writeHead(302, { Location: '/ok' }); return res.end(); }
    res.writeHead(200, { 'Content-Length': body.length });
    if (req.url === '/cut') {           // половина файла — и обрыв соединения
      res.write(body.subarray(0, body.length / 2));
      setTimeout(() => req.socket.destroy(), 150);
      return;
    }
    // медленнее, чтобы два одновременных вызова точно пересеклись
    let i = 0; const step = 256 * 1024;
    (function push() { if (i >= body.length) return res.end(); res.write(body.subarray(i, i + step)); i += step; setTimeout(push, 15); })();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'https://127.0.0.1:' + srv.address().port;
  const dir = M._upd.dir();
  const ls = () => fs.readdirSync(dir).sort().join(', ');

  try {
    console.log('обычное скачивание (через перенаправление, как у GitHub):');
    M._upd.setLatest({ version: '99.0.0', asset: base + '/redir', size: body.length, sha256: sha });
    hits = 0;
    const [a, b] = await Promise.all([M._upd.download(), M._upd.download()]);
    ok(a.ok && b.ok && a.path === b.path, 'оба вызова — один и тот же результат: ' + JSON.stringify(a));
    ok(hits === 2, 'файл скачан один раз (перенаправление + сам файл): запросов ' + hits);
    ok(fs.existsSync(a.path) && fs.statSync(a.path).size === body.length, 'файл на месте и целый');
    ok(!fs.existsSync(a.path + '.part'), 'временного «.part» не осталось');
    const c = await M._upd.download();
    ok(c.ok && c.cached, 'уже скачанный целым второй раз не тянется');

    console.log('обрыв посреди файла:');
    M._upd.setLatest({ version: '99.0.1', asset: base + '/cut', size: body.length, sha256: sha });
    const t0 = Date.now();
    const d = await M._upd.download();
    ok(!d.ok, 'ошибка, а не вечное «загружается»: ' + (d.error || '') + ' (' + (Date.now() - t0) + ' мс)');
    ok(Date.now() - t0 < 10000, 'быстро, без ожидания таймаута');
    ok(!fs.existsSync(path.join(dir, 'Protocol-99.0.1.exe')) && !fs.existsSync(path.join(dir, 'Protocol-99.0.1.exe.part')),
      'ни полуфайла, ни «.part»: ' + ls());

    console.log('чужая сумма:');
    M._upd.setLatest({ version: '99.0.2', asset: base + '/ok', size: body.length, sha256: '0'.repeat(64) });
    const e = await M._upd.download();
    ok(!e.ok && /сумма/.test(e.error || ''), 'отказ: ' + e.error);
    ok(!fs.existsSync(path.join(dir, 'Protocol-99.0.2.exe')), 'файл с чужой суммой удалён');

    console.log('папка обновлений не копит старое:');
    const older = path.join(dir, 'Protocol-1.0.0.exe');
    const pend = path.join(dir, 'Protocol-99.0.0.exe');     // скачан выше, новее этой версии
    const part = path.join(dir, 'Protocol-99.5.0.exe.part');
    // 99.0.0 уже убрали скачивания 99.0.1/99.0.2 (качаем новую — прежняя не нужна);
    // кладём заново: проверяется уборка при запуске
    fs.writeFileSync(older, 'x'); fs.writeFileSync(part, 'x'); fs.writeFileSync(pend, body);
    M._upd.cleanup();
    ok(!fs.existsSync(older), 'версия не новее этой — удалена при запуске');
    ok(!fs.existsSync(part), 'недокачанный «.part» — удалён');
    ok(fs.existsSync(pend), 'скачанная новее этой — оставлена до установки');
    M._upd.setLatest({ version: '99.1.0', asset: base + '/ok', size: body.length, sha256: sha });
    const f = await M._upd.download();
    ok(f.ok, 'вышла ещё новее — скачана');
    ok(!fs.existsSync(pend), 'прежняя скачанная (99.0.0) удалена — не лежит рядом 105 МБ: ' + ls());

    console.log('второй экземпляр:');
    const exe = process.execPath;
    const env = Object.assign({}, process.env, { PROTOCOL_USER_DATA: path.join(UD, 'inst') });
    delete env.ELECTRON_RUN_AS_NODE;
    fs.mkdirSync(env.PROTOCOL_USER_DATA, { recursive: true });
    fs.writeFileSync(path.join(env.PROTOCOL_USER_DATA, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
    const appDir = path.join(__dirname, '..');
    const first = spawn(exe, [appDir], { env, stdio: 'ignore' });
    await wait(5000);
    const t1 = Date.now();
    const second = spawnSync(exe, [appDir], { env, stdio: 'ignore', timeout: 20000 });
    ok(second.status === 0 && Date.now() - t1 < 15000, 'второй запуск вышел сам (код ' + second.status + ', ' + (Date.now() - t1) + ' мс)');
    ok(first.exitCode === null, 'первый работает дальше');
    try { first.kill(); } catch (err) {}
  } catch (err) {
    ok(false, 'исключение: ' + (err && err.stack || err));
  }
  srv.close();
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (err) {}
  console.log(fails ? '\nПРОВАЛОВ: ' + fails : '\nвсе проверки пройдены');
  app.exit(fails ? 1 : 0);
});

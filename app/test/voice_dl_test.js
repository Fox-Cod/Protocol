// Закрыли Protocol посреди скачивания модели голоса (24.12.2026): настоящий main.js в отдельной папке, поддельный список
// установки и местный сервер, который отдаёт файл медленно. Ни настоящая среда человека, ни сеть не участвуют.
//   1) закрыли окно посреди файла — Protocol выходит сразу, скачанное лежит, отметка установки цела;
//   2) сняли через «Диспетчер задач» посреди второй попытки — то же;
//   3) открыли снова — докачка с того же места, модель целая;
//   4) установку прервали и передумали — «Убрать скачанное» убирает всё.
// Запуск: npm run test:voicedl
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

if (!process.versions.electron) (async () => {
  const http = require('http'), { spawn } = require('child_process');
  let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'protocol_vdl_'));
  const DATA = crypto.randomBytes(6 * 1048576), TINY = Buffer.from('tiny');
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const hits = [];
  const srv = http.createServer((q, r) => {
    const body = q.url === '/m.pt' ? DATA : TINY, m = /bytes=(\d+)-/.exec(q.headers.range || ''), from = m ? +m[1] : 0;
    if (q.url === '/m.pt') hits.push(from);
    r.writeHead(from ? 206 : 200, { 'Content-Length': body.length - from });
    let i = from; const slow = q.url === '/m.pt' && hits.length < 3;
    const t = setInterval(() => { if (r.destroyed) return clearInterval(t); const c = body.subarray(i, i + (slow ? 32768 : 1048576)); if (!c.length) { clearInterval(t); return r.end(); } r.write(c); i += c.length; }, 20);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const U = 'http://127.0.0.1:' + srv.address().port;
  const f = (name, b) => ({ file: name, url: U + '/' + name, size: b.length, sha256: sha(b) });
  const mani = { version: 3, made: '2026-12-24', python: Object.assign({ version: '3.0.0' }, f('py.zip', TINY)), pip: Object.assign({ name: 'pip', version: '1' }, f('pip.whl', TINY)),
    wheels: { base: [], whisper: [], cuda: [], tts: [] }, speaker: f('spk.onnx', TINY), tts: Object.assign({ license: 'x', speakers: ['aidar'] }, f('m.pt', DATA)),
    models: { 'gigaam-v3': { repo: 'x/y', files: [Object.assign({ path: 'config.json' }, f('c.json', TINY))] } } };
  fs.writeFileSync(path.join(T, 'mani.json'), JSON.stringify(mani));
  const BC = path.join(T, 'Voice'), BI = require('../bodycam/bodycam_install.js');
  fs.mkdirSync(path.dirname(BI.pythonExe(BC)), { recursive: true }); fs.writeFileSync(BI.pythonExe(BC), 'не программа');
  const MARK = path.join(BC, 'installed.json'), PART = BI.ttsFile(BC, mani) + '.part';
  fs.writeFileSync(MARK, JSON.stringify({ version: 3, python: '3.0.0', cuda: false, models: [] }));
  const run = (mode) => new Promise((res) => {
    const out = path.join(T, mode + '.json'); let log = '';
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'tools', 'quiet.js'), __filename], { cwd: path.join(__dirname, '..'), windowsHide: true,
      env: Object.assign({}, process.env, { VDL: mode, VDL_OUT: out, VDL_PART: PART, PROTOCOL_USER_DATA: path.join(T, 'ud'), PROTOCOL_BODYCAM_DIR: BC, PROTOCOL_BODYCAM_MANIFEST: path.join(T, 'mani.json') }) });
    p.stdout.on('data', (c) => { log += c; }); p.stderr.on('data', (c) => { log += c; });
    p.on('exit', (code) => { let r = {}; try { r = JSON.parse(fs.readFileSync(out, 'utf8')); } catch (e) {} res(Object.assign(r, { code, log, ended: Date.now() })); });
  });
  const size = () => { try { return fs.statSync(PART).size; } catch (e) { return 0; } };
  const markOk = () => { try { const m = JSON.parse(fs.readFileSync(MARK, 'utf8')); return m.python === '3.0.0'; } catch (e) { return false; } };
  fs.mkdirSync(path.join(T, 'ud'), { recursive: true }); fs.writeFileSync(path.join(T, 'ud', 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
  try {
    console.log('закрыли окно посреди скачивания:');
    const a = await run('close'), s1 = size();
    ok(a.busy === 'tts' && /уже идёт/.test(a.second || '') && /идёт установка/.test(a.drop || ''), 'пока качается: вторая установка и «Удалить» — отказ словами: ' + a.second + ' · ' + a.drop);
    ok(a.at && a.ended - a.at < 6000, 'Protocol закрылся сразу, скачивание его не держит (' + (a.ended - a.at) + ' мс)');
    ok(s1 > 500000 && s1 < DATA.length && markOk(), 'скачанное лежит (' + Math.round(s1 / 1024) + ' КБ), отметка установки цела');
    console.log('сняли через «Диспетчер задач» посреди докачки:');
    await run('kill'); const s2 = size();
    ok(hits[1] > 0 && hits[1] <= s1, 'продолжил с места обрыва: ' + hits[1] + ' из ' + s1);
    ok(s2 > s1 && markOk(), 'скачано больше прежнего (' + Math.round(s2 / 1024) + ' КБ), отметка цела');
    console.log('открыли снова:');
    const c = await run('finish');
    ok(c.dl > 0 && c.dl <= DATA.length - s2 + 65536, 'карточка просит докачать только остаток: ' + Math.round(c.dl / 1024) + ' КБ');
    ok(c.inst && c.inst.ok && c.ready && hits[2] > 0, 'докачал и готово' + (c.inst && c.inst.error ? ': ' + c.inst.error : ''));
    ok(fs.existsSync(BI.ttsFile(BC, mani)) && sha(fs.readFileSync(BI.ttsFile(BC, mani))) === sha(DATA) && !size(), 'модель собрана из трёх кусков без ошибки');
    console.log('первую установку прервали и передумали:');
    fs.unlinkSync(MARK); fs.writeFileSync(path.join(BC, 'x.part'), Buffer.alloc(1000));
    const d = await run('leftover');
    ok(d.left > DATA.length && d.leftover > DATA.length, 'видно, сколько лежит от прерванной установки');
    ok(d.drop && d.drop.ok && !fs.existsSync(PART) && !fs.existsSync(BI.ttsFile(BC, mani)) && d.after === 0, '«Убрать скачанное» — место свободно' + (d.drop && d.drop.error ? ': ' + d.drop.error : ''));
    if (bad) console.log([a, c, d].map((x) => String(x.log).slice(-600)).join('\n---\n'));
  } finally { srv.close(); srv.closeAllConnections(); try { fs.rmSync(T, { recursive: true, force: true }); } catch (e) {} }
  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nобрывы скачивания: всё прошло');
  process.exit(bad ? 1 : 0);
})();
else {
  const { app, BrowserWindow, globalShortcut, desktopCapturer } = require('electron');
  desktopCapturer.getSources = async () => [];
  globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => true;
  process.env.PROTOCOL_MIC_SINK = 'none'; delete process.env.PROTOCOL_VOICE_ENV;
  require(path.join(__dirname, '..', 'main.js'));
  const MODE = process.env.VDL, R = {}, save = () => fs.writeFileSync(process.env.VDL_OUT, JSON.stringify(R));
  setTimeout(() => app.exit(1), 40000);
  app.whenReady().then(async () => {
    try {
      let w = null; for (let i = 0; i < 80 && !w; i++) { await wait(100); w = BrowserWindow.getAllWindows().find((x) => /lumen\.html/.test(x.webContents.getURL()) || x.webContents.getURL().startsWith('file:')); }
      await w.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(500);
      const api = (c) => w.webContents.executeJavaScript('window.winAPI.' + c);
      if (MODE === 'leftover') {
        R.left = (await api('personaStatus()')).left; R.leftover = (await api('bodycamStatus()')).leftover;
        R.drop = await api("bodycamDrop('leftover')"); R.after = (await api('personaStatus()')).left; save(); return app.exit(0);
      }
      const st = await api('personaStatus()'); R.dl = st.dl;
      if (MODE === 'finish') { R.inst = await api('personaInstall()'); R.ready = (await api('personaStatus()')).ready; save(); return app.exit(0); }
      const from = (() => { try { return fs.statSync(process.env.VDL_PART).size; } catch (e) { return 0; } })();
      api('personaInstall()').catch(() => {});
      for (let i = 0; i < 200; i++) { await wait(50); try { if (fs.statSync(process.env.VDL_PART).size > from + 700000) break; } catch (e) {} }
      if (MODE === 'close') {
        R.busy = (await api('personaStatus()')).busy; R.second = (await api('bodycamInstall({})')).error; R.drop = (await api('personaDrop()')).error;
        R.at = Date.now(); save(); w.close();   // как крестик в окне
      } else process.kill(process.pid, 'SIGKILL');
    } catch (e) { R.err = String(e && e.stack || e); save(); console.log(R.err); app.exit(1); }
  });
}

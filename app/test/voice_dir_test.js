// Папка распознавания и голоса: Bodycam → Voice (22.12.2026). Настоящий main.js, свой %LOCALAPPDATA% во временной
// папке — настоящая папка Bodycam человека не трогается. Запуск: npm run test:voicedir (невидимый рабочий стол).
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { spawn } = require('child_process');
const { app, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
{ const held = new Set();
  globalShortcut.register = (a) => { if (held.has(a)) return false; held.add(a); return true; };
  globalShortcut.unregister = (a) => { held.delete(a); };
  globalShortcut.unregisterAll = () => held.clear();
  globalShortcut.isRegistered = (a) => held.has(a); }
const T = path.join(os.tmpdir(), 'protocol_voicedir_' + Date.now());
const LAD = path.join(T, 'Local'), UD = path.join(T, 'ud');
const OLD = path.join(LAD, 'Protocol', 'Bodycam'), NEW = path.join(LAD, 'Protocol', 'Voice');
fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
// установленная среда: отметка, python.exe, пакет и модель
function env(root, extra) {
  fs.mkdirSync(path.join(root, 'python', 'Lib', 'site-packages', 'numpy'), { recursive: true });
  fs.mkdirSync(path.join(root, 'models', 'gigaam-v3'), { recursive: true });
  fs.writeFileSync(path.join(root, 'python', 'python.exe'), 'x');
  fs.writeFileSync(path.join(root, 'python', 'Lib', 'site-packages', 'numpy', '__init__.py'), 'x'.repeat(5000));
  fs.writeFileSync(path.join(root, 'models', 'gigaam-v3', 'enc.onnx'), 'm'.repeat(7000));
  fs.writeFileSync(path.join(root, 'installed.json'), JSON.stringify(Object.assign({ version: 3, python: '3.14.7', models: ['gigaam-v3'] }, extra || {})));
}
env(OLD, { tts: true });
process.env.LOCALAPPDATA = LAD;
process.env.PROTOCOL_USER_DATA = UD;
delete process.env.PROTOCOL_BODYCAM_DIR;
delete process.env.PROTOCOL_VOICE_ENV;
const M = require(path.join(__dirname, '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 60000);
const reset = () => { fs.rmSync(path.join(LAD, 'Protocol'), { recursive: true, force: true }); fs.rmSync(path.join(UD, 'bodycam.json'), { force: true }); };
const mark = (r) => { try { return JSON.parse(fs.readFileSync(path.join(r, 'installed.json'), 'utf8')); } catch (e) { return null; } };

app.whenReady().then(async () => {
  try {
    await wait(1500);
    console.log('при запуске:');
    ok(!fs.existsSync(OLD) && mark(NEW) && mark(NEW).tts && fs.readFileSync(path.join(NEW, 'models', 'gigaam-v3', 'enc.onnx'), 'utf8').length === 7000,
      'старая папка Bodycam переименована в Voice — отметка, пакеты и модели на месте');
    ok(M._bodycamRoot() === NEW && !M._bodycamCustom(), 'приложение берёт новую папку, она не считается «своей»');
    ok(M._voiceDirMigrate() === '', 'второй раз переносить нечего');

    console.log('Windows не дала переименовать:');
    reset(); env(OLD);
    const hold = spawn('ping', ['-n', '30', '127.0.0.1'], { cwd: OLD, windowsHide: true, stdio: 'ignore' });   // папка — рабочая у процесса
    await wait(400);
    const r1 = M._voiceDirMigrate();
    ok(r1 === 'kept' && fs.existsSync(path.join(OLD, 'installed.json')) && !fs.existsSync(NEW), 'перенос не вышел — старая папка цела, новой нет: ' + r1);
    ok(M._bodycamRoot() === OLD && !M._bodycamCustom(), 'пока — работаем из старой, ничего не качается заново');
    hold.kill(); await wait(500);
    ok(M._voiceDirMigrate() === 'moved' && M._bodycamRoot() === NEW && mark(NEW), 'отпустили — со следующего запуска переносится');

    console.log('новая папка уже есть:');
    reset(); env(OLD); fs.mkdirSync(path.join(NEW, 'downloads'), { recursive: true }); fs.writeFileSync(path.join(NEW, 'downloads', 'a.whl.part'), 'p');
    ok(M._voiceDirMigrate() === 'moved' && mark(NEW) && !fs.existsSync(path.join(NEW, 'downloads')) && !fs.existsSync(OLD),
      'в новой только недокачанное, старая установлена — недокачанное убрано, старая перенесена');
    reset(); env(OLD, { tts: true }); env(NEW);
    ok(M._voiceDirMigrate() === 'both' && fs.existsSync(OLD) && !mark(NEW).tts && M._bodycamRoot() === NEW, 'установлены обе — ничего не трогаем, берём новую');
    reset(); fs.mkdirSync(OLD, { recursive: true }); env(NEW);
    ok(M._voiceDirMigrate() === 'both' && M._bodycamRoot() === NEW, 'старая пустая, новая установлена — берём новую, старую не трогаем');

    console.log('своя папка:');
    reset(); env(OLD);
    const own = path.join(T, 'D', 'Protocol Bodycam'); env(own);
    fs.writeFileSync(path.join(UD, 'bodycam.json'), JSON.stringify({ root: own }));
    ok(M._voiceDirMigrate() === '' && fs.existsSync(OLD) && M._bodycamRoot() === own && M._bodycamCustom(), 'выбранная человеком «Protocol Bodycam» — работает как была, ничего не переносится');

    console.log('диск отключён:');
    const free = 'ZYXWVUTSRQ'.split('').find((c) => !fs.existsSync(c + ':\\'));
    fs.writeFileSync(path.join(UD, 'bodycam.json'), JSON.stringify({ root: free + ':\\Protocol Bodycam' }));
    const w = require('electron').BrowserWindow.getAllWindows().find((x) => /lumen\.html|file:/.test(x.webContents.getURL()));
    await w.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(500);
    const st = await w.webContents.executeJavaScript('Promise.all([window.winAPI.bodycamStatus(), window.winAPI.personaStatus()])');
    ok(st[0].noDisk === free + ':' && st[1].noDisk === free + ':' && !st[0].installed, 'Bodycam и Voice знают, какого диска нет: ' + st[0].noDisk);
    const ins = await w.webContents.executeJavaScript("window.winAPI.personaInstall()");
    ok(!ins.ok && /диск отключён|недоступн/.test(ins.error), '«Установить» — отказ словами: ' + ins.error);

    console.log('нет ничего:');
    reset();
    ok(M._voiceDirMigrate() === '' && M._bodycamRoot() === NEW && !fs.existsSync(NEW), 'новая установка — сразу в Voice, папок заранее не создаём');
  } catch (e) { bad++; console.log('ОШИБКА: ' + (e && e.stack || e)); }
  console.log(bad ? 'папка голоса: ПРОВАЛОВ ' + bad : 'папка голоса: всё в порядке');
  try { fs.rmSync(T, { recursive: true, force: true }); } catch (e) {}
  app.exit(bad ? 1 : 0);
});

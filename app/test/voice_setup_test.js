// Voice: где лежат модели, скачивание, «Подробнее» и источники; перенос установленного на другой диск (24.12.2026).
// Настоящий main.js; папка установки — поддельная, во временной LOCALAPPDATA, выбор папки подставлен, сети и модели нет.
// Запуск: npm run test:voicesetup (невидимый рабочий стол, tools/quiet.js); SHOT=<папка> — снимки окна.
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer, dialog } = require('electron');
desktopCapturer.getSources = async () => [];
{ const held = new Set();
  globalShortcut.register = (a) => { if (held.has(a)) return false; held.add(a); return true; };
  globalShortcut.unregister = (a) => { held.delete(a); };
  globalShortcut.unregisterAll = () => held.clear();
  globalShortcut.isRegistered = (a) => held.has(a); }
const UD = path.join(os.tmpdir(), 'protocol_vsetup_' + Date.now());
const LA = path.join(UD, 'local'), DISK = path.join(UD, 'disk');
for (const d of [UD, LA, DISK]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
process.env.PROTOCOL_USER_DATA = UD;
process.env.LOCALAPPDATA = LA;
process.env.PROTOCOL_MIC_SINK = 'none';
delete process.env.PROTOCOL_BODYCAM_DIR;
delete process.env.PROTOCOL_VOICE_ENV;
require(path.join(__dirname, '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 150000);
const SHOT = process.env.SHOT;
const win = (re) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && re.test(w.webContents.getURL()));
async function until(f, ms) { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await f()) return true; await wait(80); } return !!(await f()); }
const FROM = path.join(LA, 'Protocol', 'Voice'), TO = path.join(DISK, 'Protocol Voice');
const fakeRoot = () => {
  const put = (p, n) => { const f = path.join(FROM, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(n, 7)); };
  put('python/python.exe', 100); put('models/live/a.bin', 5000); put('models/gigaam/b.bin', 3000);
  for (let i = 0; i < 300; i++) put('python/Lib/site-packages/p' + (i % 20) + '/' + i + '.py', 200);
  fs.writeFileSync(path.join(FROM, 'installed.json'), JSON.stringify({ version: 2, models: [] }));
};
const count = (d) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).length;

app.whenReady().then(async () => {
  try {
    await wait(2500);
    const main = win(/lumen\.html/);
    const errs = []; main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
    main.setSize(1040, 720);
    const ui = (c) => main.webContents.executeJavaScript(c);
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(800);
    await ui("localStorage.setItem('lumenVoiceExp','1'); localStorage.setItem('lumenVoiceIntro','1'); localStorage.setItem('lumenTheme', JSON.stringify('dark')); 1");
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(2300);
    const shot = async (name) => {
      if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true });
      for (const th of ['dark', 'light']) {
        await ui(`document.documentElement.setAttribute('data-theme','${th}'); 1`); await wait(450);
        try { fs.writeFileSync(path.join(SHOT, name + '-' + th + '.png'), (await main.webContents.capturePage()).toPNG()); } catch (e) { console.log('  (снимок ' + name + ' не вышел)'); }
      }
      await ui("document.documentElement.setAttribute('data-theme','dark'); 1"); await wait(150);
    };
    const nav = (n) => ui(`(function(){var b=Array.from(document.querySelectorAll('.navitem')).filter(function(b){return b.textContent.trim().indexOf('${n}')===0})[0]; if(b) b.click(); return !!b})()`);
    const txt = (q) => ui(`(function(){var e=document.querySelector(${JSON.stringify(q)}); if(e){e=e.cloneNode(true);e.querySelectorAll('[data-appear-ghost]').forEach(function(x){x.remove()})} return e ? e.textContent.replace(/\\s+/g,' ') : ''})()`);
    const click = (q, t) => ui(`(function(){var b=Array.from(document.querySelectorAll(${JSON.stringify(q)})).filter(function(b){return b.textContent.indexOf(${JSON.stringify(t || '')})>=0})[0]; if(b) b.click(); return !!b})()`);
    const prog = (p) => main.webContents.send('bodycam-progress', p);

    console.log('выбор модели:');
    if (!(await ui('window.winAPI.personaStatus().then(function(s){return !!(s&&s.supported)})'))) { console.log('  Voice не в этой сборке — пропущено'); app.exit(0); return; }
    await nav('Voice'); await until(() => ui("!!document.querySelector('.pvdisk')")); await wait(700);
    ok((await txt('.pvdisk')).includes(FROM) && /свободно [\d,]+ ГБ/.test(await txt('.pvdisk')) && /Выбрать другой диск/.test(await txt('.pvdisk')), 'папка, свободное место и выбор диска: ' + (await txt('.pvdisk')).slice(-90));
    const over = await ui("(function(){var m=document.querySelector('.main'); return m.scrollHeight-m.clientHeight})()");
    ok(over <= 1, 'в окне 1040×720 — без прокрутки (лишнего ' + over + ' px)');
    await shot('1-pick');

    console.log('«Подробнее о Voice» и источники:');
    await click('.pvinfot'); await wait(700);
    const info = await txt('.bcinfo');
    ok(/Что это/.test(info) && /Qwen3-TTS/.test(info) && /Silero/.test(info) && /torch/.test(info) && /python\.org/.test(info) && !/undefined|NaN/.test(info), 'что это, модели, пакеты и откуда — на месте, ' + info.length + ' знаков');
    const last = (sel) => ui(`(function(){var b=document.querySelector('${sel}'); var s=b&&b.querySelector('.bcsrc'); return !!s && b.lastElementChild===s && s.querySelectorAll('button,a').length})()`);
    ok((await last('.bcinfo')) >= 6, 'источники — в самом низу, ссылок: ' + await last('.bcinfo'));
    let opened = ''; ipcMain.removeAllListeners('open-external'); ipcMain.on('open-external', (e, u) => { opened = u; });
    try { ipcMain.removeHandler('open-external'); ipcMain.handle('open-external', (e, u) => { opened = u; }); } catch (e) {}
    await ui("document.querySelector('.bcsrc button, .bcsrc a').click(); 1"); await wait(250);
    ok(/^https:\/\//.test(opened), 'ссылка открывается в браузере: ' + opened);
    await shot('2-info-top');
    await ui("document.querySelector('.bcsrc').scrollIntoView({block:'end'}); 1"); await wait(400); await shot('3-info-sources');
    await main.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); await wait(200);
    if (await ui("!!document.querySelector('.bcinfo')")) { await nav('Обзор'); await nav('Voice'); await wait(400); if (await ui("!!document.querySelector('.bcinfo')")) await ui("(function(){var b=document.querySelector('.cxshx, .cxsheet button');b&&b.click()})()"); }
    await wait(600);

    console.log('скачивание:');
    const GB = 1073741824;
    const st = async (p) => { prog(Object.assign({ kind: 'tts', engine: 'live' }, p)); await wait(260); };
    for (let i = 0; i < 8; i++) await st({ phase: 'download', part: 'pk', name: 'torch', done: 1.2 * GB + i * 30e6, total: 9.8 * GB, pk: 3 * GB });
    const d1 = await txt('.pvdl');
    ok(/Скачиваю «Живой»/.test(d1) && /14%/.test(d1.replace(/\s/g, '')) && /МБ\/с/.test(d1) && !/NaN|undefined|Infinity/.test(d1), 'кольцо, скорость, остаток: ' + d1.slice(0, 170));
    ok(await ui("!document.querySelector('.pvpick') && !document.querySelector('.pvhero')"), 'выбор модели на это время уступает место');
    await shot('4-dl-pk');
    for (let i = 0; i < 6; i++) await st({ phase: 'download', part: 'model', name: 'model.safetensors', done: 6.4 * GB + i * 30e6, total: 9.8 * GB, pk: 3 * GB });
    ok(await ui("document.querySelectorAll('.pvdls .ok').length===1 && document.querySelectorAll('.pvdls .on').length===1"), 'пакеты — готово, идёт модель');
    await shot('5-dl-model');
    await st({ phase: 'install', name: '', done: 1, total: 1 });
    ok(/Устанавливаю/.test(await txt('.pvdl')) && await ui("!!document.querySelector('.pvring.spin')"), 'установка — без ложного процента'); await shot('6-install');
    main.setSize(700, 560); await wait(500);
    ok(await ui("(function(){var d=document.querySelector('.pvdl').getBoundingClientRect(), m=document.querySelector('.main'); return m.scrollWidth<=m.clientWidth+1 && d.width>200})()"), 'маленькое окно — ничего не вылезает');
    await st({ phase: 'download', part: 'model', name: 'x', done: 7 * GB, total: 9.8 * GB, pk: 3 * GB }); await shot('7-dl-700');
    main.setSize(1040, 720); await wait(300);
    await st({ phase: 'drop' }); await until(async () => /Удаляю/.test(await txt('.pvdl'))); ok(/Удаляю «Живой»/.test(await txt('.pvdl')) && !/Отменить/.test(await txt('.pvdl')), 'удаление — своя подпись, отменить нельзя: ' + (await txt('.pvdl')).slice(0, 160));
    await st({ engine: 'fast', phase: 'download', part: 'pk', name: 'numpy', done: 20e6, total: 270e6, pk: 130e6 }); ok(/Скачиваю «Быстрый»/.test(await txt('.pvdl')), '«Быстрый» — тот же экран'); await shot('8-dl-fast');
    prog(null); await wait(400);
    ok(await ui("!document.querySelector('.pvdl') && !!document.querySelector('.pvpick')"), 'кончилось — снова выбор');

    console.log('знакомство:');
    for (const [who, sel] of [['Voice', '.pvi'], ['Bodycam', '.bci']]) {
      await nav(who); await wait(500); await click('button', 'Как это работает'); await wait(600);
      const n = await ui("(function(){var s=document.querySelector('.modal .bcsrc, .pvi .bcsrc, .bci .bcsrc'); return s ? s.querySelectorAll('button,a').length : 0})()");
      ok(n >= 5, 'источники внизу окна «Как это работает», ' + who + ': ' + n);
      await ui("(function(){var s=document.querySelector('.bcsrc'); s&&s.scrollIntoView({block:'end'})})()"); await wait(300); await shot('9-intro-' + who);
      await click('button', 'Понятно'); await wait(500);
    }
    await click('.bcinfotog'); await wait(700);
    ok((await last('.bcinfo')) >= 5, '«Подробнее о Bodycam» — источники в самом низу');
    await ui("(function(){var s=document.querySelector('.bcinfo .bcsrc'); s&&s.scrollIntoView({block:'end'})})()"); await wait(300); await shot('10-bodycam-info');

    console.log('выбор диска до установки:');
    let pick = null, asked = 0; dialog.showOpenDialog = async () => { asked++; return pick ? { canceled: false, filePaths: [pick] } : { canceled: true, filePaths: [] }; };
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(1800); await nav('Voice'); await until(() => ui("!!document.querySelector('.pvdisk')")); await wait(400);
    pick = DISK; await click('.pvdisk .bclink', 'Выбрать другой диск'); await wait(900);
    ok(asked === 1 && (await txt('.pvdisk')).includes(TO) && /по умолчанию/.test(await txt('.pvdisk')), 'выбрали — папка новая: ' + (await txt('.pvdisk')).slice(0, 80));
    await click('.pvdisk .bclink', 'по умолчанию'); await wait(900);
    ok((await txt('.pvdisk')).includes(FROM) && !fs.existsSync(path.join(UD, 'bodycam.json')), '«по умолчанию» — снова стандартная');

    console.log('перенос установленного:');
    fakeRoot(); const n0 = count(FROM);
    const rn = fs.renameSync;   // «другой диск»: переименованием не выходит
    fs.renameSync = (a, b) => { if (path.resolve(a) === FROM && path.resolve(b) === TO) throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' }); return rn(a, b); };
    await nav('Обзор'); await nav('Voice'); await until(() => txt('.pvdisk').then((t) => /Перенести/.test(t)), 5000);
    pick = null; await click('.pvdisk .bclink', 'Перенести'); await wait(500);
    ok(fs.existsSync(FROM) && !fs.existsSync(TO) && !(await ui("!!document.querySelector('.pvdl')")), 'передумали в окне выбора — ничего не изменилось');
    pick = DISK; await click('.pvdisk .bclink', 'Перенести'); await until(() => fs.existsSync(TO) && !fs.existsSync(path.join(UD, 'bodycam-move.json')), 15000); await wait(900);
    ok(!fs.existsSync(FROM) && count(TO) === n0 && !fs.existsSync(TO + '.moving'), 'перенесено целиком, прежней папки нет: файлов ' + count(TO) + ' из ' + n0);
    ok(JSON.parse(fs.readFileSync(path.join(UD, 'bodycam.json'), 'utf8')).root === TO && !fs.existsSync(path.join(UD, 'bodycam-move.json')), 'новая папка запомнена, журнал переноса убран');
    ok((await txt('.pvdisk')).includes(TO) && !(await ui("!!document.querySelector('.pvdl')")), 'на странице — новая папка');
    await nav('Bodycam'); await wait(800);
    const bcs = await ui('window.winAPI.bodycamStatus()'); ok(bcs.installed && bcs.root === TO, 'Bodycam видит себя на новом месте');
    if (SHOT) { prog({ kind: 'move', phase: 'move', done: 0, total: 1 }); await nav('Voice'); await wait(300); for (let i = 0; i < 6; i++) { prog({ kind: 'move', phase: 'move', done: 5 * GB + i * 9e7, total: 12 * GB }); await wait(260); } await shot('11-move'); prog(null); await wait(300); }
    pick = path.join(DISK, 'a'.repeat(100)); fs.mkdirSync(pick); const r1 = await ui('window.winAPI.bodycamChooseDir(false)');
    ok(!r1.ok && /длинный путь/.test(r1.error) && fs.existsSync(TO), 'слишком длинный путь — отказ, всё на месте');
    fs.renameSync = rn;
    const r2 = await ui('window.winAPI.bodycamChooseDir(true)');
    ok(r2.ok && r2.root === FROM && count(FROM) === n0 && !fs.existsSync(TO) && !fs.existsSync(path.join(UD, 'bodycam.json')), 'обратно «по умолчанию» — на месте');
    ok(!errs.length, 'ошибок в окне нет' + (errs.length ? ': ' + errs.slice(0, 2).join(' | ').slice(0, 300) : ''));
  } catch (e) { bad++; console.log('  ПРОВАЛ  исключение: ' + (e && e.stack || e)); }
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'Всё в порядке');
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  app.exit(bad ? 1 : 0);
});

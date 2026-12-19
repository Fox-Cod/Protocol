// Сохранённое переживает обрыв: настоящий main.js пишет и гибнет без закрытия (как при зависании ПК или снятии
// задачи), второй запуск читает. До 19.12.2026 пропадало: через 2 с — всё, после снимка базы — и через минуту.
// Запуск: npm run test:save
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { spawn } = require('child_process');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LIVE = 2000;   // сколько живём после записи
// 7,5 с — чтобы первая запись Chromium (через ~5 с) уже прошла и включилось его «реже, раз пишут много»
const CASES = {
  'обычная запись': ['lumen', "localStorage.setItem('lumenProbe','1')"],
  'сразу после снимка базы (1,6 млн знаков)': ['lumen', "localStorage.setItem('lumenSnap:проба','ы'.repeat(1600000)); setTimeout(function(){localStorage.setItem('lumenProbe','1')},7500)", 7500],
  'после десятков мелких записей': ['lumen', "for(let i=0;i<60;i++)setTimeout(function(){localStorage.setItem('lumenT',i); if(i===59)localStorage.setItem('lumenProbe','1')},i*125)", 7500],
  'запись из окна памятки': ['memo', "localStorage.setItem('lumenProbe','1')"],
};

if (process.env.SAVE_UD) child(); else parent();

function child() {
  const UD = process.env.SAVE_UD, [where, js, extra] = CASES[process.env.SAVE_CASE];
  process.env.PROTOCOL_USER_DATA = UD;
  process.env.PROTOCOL_BODYCAM_DIR = path.join(UD, 'пусто');
  const { app, BrowserWindow, desktopCapturer } = require('electron');
  desktopCapturer.getSources = async () => [];
  require(path.join(__dirname, '..', 'main.js'));
  const win = async (re) => { for (let i = 0; i < 60; i++) { const w = BrowserWindow.getAllWindows().find((x) => re.test(x.webContents.getURL()) && !x.webContents.isLoading()); if (w) return w; await wait(200); } };
  app.whenReady().then(async () => {
    await wait(1200);
    const main = await win(/./);
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(1500);
    if (process.env.SAVE_READ) {
      const v = await main.webContents.executeJavaScript("localStorage.getItem('lumenProbe')");
      fs.writeFileSync(path.join(UD, 'итог.txt'), String(v)); app.exit(0); return;
    }
    let w = main;
    if (where === 'memo') { await main.webContents.executeJavaScript('winAPI.openMemo(true);1'); w = await win(/memo\.html/); await wait(500); }
    else await main.webContents.executeJavaScript("winAPI.createStickerWith('заметка-проба',{title:'проба'});1");
    await w.webContents.executeJavaScript(js + ';1');
    await wait((extra || 0) + LIVE);
    process.kill(process.pid, 'SIGKILL');
  });
}

async function parent() {
  const { app } = require('electron');
  app.on('window-all-closed', () => {});
  let bad = 0;
  const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
  const SW = require(path.join(__dirname, '..', 'system', 'safe_write.js'));
  const root = path.join(os.tmpdir(), 'protocol_save_' + Date.now());
  fs.mkdirSync(root, { recursive: true });
  // файлы: целый файл на месте, брошенный «.part» не мешает, занятый — не теряется
  const f = path.join(root, 'заметки.json');
  fs.writeFileSync(f, '{"a":1}'); fs.writeFileSync(f + '.part', '{"обор');
  SW.writeSafe(f, '{"a":2}');
  ok(fs.readFileSync(f, 'utf8') === '{"a":2}' && !fs.existsSync(f + '.part'), 'файл записан целиком, брошенного «.part» не осталось');
  const ren = fs.renameSync; fs.renameSync = () => { throw new Error('EPERM'); };
  SW.writeSafe(f, '{"a":3}'); fs.renameSync = ren;
  ok(fs.readFileSync(f, 'utf8') === '{"a":3}' && !fs.existsSync(f + '.part'), 'переименовать не дали — записано по-старому');
  let n = 0; const hit = SW.flusher(() => n++, 50); for (let i = 0; i < 100; i++) hit(); await wait(120); hit(); await wait(120);
  ok(n === 2, 'сто записей подряд — один сброс на диск, следующая — новый');

  const run = (ud, name, read) => new Promise((r) => {
    const env = Object.assign({}, process.env, { SAVE_UD: ud, SAVE_CASE: name }); if (read) env.SAVE_READ = '1';
    const p = spawn(process.execPath, [__filename], { env, stdio: 'ignore' });
    const t = setTimeout(() => p.kill(), 30000); p.on('exit', () => { clearTimeout(t); r(); });
  });
  await Promise.all(Object.keys(CASES).map(async (name, i) => {
    const ud = path.join(root, 'ud' + i);
    fs.mkdirSync(ud); fs.writeFileSync(path.join(ud, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
    await run(ud, name); await wait(500);
    let st = ''; try { st = fs.readFileSync(path.join(ud, 'stickers.json'), 'utf8'); } catch (e) {}
    await run(ud, name, true);
    let v = ''; try { v = fs.readFileSync(path.join(ud, 'итог.txt'), 'utf8'); } catch (e) {}
    ok(v === '1', name + ' — на месте после обрыва через ' + LIVE / 1000 + ' с');
    if (CASES[name][0] === 'lumen') ok(/заметка-проба/.test(st), name + ' — заметка цела');
  }));
  try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) {}
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');
  app.exit(bad ? 1 : 0);
}

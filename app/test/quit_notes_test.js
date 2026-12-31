// Выход из программы не стирает заметки, что были на экране: настоящий main.js, закрытие разными путями.
// 31.12.2026: при установке обновления (app.quit) окно заметки закрывалось раньше главного, и главное окно
// записывало поверх сохранённых заметок пустой список.
// Запуск: npm run test:quitnotes
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { spawn } = require('child_process');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const CASES = {
  'выход, как при установке обновления': 'quit',
  'выход, заметка закрылась раньше главного окна': 'first',
  'выход сразу после перемещения заметки': 'move',
  'крестик главного окна': 'x',
  'крестик сразу после перемещения заметки': 'xmove',
  'заметку закрыл сам человек': 'user',
};
if (process.env.QN_UD) child(); else parent();

function child() {
  const UD = process.env.QN_UD, how = process.env.QN_HOW;
  process.env.PROTOCOL_USER_DATA = UD; process.env.PROTOCOL_BODYCAM_DIR = path.join(UD, 'пусто');
  const { app, BrowserWindow, desktopCapturer } = require('electron');
  desktopCapturer.getSources = async () => [];
  require(path.join(__dirname, '..', 'main.js'));
  const win = async (re) => { for (let i = 0; i < 80; i++) { const w = BrowserWindow.getAllWindows().find((x) => re.test(x.webContents.getURL()) && !x.webContents.isLoading()); if (w) return w; await wait(150); } };
  app.whenReady().then(async () => {
    const main = await win(/lumen\.html/); await wait(800);
    await main.webContents.executeJavaScript("winAPI.createStickerWith('первая проба',{title:'раз'});winAPI.createStickerWith('вторая проба',{title:'два'});1");
    const note = await win(/sticker\.html/); await wait(900);
    if (/move/.test(how)) { const b = note.getBounds(); note.setBounds({ x: b.x - 37, y: b.y, width: b.width, height: b.height }); fs.writeFileSync(path.join(UD, 'место.txt'), String(note.getBounds().x)); }
    // порядок закрытия окон выбирает Chromium; здесь он задан: сначала заметки, главное окно — последним
    if (how === 'first') app.on('before-quit', () => BrowserWindow.getAllWindows().filter((w) => /sticker\.html/.test(w.webContents.getURL())).forEach((w) => w.destroy()));
    if (how === 'user') { note.close(); await wait(700); }
    if (/^x/.test(how)) main.close(); else app.quit();
  });
}

async function parent() {
  const { app } = require('electron');
  app.on('window-all-closed', () => {});
  let bad = 0;
  const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
  const root = path.join(os.tmpdir(), 'protocol_quit_' + Date.now()); fs.mkdirSync(root, { recursive: true });
  const names = Object.keys(CASES);
  for (let k = 0; k < names.length; k += 3) await Promise.all(names.slice(k, k + 3).map(async (name) => {
    const how = CASES[name], ud = path.join(root, how); fs.mkdirSync(ud);
    fs.writeFileSync(path.join(ud, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false, offline: true, restoreNotes: true }));
    const code = await new Promise((r) => {
      const p = spawn(process.execPath, [__filename], { env: Object.assign({}, process.env, { QN_UD: ud, QN_HOW: how }), stdio: 'ignore' });
      const t = setTimeout(() => { p.kill(); r('завис'); }, 40000); p.on('exit', (c) => { clearTimeout(t); r(c); });
    });
    let d = {}; try { d = JSON.parse(fs.readFileSync(path.join(ud, 'stickers.json'), 'utf8')); } catch (e) {}
    const list = Object.values(d), texts = list.map((s) => s.text).sort().join(', ');
    if (how === 'user') return ok(code === 0 && list.length === 1, name + ' — в файле осталась одна, вторая: «' + texts + '»');
    ok(code === 0 && texts === 'вторая проба, первая проба', name + ' — обе заметки в файле' + (texts ? '' : ' (ПУСТО)') + (code === 0 ? '' : ', выход ' + code));
    if (/move/.test(how)) { const x = Number(fs.readFileSync(path.join(ud, 'место.txt'), 'utf8')); ok(list.some((s) => s.x === x), name + ' — новое место записано'); }
  }));
  try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) {}
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');
  app.exit(bad ? 1 : 0);
}

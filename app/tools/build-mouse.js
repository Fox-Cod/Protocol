// Собирает помощников: мыши для Селектора (mouse/protocol_mouse.cs → protocol_mouse.exe) и рации для Voice
// (mouse/protocol_ptt.cs → protocol_ptt.exe, 23.12.2026), глаз Bodycam (mouse/protocol_eyes.cs → protocol_eyes.exe, 26.12.2026).
// Компилятор C# из .NET Framework есть в каждой Windows 10/11 — ставить ничего не нужно.
// Запускается сам перед сборкой (predist) и проверками; exe в git не хранится (.gitignore).
'use strict';
const path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');

const dir = path.join(__dirname, '..', 'mouse');
const src = path.join(dir, 'protocol_mouse.cs'), out = path.join(dir, 'protocol_mouse.exe');
const pttSrc = path.join(dir, 'protocol_ptt.cs'), pttOut = path.join(dir, 'protocol_ptt.exe');
const eyesSrc = path.join(dir, 'protocol_eyes.cs'), eyesOut = path.join(dir, 'protocol_eyes.exe');

function csc() {
  const win = process.env.SystemRoot || 'C:\\Windows';
  for (const fw of ['Framework64', 'Framework']) {
    const p = path.join(win, 'Microsoft.NET', fw, 'v4.0.30319', 'csc.exe');
    if (fs.existsSync(p)) return p;
  }
  return '';
}

// Глазам нужно распознавание текста Windows (WinRT): описания лежат в самой Windows, рядом с ними — мост .NET
function winrt() {
  const win = process.env.SystemRoot || 'C:\\Windows', fw = path.dirname(csc());
  return ['Foundation', 'Media', 'Graphics', 'Globalization', 'Storage'].map((n) => path.join(win, 'System32', 'WinMetadata', 'Windows.' + n + '.winmd'))
    .concat(['System.Runtime.WindowsRuntime.dll', 'System.Runtime.dll'].map((n) => path.join(fw, n)), 'System.Drawing.dll').map((f) => '/r:' + f);
}

function make(s, o, force, extra) {
  if (!force && fs.existsSync(o) && fs.statSync(o).mtimeMs >= fs.statSync(s).mtimeMs) return o;
  const c = csc();
  if (!c) throw new Error('нет компилятора C# (.NET Framework 4): ' + path.join('%SystemRoot%', 'Microsoft.NET'));
  // winexe — без окна консоли; stdin/stdout от Protocol доходят и так
  // Рядом и переименованием: прежний .exe может быть занят запущенным Protocol — записать поверх Windows не даст, переименовать — даст
  const tmp = o + '.' + process.pid + '.new';
  execFileSync(c, ['/nologo', '/optimize+', '/target:winexe', '/platform:anycpu', '/out:' + tmp, ...(extra ? extra() : []), s], { stdio: 'pipe', windowsHide: true });
  for (const f of fs.readdirSync(dir)) if (/\.exe\.\d+\.old$/.test(f)) { try { fs.unlinkSync(path.join(dir, f)); } catch (e) {} }   // ещё занят — в другой раз
  try { fs.renameSync(tmp, o); }
  catch (e) { fs.renameSync(o, o + '.' + Date.now() + '.old'); fs.renameSync(tmp, o); }
  return o;
}
function build({ force } = {}) { return make(src, out, force); }
function buildPtt({ force } = {}) { return make(pttSrc, pttOut, force); }
function buildEyes({ force } = {}) { return make(eyesSrc, eyesOut, force, winrt); }

module.exports = { build, buildPtt, buildEyes, out, pttOut, eyesOut };
if (require.main === module) {
  const force = process.argv.includes('--force');
  for (const [name, f] of [['помощник мыши', build], ['помощник рации', buildPtt], ['глаза Bodycam', buildEyes]]) {
    try { const p = f({ force }); console.log(name + ': ' + p + ' (' + fs.statSync(p).size + ' байт)'); }
    catch (e) { console.error(name + ' не собран: ' + (e.stdout ? String(e.stdout) : e.message)); process.exit(1); }
  }
}

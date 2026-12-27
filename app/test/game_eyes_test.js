/**
 * Помощник «Очевидца» (system/game_eyes.js и mouse/protocol_eyes.exe): строки доходят, падения переживаются, экран не снимается.
 *   npm run test:eyes      (настоящий экран не читается: PROTOCOL_EYES_STILL=1, картинка рисуется здесь же, имена выдуманы)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), { spawn, spawnSync } = require('child_process');
const { EventEmitter } = require('events');
const makeEyes = require('../system/game_eyes.js'), GE = require('../bodycam/game_events.js');
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ✓ ' : '  ✗ ') + t); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function fake() {
  const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stdout.setEncoding = () => {}; p.stdin = new EventEmitter();
  p.said = ''; p.stdin.write = (s) => { p.said += s; };
  p.exitCode = null; p.killed = 0; p.kill = () => { p.killed++; };
  p.stdin.end = () => { p.ended = true; };
  p.out = (s) => p.stdout.emit('data', s); p.die = (c) => { p.exitCode = c; p.emit('exit', c); };
  return p;
}

(async () => {
  const real = global.setTimeout, delays = [];
  const set = () => { const procs = [], got = [], notes = []; const e = makeEyes({ spawn: () => { const p = fake(); procs.push(p); return p; }, exe: () => __filename, send: (m) => got.push(m), log: (a, b) => notes.push(b) }); return { e, procs, got, notes }; };
  // паузы перед перезапуском — сразу, но запоминаем их
  global.setTimeout = (f, ms, ...a) => { delays.push(ms); return real(f, Math.min(ms, 5), ...a); };
  const pause = (ms) => new Promise((r) => real(r, ms));

  let s = set(); s.e.start(); s.e.start();
  ok(s.procs.length === 1 && s.e.running(), 'второй «старт» второго помощника не запускает');
  s.procs[0].out('R\r\nW\t1\nC\tпервая стр'); s.procs[0].out('ока\nC\tвторая\n.\tC\t3\t120\nN\tуведомление\n.\tN\t2\t30\n');
  ok(s.got.map((m) => m.state || m.kind + ':' + m.lines.join('+') + ':' + m.shot + '/' + m.read).join(' ') === 'away on C:первая строка+вторая:3/120 N:уведомление:2/30', 'строки, разорванные посередине, собираются; чат и уведомления не мешаются');
  s.procs[0].out('.\tC\t1\t9\n'); ok(s.got[s.got.length - 1].lines.length === 0, 'пустое чтение — пустой список, а не прошлый');
  const n = s.got.length; s.e.stop(); s.procs[0].out('C\tпоздняя\n.\tC\t1\t1\n'); s.procs[0].die(0); await pause(30);
  ok(s.procs[0].ended && s.got.length === n && s.procs.length === 1 && !s.e.running(), 'остановлен — молчит и сам не поднимается');

  s = set(); s.e.start({ every: 3000, what: 'N', big: true }); s.e.start({ every: 1000, what: 'C' }); s.e.start({ every: 5, what: 'X', big: 1 });
  ok(s.procs.length === 1 && s.procs[0].said === 'S\t3000\tN\t1\t0\nS\t1000\tC\t0\t0\nS\t1500\tCN\t0\t0\n', 'настройки доходят сразу и на ходу, негодные — обычные'); s.e.stop();
  s = set(); s.e.start({ every: 1000, what: 'C' }); s.procs[0].die(1); await pause(30); ok(s.procs[1].said === 'S\t1000\tC\t0\t0\n', 'упал и поднялся — с теми же настройками'); s.e.stop();
  s = set(); delays.length = 0; s.e.start();
  for (let i = 0; i < 4; i++) { s.procs[i].die(3); await pause(30); }
  ok(s.procs.length === 4 && delays.join() === '2000,5000,10000', 'падает — ещё раз через 2, 5 и 10 с, потом хватит: ' + delays.join());
  ok(s.got[s.got.length - 1].state === 'error' && s.notes.length === 4 && !s.e.running(), 'об этом сказано в настройках и в «Отчёте о проблеме»');
  s.e.start(); ok(s.procs.length === 5, 'следующая запись — снова попытка'); s.e.stop();

  s = set(); s.e.start(); s.procs[0].emit('error', new Error('EACCES')); s.procs[0].die(1); await pause(30); s.e.stop();
  ok(s.procs.length === 2, 'не дали запустить: «error» и «exit» вместе — одно падение, а не два');
  s = set(); s.e.start(); s.procs[0].out('E\tnolang\n'); s.procs[0].die(0); await pause(30);
  ok(s.got[s.got.length - 1].state === 'nolang' && s.procs.length === 1, 'нет русского распознавания — сказано один раз, без перезапусков');
  s = set(); s.e.start(); s.e.stop(); s.e.start(); s.procs[0].die(0); await pause(30);
  ok(s.procs.length === 2 && s.e.running(), 'выключили и сразу включили — выход старого не гасит нового'); s.e.stop();
  { const got = []; const e = makeEyes({ spawn: () => { throw new Error('нет'); }, exe: () => 'C:/нет/такого.exe', send: (m) => got.push(m) }); e.start(); ok(got[0].state === 'error' && !e.running(), 'файла нет — ошибка, а не падение'); }
  global.setTimeout = real;

  // ── настоящий помощник на нарисованной картинке ──
  if (process.platform !== 'win32') { end(); return; }
  try { require('../tools/build-mouse.js').buildEyes(); } catch (e) { ok(false, 'помощник не собрался: ' + e.message); end(); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'protocol_eyes_')), png = path.join(dir, 'к.png'), ps = path.join(dir, 'k.ps1'), vid = path.join(dir, 'v.png');
  // 2560×1440: чат слева сверху прямо на пёстром фоне, уведомление на тёмной плашке снизу по центру
  fs.writeFileSync(ps, '\ufeff' + `Add-Type -AssemblyName System.Drawing
$b=New-Object Drawing.Bitmap 2560,1440;$g=[Drawing.Graphics]::FromImage($b);$g.TextRenderingHint='AntiAlias'
$l=New-Object Drawing.Drawing2D.LinearGradientBrush((New-Object Drawing.Rectangle 0,0,2560,1440),[Drawing.Color]::FromArgb(70,90,120),[Drawing.Color]::FromArgb(150,140,120),40.0);$g.FillRectangle($l,0,0,2560,1440)
$f=New-Object Drawing.Font('Arial',20,[Drawing.FontStyle]::Bold,[Drawing.GraphicsUnit]::Pixel);$p=New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(222,170,250));$w=[Drawing.Brushes]::White
$y=60;foreach($t in @('Пётр Пробный [111]: стойте на месте','Пётр Пробный [111] снял с пояса наручники и надел их на Ивана Тестова [222]','Анна Чужая [333] пристегнула ремень безопасности','Пётр Пробный [111] прощупал верхнюю и нижнюю части тела у Ивана Тестова [222]')){$g.DrawString($t,$f,$(if($y -eq 60){$w}else{$p}),20,$y);$y+=34}
$g.FillRectangle((New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(25,27,32))),1080,1240,400,90);$g.DrawString('Вы предложили Ивану Тестову',$f,$w,1100,1256);$g.DrawString('посмотреть ваше удостоверение',$f,$w,1100,1286)
$b.Save($args[0])
# то же видео 720p в плохом качестве, растянутое на широкий монитор: по бокам чёрные полосы
$s=New-Object Drawing.Bitmap 1280,720;$q=[Drawing.Graphics]::FromImage($s);$q.InterpolationMode='HighQualityBicubic';$q.DrawImage($b,0,0,1280,720)
$c=[Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|?{$_.MimeType -eq 'image/jpeg'};$e=New-Object Drawing.Imaging.EncoderParameters 1;$e.Param[0]=New-Object Drawing.Imaging.EncoderParameter([Drawing.Imaging.Encoder]::Quality,[long]55)
$m=New-Object IO.MemoryStream;$s.Save($m,$c,$e);$j=[Drawing.Image]::FromStream($m)
$v=New-Object Drawing.Bitmap 3440,1440;$h=[Drawing.Graphics]::FromImage($v);$h.Clear([Drawing.Color]::Black);$h.InterpolationMode='HighQualityBicubic';$h.DrawImage($j,440,0,2560,1440);$v.Save($args[1])`);
  spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps, png, vid], { windowsHide: true });
  const got = []; let p;
  const eyes = makeEyes({ spawn: (f, a, o) => (p = spawn(f, a, Object.assign({}, o, { env: Object.assign({}, process.env, { PROTOCOL_EYES_STILL: '1' }) }))), exe: () => path.join(__dirname, '..', 'mouse', 'protocol_eyes.exe'), send: (m) => got.push(m) });
  eyes.start();
  for (let i = 0; i < 100 && !got.length; i++) await wait(100);
  if (got[0] && got[0].state === 'nolang') { console.log('  – в этой Windows нет русского распознавания — чтение картинки пропущено'); eyes.stop(); fs.rmSync(dir, { recursive: true, force: true }); end(); return; }
  ok(got[0] && got[0].state === 'away', 'помощник поднялся');
  await wait(2500); ok(got.length === 1, 'без картинки не читает ничего: экран не снимается');
  p.stdin.write('F\tC\t' + png + '\nF\tN\t' + png + '\nF\tC\t' + path.join(dir, 'нет.png') + '\n');
  for (let i = 0; i < 150 && got.filter((m) => m.kind).length < 3; i++) await wait(100);
  const small = got.filter((m) => m.kind === 'C'); eyes.start({ every: 1000, what: 'CN', big: true }); p.stdin.write('F\tC\t' + png + '\n');
  for (let i = 0; i < 150 && got.filter((m) => m.kind).length < 5; i++) await wait(100);
  const large = got.filter((m) => m.kind === 'C').slice(small.length); ok(large.length === 2 && large.some((m) => m.lines.some((l) => /наручник/i.test(l))), '«крупный чат» читает тоже: ' + JSON.stringify([small, large].map((x) => x.map((m) => m.lines))));
  {
    const n = got.filter((m) => m.kind).length, take = () => got.filter((m) => m.kind).slice(n), read = async (k) => { for (let i = 0; i < 150 && take().length < k; i++) await wait(100); };
    const ids = (from, to) => { const g = GE.create({ name: 'Пётр Пробный', video: true }), out = []; g.reset(0); for (let i = 0; i < 4; i++) g.read(i % 2 ? 'N' : 'C', [], i * 1000); take().slice(from, to).forEach((m, i) => g.read(m.kind, m.lines, 10000 + i * 1000).forEach((x) => out.push(x.id))); return out.sort().join(); };
    eyes.start({ every: 1000, what: 'CN' }); p.stdin.write('F\tC\t' + vid + '\nF\tN\t' + vid + '\n'); await read(3);
    eyes.start({ every: 1000, what: 'CN', video: true }); p.stdin.write('F\tC\t' + vid + '\nF\tN\t' + vid + '\n'); await read(6);
    ok(ids(3) === 'badge,cuffs,search', 'видео 720p в плохом качестве, по бокам чёрные полосы — этапы читаются: ' + ids(3) + ' (без поиска полос: ' + (ids(0, 3) || 'ничего') + ')');
    got.splice(0, got.length, ...got.filter((m) => !take().includes(m)));
  }
  const g = GE.create({ name: 'Пётр Пробный' }), t0 = 1000000, ids = [];
  g.reset(t0); for (let i = 0; i < 4; i++) g.read(i % 2 ? 'N' : 'C', [], t0 + i * 1000);
  got.filter((m) => m.kind).forEach((m, i) => g.read(m.kind, m.lines, t0 + 10000 + i * 1000).forEach((x) => ids.push(x.id)));
  ok(ids.sort().join() === 'badge,cuffs,search', 'с картинки до этапов: наручники, обыск, удостоверение — ' + (ids.join() || 'ничего') + '; ' + got.filter((m) => m.kind).map((m) => m.read + ' мс').join(', '));
  await wait(300); ok(got.some((m) => m.state === 'error') && eyes.running(), 'битая картинка — ошибка, помощник жив');
  eyes.stop(); for (let i = 0; i < 30 && p.exitCode == null && !p.signalCode; i++) await wait(100);
  ok(p.exitCode === 0, 'вход закрылся — помощник вышел сам'); fs.rmSync(dir, { recursive: true, force: true }); end();
})().catch((e) => { console.log('ОШИБКА', e.stack || e); process.exit(1); });
function end() { console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nПомощник «Очевидца»: всё в порядке'); process.exit(bad ? 1 : 0); }

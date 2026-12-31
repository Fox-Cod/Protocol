'use strict';
// Помощник мыши Селектора (system/mouse_hold.js): разбор строк, перезапуск, отказ после пяти падений, остановка.
// Сначала с поддельным процессом, затем — настоящий mouse/protocol_mouse.exe: запустился, сказал «готов», вышел по
// закрытию stdin. Ввода на рабочий стол человека не посылаем — проверяется только жизнь процесса.
const path = require('path');
const fs = require('fs');
const os = require('os');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const makeMouseHold = require('../system/mouse_hold.js');

let fails = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { fails++; console.log('  ✗ ' + what); } else console.log('  ✓ ' + what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeSpawn(list) {
  return () => {
    const p = new EventEmitter();
    p.stdout = new PassThrough(); p.stderr = new PassThrough(); p.stdin = new PassThrough();
    p.exitCode = null; p.killed = false;
    p.kill = () => { p.killed = true; p.exitCode = 1; p.emit('exit', 1); };
    p.stdin.on('finish', () => { p.exitCode = 0; p.emit('exit', 0); });
    p.say = (s) => p.stdout.write(s);
    list.push(p);
    return p;
  };
}

(async () => {
  const exeStub = path.join(os.tmpdir(), 'protocol_mouse_test_stub.exe');
  fs.writeFileSync(exeStub, '');

  console.log('поддельный процесс');
  {
    const procs = [], ev = [];
    const M = makeMouseHold({
      spawn: fakeSpawn(procs), exe: exeStub,
      onReady: () => ev.push('R'), onDown: (p, t, up, ut) => ev.push('D:' + p + '|' + t + (up ? '|' + up + '|' + ut : '')), log: (a, b) => ev.push('L:' + b), onUp: () => ev.push('U'),
      onMove: (x, y) => ev.push('M:' + x + ',' + y), onFail: (w) => ev.push('F:' + w),
    });
    ok(M.start() && procs.length === 1, 'start запускает один процесс');
    ok(M.start() && procs.length === 1, 'повторный start второго не запускает');
    const p = procs[0];
    p.say('R\r\nD\tGTA5\tMajestic Multiplayer\r\nM\t10');   // строка M порвана посередине
    p.say('0\t-20\r\nM\tx\ty\r\n\r\nZ\r\nU\r\n');
    await sleep(20);
    ok(M.ready(), 'готов после R');
    ok(ev.join(' ') === 'R D:GTA5|Majestic Multiplayer M:100,-20 U', 'строки разобраны, порванная склеена, мусор пропущен: ' + ev.join(' '));
    ev.length = 0;
    p.say('D\tDiscord\t#общий\tGTA5\tMajestic Multiplayer\nU\n');
    await sleep(20);
    ok(ev[0] === 'D:Discord|#общий|GTA5|Majestic Multiplayer', 'окно под курсором доходит: ' + ev[0]);
    ev.length = 0;
    for (let i = 0; i < 9; i++) p.say('H\t2\n');
    await sleep(20);
    ok(ev.length === 5 && /поставлен заново/.test(ev[0]), 'снятый перехват — в журнал, не больше пяти строк (' + ev.length + ')');
    ev.length = 0;
    p.kill();
    await sleep(20);
    ok(ev.includes('U') && !M.running(), 'упал — «отпущено» и не запущен');
    await sleep(1150);
    ok(procs.length === 2 && M.running(), 'через 1 с поднят снова');
    M.stop();
    await sleep(20);
    ok(!M.running() && procs[1].exitCode === 0, 'stop закрывает stdin — процесс выходит');
    const before = procs.length;
    await sleep(1200);
    ok(procs.length === before, 'после stop не перезапускается');
  }

  console.log('пять падений за две минуты');
  {
    const procs = [], ev = [];
    const realST = global.setTimeout;
    global.setTimeout = (f, ms, ...a) => realST(f, ms >= 1000 ? 1 : ms, ...a);   // ускорить паузы перезапуска
    const M = makeMouseHold({ spawn: fakeSpawn(procs), exe: exeStub, onDown() {}, onUp() {}, onMove() {}, onFail: (w) => ev.push(w) });
    M.start();
    for (let i = 0; i < 5; i++) { await sleep(15); if (procs[procs.length - 1]) procs[procs.length - 1].kill(); }
    await sleep(30);
    global.setTimeout = realST;
    ok(procs.length === 5 && !M.running(), 'после пятого падения не поднимается (' + procs.length + ')');
    ok(ev.length === 1 && /падает/.test(ev[0]), 'причина — словами: ' + ev[0]);
    M.stop();
  }

  console.log('Windows не дала запустить');
  {
    const ev = []; let n1 = 0; const realST = global.setTimeout;
    global.setTimeout = (f, ms, ...a) => realST(f, ms >= 1000 ? 1 : ms, ...a);
    const M = makeMouseHold({ spawn: () => { n1++; const p = new EventEmitter(); p.stdout = new PassThrough(); p.stderr = new PassThrough(); p.stdin = new PassThrough();
      p.exitCode = null; p.kill = () => {}; setImmediate(() => p.emit('error', new Error('spawn EACCES'))); return p; }, exe: exeStub, onDown() {}, onUp() {}, onMove() {}, onFail: (w) => ev.push(w) });
    M.start(); await sleep(200); global.setTimeout = realST;
    ok(n1 === 5 && !M.running() && ev.length === 1, 'только «error», без «exit» — пробуем ещё и после пятого раза говорим (' + n1 + ')');
    M.stop();
  }

  console.log('нет файла');
  {
    const ev = [];
    const M = makeMouseHold({ spawn: () => { throw new Error('не должен'); }, exe: path.join(os.tmpdir(), 'нет_такого.exe'), onDown() {}, onUp() {}, onMove() {}, onFail: (w) => ev.push(w) });
    ok(!M.start() && ev[0] === 'нет помощника мыши' && M.why() === ev[0], 'нет файла — отказ словами');
  }
  fs.unlinkSync(exeStub);

  console.log('настоящий помощник');
  {
    const { build } = require('../tools/build-mouse.js');
    let exe = null;
    try { exe = build({}); } catch (e) { console.log('  — не собран: ' + e.message); }
    if (exe) {
      const { spawn } = require('child_process');
      let ready = 0, readyAt = 0, proc = null;
      const t0 = Date.now();
      const M = makeMouseHold({ spawn: (...a) => (proc = spawn(...a)), exe, onReady: () => { ready++; readyAt = Date.now() - t0; }, onDown() {}, onUp() {}, onMove() {} });
      M.start();
      for (let i = 0; i < 50 && !ready; i++) await sleep(50);
      ok(ready === 1, 'сказал «готов» за ' + readyAt + ' мс');
      const p = proc;
      const gone = new Promise((r) => p.on('exit', (c) => r(c)));
      M.stop();
      const code = await Promise.race([gone, sleep(3000).then(() => 'висит')]);
      ok(code === 0, 'вышел сам по закрытию stdin (код ' + code + ')');

      // перехват ставится заново сам и живёт с высоким приоритетом
      const q = spawn(exe, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: Object.assign({}, process.env, { PROTOCOL_MOUSE_RENEW: '150' }) });
      let out = ''; q.stdout.on('data', (c) => { out += c; });
      await sleep(2500);
      let pr = null; try { pr = os.getPriority(q.pid); } catch (e) {}
      q.stdin.write('I\n'); await sleep(200);
      const m = /I\t(\d+)\t(\d+)/.exec(out);
      ok(m && +m[2] >= 8, 'перехват ставится заново (за 2,5 с — ' + (m && m[2]) + ' раз, событий мыши ' + (m && m[1]) + ')');
      ok(pr === os.constants.priority.PRIORITY_HIGH, 'приоритет выше обычного (' + pr + ')');
      ok(q.exitCode === null, 'и не упал');
      // клавиша Селектора: спрашивает только про названную (F24 никто не держит), кнопки мыши не принимает
      out = ''; q.stdin.write('K\t135\n'); await sleep(200);
      ok(/^K\t0\r?$/m.test(out), 'клавиша уже отпущена — сказал сразу');
      out = ''; q.stdin.write('K\t1\nK\t0\n'); await sleep(200);
      ok(!/^K/m.test(out), 'левая кнопка мыши и «больше не нужно» — без ответа');
      q.stdin.end();
    }
  }

  console.log(fails ? '\nПРОВАЛОВ: ' + fails + ' из ' + n : '\nвсе ' + n + ' прошли');
  process.exit(fails ? 1 : 0);
})();

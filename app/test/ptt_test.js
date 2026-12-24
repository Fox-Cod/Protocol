'use strict';
// Рация в игре для Voice (system/ptt.js): четыре режима на поддельном помощнике.
// Настоящий protocol_ptt.exe здесь только читает состояние одной клавиши (W) — нажатий (P) проверка не шлёт никогда:
// ввод ушёл бы на рабочий стол человека.
const path = require('path');
const fs = require('fs');
const { EventEmitter } = require('events');
const makePtt = require('../system/ptt.js');

let bad = 0, n = 0;
const ok = (c, t) => { n++; if (c) console.log('  ✓ ' + t); else { bad++; console.log('  ✗ ' + t); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ── поддельный помощник: тот же язык строк, что у protocol_ptt.exe ──
function fakeHelper(st) {
  const p = new EventEmitter();
  p.stdout = new EventEmitter(); p.stdout.setEncoding = () => {};
  p.stderr = new EventEmitter();
  p.exitCode = null;
  p.stdin = new EventEmitter();
  const say = (s) => setImmediate(() => p.stdout.emit('data', s + '\r\n'));
  p.stdin.write = (s) => {
    String(s).split('\n').filter(Boolean).forEach((l) => {
      st.sent.push(l);
      const f = l.split('\t');
      if (f[0] === 'W') { st.watch = +f[1]; say(st.down ? 'D' : 'U'); }
      else if (f[0] === 'S') st.watch = 0;
      else if (f[0] === 'P') { st.held = +f[1]; say('P'); }
      else if (f[0] === 'L') { st.held = 0; say('L'); }
      else if (f[0] === 'F') { st.asked = (st.asked || 0) + 1; say('F\t' + (st.front || 'GTA5') + '\tокно'); }
    });
    return true;
  };
  p.stdin.end = () => { st.ended = true; p.exitCode = 0; setImmediate(() => p.emit('exit', 0)); };
  p.kill = () => { p.exitCode = 1; p.emit('exit', 1); };
  st.key = (down) => { st.down = down; if (st.watch) say(down ? 'D' : 'U'); };
  st.crash = () => { p.exitCode = 3; p.emit('exit', 3); };
  say('R');
  return p;
}
// антивирус не дал запустить: Node отдаёт процесс без pid и только «error», «exit» не придёт никогда
function blockedHelper() {
  const p = new EventEmitter();
  p.stdout = new EventEmitter(); p.stdout.setEncoding = () => {}; p.stderr = new EventEmitter();
  p.exitCode = null; p.stdin = new EventEmitter(); p.stdin.write = () => true; p.stdin.end = () => {}; p.kill = () => {};
  setImmediate(() => p.emit('error', new Error('spawn EACCES')));
  return p;
}
function rig(o) {
  o = o || {};
  const st = { sent: [], down: !!o.down, watch: 0, held: 0, spawns: 0 };
  const ev = [];
  const P = makePtt({
    spawn: () => { st.spawns++; if (o.blocked && st.spawns === 1) return blockedHelper(); return Object.assign(fakeHelper(st), { pid: 1 }); },
    overGame: o.overGame, typing: o.typing, frontMax: o.frontMax, log: () => {},
    exe: o.noExe ? path.join(__dirname, 'нет-такого.exe') : __filename,
    waitMax: o.waitMax,
    mic: {
      play: (w) => { ev.push({ t: Date.now(), k: 'play', w }); return Promise.resolve(o.playFail ? { ok: false, error: 'кабель' } : { ok: true, sec: 0.3, routed: true }); },
      stop: () => ev.push({ t: Date.now(), k: 'stop' }),
      beep: (b) => ev.push({ t: Date.now(), k: 'beep:' + b }),
    },
    hud: { show: (x) => ev.push({ t: Date.now(), k: 'hud:' + x.phase, x }), hide: () => ev.push({ t: Date.now(), k: 'hide' }) },
  });
  return { P, st, ev, kinds: () => ev.map((e) => e.k), at: (k) => (ev.find((e) => e.k === k) || {}).t };
}

(async () => {
  console.log('Рация в игре — clean');
  {
    const c = makePtt.clean({});
    ok(c.ptt === 'hint' && c.pttVk === 78 && c.pttKey === 'N', 'по умолчанию — подсказка, N');
    const d = makePtt.clean({ ptt: 'хак', pttVk: 1, pttKey: '   ' });
    ok(d.ptt === 'hint' && d.pttVk === 78 && d.pttKey === 'N', 'неизвестный режим, левая кнопка мыши и пустое имя — отброшены');
    ok(makePtt.clean({ pttVk: 7 }).pttVk === 78 && makePtt.clean({ pttVk: 2 }).pttVk === 78, 'vk 2 и 7 не берутся');
    const e = makePtt.clean({ ptt: 'press', pttVk: 5, pttKey: 'Мышь 4 очень длинное имя клавиши' });
    ok(e.ptt === 'press' && e.pttVk === 5 && e.pttKey.length === 16, 'кнопка мыши 4 и имя до 16 знаков');
    ok(makePtt.MODES.join() === 'hint,toggle,wait,press', 'четыре режима');
  }

  console.log('Открытый микрофон');
  {
    const R = rig();
    const t0 = Date.now();
    const r = await R.P.play('WAV', 0.3, { ptt: 'toggle' });
    ok(r.ok && R.kinds().includes('play') && R.at('play') - t0 < 60, 'фраза сразу');
    ok(!R.kinds().some((k) => k.startsWith('hud:') || k.startsWith('beep')), 'без окошка и щелчков');
    ok(R.st.spawns === 0, 'помощник не запускается');
  }

  console.log('Подсказка (по умолчанию)');
  {
    const R = rig();
    const t0 = Date.now();
    const r = await R.P.play('WAV', 0.3, {});
    ok(r.ok, 'фраза ушла');
    ok(R.kinds()[0] === 'hud:ready' && R.ev[0].x.key === 'N' && R.ev[0].x.lead === makePtt.LEAD, 'сначала «Зажмите N» с отсчётом');
    ok(R.kinds()[1] === 'beep:start', 'щелчок в наушниках');
    ok(R.at('play') - t0 >= makePtt.LEAD - 30, 'фраза — через ' + (R.at('play') - t0) + ' мс (не раньше ' + makePtt.LEAD + ')');
    ok(R.kinds().includes('hud:talk'), 'полоска фразы');
    await wait(300 + 250 + 150);
    ok(R.kinds().includes('beep:end') && R.kinds().includes('hud:done'), 'в конце — щелчок и «Отпустите N»');
    await wait(1000);
    ok(R.kinds()[R.ev.length - 1] === 'hide', 'окошко ушло');
    ok(R.st.spawns === 0, 'помощник не запускался — ничего не читает и не нажимает');
  }
  {
    const R = rig();
    const p = R.P.play('WAV', 0.3, { ptt: 'hint' });
    await wait(300); R.P.cancel();
    const r = await p;
    ok(r.stopped && !R.kinds().includes('play'), '«Стоп» во время отсчёта — фраза не уходит');
    ok(R.kinds().includes('hide'), 'окошко гаснет');
  }
  {
    const R = rig({ playFail: true });
    const r = await R.P.play('WAV', 0.3, { ptt: 'hint' });
    ok(!r.ok && r.error === 'кабель' && R.kinds()[R.ev.length - 1] === 'hide', 'мост не принял звук — ошибка и окошко убрано');
  }
  {
    const R = rig();
    const p1 = R.P.play('A', 0.3, {});
    await wait(200);
    const p2 = R.P.play('B', 0.3, {});
    const r1 = await p1, r2 = await p2;
    ok(r1.stopped && r2.ok && R.ev.filter((e) => e.k === 'play').map((e) => e.w).join() === 'B', 'новая фраза сменяет прежнюю в отсчёте');
    await wait(900);
    ok(R.ev.filter((e) => e.k === 'beep:end').length === 1, 'щелчок конца — один');
  }

  console.log('Нажимать за меня');
  {
    const R = rig();
    const t0 = Date.now();
    const r = await R.P.play('WAV', 0.3, { ptt: 'press', pttVk: 78, pttKey: 'N' });
    ok(r.ok && R.st.sent[0] === 'P\t78', 'помощник зажал N');
    ok(R.at('play') - t0 >= 150, 'фраза — после того, как рация открылась (' + (R.at('play') - t0) + ' мс)');
    ok(R.kinds()[0] === 'hud:press', 'окошко «Protocol держит N»');
    ok(R.st.held === 78, 'пока звучит — клавиша зажата');
    await wait(300 + 250 + 150);
    ok(R.st.held === 0 && R.st.sent.includes('L'), 'после фразы отпущена');
    ok(R.kinds()[R.ev.length - 1] === 'hide', 'окошко ушло');
  }
  {
    const R = rig();
    await R.P.play('WAV', 2, { ptt: 'press', pttVk: 5 });
    await wait(100);
    ok(R.st.held === 5, 'кнопка мыши 4 — зажата');
    R.P.cancel(); await wait(20);
    ok(R.st.held === 0, '«Стоп» посреди фразы — отпущена сразу');
  }
  {
    const R = rig({ playFail: true });
    const r = await R.P.play('WAV', 0.3, { ptt: 'press' });
    await wait(20);
    ok(!r.ok && R.st.held === 0, 'звук не ушёл — клавиша отпущена');
  }
  {
    const R = rig();
    const p = R.P.play('WAV', 0.3, { ptt: 'press' });
    await wait(50); R.P.cancel();
    const r = await p; await wait(20);
    ok(r.stopped && R.st.held === 0 && !R.kinds().includes('play'), '«Стоп» до начала фразы — отпущена, фраза не уходит');
  }
  {
    const R = rig({ noExe: true });
    const r = await R.P.play('WAV', 0.3, { ptt: 'press' });
    ok(!r.ok && /помощник рации/.test(r.error) && !R.kinds().includes('play'), 'нет помощника — понятная ошибка, фразы нет');
  }
  {
    const R = rig();
    await R.P.play('A', 1, { ptt: 'press' });
    await wait(300);
    await R.P.play('B', 0.3, { ptt: 'press' });
    await wait(100);
    ok(R.st.held === 78, 'вторая фраза поверх первой — клавиша не отпускается посреди');
    await wait(600);
    ok(R.st.held === 0, 'после второй — отпущена');
  }

  console.log('Нажимать за меня — только в игре');
  {
    const game = (proc) => proc === 'GTA5';
    const R = rig({ overGame: game, frontMax: 300 }); R.st.front = 'chrome';
    const r = await R.P.play('WAV', 0.3, { ptt: 'press' });
    ok(!r.ok && /впереди не игра/.test(r.error) && !R.st.sent.some((l) => l[0] === 'P') && !R.kinds().includes('play'), 'впереди браузер — клавиша не нажата, фразы нет: ' + r.error);
    const R2 = rig({ overGame: game, frontMax: 2000 }); R2.st.front = 'Protocol'; setTimeout(() => { R2.st.front = 'GTA5'; }, 250);
    const r2 = await R2.P.play('WAV', 0.2, { ptt: 'press' });
    ok(r2.ok && R2.st.sent.some((l) => l[0] === 'P'), 'игра вышла вперёд через 0,25 с — дождались и нажали');
    const R3 = rig({ overGame: game, frontMax: 3000 }); R3.st.front = 'chrome';
    const p3 = R3.P.play('WAV', 0.2, { ptt: 'press' }); await wait(200); R3.P.cancel(); const r3 = await p3;
    ok(r3.stopped && !R3.st.sent.some((l) => l[0] === 'P'), '«Стоп», пока ждали игру, — не нажата');
    let typing = true; const R4 = rig({ overGame: game, typing: () => typing }); const t0 = Date.now(); setTimeout(() => { typing = false; }, 350);
    const r4 = await R4.P.play('WAV', 0.2, { ptt: 'press' });
    ok(r4.ok && R4.at('play') - t0 >= 330, 'макрос пишет в чат — рация ждёт, буква в чат не попадёт (' + (R4.at('play') - t0) + ' мс)');
    const R5 = rig({ overGame: game, blocked: true, frontMax: 300 });
    const r5 = await R5.P.play('WAV', 0.2, { ptt: 'press' }), r6 = await R5.P.play('WAV', 0.2, { ptt: 'press' });
    ok(!r5.ok && /не запустился/.test(r5.error) && r6.ok && R5.st.spawns === 2, 'помощника не дали запустить — ошибка словами, со следующей фразой пробуем снова');
  }

  console.log('Ждать клавишу');
  {
    const R = rig();
    const p = R.P.play('WAV', 0.4, { ptt: 'wait', pttVk: 78 });
    await wait(300);
    ok(R.kinds()[0] === 'hud:wait' && R.kinds().includes('beep:start'), '«Зажмите N» и щелчок');
    ok(!R.kinds().includes('play') && R.st.watch === 78, 'фраза ждёт; помощник смотрит только N');
    ok(!R.st.sent.some((l) => l[0] === 'P'), 'и ничего не нажимает');
    R.st.key(true);
    const r = await p;
    ok(r.ok && R.kinds().includes('play') && R.kinds().includes('hud:talk'), 'зажали — фраза пошла');
    await wait(400 + 250 + 150);
    ok(R.kinds().includes('beep:end') && R.kinds().includes('hud:done'), 'до конца — щелчок и «Отпустите»');
    ok(R.st.watch === 0, 'слежение снято');
    R.st.key(false);
  }
  {
    const R = rig({ down: true });
    const t0 = Date.now();
    const r = await R.P.play('WAV', 0.3, { ptt: 'wait' });
    ok(r.ok && R.at('play') - t0 < 120, 'уже держат — фраза сразу');
  }
  {
    const R = rig();
    const p = R.P.play('WAV', 2, { ptt: 'wait' });
    await wait(50); R.st.key(true); await p;
    await wait(200); R.st.key(false); await wait(50);
    ok(R.kinds().includes('stop') && R.kinds().includes('hud:cut'), 'отпустили посреди — фраза остановлена');
    await wait(2300);
    ok(!R.kinds().includes('beep:end'), 'и щелчка конца нет');
  }
  {
    const R = rig({ waitMax: 300 });
    const r = await R.P.play('WAV', 0.3, { ptt: 'wait', pttKey: 'Мышь 5' });
    ok(!r.ok && /Мышь 5/.test(r.error) && !R.kinds().includes('play'), 'не дождались — фраза не ушла, в тексте — клавиша');
    ok(R.kinds()[R.ev.length - 1] === 'hide' && R.st.watch === 0, 'окошко убрано, слежение снято');
  }
  {
    const R = rig();
    const p = R.P.play('WAV', 0.3, { ptt: 'wait' });
    await wait(100); R.P.cancel();
    const r = await p;
    ok(r.stopped && !R.kinds().includes('play'), '«Стоп» во время ожидания');
  }
  {
    const R = rig();
    const p = R.P.play('WAV', 0.3, { ptt: 'wait' });
    await wait(100); R.st.crash();
    const r = await p;
    ok(!r.ok && /помощник рации/.test(r.error), 'помощник упал — ошибка, а не вечное ожидание');
    const R2 = rig({ noExe: true });
    const r2 = await R2.P.play('WAV', 0.3, { ptt: 'wait' });
    ok(!r2.ok && /помощник рации/.test(r2.error), 'нет помощника — ошибка сразу');
  }

  console.log('Наложение фраз');
  {
    const R = rig();
    await R.P.play('A', 2, { ptt: 'press' });
    await wait(100);
    ok(R.st.held === 78, 'первая — «Нажимать за меня», клавиша зажата');
    const p2 = R.P.play('B', 0.3, { ptt: 'hint' });
    await wait(30);
    ok(R.st.held === 0, 'вторая — в режиме подсказки: клавиша отпущена сразу, рация не висит открытой');
    await p2;
  }
  {
    const R = rig();
    const p1 = R.P.play('A', 1.5, { ptt: 'wait' });
    await wait(50); R.st.key(true); await p1;            // первая звучит, клавиша зажата
    await wait(100);
    R.st.key(false);                                      // отпустили — первая оборвана
    await wait(50);
    const p2 = R.P.play('B', 0.3, { ptt: 'wait' });       // вторая ждёт клавишу
    await wait(200);                                      // первая успела кончиться по своему таймеру? — нет, но её слежение снято
    ok(R.st.watch === 78, 'вторая фраза ждёт — помощник следит за N');
    R.st.key(true);
    const r2 = await Promise.race([p2, wait(1500).then(() => ({ late: true }))]);
    ok(r2 && r2.ok, 'зажали — вторая пошла' + (r2 && r2.late ? ' (не дождалась!)' : ''));
    R.st.key(false);
  }
  {
    // вторая пришла, пока первая звучит: первая, кончаясь, не должна снять слежение у второй
    const R = rig();
    const p1 = R.P.play('A', 0.4, { ptt: 'wait' });
    await wait(50); R.st.key(true); await p1;
    R.st.key(false); await wait(30); R.st.down = false;
    const p2 = R.P.play('B', 0.3, { ptt: 'wait' });
    await wait(400 + 250 + 200);                          // первая точно кончилась
    ok(R.st.watch === 78, 'первая кончилась — слежение у второй осталось');
    R.st.key(true);
    const r2 = await Promise.race([p2, wait(1500).then(() => ({ late: true }))]);
    ok(r2 && r2.ok, 'вторая дождалась клавишу' + (r2 && r2.late ? ' — НЕТ' : ''));
    await wait(900); R.st.key(false);
  }

  console.log('Выход');
  {
    const R = rig();
    await R.P.play('WAV', 5, { ptt: 'press' });
    await wait(30);
    R.P.shutdown(); await wait(30);
    ok(R.st.held === 0 && R.st.ended, 'закрытие Protocol — клавиша отпущена, помощнику закрыт ввод');
  }

  console.log('Настоящий protocol_ptt.exe — только чтение клавиши');
  {
    let exe = null;
    try { exe = require('../tools/build-mouse.js').buildPtt(); } catch (e) {}
    exe = exe && typeof exe === 'string' ? exe : path.join(__dirname, '..', 'mouse', 'protocol_ptt.exe');
    if (!fs.existsSync(exe)) ok(false, 'помощник не собран: ' + exe);
    else {
      const { spawn } = require('child_process');
      const p = spawn(exe, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      const lines = []; let buf = '';
      p.stdout.setEncoding('utf8');
      p.stdout.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(buf.slice(0, i).replace(/\r$/, '')); buf = buf.slice(i + 1); } });
      const t0 = Date.now();
      while (!lines.includes('R') && Date.now() - t0 < 3000) await wait(20);
      ok(lines[0] === 'R', 'готов за ' + (Date.now() - t0) + ' мс');
      p.stdin.write('W\t135\n');                       // F24 — её никто не держит
      const t1 = Date.now();
      while (lines.length < 2 && Date.now() - t1 < 2000) await wait(20);
      ok(lines[1] === 'U', 'состояние клавиши — «отпущена» (' + lines[1] + ')');
      p.stdin.write('H\t135\n'); await wait(150);
      ok(lines[2] === 'H\t0', 'Селектор: «уже отпущена» (' + lines[2] + ')'); lines.splice(2, 1);
      p.stdin.write('S\n');
      p.stdin.write('W\t1\n');                         // левая кнопка мыши — не разрешена, ответа нет
      await wait(200);
      ok(lines.length === 2, 'левая кнопка мыши не принимается');
      const code = await new Promise((res) => { p.on('exit', res); p.stdin.end(); setTimeout(() => res('висит'), 3000); });
      if (code === 'висит') try { p.kill(); } catch (e) {}
      ok(code === 0, 'закрыли ввод — вышел (' + code + ')');
    }
  }

  console.log(bad ? '\nПРОВАЛОВ: ' + bad + ' из ' + n : '\nрация в игре: всё прошло (' + n + ')');
  process.exit(bad ? 1 : 0);
})();

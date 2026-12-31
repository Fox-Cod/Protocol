'use strict';
// Помощник мыши для Селектора (21.12.2026, решение автора): колёсико мыши, зажатое над игрой, открывает Селектор,
// отпущенное — закрывает его (в режиме «Нажать» — ничего). Electron слышит из игры только клавиатурные сочетания, поэтому кнопку мыши
// сообщает маленькая программа mouse/protocol_mouse.exe (исходник рядом с ней): перехват ТОЛЬКО мыши, наружу —
// «нажато» (с тем, чьё окно впереди), «отпущено», а пока колёсико зажато — место курсора и щелчки левой. Клавиш она не слышит;
// Селектор открыли клавишей — спрашивает у Windows про неё одну, зажата ли она ещё (K), и только пока он открыт.
//
// Запущена, только пока Селектору назначено колёсико. Упала — перезапуск через 1, 3, 10 с; пять падений за две
// минуты — больше не поднимаем, пишем в «Отчёт о проблеме» (антивирус мог её закрыть).

const fs = require('fs');

module.exports = function makeMouseHold(d) {
  const { spawn, exe } = d;
  const note = (what, why) => { try { if (d.log) d.log(what, why); } catch (e) {} };
  let proc = null, want = false, ready = false, restartT = null, falls = [], buf = '', why = '', lost = 0;

  function line(s) {
    const f = s.split('\t');
    try {
      if (f[0] === 'R') { ready = true; why = ''; if (d.onReady) d.onReady(); }
      else if (f[0] === 'W') { if (d.onWhose) d.onWhose(f[1] || '', f[2] || ''); }
      else if (f[0] === 'D') d.onDown(f[1] || '', f[2] || '', f[3] || '', f[4] || '');
      else if (f[0] === 'H') {
        // помощник сам ставит перехват заново; в «Отчёт о проблеме» — не больше пяти раз за запуск
        if (lost++ < 5) note('колёсико', +f[1] < 10 ? 'Windows сняла перехват мыши — поставлен заново' : 'мышь двигается, а помощник её не слышит: впереди программа от имени администратора?');
      }
      else if (f[0] === 'U') d.onUp();
      else if (f[0] === 'C') { const x = +f[1], y = +f[2]; if (d.onClick && isFinite(x) && isFinite(y)) d.onClick(x, y); }
      else if (f[0] === 'F') { if (d.onFront) d.onFront(f[1] === '1'); }
      else if (f[0] === 'B') { if (d.onRight) d.onRight(); }
      else if (f[0] === 'K') { if (d.onKeyUp) d.onKeyUp(f[1] === '1'); }
      else if (f[0] === 'M') { const x = +f[1], y = +f[2]; if (isFinite(x) && isFinite(y)) d.onMove(x, y); }
    } catch (e) { note('колёсико: обработка', String(e && e.message || e)); }
  }

  function run() {
    clearTimeout(restartT);
    if (!want || proc) return;
    const path = typeof exe === 'function' ? exe() : exe;
    if (!path || !fs.existsSync(path)) { why = 'нет помощника мыши'; note('колёсико', why + ': ' + (path || '?')); if (d.onFail) d.onFail(why); return; }
    let p;
    try { p = spawn(path, d.args || [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); }
    catch (e) { why = 'помощник мыши не запустился'; note('колёсико', why + ': ' + (e && e.message || e)); if (d.onFail) d.onFail(why); return; }
    proc = p; ready = false; buf = '';
    let err = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const s = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); if (s) line(s); }
      if (buf.length > 4096) buf = '';
    });
    p.stderr.on('data', (c) => { err = (err + c).slice(-300); });
    p.on('error', (e) => { err = (err + ' ' + (e && e.message || e)).slice(-300); if (!p.pid) gone(null); });   // не запустился — «exit» не придёт
    p.stdin.on('error', () => {});
    p.on('exit', (code) => gone(code));
    const gone = (code) => {
      if (proc !== p) return;
      proc = null; ready = false;
      if (d.onGone) { try { d.onGone(); } catch (e) {} }
      if (!want) return;
      const now = Date.now();
      falls = falls.filter((t) => now - t < 120000).concat(now);
      why = 'помощник мыши закрылся' + (code != null ? ' (код ' + code + ')' : '');
      note('колёсико', why + (err ? ': ' + err.trim() : ''));
      if (d.onUp) { try { d.onUp(); } catch (e) {} }   // зажатое колёсико «отпущено»: Селектор не остаётся ждать
      if (falls.length >= 5) { why = 'помощник мыши падает — колёсико выключено до перезапуска Protocol'; note('колёсико', why); if (d.onFail) d.onFail(why); return; }
      restartT = setTimeout(run, [1000, 3000, 10000][Math.min(falls.length - 1, 2)]);
    };
  }

  function start() { want = true; run(); return !!proc; }
  function stop() {
    want = false; clearTimeout(restartT);
    const p = proc; proc = null; ready = false;
    if (!p) return;
    try { p.stdin.end(); } catch (e) {}
    setTimeout(() => { try { if (p.exitCode == null) p.kill(); } catch (e) {} }, 1000);
  }

  // команда помощнику: G — Селектор на экране, щелчки забирать; S — закрыт; P — поставить курсор; F — вывести окно вперёд
  function send(s) {
    if (process.env.PROTOCOL_MOUSE_DRY) { sent.push(s); return; }   // проверки: мышь человека не трогаем
    if (proc) try { proc.stdin.write(s + '\n'); } catch (e) {}
  }
  const sent = [];

  return { send, _sent: sent, start, stop, running: () => !!proc, ready: () => ready, why: () => why, _proc: () => proc };
};

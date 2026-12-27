'use strict';
// Глаза Bodycam (26.12.2026): запускает mouse/protocol_eyes.exe, пока идёт запись и включена «Очевидец» (до вечера 26.12 — «Экран игры»), и отдаёт окну
// прочитанные строки чата и уведомлений. Картинок здесь нет — помощник читает их у себя и сразу выбрасывает; строки никуда не
// пишутся, в «Отчёт о проблеме» попадают только ошибки самого помощника.
// Упал — ещё раз через 2, 5 и 10 с; четыре падения — до следующей записи не поднимаем: запись важнее.
const fs = require('fs');

module.exports = function makeGameEyes(d) {
  const { spawn, exe, send } = d;
  const note = (why) => { try { if (d.log) d.log('Очевидец', why); } catch (e) {} };
  let proc = null, want = false, cfg = { every: 1500, what: 'CN', big: false, video: false }, again = null, falls = 0, buf = '', cur = { N: [], C: [] }, said = '';

  // состояние — для строки в настройках: on (читает), away (игра не впереди), nolang, error
  function state(s, more) { const t = s + (more || ''); if (t === said) return; said = t; send({ state: s, text: more || '' }); }

  function line(s) {
    const f = s.split('\t');
    if (f[0] === 'N' || f[0] === 'C') { if (cur[f[0]].length < 60) cur[f[0]].push(String(f[1] || '').slice(0, 300)); }
    else if (f[0] === '.' && cur[f[1]]) { const l = cur[f[1]]; cur[f[1]] = []; send({ kind: f[1], lines: l, shot: +f[2] || 0, read: +f[3] || 0, at: Date.now() }); }
    else if (f[0] === 'W') state(f[1] === '1' ? 'on' : 'away');
    else if (f[0] === 'R') state('away');
    else if (f[0] === 'E') {
      if (f[1] === 'nolang') { want = false; state('nolang'); }
      else { note(String(f[1] || '').slice(0, 200)); state('error', String(f[1] || '').slice(0, 200)); }
    }
  }

  /** Настройки из окна: как часто (мс), что читать, крупный ли чат, видео ли вместо игры. Чужое и битое — обычные значения. */
  function set(o) {
    o = o && typeof o === 'object' ? o : {};
    const every = Math.round(+o.every);
    cfg = { every: every >= 800 && every <= 10000 ? every : 1500, what: o.what === 'C' || o.what === 'N' ? o.what : 'CN', big: o.big === true, video: o.video === true };
    tell();
  }
  function tell() { if (proc) try { proc.stdin.write('S\t' + cfg.every + '\t' + cfg.what + '\t' + (cfg.big ? 1 : 0) + '\t' + (cfg.video ? 1 : 0) + '\n'); } catch (e) {} }

  function run() {
    clearTimeout(again);
    if (!want || proc) return;
    const file = exe();
    if (!file || !fs.existsSync(file)) { note('нет помощника: ' + (file || '?')); state('error', 'нет файла помощника'); return; }
    let p;
    try { p = spawn(file, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); }
    catch (e) { note('не запустился: ' + (e && e.message || e)); state('error', 'помощник не запустился'); return; }
    p.stdin.on('error', () => {});
    proc = p; buf = ''; cur = { N: [], C: [] };
    tell();
    let over = false;
    const gone = (why) => {
      if (over) return; over = true;
      if (proc !== p) return;
      proc = null;
      if (!want) return;
      note('помощник закрылся: ' + why);
      if (++falls >= 4) { state('error', 'помощник закрывается сам — возможно, мешает антивирус'); return; }
      again = setTimeout(run, [2000, 5000, 10000][falls - 1]);
    };
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (c) => {
      if (proc !== p) return;
      buf += c;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const s = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); if (s) line(s); }
      if (buf.length > 20000) buf = '';
    });
    p.on('error', (e) => gone(String(e && e.message || e)));   // антивирус не дал запустить: «exit» не придёт
    p.on('exit', (code) => gone('код ' + code));
  }

  function start(o) { set(o); if (want && proc) return; want = true; falls = 0; said = ''; run(); }
  function stop() {
    want = false; clearTimeout(again);
    const p = proc; proc = null; said = '';
    if (!p) return;
    try { p.stdin.end(); } catch (e) {}
    setTimeout(() => { try { if (p.exitCode == null) p.kill(); } catch (e) {} }, 800);
  }
  return { start, stop, running: () => !!proc, _line: line };
};

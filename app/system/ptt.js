'use strict';
// Рация в игре для Voice (23.12.2026, решение автора: «пусть пользователи выбирают сами», по умолчанию — подсказка).
// Голос персонажа слышат в игре, только пока открыта рация (по умолчанию N, на удержании). Режим выбирает человек
// в карточке «В голосовой чат игры» → «Рация в игре» (lumenPersona.mic.ptt):
//   hint   — «Подсказка»: окошко вверху экрана — «Зажмите N», через секунду фраза, полоска до конца, «Отпустите N»;
//            щелчок в наушниках в начале и в конце. Protocol ничего не нажимает и ничего не читает.
//   toggle — «Открытый микрофон»: в игре рация «по нажатию», фраза — сразу. Для разговора ИИ.
//   wait   — «Ждать клавишу»: фраза начинается, когда человек зажмёт клавишу рации (до 20 с); отпустил — остановилась.
//            Помощник mouse/protocol_ptt.exe спрашивает у Windows состояние одной этой клавиши.
//   press  — «Нажимать за меня»: помощник сам зажимает клавишу рации на время фразы и отпускает после.
//
//   const P = makePtt({ spawn, exe, args, env, log, mic: {play, stop, beep}, hud: {show, hide} })
//   P.play(wav, sec, cfg) — Promise<{ok, sec, routed} | {ok:false, error|stopped}>; P.cancel(); P.shutdown()

const fs = require('fs');

const MODES = ['hint', 'toggle', 'wait', 'press'];
const LEAD = 1100;          // «Подсказка»: столько ждать после «Зажмите N», прежде чем фраза пойдёт
const PRESS_LEAD = 180;     // «Нажимать за меня»: игре — время открыть рацию
const TAIL = 250;           // после конца фразы — рацию ещё чуть подержать: хвост звука не обрезается
const WAIT_MAX = 20000;     // «Ждать клавишу»: дольше не ждём

function clean(c) {
  const o = c || {};
  const vk = Number(o.pttVk);
  return {
    ptt: MODES.indexOf(o.ptt) >= 0 ? o.ptt : 'hint',
    pttVk: Number.isInteger(vk) && (vk === 4 || vk === 5 || vk === 6 || (vk >= 8 && vk <= 254)) ? vk : 78,
    pttKey: typeof o.pttKey === 'string' && o.pttKey.trim() ? o.pttKey.trim().slice(0, 16) : 'N',
  };
}

module.exports = function makePtt(d) {
  const note = (t) => { try { if (d.log) d.log(t); } catch (e) {} };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let proc = null, buf = '', ls = new Set(), held = false, tok = 0;

  // ── помощник: запускается по первой нужде, живёт до выхода Protocol (или пока не упал) ──
  function exePath() { return typeof d.exe === 'function' ? d.exe() : d.exe; }
  function ensure() {
    if (proc) return proc;
    const p0 = exePath();
    if (!p0 || !fs.existsSync(p0)) { note('нет помощника рации: ' + (p0 || '?')); return null; }
    let p;
    try { p = d.spawn(p0, d.args || [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: d.env || process.env }); }
    catch (e) { note('помощник рации не запустился: ' + (e && e.message || e)); return null; }
    proc = p; buf = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const s = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); if (s) ls.forEach((f) => { try { f(s); } catch (e) {} }); }
      if (buf.length > 4096) buf = '';
    });
    p.stderr.on('data', () => {});
    // не запустился вовсе (заблокировал антивирус) — «exit» не придёт, а помощник считался бы живым до перезапуска Protocol
    p.on('error', (e) => { note('помощник рации: ' + (e && e.message || e)); if (!p.pid) gone(null); });
    p.stdin.on('error', () => {});
    p.on('exit', (code) => gone(code));
    const gone = (code) => {
      if (proc !== p) return;
      proc = null; held = false;
      note('помощник рации закрылся' + (code != null ? ' (код ' + code + ')' : ''));
      ls.forEach((f) => { try { f('EXIT'); } catch (e) {} });
    };
    return p;
  }
  function send(s) { const p = ensure(); if (!p) return false; try { p.stdin.write(s + '\n'); return true; } catch (e) { return false; } }
  // следить за клавишей: cb('D' | 'U' | 'EXIT'); вернуть — «перестать».
  // Помощник следит за одной клавишей, а следящих бывает двое (фраза пришла, пока звучит прежняя): «перестать» уходит
  // помощнику, только когда не следит никто — иначе прежняя фраза, кончаясь, снимала бы слежение у новой, и та ждала бы впустую.
  const watchers = new Set();
  function watch(vk, cb) {
    const f = (s) => { if (s === 'D' || s === 'U' || s === 'EXIT') cb(s); };
    ls.add(f); watchers.add(f);
    // W — каждый раз: помощник отвечает состоянием клавиши сейчас, новому следящему оно нужно сразу
    if (!send('W\t' + vk)) { ls.delete(f); watchers.delete(f); setImmediate(() => cb('EXIT')); return () => {}; }
    return () => { ls.delete(f); if (watchers.delete(f) && !watchers.size) send('S'); };
  }
  // Селектор в режиме «Зажать»: когда отпустят клавишу. cb(true) — отпустили, cb(false) — помощник застал её уже отпущенной.
  // Со слежением рации не пересекается; вернуть — «перестать». Помощника нет — молчание: отпускание услышит само окно.
  function onUp(vk, cb) {
    const f = (s) => { if (s === 'H\t1' || s === 'H\t0') { ls.delete(f); cb(s === 'H\t1'); } else if (s === 'EXIT') ls.delete(f); };
    ls.add(f);
    if (!send('H\t' + vk)) ls.delete(f);
    return () => { if (ls.delete(f) && proc) send('H\t0'); };
  }
  // спросить помощника и дождаться ответа (макросы Селектора, system/macro.js): строка ответа или null
  function ask(s, head, ms) {
    return new Promise((res) => {
      let t = null;
      const fin = (v) => { clearTimeout(t); ls.delete(f); res(v); };
      const f = (l) => { if (l === 'EXIT') fin(null); else if (l.split('\t')[0] === head) fin(l); };
      ls.add(f);
      t = setTimeout(() => fin(null), ms || 1500);
      if (!send(s)) fin(null);
    });
  }
  function press(vk) { held = true; return send('P\t' + vk); }
  function release() { if (!held) return; held = false; send('L'); }

  // ── фраза в игру ──
  // Окошко и щелчки — по жетону фразы: новая фраза или «Стоп» гасят всё от прежней
  function hud(o) { try { if (d.hud) d.hud.show(o); } catch (e) {} }
  function hudOff(my) { if (my === tok) { try { if (d.hud) d.hud.hide(); } catch (e) {} } }
  function beep(kind) { try { if (d.mic.beep) d.mic.beep(kind); } catch (e) {} }

  // Нажать можно только в игре (24.12.2026): разговор ИИ отвечает сам, а человек в это время мог уйти в браузер или
  // Discord — там клавиша рации напечатала бы букву. И не пока макрос пишет в чат. Игра после Alt+Q выходит вперёд не сразу.
  async function mayPress(alive) {
    const until = Date.now() + (d.frontMax || 2500), busyUntil = Date.now() + 20000;
    while (d.typing && d.typing() && alive() && Date.now() < busyUntil) await wait(100);
    while (d.overGame && alive()) {
      const s = await ask('F', 'F', 1500);
      if (s == null) return 'помощник рации не запустился — выберите другой режим рации (Voice → «Рация в игре»)';
      const f = s.split('\t');
      if (d.overGame(f[1] || '', f[2] || '')) return '';
      if (Date.now() > until) return 'впереди не игра — клавишу рации не нажимаю, фраза не прозвучала';
      await wait(80);
    }
    return '';
  }

  async function play(wav, sec, cfg) {
    const c = clean(cfg), my = ++tok, key = c.pttKey;
    // прежняя фраза «Нажимать за меня» держала клавишу, а новая — в другом режиме: отпустить, иначе рация осталась бы открытой
    if (c.ptt !== 'press') release();
    const alive = () => my === tok;
    const ms = Math.max(200, Math.round((Number(sec) || 0) * 1000));
    const ended = (after) => {
      // конец фразы: по времени (звук в кабеле не сообщает о себе быстрее); «Стоп» и новая фраза — по жетону
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (!alive()) { clearInterval(iv); after(false); return; }
        if (Date.now() - t0 >= ms + TAIL) { clearInterval(iv); after(true); }
      }, 50);
    };

    if (c.ptt === 'toggle') {
      hudOff(my);
      return d.mic.play(wav);
    }

    if (c.ptt === 'press') {
      const no = await mayPress(alive);
      if (!alive()) return { ok: false, stopped: true };
      if (no) { release(); hudOff(my); return { ok: false, error: no }; }
      if (!press(c.pttVk)) return { ok: false, error: 'помощник рации не запустился — выберите другой режим рации (Voice → «Рация в игре»)' };
      hud({ phase: 'press', key, sec: ms / 1000 });
      await wait(PRESS_LEAD);
      if (!alive()) { release(); return { ok: false, stopped: true }; }
      const r = await d.mic.play(wav);
      if (!r || !r.ok) { release(); hudOff(my); return r || { ok: false }; }
      // конец — отпустить; «Стоп» отпустил сам (cancel), новая фраза держит клавишу дальше
      ended((done) => { if (done) { release(); hudOff(my); } });
      return r;
    }

    if (c.ptt === 'wait') {
      hud({ phase: 'wait', key, max: d.waitMax || WAIT_MAX });
      beep('start');
      const got = await new Promise((res) => {
        let off = () => {}, t = null, iv = null, fin = false;
        const finish = (x) => { if (fin) return; fin = true; clearTimeout(t); clearInterval(iv); off(); res(x); };
        off = watch(c.pttVk, (ev) => { if (ev === 'D') finish('down'); else if (ev === 'EXIT') finish('fail'); });
        iv = setInterval(() => { if (!alive()) finish('stop'); }, 50);
        t = setTimeout(() => finish('timeout'), d.waitMax || WAIT_MAX);
      });
      if (got !== 'down') {
        hudOff(my);
        if (got === 'stop') return { ok: false, stopped: true };
        return { ok: false, error: got === 'timeout' ? 'не дождался клавиши ' + key + ' — фраза не прозвучала' : 'помощник рации не запустился — выберите другой режим рации (Voice → «Рация в игре»)' };
      }
      const r = await d.mic.play(wav);
      if (!r || !r.ok) { hudOff(my); return r || { ok: false }; }
      hud({ phase: 'talk', key, sec: ms / 1000 });
      // отпустил клавишу посреди фразы — фраза останавливается (в игре её всё равно уже не слышно)
      let cut = false;
      const off = watch(c.pttVk, (ev) => { if (ev === 'U' && alive() && !cut) { cut = true; d.mic.stop(); hud({ phase: 'cut', key }); setTimeout(() => hudOff(my), 1200); } });
      ended((done) => { off(); if (done && !cut) { beep('end'); hud({ phase: 'done', key }); setTimeout(() => hudOff(my), 900); } else if (!done) hudOff(my); });
      return r;
    }

    // hint — по умолчанию
    hud({ phase: 'ready', key, lead: LEAD });
    beep('start');
    const t0 = Date.now();
    while (Date.now() - t0 < LEAD) { await wait(50); if (!alive()) { hudOff(my); return { ok: false, stopped: true }; } }
    const r = await d.mic.play(wav);
    if (!r || !r.ok) { hudOff(my); return r || { ok: false }; }
    hud({ phase: 'talk', key, sec: ms / 1000 });
    ended((done) => { if (done) { beep('end'); hud({ phase: 'done', key }); setTimeout(() => hudOff(my), 900); } else hudOff(my); });
    return r;
  }

  // «Стоп»: фраза и окошко гаснут, зажатая клавиша отпускается
  function cancel() { tok++; release(); try { if (d.hud) d.hud.hide(); } catch (e) {} }
  function shutdown() { cancel(); const p = proc; proc = null; if (p) { try { p.stdin.end(); } catch (e) {} setTimeout(() => { try { if (p.exitCode == null) p.kill(); } catch (e) {} }, 800); } }

  return { play, cancel, shutdown, watch, onUp, ask, press, release, running: () => !!proc, held: () => held };
};
module.exports.clean = clean;
module.exports.MODES = MODES;
module.exports.LEAD = LEAD;

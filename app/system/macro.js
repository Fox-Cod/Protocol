'use strict';
// Макросы Селектора (24.12.2026, просьба автора): строки в чат игры по порядку — «/me достал паспорт», «/do …», «/f …».
// Команды — любые, какие напишет человек: Protocol их не разбирает. Строка: клавиша чата → текст → Enter → пауза.
//
// Нажимает тот же помощник, что у рации (mouse/protocol_ptt.exe), и только после щелчка по макросу в Селекторе.
// Главная опасность — напечатать не туда: Enter в чужом окне отправил бы строку в переписку. Поэтому перед клавишей чата,
// перед текстом и перед Enter спрашивается, чьё окно впереди; не игра — макрос останавливается. Клавиши, которые человек
// держит (Alt селектора, W), попали бы в чат — ждём, пока отпустит.
//
//   const M = makeMacro({ ask(line, head, ms), overGame(proc, title), clipboard, hud, esc: { on(cb), off() }, log })
//   M.set(raw); M.list(); M.run(id) — Promise<{ok}|{ok:false, stopped|error}>; M.cancel()

const LOOK = require('../ui/selector_look.js');

const LIST_MAX = 30, LINES_MAX = 12, TEXT_MAX = 250, WAIT_MAX = 60;
const OPEN_MS = 220;        // чат открывается не мгновенно
const SEND_MS = 90;         // текст дошёл — потом Enter
const FRONT_MS = 2500;      // столько ждать, пока игра станет активной после Селектора
const KEYS_MS = 10000;      // столько ждать, пока человек отпустит клавиши

function line(x) {
  const t = String((x && x.t) == null ? '' : x.t).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, TEXT_MAX).trim();
  const w = Number(x && x.wait);
  return { t, wait: isFinite(w) ? Math.max(0.3, Math.min(WAIT_MAX, w)) : 1.5 };
}
function clean(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}, seen = new Set();
  const vk = Number(r.chat && r.chat.vk);
  const good = Number.isInteger(vk) && vk >= 8 && vk <= 254;
  return {
    chat: { vk: good ? vk : 84, key: good && r.chat.key ? String(r.chat.key).slice(0, 16) : 'T' },
    how: r.how === 'paste' ? 'paste' : 'type',
    list: (Array.isArray(r.list) ? r.list : []).filter((m) => {
      if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !/^[a-z0-9]{1,24}$/i.test(m.id) || seen.has(m.id)) return false;
      seen.add(m.id); return true;
    }).slice(0, LIST_MAX).map((m) => ({
      id: m.id,
      name: String(m.name || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Макрос',
      icon: LOOK.MACRO_ICONS.includes(m.icon) ? m.icon : 'chat',
      color: LOOK.isHex(m.color) ? m.color : '',
      lines: (Array.isArray(m.lines) ? m.lines : []).slice(0, LINES_MAX).map(line).filter((l) => l.t),
    })),
  };
}

module.exports = function makeMacro(d) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let cfg = clean(null), tok = 0, busy = false;
  const hud = (o) => { try { d.hud.show(o); } catch (e) {} };

  async function front() {
    const s = await d.ask('F', 'F', 1500);
    if (s == null) return null;   // помощник не ответил
    const f = s.split('\t');
    return !!d.overGame(f[1] || '', f[2] || '');
  }

  async function go(m, my) {
    const alive = () => my === tok;
    const nap = async (ms) => { const t = Date.now() + ms; while (alive() && Date.now() < t) await sleep(Math.min(40, Math.max(1, t - Date.now()))); return alive(); };
    const STOP = { ok: false, stopped: true };
    const bad = (error) => ({ ok: false, error });
    const HELP = 'помощник клавиш не запустился — возможно, его закрыл антивирус';
    const AWAY = 'впереди не игра — остановлено, чтобы не написать в чужое окно';
    const n = m.lines.length, c = cfg;

    // Селектор только что ушёл — игра становится активной не сразу
    for (const t0 = Date.now(); ;) {
      const g = await front();
      if (!alive()) return STOP;
      if (g == null) return bad(HELP);
      if (g) break;
      if (Date.now() - t0 > FRONT_MS) return bad(AWAY);
      await nap(80);
    }
    for (let i = 0; i < n; i++) {
      const l = m.lines[i];
      hud({ phase: 'macro', name: m.name, i: i + 1, n, text: l.t });
      let told = false;
      for (const t0 = Date.now(); ;) {
        const s = await d.ask('N', 'N', 1500);
        if (!alive()) return STOP;
        if (s == null) return bad(HELP);
        if (s === 'N\t0') break;
        if (Date.now() - t0 > KEYS_MS) return bad('клавиши так и не отпустили — остановлено');
        if (!told && Date.now() - t0 > 400) { told = true; hud({ phase: 'macro-keys', name: m.name }); }
        await nap(60);
      }
      if (told) hud({ phase: 'macro', name: m.name, i: i + 1, n, text: l.t });
      // буфер запоминается до открытия чата: чтение не мгновенно, а чат в это время уже ждал бы текста
      const paste = c.how === 'paste', back = paste ? await d.clipboard.save() : null;
      if (!(await front())) return alive() ? bad(AWAY) : STOP;
      if (!alive()) return STOP;
      if (await d.ask('K\t' + c.chat.vk, 'K', 1500) == null) return bad(HELP);
      if (!(await nap(OPEN_MS))) return STOP;
      if (paste) {
        let r = null, g = false, held = '';
        try {
          await d.clipboard.text(l.t);
          g = await front();   // после буфера: пока он писался, окно могло смениться
          if (g && alive()) { r = await d.ask('V', 'V', 1500); await sleep(160); }   // игра читает буфер не сразу
        } catch (e) { held = 'буфер обмена занят другой программой — попробуйте ещё раз или выберите «По буквам»'; }
        await d.clipboard.restore(back);   // в любом случае, даже после «Стоп»
        if (!alive()) return STOP;
        if (held) return bad(held);
        if (!g) return bad(AWAY);
        if (r == null) return bad(HELP);
      } else {
        if (!(await front())) return alive() ? bad(AWAY) : STOP;
        if (!alive()) return STOP;
        const r = await d.ask('T\t' + Buffer.from(l.t, 'utf8').toString('base64'), 'T', 8000);
        if (r == null) return bad(HELP);
        if (r !== 'T\t1') return bad(AWAY);   // окно сменилось посреди строки
      }
      if (!(await nap(SEND_MS))) return STOP;
      if (!(await front())) return alive() ? bad(AWAY) : STOP;
      if (!alive()) return STOP;
      if (await d.ask('K\t13', 'K', 1500) == null) return bad(HELP);
      if (i < n - 1 && !(await nap(l.wait * 1000))) return STOP;
    }
    return { ok: true };
  }

  async function run(id) {
    const m = cfg.list.find((x) => x.id === id);
    if (!m || !m.lines.length) { if (d.log) d.log('макрос не найден или пуст'); return { ok: false, error: 'макрос пуст' }; }
    const my = ++tok;
    // прежний макрос увидит новый жетон и остановится; дождаться, иначе две строки смешались бы в одном поле чата
    for (let i = 0; busy && i < 250; i++) await sleep(40);
    if (my !== tok) return { ok: false, stopped: true };
    busy = true;
    try { d.esc.on(cancel); } catch (e) {}
    let r;
    try { r = await go(m, my); } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    busy = false;
    if (my === tok) { try { d.esc.off(); } catch (e) {} }
    // чем кончилось — в настройки: в игре окошко легко пропустить
    if (d.done && !r.stopped) { try { d.done(r); } catch (e) {} }
    if (r.error && d.log) { try { d.log(r.error); } catch (e) {} }   // без текста макроса
    if (r.ok) hud({ phase: 'macro-done', name: m.name });
    else if (r.error) hud({ phase: 'macro-err', name: m.name, error: r.error });
    if (my === tok) setTimeout(() => { if (my === tok) { try { d.hud.hide(); } catch (e) {} } }, r.error ? 4000 : 900);
    return r;
  }
  function cancel() {
    if (!busy) return;
    tok++;
    try { d.esc.off(); } catch (e) {}
    try { d.hud.hide(); } catch (e) {}
  }
  return { set: (raw) => { cfg = clean(raw); }, list: () => cfg.list, cfg: () => cfg, run, cancel, busy: () => busy };
};
module.exports.clean = clean;

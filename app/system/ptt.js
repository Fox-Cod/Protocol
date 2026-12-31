'use strict';
// Рация в игре для Voice (23.12.2026, решение автора: «пусть пользователи выбирают сами», по умолчанию — подсказка).
// Голос персонажа слышат в игре, только пока открыта рация (по умолчанию N, на удержании). Режим выбирает человек
// в карточке «В голосовой чат игры» → «Рация в игре» (lumenPersona.mic.ptt):
//   hint   — «Подсказка»: окошко вверху экрана — «Зажмите N», через секунду фраза, полоска до конца, «Отпустите N»;
//            щелчок в наушниках в начале и в конце.
//   toggle — «Открытый микрофон»: в игре рация «по нажатию», фраза — сразу. Для разговора ИИ.
// Клавишу рации Protocol не нажимает и не читает. Режимы «Ждать клавишу» и «Нажимать за меня» убраны в 6.4.1 (31.12.2026) вместе с
// помощником protocol_ptt.exe: антивирусы принимали его за вредный. Выбравшие их получают «Подсказку» (clean).
//
//   const P = makePtt({ mic: {play, stop, beep}, hud: {show, hide} })
//   P.play(wav, sec, cfg) — Promise<{ok, sec, routed} | {ok:false, error|stopped}>; P.cancel(); P.shutdown()

const MODES = ['hint', 'toggle'];
const LEAD = 1100;          // «Подсказка»: столько ждать после «Зажмите N», прежде чем фраза пойдёт
const TAIL = 250;           // после конца фразы — рацию ещё чуть подержать: хвост звука не обрезается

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
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let tok = 0;

  // Окошко и щелчки — по жетону фразы: новая фраза или «Стоп» гасят всё от прежней
  function hud(o) { try { if (d.hud) d.hud.show(o); } catch (e) {} }
  function hudOff(my) { if (my === tok) { try { if (d.hud) d.hud.hide(); } catch (e) {} } }
  function beep(kind) { try { if (d.mic.beep) d.mic.beep(kind); } catch (e) {} }

  async function play(wav, sec, cfg) {
    const c = clean(cfg), my = ++tok, key = c.pttKey;
    const alive = () => my === tok;
    const ms = Math.max(200, Math.round((Number(sec) || 0) * 1000));

    if (c.ptt === 'toggle') { hudOff(my); return d.mic.play(wav); }

    hud({ phase: 'ready', key, lead: LEAD });
    beep('start');
    const t0 = Date.now();
    while (Date.now() - t0 < LEAD) { await wait(50); if (!alive()) { hudOff(my); return { ok: false, stopped: true }; } }
    const r = await d.mic.play(wav);
    if (!r || !r.ok) { hudOff(my); return r || { ok: false }; }
    hud({ phase: 'talk', key, sec: ms / 1000 });
    // конец фразы: по времени (звук в кабеле не сообщает о себе быстрее); «Стоп» и новая фраза — по жетону
    const t1 = Date.now();
    const iv = setInterval(() => {
      if (!alive()) { clearInterval(iv); return; }
      if (Date.now() - t1 < ms + TAIL) return;
      clearInterval(iv); beep('end'); hud({ phase: 'done', key }); setTimeout(() => hudOff(my), 900);
    }, 50);
    return r;
  }

  // «Стоп»: фраза и окошко гаснут
  function cancel() { tok++; try { if (d.hud) d.hud.hide(); } catch (e) {} }

  return { play, cancel, shutdown: cancel };
};
module.exports.clean = clean;
module.exports.MODES = MODES;
module.exports.LEAD = LEAD;

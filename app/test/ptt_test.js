'use strict';
// Рация в игре для Voice (system/ptt.js): подсказка и открытый микрофон.
const makePtt = require('../system/ptt.js');

let bad = 0, n = 0;
const ok = (c, t) => { n++; if (c) console.log('  ✓ ' + t); else { bad++; console.log('  ✗ ' + t); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function rig(o) {
  o = o || {};
  const ev = [];
  const P = makePtt({
    mic: {
      play: (w) => { ev.push({ t: Date.now(), k: 'play', w }); return Promise.resolve(o.playFail ? { ok: false, error: 'кабель' } : { ok: true, sec: 0.3, routed: true }); },
      stop: () => ev.push({ t: Date.now(), k: 'stop' }),
      beep: (b) => ev.push({ t: Date.now(), k: 'beep:' + b }),
    },
    hud: { show: (x) => ev.push({ t: Date.now(), k: 'hud:' + x.phase, x }), hide: () => ev.push({ t: Date.now(), k: 'hide' }) },
  });
  return { P, ev, kinds: () => ev.map((e) => e.k), at: (k) => (ev.find((e) => e.k === k) || {}).t };
}

(async () => {
  console.log('Рация в игре — clean');
  {
    const c = makePtt.clean({});
    ok(c.ptt === 'hint' && c.pttVk === 78 && c.pttKey === 'N', 'по умолчанию — подсказка, N');
    const d = makePtt.clean({ ptt: 'хак', pttVk: 1, pttKey: '   ' });
    ok(d.ptt === 'hint' && d.pttVk === 78 && d.pttKey === 'N', 'неизвестный режим, левая кнопка мыши и пустое имя — отброшены');
    ok(makePtt.clean({ pttVk: 7 }).pttVk === 78 && makePtt.clean({ pttVk: 2 }).pttVk === 78, 'vk 2 и 7 не берутся');
    const e = makePtt.clean({ ptt: 'toggle', pttVk: 5, pttKey: 'Мышь 4 очень длинное имя клавиши' });
    ok(e.ptt === 'toggle' && e.pttVk === 5 && e.pttKey.length === 16, 'кнопка мыши 4 и имя до 16 знаков');
    ok(makePtt.MODES.join() === 'hint,toggle' && makePtt.clean({ ptt: 'press' }).ptt === 'hint' && makePtt.clean({ ptt: 'wait' }).ptt === 'hint', 'два режима; убранные «Нажимать за меня» и «Ждать клавишу» — «Подсказка»');
  }

  console.log('Открытый микрофон');
  {
    const R = rig();
    const t0 = Date.now();
    const r = await R.P.play('WAV', 0.3, { ptt: 'toggle' });
    ok(r.ok && R.kinds().includes('play') && R.at('play') - t0 < 60, 'фраза сразу');
    ok(!R.kinds().some((k) => k.startsWith('hud:') || k.startsWith('beep')), 'без окошка и щелчков');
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

  console.log(bad ? '\nПРОВАЛОВ: ' + bad + ' из ' + n : '\nрация в игре: всё прошло (' + n + ')');
  process.exit(bad ? 1 : 0);
})();

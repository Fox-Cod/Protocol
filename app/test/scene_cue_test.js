/** Bodycam без окна: что и когда показывает подсказка и середина Селектора (ui/scene_cue.js).  node test/scene_cue_test.js */
'use strict';
const SC = require('../ui/scene_cue.js');
let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
const T0 = 1e12;
const base = (o) => Object.assign({ wall: T0, running: true, starting: false, next: { id: 'cuff', title: 'Наденьте наручники', stage: 1, stages: 9, ref: 'ПК ст.22', lines: [] },
  stages: [{ id: 'cuff', status: 'pending' }, { id: 'mir', status: 'pending' }], timers: [], missed: [], questions: [], warns: [] }, o);
const kinds = (a) => a.map((x) => x.k).join();

{ const c = SC.cue();
  ok(c.view(null, T0).length === 0 && c.view(base({ running: false }), T0).length === 0, 'записи нет — пусто');
  ok(/запускается/.test(c.view(base({ running: false, starting: true }), T0)[0].t), 'запуск — видно, что запускается');
  ok(/45%/.test(c.view(base({ starting: true, download: { label: 'GigaAM', pct: 45, got: '100 МБ', total: '220 МБ' } }), T0)[0].t), 'скачивается модель — процент');
  ok(c.view(base(), T0 + 1000).length === 0, 'обычный этап — на экране ничего');
  const rd = base({ next: { id: 'mir', title: 'Зачитайте права', ref: 'ПК ст.17', lines: ['Вы имеете право хранить молчание', 'Вы имеете право на адвоката.'] } });
  const r = c.view(rd, T0 + 2000);
  ok(kinds(r) === 'read' && r[0].a === 'Вы имеете право хранить молчание. Вы имеете право на адвоката.', 'этап прав — текст прав одним абзацем');
  ok(kinds(c.view(rd, T0 + 600000)) === 'read', 'права держатся, пока этап не отмечен');
  ok(c.view(base(), T0 + 601000).length === 0, 'этап отметили — текст ушёл');
}
{ const c = SC.cue(), q = { quiet: true, eyes: { id: T0 + 900, text: 'обыск' }, questions: [{ id: 'q', text: 'Кто вы?', answer: 'Офицер.' }], next: { id: 'mir', title: 'Права', lines: ['Вы имеете право хранить молчание'] }, timers: [{ id: 'call', left: 20, minutes: 5 }] };
  ok(c.view(base(Object.assign({ starting: true }, q)), T0).length === 0 && c.view(base(q), T0 + 1000).length === 0 && SC.dot(base(q)) === 'rec', 'подсказки поверх игры выключены — пусто, точка записи остаётся');
  ok(kinds(c.view(base(Object.assign({}, q, { fault: 'микрофон закрыт' })), T0 + 2000)) === 'bad', '«не слышит» — всё равно видно');
  ok(kinds(c.view(base(Object.assign({}, q, { quiet: false })), T0 + 3000)) === 'info,time,ask,read', 'включили посреди записи — снова всё');
  c.view(base(q), T0 + 4000); ok(c.view(base(Object.assign({}, q, { running: false })), T0 + 5000).length === 0, 'и после «Стоп» — ничего');
}
{ const c = SC.cue(); c.view(base(), T0); const at = (ms, back) => c.view(base({ eyes: { id: T0 + 1000, text: 'наручники надеты', back } }), T0 + ms);
  ok(at(1500, 'Alt+Shift+E').map((x) => x.t + '|' + x.s).join() === 'Отмечено: наручники надеты|ошибка — Alt+Shift+E' && at(1500, '')[0].s === '' && !at(6500, '').length, '«Очевидец» отметил — на 5 секунд и чем снять');
}
{ const c = SC.cue(); c.view(base(), T0);
  const q = { id: 'q1', who: 'Адвокат', text: 'Когда зачитали права?', answer: 'Права зачитаны в 21:34.', aiState: 'wait' };
  const at = (x, ms) => c.view(base({ questions: [x], wall: T0 + ms }), T0 + ms);
  ok(at(q, 1000)[0].a === q.answer && at(q, 1000)[0].src === 'wait', 'вопрос адвоката — сразу ответ по записи');
  ok(at(q, 14000).length === 1 && at(q, 17000).length === 0, 'прочли — вопрос ушёл сам');
  const q2 = Object.assign({}, q, { ai: 'Права зачитаны в 21:34, задержанный подтвердил, что они ему понятны.', aiState: 'ready' });
  ok(at(q2, 18000).length === 1 && at(q2, 18000)[0].a === q2.ai, 'пришёл ответ ИИ — показан снова');
  ok(at(q2, 60000).length === 0, 'и тоже уходит');
  ok(at({ id: 'q2', who: '', text: 'Где ордер?', answer: '' }, 61000)[0].t === '«Где ордер?»', 'новый вопрос — новая строка');
  { const l = at({ id: 'q3', who: 'Адвокат', text: 'Когда моему клиенту зачитали права и почему он до сих пор стоит в наручниках у машины.', answer: 'x' }, 62000)[0];
    ok(l.who === 'Адвокат' && l.t.length <= 72 && /…»$/.test(l.t), 'длинная реплика — одной строкой: ' + l.t); }
}
{ const tm = (left, min, o) => base({ timers: [Object.assign({ id: 'detention', title: 'Срок задержания', minutes: min, left, ref: 'ПК ст.20' }, o)] });
  const see = (d, now) => SC.cue().view(d, now || T0);
  ok(see(tm(1200, 60)).length === 0, 'до конца срока далеко — молчит');
  ok(see(tm(295, 60))[0].v === '4:55', 'осталось 5 минут — предупреждение');
  ok(see(tm(200, 60)).length === 0, 'предупредили — снова пусто');
  ok(see(tm(40, 60))[0].v === '0:40', 'последняя минута — на виду');
  ok(see(tm(40, 60), T0 + 10000)[0].v === '0:30', 'часы идут и без новой сводки');
  ok(see(tm(-5, 60))[0].k === 'over' && see(tm(-20, 60)).length === 0, 'истёк — сказал и ушёл');
  ok(see(tm(30, 60, { paused: true }), T0 + 60000).length === 0, 'срок стоит — не пугает');
  ok(SC.timers(tm(30, 60, { paused: true }), T0 + 60000)[0].left === 30, 'и в Селекторе не убывает');
  ok(see(tm(170, 3)).length === 0 && see(tm(30, 3)).length === 1, 'короткий срок (3 мин) — в последнюю пятую часть');
}
{ const c = SC.cue(), w = base({ warns: ['голоса других игроков не слышны: ваших — 4'] }), w2 = base({ warns: ['голоса других игроков не слышны: ваших — 9'] });
  ok(kinds(c.view(w, T0)) === 'bad' && c.view(w2, T0 + 20000).length === 0, '«Не слышу» — 15 с, а не всё время (число внутри не считается новым)');
  ok(SC.dot(w) === 'warn' && SC.dot(base()) === 'rec' && SC.dot(base({ running: false, starting: true })) === 'boot' && SC.dot(base({ running: false })) === '', 'точка: пишет, не слышит, запуск, нет записи');
}
{ const c = SC.cue(); c.view(base(), T0);
  const st = base({ running: false, detainedAt: '21:30:10', stages: [{ status: 'done' }, { status: 'manual' }, { status: 'pending' }] });
  ok(/этапов 2 из 3/.test(c.view(st, T0 + 1000)[0].s), 'остановили — короткий итог');
  ok(c.view(st, T0 + 8000).length === 0, 'и пусто');
}
{ const f = SC.forSelector(base({ missed: [{ title: 'Удостоверение' }], next: { id: 'mir', title: 'Зачитайте права', stage: 2, stages: 9, ref: 'ПК ст.17' }, stages: [{ id: 'cuff', status: 'done' }, { id: 'mir', status: 'pending' }] }));
  ok(f.title === 'Зачитайте права' && f.stage === 2 && f.dots.join() === 'on,cur' && f.missed[0] === 'Удостоверение', 'Селектор: этап, полоска, не прозвучавшее');
  ok(SC.forSelector(base({ running: false })) === null, 'Селектор: записи нет — середина пустая, как была');
}
console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'подсказка Bodycam: всё в порядке');
process.exit(bad ? 1 : 0);

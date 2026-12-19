// Конец голосового вопроса (ask_listen.js): паузы не обрывают фразу.
const A = require('../ui/ask_listen.js');
let n = 0, bad = 0;
const ok = (c, w) => { n++; if (!c) { bad++; console.log('  ПРОВАЛ  ' + w); } else console.log('  ок      ' + w); };
const FR = 2048 / 48000;
// куски [секунд, громкость]; речь — слоги с провалами, как живая
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function run(pause, parts, noise) {
  const e = A.make(pause); let t = 0, left = 1;
  for (const [sec, lvl] of parts.concat([[30, 0]])) {
    for (const end = t + sec; t < end;) {
      t += FR;
      const syl = lvl && Math.sin(t * 2 * Math.PI * 4) > -0.6 ? lvl * (0.5 + rnd() * 0.5) : 0;
      const r = e.step(Math.max(syl, noise * (0.8 + rnd() * 0.4)), t);
      left = Math.min(left, r.left);
      if (r.stop) return { stop: r.stop, t, left, keep: e.keepSec(t) };
    }
  }
  return { stop: 'нет', t };
}
const near = (a, b, d) => Math.abs(a - b) <= d;
for (const noise of [0.0005, 0.003, 0.008]) {
  const w = ' (фон ' + noise + ')';
  let r = run('normal', [[0.5, 0], [1.5, 0.08], [1.5, 0], [1.5, 0.08]], noise);
  ok(r.stop === 'done' && near(r.t, 5 + 2.2, 0.35), 'пауза 1,5 с посреди вопроса не обрывает' + w + ' — ' + r.t.toFixed(1) + ' с');
  ok(near(r.keep, 5.5, 0.35), 'лишняя тишина в конце не уходит на распознавание' + w);
  r = run('normal', [[2, 0.08], [1.5, 0], [1.5, 0.08]], noise);
  ok(r.stop === 'done' && near(r.t, 5 + 2.2, 0.35), 'заговорил сразу, без тишины в начале' + w + ' — ' + r.t.toFixed(1) + ' с');
  r = run('normal', [[0.5, 0], [1.5, 0.08], [2.5, 0.03]], noise);
  ok(r.t > 4.4, 'тихий конец фразы — ещё речь' + w);
}
let r = run('short', [[0.5, 0], [2, 0.08]], 0.002); ok(near(r.t, 2.5 + 1.2, 0.3), 'короткая пауза — 1,2 с');
r = run('long', [[0.5, 0], [2, 0.08], [3, 0], [1, 0.08]], 0.002); ok(near(r.t, 6.5 + 3.5, 0.3), 'длинная — терпит 3 с');
r = run('чужое', [[0.5, 0], [2, 0.08]], 0.002); ok(near(r.t, 2.5 + 2.2, 0.3), 'неизвестное значение — обычная');
r = run('normal', [], 0.002); ok(r.stop === 'silence' && near(r.t, 6, 0.1), 'никто не говорил — «не услышал» через 6 с');
r = run('normal', [[40, 0.08]], 0.002); ok(r.stop === 'done' && near(r.t, 20, 0.1), 'потолок 20 с');
r = run('normal', [[0.5, 0], [2, 0.08]], 0.002); ok(r.left < 0.1, 'отсчёт доходит до конца');
// 20 с звука (16 кГц, int16, base64) проходят предел main.js и службы
const main = require('fs').readFileSync(require('path').join(__dirname, '../main.js'), 'utf8');
const svc = require('fs').readFileSync(require('path').join(__dirname, '../voice/protocol_voice.py'), 'utf8');
ok(A.MAX * 16000 * 2 * 4 / 3 < +/pcm\.length > (\d+)/.exec(main)[1], 'длина вопроса — в пределе main.js');
ok(A.MAX < +/MAX_SEC = (\d+)/.exec(svc)[1], 'и в пределе службы');
console.log(bad ? 'ПРОВАЛОВ: ' + bad + ' из ' + n : 'всё ок: ' + n);
process.exit(bad ? 1 : 0);

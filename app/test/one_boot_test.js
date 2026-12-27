'use strict';
// node test/one_boot_test.js — служба распознавания поднимается одна, сколько бы её ни звали (system/one_boot.js)
const assert = require('assert');
const oneBoot = require('../system/one_boot.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const ok = (t) => { n++; console.log('  ✓ ' + t); };
(async () => {
  let runs = 0, held = false, alive = 0;
  let ensure = oneBoot(async () => { runs++; await wait(30); alive++; return { ok: true, run: runs }; }, () => held);
  const [a, b, c] = await Promise.all([ensure(), ensure(), wait(10).then(ensure)]);
  assert.deepStrictEqual([runs, alive, a.run, b.run, c.run], [1, 1, 1, 1, 1]); ok('три зова во время запуска — одна служба, ответ у всех один');
  assert.strictEqual((await ensure()).run, 2); ok('запуск закончен — следующий зов проверяет службу заново');
  held = true; runs = 0;
  assert.strictEqual(await ensure(), null); assert.strictEqual(runs, 0); ok('ставятся файлы среды — не поднимается');
  held = false;
  ensure = oneBoot(async () => { const k = ++runs; await wait(20); return k === 1 ? null : { ok: true, run: k }; }, () => held);
  const r = await Promise.all([ensure(), ensure(), ensure()]);
  assert.strictEqual(r[0], null); assert.deepStrictEqual([r[1].run, r[2].run, runs], [2, 2, 2]); ok('первый запуск отменили — ждавшие пробуют сами, и снова одним запуском');
  ensure = oneBoot(async () => { runs++; await wait(5); return null; }, () => held);
  runs = 0;
  assert.deepStrictEqual(await Promise.all([ensure(), ensure(), ensure()]), [null, null, null]); assert.strictEqual(runs, 3); ok('служба не встаёт — ответ «нет», без бесконечных попыток');
  ensure = oneBoot(async () => { throw new Error('x'); }, () => held);
  await assert.rejects(ensure()); await assert.rejects(ensure()); ok('ошибка запуска не оставляет зов висеть');
  console.log('все ' + n + ' проверок пройдены');
})().catch((e) => { console.error(e); process.exit(1); });

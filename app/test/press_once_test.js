'use strict';
// node test/press_once_test.js — зажатая глобальная клавиша срабатывает один раз (system/press_once.js)
const assert = require('assert');
const once = require('../system/press_once.js');
let n = 0;
// время — своё: нажатия в times (мс), ответ — когда действие выполнилось
function play(times) {
  let t = 0, q = [], id = 0; const did = [];
  const clock = { now: () => t, set: (f, ms) => { q.push({ id: ++id, at: t + ms, f }); return id; }, clear: (i) => { q = q.filter((x) => x.id !== i); } };
  const press = once(() => did.push(t), clock);
  const till = (to) => { for (;;) { const x = q.filter((y) => y.at <= to).sort((a, b) => a.at - b.at)[0]; if (!x) break; q = q.filter((y) => y !== x); t = x.at; x.f(); } t = to; };
  times.forEach((x) => { till(x); press(); });
  till(t + 5000);
  return did;
}
// зажали в момент at на len мс: повторы через delay, дальше каждые every
const hold = (at, len, delay, every) => { const r = [at]; for (let x = delay; x <= len; x += every) r.push(at + x); return r; };
const ok = (name, got, want) => { assert.deepStrictEqual(got.length, want, name + ': сработало ' + got.length + ' (' + got + ')'); n++; console.log('  ✓ ' + name); };
ok('одно нажатие', play([10000]), 1);
assert.strictEqual(play([10000])[0], 10000); n++;                         // без задержки
for (const [d, e] of [[250, 33], [500, 33], [500, 90], [1000, 33], [500, 120]]) ok('держат 3 с (повтор через ' + d + ' мс, шаг ' + e + ')', play(hold(10000, 3000, d, e)), 1);
ok('два нажатия через 0,3 с', play([10000, 10300]), 2);
ok('четыре нажатия через 0,4 с', play([10000, 10400, 10800, 11200]), 4);
ok('два нажатия через 5 с', play([10000, 15000]), 2);
ok('подержали, отпустили, через 0,5 с нажали', play(hold(10000, 1500, 500, 33).concat([12000])), 2);
ok('держат дважды', play(hold(10000, 1500, 500, 33).concat(hold(13000, 1500, 500, 33))), 2);
const f = () => {}; assert.strictEqual(once(f), once(f)); assert.strictEqual(once(once(f)), once(f)); n++;
console.log('все ' + n + ' проверок пройдены');

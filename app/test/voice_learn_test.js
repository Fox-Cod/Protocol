/**
 * Свои фразы Bodycam и итог после записи: voice_learn.js, brain.teach / teachArticle / markLate (27.12.2026).
 *   npm run test:learn     (фразы придуманы, живых записей здесь нет)
 */
'use strict';
const fs = require('fs'), path = require('path');
const VL = require('../bodycam/voice_learn.js'), VB = require('../bodycam/voice_brain.js');
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
const one = (t, k) => VL.add([], t, k || 'badge').list, hit = (p, raw, k) => VL.match(one(p, k), raw).length === 1;

console.log('узнаёт:');
for (const [p, r] of [
  ['Смотри сюда, это моя корочка', 'смотри сюда это моя корочка'],
  ['Смотри сюда, это моя корочка', 'Так, смотри сюда, вот это моя карочка, понял?'.replace(', понял?', '.')],
  ['Прокатимся с тобой до участка', 'Ну что, прокатимся сейчас с тобой до участка.'],
  ['Прокатимся с тобой до участка', 'Прокатимся с тобой до участков, дружище.'],
  ['Ксиву видишь?', 'Ксиву видишь?'],
  ['Лицом в капот и не дёргайся', 'Лицом в капот, не дергайся.'],
  ['Пакуем', 'Стой. Пакуем.'],
]) ok(hit(p, r), '«' + p + '» ← «' + r + '»');
console.log('не путает:');
for (const [p, r] of [
  ['Прокатимся с тобой до участка', 'Прокатимся с тобой до магазина.'],
  ['Прокатимся с тобой до участка', 'Мы были до участка с тобой вместе и прокатимся.'],
  ['Лицом в капот и не дёргайся', 'Лицом в капот и дергайся.'],
  ['Осмотрим твои карманы', 'Осмотрим твои карманы?'],
  ['Осмотрим твои карманы', 'Мы не осмотрим твои карманы.'],
  ['Пакуем', 'Пакуем вещи и едем домой.'],
  ['Ксиву видишь?', 'Ты ксиву его видишь где-то?'],
  ['Смотри сюда, это моя корочка', 'Смотри, это моя машина.'],
]) ok(!hit(p, r), '«' + p + '» ≠ «' + r + '»');
console.log('список:');
ok(['Хорошо', 'Да', '', 'ну так вот', '12.8', 'я же'].every((t) => VL.add([], t, 'cuffs').why === 'short'), 'короткое и ответы не запоминает');
ok(VL.add([], 'слово '.repeat(30), 'cuffs').why === 'long', 'длинную речь — тоже');
let l = one('Осмотрим твои карманы', 'cuffs'); l = VL.add(l, 'осмотрим твои карманы!', 'search').list; ok(l.length === 1 && l[0].k === 'search', 'та же фраза снова — поправка, а не вторая');
const ABC = 'абвгдежзик'; for (let i = 0; i < 80; i++) l = VL.add(l, 'кодовое слово ' + ABC[i / 10 | 0].repeat(4) + ABC[i % 10].repeat(4), 'badge').list; ok(l.length === VL.MAX, 'не больше ' + VL.MAX, l.length);
ok(VL.clean([null, 5, { t: 1 }, { t: 'Осмотрим твои карманы', k: 'search' }]).length === 1 && !VL.clean('x').length, 'испорченный список не роняет');

console.log('сцена:');
const zlib = require('zlib'), DATA = path.join(__dirname, '..', 'data'), base = {};
fs.readdirSync(DATA).forEach((f) => {
	const s = f.replace(/\.json(\.br)?$/, ''); if (/manifest|rules|pravila/i.test(s) || base[s]) return;
	const b = fs.readFileSync(path.join(DATA, f)), d0 = JSON.parse(/br$/.test(f) ? zlib.brotliDecompressSync(b) : b), d = d0.sets || d0;
	base[s] = Object.keys(d).map((k) => Object.assign({ id: k }, d[k]));
});
const mk = (s) => VB.create({ server: s || 'orlando', laws: base[s || 'orlando'] });
let n = 0; const say = (b, t0, text, track) => { b.feed({ n: ++n, track: track || 'you', t0, t1: t0 + 2, text, sure: true }); return n; };
const has = (b, t) => b.state().steps.some((s) => s.got[t] != null), at = (b, t) => Math.min(...b.state().steps.filter((s) => s.got[t] != null).map((s) => s.got[t]));
let b = mk(); ok(b.steps().length > 4, 'порядок сервера прочитан');
const a = say(b, 5, 'Украшения тебе сейчас подарим.'); ok(!has(b, 'cuffs') && b.state().startAt == null, 'непонятая фраза — ничего');
say(b, 40, 'Хороший сегодня день.');
ok(b.teach(a, 'cuffs') === '' && at(b, 'cuffs') === 5 && b.state().startAt === 5, 'показали — этап и начало задержания временем реплики');
ok(b.state().line.find((x) => x.n === a).marks.some((m) => m.label === 'вы: задержание'), 'у реплики метка');
ok(b.teach(a, 'cuffs') === 'already' && b.teach(999, 'badge') === 'no', 'второй раз — «уже отмечено», чужой номер — отказ');
b.stageBack(); ok(!has(b, 'cuffs') && b.state().startAt == null && !b.state().line.find((x) => x.n === a).marks.length, 'отмена снимает всё, и метку');
const q = say(b, 50, 'Ты тут дел натворил, приятель.'); b.teach(q, 'qualify'); ok(b.state().fabula && /натворил/.test(b.state().fabula.text), 'основание — слова записаны');
const c = say(b, 60, 'Это у нас двенадцать восемь.');
ok(b.teachArticle(c, '17.1') === '' && b.state().charges.some((x) => x.num === '17.1' && x.short === 'УК'), 'статья без кодекса — УК');
ok(b.teachArticle(c, '17.1') === 'already' && b.teachArticle(c, '99.9') === 'missing' && b.teachArticle(c, 'привет') === 'no', 'повтор, несуществующая, не номер', [b.teachArticle(c, '17.1'), b.teachArticle(c, '99.9'), b.teachArticle(c, 'привет')]);
b.stageBack(); ok(!b.state().charges.length && !!b.state().fabula, 'отмена статьи не трогает основание');

console.log('дальше узнаёт сам:');
b = mk(); b.setPhrases([{ t: 'Украшения тебе сейчас подарим', k: 'cuffs' }, { t: 'Прокатимся с тобой до участка', k: 'deliver' }, { t: 'Смотри сюда, это моя корочка', k: 'badge' }, { t: 'Набирай кому хотел', k: 'call' }]);
say(b, 3, 'Смотри сюда, это моя корочка.'); ok(!has(b, 'badge'), 'до задержания — не этап');
say(b, 5, 'Украшения тебе сейчас подарим.', 'around'); ok(!has(b, 'cuffs'), 'то же из чужих уст — нет');
say(b, 9, 'Ну, украшения тебе сейчас подарим.'); ok(at(b, 'cuffs') === 9 && b.state().startAt === 9, 'своими словами начал задержание');
say(b, 12, 'Смотри сюда, это моя корочка.'); ok(has(b, 'badge'), 'представился');
say(b, 20, 'Набирай кому хотел.'); ok(b.state().seen.call === 20, 'дал позвонить — вызов, а не шаг');
b.reset(); say(b, 2, 'Украшения тебе сейчас подарим.'); ok(has(b, 'cuffs'), 'новая сцена — фразы на месте');

console.log('итог после «Стоп»:');
for (const s of Object.keys(base)) {
  const x = mk(s); if (!x.steps().length) continue;
  say(x, 10, 'Руки за спину, вы задержаны за нападение на сотрудника.');
  const rows = () => x.summary().filter((r) => r.id != null), before = rows(), tc = JSON.stringify(x.timecodes().map((r) => [r.at, r.t, r.title, r.text]));
  let good = before.length > 3 && before.some((r) => r.st === 'done');
  before.filter((r) => r.st !== 'done').forEach((r) => { const real = JSON.stringify(rows().filter((y) => y.st === 'done' && !y.late)); if (!x.markLate(r.id)) return; const y = rows().find((z) => z.id === r.id); if (y.st !== 'done' || !y.late || !/не услышано/.test(y.v) || JSON.stringify(rows().filter((z) => z.st === 'done' && !z.late)) !== real) good = 'этап ' + y.k + ' ' + y.v + ' / ' + real; });
  if (!rows().every((r) => r.st === 'done') || JSON.stringify(x.timecodes().map((r) => [r.at, r.t, r.title, r.text])) !== tc) good = 'коды';
  if (JSON.stringify(x.duoFacts ? x.duoFacts() : 0).includes('NaN')) good = false;
  while (x.stageBack()) ; const back = rows().map((r) => r.st).join(), was = before.map((r) => r.st).join();
  ok(good === true && back === was, s + ': «Сделал» — по одному этапу, без выдуманного времени, отмена возвращает', [good, was, back]);
}
console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'всё прошло'); process.exit(bad ? 1 : 0);

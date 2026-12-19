// Сокращения документов не повторяются (law_shorts.js): на всей встроенной базе и на
// придуманных случаях. Ссылка «КШСА ст. 5» не должна открывать чужой документ.
//
//   node test/law_shorts_test.js      (npm run test:shorts)
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const LS = require('../laws/law_shorts.js');
global.window = {};
require('../ai_engine.js');
const AI = global.window.ProtocolAI;
const D = path.join(__dirname, '..', 'data');
const rd = (f) => JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(D, f + '.json.br'))).toString('utf8'));
let n = 0, fails = 0;
const ok = (c, w) => { n++; if (!c) { fails++; console.log('  ПРОВАЛ  ' + w); } };

const index = (s, L) => {
  const codes = {};
  Object.keys(L).forEach((k) => { codes['law:' + k] = { id: k, short: L[k].short, title: L[k].title, parts: L[k].parts, abbr: L[k].abbr }; });
  return new AI.ServerIndex(s, codes);
};
const arts = (l) => { const o = []; (l.parts || []).forEach((p) => (p.chapters || []).forEach((c) => (c.articles || []).forEach((a) => o.push(a)))); return o; };

let changed = 0;
Object.keys(rd('manifest').servers).forEach((s) => {
  const raw = rd(s), was = {};
  Object.keys(raw).forEach((k) => { was[k] = raw[k].short; });
  const count = {}; Object.values(was).forEach((x) => { count[x] = (count[x] || 0) + 1; });
  const L = LS.distinct(raw), seen = {};
  Object.keys(L).forEach((k) => {
    const l = L[k];
    ok(!seen[l.short], s + ': «' + l.short + '» у двух документов — ' + seen[l.short] + ' и ' + k);
    seen[l.short] = k;
    if (count[was[k]] === 1) ok(l.short === was[k] && !l.abbr, s + '/' + k + ': единственное сокращение не тронуто (' + was[k] + ' → ' + l.short + ')');
    else { changed++; ok(l.abbr === was[k] && /^[А-ЯЁA-Z]{2,6}$/.test(l.short), s + '/' + k + ': ' + was[k] + ' → ' + l.short + ', прежнее в abbr'); }
  });
  const once = JSON.stringify(Object.keys(L).map((k) => [L[k].short, L[k].abbr]));
  LS.distinct(L);
  ok(once === JSON.stringify(Object.keys(L).map((k) => [L[k].short, L[k].abbr])), s + ': повторный вызов ничего не меняет');
  // ссылка с новым сокращением ведёт в свой документ; с прежним — сверяется со всеми тёзками
  const ch = Object.keys(L).filter((k) => L[k].abbr);
  if (!ch.length) return;
  const idx = index(s, L), labels = Object.keys(idx.toc().refs);
  ch.forEach((k) => {
    const l = L[k], a = arts(l).filter((x) => x.num)[0];
    if (!a) return;
    const c = idx.citeRefs(l.short + ' ст. ' + a.num)[0];
    ok(c && c.ok && c.doc.code_id === 'law:' + k, s + ': «' + l.short + ' ст. ' + a.num + '» — документ ' + k);
    const o = idx.citeRefs(l.abbr + ' ст. ' + a.num)[0];
    ok(o && (o.ok || l.abbr === 'ЗОРД'), s + ': прежнее «' + l.abbr + ' ст. ' + a.num + '» узнаётся');
    const bad = idx.citeRefs(l.short + ' ст. 987')[0];
    ok(bad && !bad.ok, s + ': «' + l.short + ' ст. 987» — выдуманный номер помечен');
    ok(labels.indexOf(l.short) >= 0, s + ': в оглавлении для ИИ есть метка ' + l.short);
  });
});
ok(changed > 0, 'во встроенной базе есть что различать — проверка не пустая');

// придуманные случаи
const law = (short, title) => ({ short, title, parts: [] });
let t = LS.distinct({ a: law('КШСА', 'Конституция штата'), b: law('КШСА', 'Кодекс об административных правонарушениях'), c: law('АК', 'Авиационный кодекс') });
ok(t.a.short === 'КОНСТ' && t.b.short !== 'АК' && t.b.short !== 'КШСА' && t.c.short === 'АК', 'занятое «АК» не отбирается: ' + t.b.short);
t = LS.distinct({ a: law('ЗГТ', 'Закон «О тайне»'), b: law('ЗГТ', 'Закон «О тайне»') });
ok(t.a.short === 'ЗГТ' && t.b.short === 'ЗГТ' && !t.a.abbr, 'одинаковые названия — не выдумываем');
ok(LS.distinct(null) === null && Object.keys(LS.distinct({})).length === 0, 'пустое — без ошибок');

console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'сокращения: всё в порядке (' + n + ' проверок, переименовано ' + changed + ')');
process.exit(fails ? 1 : 0);

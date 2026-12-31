/**
 * Поиск статей на всех 19 серверах — по общим ситуациям, а не по номерам.
 *
 *   node test/search_bench19.js [-v]
 *
 * Зачем. search_bench.js меряет два сервера (Орландо, Даллас) по номерам, вписанным
 * руками, и показывает 100 %/100 % — но это наборы, на которых поиск и настраивался.
 * Здесь верная статья задана СМЫСЛОМ своего названия (угон → «завладение… транспортным
 * средством», не государственным), и номер на каждом сервере находится сам по его УК.
 * Нет такой статьи в УК сервера — ситуация на нём не считается (честный пропуск: в УК
 * Чикаго нет статьи об убийстве, у пяти серверов нет «незаконного лишения свободы»).
 *
 * Два набора одних и тех же ситуаций:
 *   A — настроечный: по его промахам 04.12.2026 добавлены синонимы и правило начала
 *       основы (PREFIX_* в ai_engine.js). Его цифры — не оценка, а защита от отката.
 *   B — отложенный: те же ситуации другими словами, написан ДО правок и при них не
 *       смотрелся. Его цифры — честная оценка поиска по словам на живой речи.
 *
 * Замер 04.12.2026, 534 пары «ситуация → статья», 19 серверов (поиск searchBalanced,
 * как у приложения; recall@8 / @30 / MRR):
 *   A: до правок 52 % / 70 % / 0.340  →  после 89 % / 99 % / 0.628
 *   B: до правок 17 % / 24 % / 0.108  →  после 21 % / 31 % / 0.137
 * (с синонимом «оборот оружия» B был 23 %, но УК 12.8 тогда приходил обычным поиском и в
 * вопросы о правилах — проверка «наказывающие не подмешиваются» в test:ai теряла смысл).
 * С фразами игроков (search_hints.js, 12.12.2026; модель набора B не видела):
 *   A: 97 % / 100 % / 0.865,  B: 59 % / 90 % / 0.407
 * С фразами к ДК и АК и большим весом фразы, которая знает больше слов вопроса (12.12.2026, вечер):
 *   A: 97 % / 100 % / 0.833,  B: 73 % / 90 % / 0.508
 * Фразы по смыслу (search_meaning.js, 19.12.2026) — и новый набор F (FRESH в sits19.js, F2 отложенный):
 *   A 99 % / 99 % / 0.836,  B 92 % / 96 % / 0.698,  F1 85 % / 99 %,  F2 81 % / 91 %  (без смысла: B 72 / 90, F2 72 / 83)
 *   PROTOCOL_NO_MEANING=1 — без смысла (так ищет окно до загрузки модели), прежние пороги.
 * Вывод 04.12.2026 (до фраз): на словах, которых поиск не видел, поиск по словам слаб, и списком синонимов
 * этого не закрыть — на живой речи ответ держится на плане модели (ask → plan).
 * Подгонять синонимы под B нельзя: он перестанет быть проверкой. Новые фразы — в A.
 *
 * Провал (код 1) — откат ниже порогов MIN_* (чуть ниже замера).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const DATA = process.env.PROTOCOL_DATA ||
  [path.join(__dirname, '..', '..', 'Protocol-Data', 'data'), path.join(__dirname, '..', 'data')].find((d) => fs.existsSync(path.join(d, 'manifest.json')));

global.window = {};
require(path.join(__dirname, '..', 'search', 'proc_hints.js'));
require(path.join(__dirname, '..', 'search', 'search_hints.js'));   // фразы игроков — как в приложении
// и они же по смыслу (search_meaning.js) — как в приложении после первого поиска; PROTOCOL_NO_MEANING=1 — без него, как до загрузки
const SM = process.env.PROTOCOL_NO_MEANING ? null : require(path.join(__dirname, '..', 'search', 'search_meaning.js'));
require(path.join(__dirname, '..', 'ai_engine.js'));
const ProtocolAI = global.window.ProtocolAI;

const { SITS, FRESH, NEARLAW, clean } = require('./sits19.js');   // ситуации и чистка названий — общие с tools/base_check.js

// Без смысла — пороги до 19.12.2026 (так ищет окно, пока модель не загружена, и без файла)
const MIN = SM ? { A: { r8: 0.97, r30: 0.98 }, B: { r8: 0.89, r30: 0.94 }, F1: { r8: 0.82, r30: 0.96 }, F2: { r8: 0.78, r30: 0.88 } }
  : { A: { r8: 0.95, r30: 0.98 }, B: { r8: 0.69, r30: 0.87 }, F1: { r8: 0.6, r30: 0.83 }, F2: { r8: 0.66, r30: 0.78 } };
const SETS = ['A', 'B', 'F1', 'F2'];
const NAME = { A: 'A (настроечный)', B: 'B (отложенный) ', F1: 'F1 (настр. смысла)', F2: 'F2 (отложенный)' };
if (SM && !SM.fresh(global.window)) { console.log('ПРОВАЛ: search_meaning.bin нет или он не соответствует search_hints.js — node tools/gen-meaning.js'); process.exit(1); }
const V = process.argv.includes('-v');

const manifest = JSON.parse(fs.readFileSync(path.join(DATA, 'manifest.json'), 'utf8'));
const servers = Object.keys(manifest.servers || manifest).filter((s) => s !== 'rules' && fs.existsSync(path.join(DATA, s + '.json')));
const rulesFile = path.join(DATA, 'rules.json');
const rules = fs.existsSync(rulesFile) ? JSON.parse(fs.readFileSync(rulesFile, 'utf8')) : {};

const tot = {}, missBy = {};
SETS.forEach((s) => { tot[s] = { n: 0, r8: 0, r30: 0, mrr: 0 }; missBy[s] = {}; });
console.log('Поиск статей на всех серверах — ' + servers.length + ' серверов, ' + SITS.length + ' ситуаций');
for (const sv of servers) {
  const laws = JSON.parse(fs.readFileSync(path.join(DATA, sv + '.json'), 'utf8'));
  const ukId = Object.keys(laws).find((k) => String(laws[k].short || '').toUpperCase() === 'УК');
  if (!ukId) { console.log('  ' + sv + ': нет УК — пропуск'); continue; }
  const codes = {};
  Object.keys(laws).forEach((k) => { codes['law:' + k] = laws[k]; });
  Object.keys(rules).forEach((k) => { codes['rules:' + k] = rules[k]; });   // как в приложении
  const idx = new ProtocolAI.ServerIndex(sv, codes);
  const arts = [];
  laws[ukId].parts.forEach((p) => p.chapters.forEach((c) => c.articles.forEach((a) => arts.push({ num: String(a.num), t: clean(a.title) }))));
  const line = [];
  for (const set of SETS) {
    let n = 0, r8 = 0, r30 = 0;
    SITS.forEach((s, si) => {
      const want = arts.filter((a) => s[2].test(a.t) && !(s[3] && s[3].test(a.t))).map((a) => a.num);
      if (!want.length) return;
      const q = set === 'A' ? s[0] : set === 'B' ? s[1] : FRESH[si][set === 'F1' ? 0 : 1];
      const hits = idx.searchBalanced(q, 30, 8);
      let rank = 0;
      for (let i = 0; i < hits.length; i++) {
        const d = hits[i].doc;
        if ((d.code_short || '').toUpperCase() === 'УК' && want.indexOf(String(d.num)) >= 0) { rank = i + 1; break; }
      }
      n++;
      if (rank && rank <= 8) r8++;
      if (rank && rank <= 30) r30++;
      if (rank) tot[set].mrr += 1 / rank;
      if (!rank || rank > 8) (missBy[set][q] = missBy[set][q] || []).push(sv + ':' + (rank || '—'));
    });
    tot[set].n += n; tot[set].r8 += r8; tot[set].r30 += r30;
    line.push(set + ' ' + String(Math.round(r8 / n * 100)).padStart(3) + '%/' + String(Math.round(r30 / n * 100)).padStart(3) + '%');
  }
  if (V) console.log('  ' + sv.padEnd(13) + line.join('   '));
}
let ok = true;
console.log(SM ? '  (с поиском по смыслу)' : '  (без поиска по смыслу)');
for (const set of SETS) {
  const t = tot[set], r8 = t.r8 / t.n, r30 = t.r30 / t.n;
  console.log(`  ${NAME[set].padEnd(18)}  ${t.n} пар   recall@8 ${Math.round(r8 * 100)}%   recall@30 ${Math.round(r30 * 100)}%   MRR ${(t.mrr / t.n).toFixed(3)}`);
  if (r8 < MIN[set].r8 || r30 < MIN[set].r30) { ok = false; console.log(`    ПРОВАЛ: ниже порога ${MIN[set].r8 * 100}% / ${MIN[set].r30 * 100}%`); }
  if (V) Object.keys(missBy[set]).sort((a, b) => missBy[set][b].length - missBy[set][a].length).forEach((q) => console.log('      ' + String(missBy[set][q].length).padStart(2) + '  ' + q));
}
// «Почти словами закона»: строку поиска читает человек, поэтому считаются первое место и тройка
const near = [[0, 0, 0], [0, 0, 0]], NEAR_MIN = SM ? [[0.68, 0.88], [0.62, 0.83]] : [[0.61, 0.83], [0.56, 0.78]];
for (const sv of servers) {
  const laws = JSON.parse(fs.readFileSync(path.join(DATA, sv + '.json'), 'utf8')), codes = {};
  const ukId = Object.keys(laws).find((k) => String(laws[k].short || '').toUpperCase() === 'УК');
  if (!ukId) continue;
  Object.keys(laws).forEach((k) => { codes['law:' + k] = laws[k]; });
  Object.keys(rules).forEach((k) => { codes['rules:' + k] = rules[k]; });
  const idx = new ProtocolAI.ServerIndex(sv, codes), arts = [];
  laws[ukId].parts.forEach((p) => p.chapters.forEach((c) => c.articles.forEach((a) => arts.push({ num: String(a.num), t: clean(a.title) }))));
  NEARLAW.forEach((s) => {
    const want = arts.filter((a) => s[2].test(a.t) && !(s[3] && s[3].test(a.t))).map((a) => a.num);
    if (want.length) [0, 1].forEach((k) => {
      const at = idx.searchBalanced(s[k], 8, 2).findIndex((h) => (h.doc.code_short || '').toUpperCase() === 'УК' && want.includes(String(h.doc.num)));
      near[k][0]++; if (at === 0) near[k][1]++; if (at >= 0 && at < 3) near[k][2]++;
    });
  });
}
near.forEach((x, k) => {
  const r1 = x[1] / x[0], r3 = x[2] / x[0], bad = r1 < NEAR_MIN[k][0] || r3 < NEAR_MIN[k][1];
  console.log(`  почти словами закона ${k + 1}  ${x[0]} пар   первой ${Math.round(r1 * 100)}%   в тройке ${Math.round(r3 * 100)}%` + (bad ? '   ПРОВАЛ: ниже порога' : ''));
  if (bad) ok = false;
});
// Кто нападает, а кто жертва: у «напал сотрудник» слов о насилии к власти быть не должно
[['сотрудник напал на гражданина', 0], ['напал на гражданина сотрудник', 0], ['нападение на сотрудника полиции', 1]].forEach(([q, want]) => {
  const has = ProtocolAI.expandTerms(q)[ProtocolAI.stem('представителя')] >= 0.9;
  if (has !== !!want) { ok = false; console.log('  ПРОВАЛ: «' + q + '» — ' + (want ? 'не понято как насилие к сотруднику' : 'сотрудник принят за жертву')); }
});
console.log(ok ? 'OK: поиск на всех серверах не хуже замера.' : 'ПРОВАЛ: поиск на всех серверах откатился.');
process.exit(ok ? 0 : 1);

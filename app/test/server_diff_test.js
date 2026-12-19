/**
 * Переезд на другой сервер — server_diff.js.   node test/server_diff_test.js
 *
 * Проверяет на настоящей базе: сравнение собирается для любой пары серверов, номера в строках
 * правда есть в УК нового сервера, сервер сам с собой — без отличий, «до 30 мес.» и «3 года»
 * одним и тем же не считаются, статья, которой по названию нет на одном из серверов, строкой
 * не идёт, и конкретные отличия Финикс → Орландо.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

global.window = {};
const APP = path.join(__dirname, '..');
['ai_engine.js', 'bodycam/voice_procedure.js', 'bodycam/voice_brain.js'].forEach((f) => require(path.join(APP, f)));
const RC = require(path.join(APP, 'laws', 'report_calc.js'));
const SD = require(path.join(APP, 'laws', 'server_diff.js'));
const VP = global.window.VoiceProcedure, VB = global.window.VoiceBrain;

const DATA = path.join(APP, 'data');
function load(s) {
  const f = path.join(DATA, s + '.json');
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  return JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(f + '.br')).toString('utf8'));
}
const mani = JSON.parse(fs.readFileSync(path.join(DATA, 'manifest.json'), 'utf8'));
const SERVERS = Object.keys(mani.servers || mani).filter((s) => s !== 'rules');

let fails = 0, n = 0;
const ok = (c, w) => { n++; if (!c) { fails++; console.log('  ПРОВАЛ  ' + w); } };
const diff = (a, b, la, lb) => SD.diff({ from: { server: a, name: a, laws: la || load(a) }, to: { server: b, name: b, laws: lb || load(b) }, VP, VB, RC });
const ukNums = (laws) => {
  const u = Object.values(laws).find((l) => String(l.short || '').toUpperCase() === 'УК'), s = new Set();
  if (u) u.parts.forEach((p) => p.chapters.forEach((c) => c.articles.forEach((a) => s.add(String(a.num)))));
  return s;
};

console.log('Отличия серверов (server_diff.js) — ' + SERVERS.length + ' серверов');

// ── все серверы: с соседом по списку и сам с собой ──
const cache = {};
SERVERS.forEach((s) => { cache[s] = load(s); });
let rowsAll = 0;
SERVERS.forEach((s, i) => {
  const t = SERVERS[(i + 1) % SERVERS.length];
  let d;
  try { d = diff(s, t, cache[s], cache[t]); } catch (e) { ok(false, s + ' → ' + t + ': ' + e.message); return; }
  ok(d.n === d.groups.reduce((k, g) => k + g.rows.length, 0), s + ' → ' + t + ': n — сумма строк');
  const nums = ukNums(cache[t]);
  d.groups.forEach((g) => g.rows.forEach((r) => {
    rowsAll++;
    ok(r.label && r.was && r.now && r.was !== r.now || g.id === 'arts', s + ' → ' + t + ': строка «' + r.label + '» без было/стало');
    if (g.id === 'arts') {
      ok(/^УК ст\./.test(r.ref) && nums.has(r.ref.replace('УК ст.', '')), s + ' → ' + t + ': «' + r.label + '» — номер ' + r.ref + ' есть в УК нового сервера');
      ok(!/нет статьи/.test(r.was + r.now), s + ' → ' + t + ': «нет статьи» не пишется');
      ok(r.num || r.pun, s + ' → ' + t + ': «' + r.label + '» — что-то правда отличается');
    }
  }));
  const self = diff(s, s, cache[s], cache[s]);
  ok(self.n === 0, s + ' сам с собой — без отличий (' + self.n + ')');
});
console.log('  пар: ' + SERVERS.length + ', строк: ' + rowsAll);

// ── мера наказания: «до 30 мес.» и «3 года» — одно и то же ──
const art = (num, pun) => ({ num, title: 'Угон', parts: [{ n: 'Наказание', t: pun }] });
const lawWith = (a) => ({ uk: { id: 'uk', short: 'УК', title: 'Уголовный кодекс', parts: [{ title: 'КОДЕКС', chapters: [{ title: 'Глава 1', articles: [a] }] }] } });
let d1 = diff('x1', 'x2', lawWith(art('10.5', 'Лишение свободы до 30 месяцев')), lawWith(art('10.5', 'Лишение свободы на срок 3 года')));
ok(!d1.groups.some((g) => g.id === 'arts'), '«до 30 мес.» и «3 года» — не отличие');
d1 = diff('x1', 'x2', lawWith(art('10.5', 'Лишение свободы на срок 3 года')), lawWith(art('10.5', 'Лишение свободы на срок 4 года')));
ok(d1.groups.some((g) => g.id === 'arts' && g.rows[0].pun && !g.rows[0].num), '3 года → 4 года — отличие наказания');
d1 = diff('x1', 'x2', lawWith(art('10.5', 'Лишение свободы на срок 3 года')), lawWith(art('11.2', 'Лишение свободы на срок 3 года')));
ok(d1.groups.some((g) => g.id === 'arts' && g.rows[0].num && !g.rows[0].pun && g.rows[0].ref === 'УК ст.11.2'), 'другой номер, тот же срок — отличие номера, ссылка на новый');
d1 = diff('x1', 'x2', lawWith(art('10.5', 'Лишение свободы на срок 3 года')), lawWith({ num: '10.1', title: 'Хищение', parts: [{ n: 'Наказание', t: '3 года' }] }));
ok(!d1.groups.some((g) => g.id === 'arts'), 'не нашлась по названию на новом — строки нет');

// ── Финикс → Орландо: известные отличия ──
const po = diff('phoenix', 'orlando', cache.phoenix, cache.orlando);
const row = (gid, label) => { const g = po.groups.find((x) => x.id === gid); return g && g.rows.find((r) => r.label === label); };
const mir = row('detain', 'Правило Миранды');
ok(mir && /^3 /.test(mir.was) && /^6 /.test(mir.now) && mir.ref === 'ПК ст.17', 'Финикс → Орландо: Миранда 3 → 6 пунктов, ПК ст.17');
const adv = row('detain', 'Прибытие адвоката');
ok(adv && adv.was === '7 мин' && adv.now === '10 мин', 'Финикс → Орландо: прибытие адвоката 7 → 10 мин');
const comb = row('punish', 'Несколько статей');
ok(comb && /поглощение/.test(comb.now) && comb.ref === 'УК ст.5.2', 'Финикс → Орландо: совокупность — поглощение, УК 5.2');
const ugon = row('arts', 'Угон');
ok(ugon && ugon.num && !ugon.pun && ugon.ref === 'УК ст.10.5', 'Финикс → Орландо: угон — другой номер (10.7 → 10.5), срок тот же');
const esc = row('arts', 'Уклонение от задержания');
ok(esc && esc.ref === 'УК ст.16.12', 'Финикс → Орландо: уклонение от задержания — УК 16.12');

console.log(fails ? 'ПРОВАЛОВ: ' + fails + ' из ' + n : 'отличия серверов: всё в порядке (' + n + ' проверок)');
process.exit(fails ? 1 : 0);

/**
 * Проверка памятки офицера (memo_data.js) на настоящей базе всех 19 серверов.
 *
 * Памятка читается в игре за секунды, поэтому проверяется не «красиво ли», а:
 *   1. у каждого сервера есть порядок задержания, Миранда и сроки — из ЕГО кодекса
 *      (ссылка на статью этого сервера, а не «типовая»);
 *   2. стадии — там, где кодекс пишет «Стадия N» (Финикс, Лас-Вегас), с названиями;
 *   3. в шагах нет пустых строк и служебных хвостов;
 *   4. свои статьи: найденная — с текстом, повторённый номер — статья своей главы,
 *      пропавшая — строка «нет в базе», а не молчаливая потеря.
 *
 * Запуск: node test/memo_data_test.js  (другая база: MEMO_DATA=путь\к\data)
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

global.window = {};
const APP = path.join(__dirname, '..');
['ai_engine.js', 'bodycam/voice_procedure.js', 'bodycam/voice_brain.js', 'laws/memo_data.js', 'laws/report_calc.js', 'laws/server_diff.js', 'laws/common_arts.js'].forEach((f) => {
	require(path.join(APP, f));
});
window.ReportCalc = require('../laws/report_calc.js');   // в окне он сам ложится в window
const MD = require('../laws/memo_data.js');
const VP = window.VoiceProcedure, VB = window.VoiceBrain, EN = window.ProtocolAI;
const DATA = process.env.MEMO_DATA || path.join(APP, 'data');

const SERVERS = ['atlanta', 'boston', 'chicago', 'dallas', 'denver', 'detroit', 'houston', 'lasvegas', 'losangeles',
	'memphis', 'miami', 'newyork', 'orlando', 'phoenix', 'portland', 'sandiego', 'sanfrancisco', 'seattle', 'washington'];

function load(server) {
	const j = path.join(DATA, server + '.json');
	const raw = fs.existsSync(j) ? fs.readFileSync(j, 'utf8') : zlib.brotliDecompressSync(fs.readFileSync(j + '.br')).toString('utf8');
	const doc = JSON.parse(raw);
	return Object.keys(doc).map((k) => Object.assign({ id: k }, doc[k])).filter((l) => l && l.parts);
}

let fails = 0, oks = 0;
function ok(cond, what) {
	if (!cond) { fails++; console.log('  ПРОВАЛ  ' + what); } else oks++;
}
const build = (server, laws, pins) => MD.build({ server, serverName: server, laws, pins, VP, VB, engine: EN });
const sec = (m, id) => m.sections.filter((s) => s.id === id)[0];

console.log('База: ' + DATA);
SERVERS.forEach((s) => {
	const laws = load(s);
	const m = build(s, laws, []);
	const order = sec(m, 'order'), mir = sec(m, 'miranda'), tm = sec(m, 'timers');
	const shorts = new Set(laws.map((l) => l.short));
	const refOk = (r) => !r || shorts.has(String(r).split(' ст.')[0]);
	ok(order && order.groups.length, s + ': есть порядок задержания');
	if (order) {
		const items = [].concat.apply([], order.groups.map((g) => g.items));
		ok(items.length >= 4, s + ': шагов порядка ≥ 4 (' + items.length + ')');
		ok(items.every((it) => it.text && it.text.length >= 3 && !/[.;,]$/.test(it.text)), s + ': шаги без пустых и без хвоста «.;,»');
		ok(refOk(order.ref), s + ': порядок ссылается на кодекс этого сервера (' + order.ref + ')');
		ok(order.groups.length === 1 || order.groups.every((g) => /^Стадия \d+/.test(g.title)), s + ': стадии подписаны');
	}
	ok(mir && mir.items.length >= 2, s + ': правило Миранды (' + (mir ? mir.items.length : 0) + ' пунктов)');
	ok(tm && tm.items.length >= 2 && tm.items.every((t) => t.min > 0 && t.text), s + ': сроки из кодекса');
	ok(m.sections.every((x) => refOk(x.ref)), s + ': ссылки разделов — на документы сервера');
	ok(!sec(m, 'pins'), s + ': без своих статей раздела «Мои статьи» нет');
});

// ── частые статьи: у каждого сервера свои номера, всё из его базы ──
{ const total = {};
  SERVERS.forEach((s) => {
	const laws = load(s), m = build(s, laws, []), ix = MD.artIndex(laws);
	const min = { 'top-uk': 11, 'top-ak': 2, 'top-dk': 5 };
	Object.keys(min).forEach((id) => {
		const x = sec(m, id);
		ok(x && x.items.length >= min[id], s + ': «Частые статьи» ' + id + ' — ' + (x ? x.items.length : 0) + ' (не меньше ' + min[id] + ')');
		if (!x) return;
		total[id] = (total[id] || 0) + x.items.length;
		const refs = x.items.map((it) => it.ref);
		ok(new Set(refs).size === refs.length, s + ': ' + id + ' — без повторов');
		ok(refs.every((r) => { const q = /^(\S+) ст\.([\d.]+)/.exec(r); return q && (ix[q[1].toUpperCase()] || []).includes(q[2]); }), s + ': ' + id + ' — все номера есть в базе сервера');
		ok(x.items.every((it) => it.quote && !/^[«"]|^[^.,:]{2,45} — это/.test(it.quote)), s + ': ' + id + ' — нарушения, а не определения');
		ok(x.items.every((it) => !/\d{3,} (лет|год|мес)|undefined|NaN/.test(it.text)), s + ': ' + id + ' — сроки правдоподобны');
	});
	const uk = sec(m, 'top-uk').items;
	ok(uk.filter((it) => / — /.test(it.text)).length >= uk.length - 2, s + ': у статей УК есть наказание (' + uk.filter((it) => / — /.test(it.text)).length + ' из ' + uk.length + ')');
	const ids = m.sections.map((q) => q.id);
	ok(ids.indexOf('top-uk') > ids.indexOf('timers'), s + ': частые статьи — после карточек задержания');
  });
  ok(total['top-uk'] >= 250 && total['top-ak'] >= 135 && total['top-dk'] >= 185, 'частых статей на всех серверах не убыло: ' + JSON.stringify(total)); }

// ── стадии Финикса ──
(function () {
	const m = build('phoenix', load('phoenix'), []);
	const o = sec(m, 'order');
	ok(o && o.groups.length === 4, 'Финикс: четыре стадии');
	ok(o && /^Стадия 1: \S/.test(o.groups[0].title), 'Финикс: у стадии есть название (' + (o && o.groups[0].title) + ')');
	ok(o && o.groups.every((g) => g.items[0].n === '1'), 'Финикс: шаги нумеруются заново в каждой стадии');
})();

// ── свои статьи ──
(function () {
	const laws = load('orlando');
	const uk = laws.filter((l) => /^УК/.test(l.short))[0];
	const a = uk.parts[0].chapters[0].articles[0];
	const m = build('orlando', laws, [{ law: uk.id, num: a.num, short: uk.short, title: a.title }, { law: uk.id, num: '999.99', short: uk.short, title: 'Выдуманная' }, { law: 'nolaw', num: '1', short: 'ХХ' }]);
	const p = sec(m, 'pins');
	ok(p && p.items.length === 3, 'свои статьи: все три строки на месте');
	ok(p && !p.items[0].gone && p.items[0].text && p.items[0].ref.indexOf(uk.short + ' ст.' + a.num) === 0, 'своя статья найдена, с текстом и ссылкой');
	ok(p && p.items[1].gone && p.items[2].gone, 'пропавший номер и документ — «нет в базе», не потеряны');
	ok(m.sections[m.sections.length - 1].id === 'pins', '«Мои статьи» — последним разделом');

	// повторённый номер: статья своей главы
	let law = null, dupNum = null, locs = null;
	for (const s of SERVERS) {
		for (const l of load(s)) {
			const L = EN.lawLocs(l), seen = {};
			l.parts.forEach((pp) => pp.chapters.forEach((ch) => ch.articles.forEach((x) => {
				const e = L.byArt.get(x); (seen[x.num] = seen[x.num] || []).push(e);
			})));
			const k = Object.keys(seen).filter((n) => seen[n].length > 1 && seen[n].every((e) => e && e.dup))[0];
			if (k) { law = l; dupNum = k; locs = seen[k]; break; }
		}
		if (law) break;
	}
	ok(!!law, 'найден документ с повторённым номером');
	if (law) {
		const second = locs[1];
		const m2 = build('x', [law], [{ law: law.id, num: dupNum, loc: second.loc, short: law.short }]);
		const row = sec(m2, 'pins').items[0];
		ok(!row.gone && row.ref.indexOf('(' + second.tag + ')') > 0, 'повторённый номер — статья своей главы (' + row.ref + ')');
		const m3 = build('x', [law], [{ law: law.id, num: dupNum, loc: 'нет такой главы', short: law.short }]);
		ok(sec(m3, 'pins').items[0].gone, 'глава пропала — «нет в базе», а не статья чужой главы');
	}
})();

// ── название и определение (12.12.2026): на форуме статья часто — одна фраза ──
(function () {
	const ST = require('../laws/memo_data.js').splitTitle;
	let r = ST('(F/R) Кража с проникновением в частное жилище или помещение, то есть тайное хищение чужого имущества');
	ok(r.title === '(F/R) Кража с проникновением в частное жилище или помещение' && /^То есть тайное/.test(r.rest), '«…, то есть …» — определение в текст');
	r = ST('Незаконный оборот оружия или спец. средств.'); ok(!r.rest, 'короткое название не режется');
	const letters = (t) => t.toLowerCase().replace(/[^а-яёa-z0-9]/g, '');
	let n = 0, long = 0; const lost = [];
	for (const s of SERVERS) load(s).forEach((l) => l.parts.forEach((p) => p.chapters.forEach((ch) => ch.articles.forEach((a) => {
		const t = String(a.title || ''), q = ST(t); n++;
		if (letters(q.title + q.rest) !== letters(t)) lost.push(s + ' ' + l.short + ' ' + a.num);
		if (q.title.length > 110 && q.rest) long++;
	}))));
	ok(!lost.length, 'слова не теряются и не переставляются: ' + n + ' статей' + (lost.length ? ' — ' + lost.slice(0, 5).join(', ') : ''));
	ok(long < 60, 'длинных названий почти не осталось: ' + long);
})();

// ── правила проекта в «Моих статьях» (27.12.2026): лежат отдельно от законов сервера ──
(function () {
	const RU = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'rules.json'), 'utf8'));
	const rules = Object.keys(RU).map((k) => RU[k]), pgo = RU.pgo, a = pgo.parts[0].chapters.filter((c) => c.articles.length)[0].articles[0];
	const pin = [{ law: 'pgo', num: a.num, short: pgo.short }];
	const row = sec(MD.build({ server: 'orlando', laws: load('orlando'), rules: rules, pins: pin }), 'pins').items[0];
	ok(!row.gone && row.full, 'правило проекта — с текстом, а не «нет в базе» (' + row.ref + ')');
})();

// ── пустой ввод ──
ok(build('x', [], []).sections.length === 0, 'без законов — пустая памятка, без сбоя');

console.log(fails ? '\nПРОВАЛОВ: ' + fails + ' (успешно ' + oks + ')' : '\nВсе проверки пройдены: ' + oks);
process.exit(fails ? 1 : 0);

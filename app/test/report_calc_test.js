// Проверки подсчёта рапорта (report_calc.js) на встроенной базе всех 19 серверов.
// npm run test:report. Другая база — REPORT_DATA=путь/к/data.
'use strict'
const fs = require('fs')
const path = require('path')
const RC = require('../laws/report_calc.js')
const DIR = process.env.REPORT_DATA || path.join(__dirname, '..', 'data')
let fails = 0, n = 0
function ok(c, what) { n++; if (!c) { fails++; console.log('  ПРОВАЛ  ' + what) } }
function load(sv) { const d = JSON.parse(fs.readFileSync(path.join(DIR, sv + '.json'), 'utf8')); return d.laws || d }
function art(L, short, num) {
	let hit = null
	for (const l of Object.values(L)) { if (!l || !l.parts || String(l.short || '').indexOf(short) !== 0) continue
		for (const p of l.parts) for (const c of p.chapters || []) for (const a of c.articles || []) if (!hit && String(a.num) === num) hit = Object.assign({ law: l.id }, { a }) }
	return hit
}
function items(L, list) {
	return list.map(([short, num, part]) => { const h = art(L, short, num); return h && { law: h.law, num, part: part || RC.variants(h.a)[0].part, label: short + ' ' + num } }).filter(Boolean)
}
const SERVERS = fs.readdirSync(DIR).filter((f) => f.endsWith('.json') && !/manifest|rules/.test(f)).map((f) => f.slice(0, -5))

console.log('Разбор наказания')
const P = RC.punish
ok(JSON.stringify(P('3 года лишения свободы или уголовный штраф в размере от 15.000$ до 90.000$.')) === JSON.stringify({ term: { y: 3, unit: 'y', upTo: false }, fine: { min: 15000, max: 90000 }, alt: true }), '«3 года … или штраф от 15.000$ до 90.000$»')
ok(P('штраф в размере от $10.000 до $30.000 либо до 40 месяцев лишения свободы').term.y === 4 && P('штраф в размере от $10.000 до $30.000 либо до 40 месяцев лишения свободы').alt, 'штраф сначала, «либо до 40 месяцев» — срок и выбор')
ok(P('До 20 месяцев лишения свободы.').term.unit === 'm' && P('До 20 месяцев лишения свободы.').term.upTo, '«До 20 месяцев» — месяцы, «до»')
ok(P('4 года лишения свободы, или же уголовный штраф суммой в $40,000').fine.max === 40000, '«$40,000»')
ok(P('Штраф в размере до 50.000$ либо до 40 месяцев лишения свободы.').fine.min === null, '«штраф до 50.000$» — без нижней границы')
ok(P('Штраф в размере 5.000$.').term === null && P('Штраф в размере 5.000$.').fine.max === 5000, 'только штраф')
ok(RC.stars('★★★ Умышленное') === 3 && RC.stars('Приоритет розыска - 2.') === 2 && RC.stars('Приоритет розыска: ★★★★') === 4, 'звёзды: ★, «Приоритет розыска N»')

console.log('Нормы о совокупности (COMB) — на месте и о том')
for (const sv of Object.keys(RC.COMB)) {
	if (SERVERS.indexOf(sv) === -1) continue
	const r = RC.COMB[sv], L = load(sv), m = /^(\S+) ст\.(\S+)$/.exec(r.ref), h = art(L, m[1], m[2])
	ok(!!h, sv + ': ' + r.ref + ' есть')
	if (!h) continue
	const txt = (r.part ? h.a.parts.filter((x) => x.n === r.part).map((x) => x.t).join(' ') : h.a.title + ' ' + h.a.parts.map((x) => x.t).join(' '))
	const want = r.mode === 'absorb' ? /поглощ|наиболее строг/i : /сложен|суммир|каждое|складыв|совокупност/i
	ok(want.test(txt), sv + ': ' + r.ref + ' ' + r.part + ' — ' + (r.mode === 'absorb' ? 'поглощение' : 'сложение'))
	const capTxt = r.capPart ? h.a.parts.filter((x) => x.n === r.capPart).map((x) => x.t).join(' ') : txt
	if (r.cap) ok(/5 лет|50 месяц|5 приоритет/i.test(capTxt), sv + ': предел 5 — ' + (r.capPart || r.part))
}

console.log('Наказание прочитано у статей Особенной части УК')
let tot = 0, got = 0
for (const sv of SERVERS) {
	const L = load(sv), uk = Object.values(L).find((l) => l && /^УК/.test(l.short || ''))
	let t = 0, o = 0
	for (const p of uk.parts) for (const c of p.chapters) for (const a of c.articles) {
		if (+String(a.num).split('.')[0] < 6) continue
		t++
		let v
		try { v = RC.variants(a) } catch (e) { ok(false, sv + ' ' + a.num + ': ' + e.message); continue }
		if (v.some((x) => x.term || x.stars || x.fine)) o++
	}
	tot += t; got += o
	ok(o / t >= 0.9, sv + ': ' + o + '/' + t)
}
console.log('    всего ' + got + '/' + tot)
ok(got / tot >= 0.97, 'по всей базе ≥ 97 %')

console.log('Итог рапорта')
let L = load('orlando'), r = RC.calc({ server: 'orlando', laws: L, items: items(L, [['УК', '12.8', 'ч. 3'], ['УК', '10.5']]) })
ok(r.term && r.term.text === '4 года' && r.term.min === 40, 'Орландо: 4 года + 3 года → поглощение 4 года, 40 минут')
ok(r.how.some((h) => /поглощение.*УК 5\.2 ч\. 4/.test(h)), 'Орландо: ссылка на УК 5.2 ч. 4')
ok(r.bail && r.bail.sum === 100000 && /ПК 34/.test(r.bail.how), 'Орландо: залог $25 000 × 4★ = $100 000 по ПК 34 (1★ = $25 000)')
{
	// 1★ = $25 000 (решение автора 10.12.2026): минимум закона — это первая звезда
	const fake = {
		uk: { id: 'uk', short: 'УК', parts: [{ chapters: [{ articles: [{ num: '1.1', title: 'Проба', parts: [{ n: 'Наказание', t: 'лишение свободы на срок 1 год' }] }] }] }] },
		pk: { id: 'pk', short: 'ПК', parts: [{ chapters: [{ articles: [{ num: '9', title: 'Залог', parts: [{ n: 'ч. 1', t: 'Сумма залога не может составлять менее 25 000$. За каждый уровень розыска (★) сумма увеличивается на 25 000$.' }] }] }] }] },
	}
	const r1 = RC.calc({ server: 'orlando', laws: fake, items: [{ law: 'uk', num: '1.1', label: 'УК 1.1' }] })
	ok(r1.bail && r1.bail.sum === 25000, '1★ — залог $25 000, не $50 000 (' + (r1.bail && r1.bail.how) + ')')
}
ok(!r.fine && r.rows[0].text.indexOf('или штраф') !== -1, 'Орландо: «или штраф» — выбор, в итог не складывается')
L = load('phoenix'); r = RC.calc({ server: 'phoenix', laws: L, items: items(L, [['УК', '12.8'], ['УК', '10.5'], ['УК', '17.2']]) })
ok(r.term && r.term.text === '50 мес.' && r.how.some((h) => /ПГО 1\.21/.test(h)), 'Финикс: 40 + 30 + 40 мес. → потолок 50 мес. (ПГО 1.21)')
ok(r.bail && r.bail.none && /4\.7\.3/.test(r.bail.how), 'Финикс: залога по формуле нет — ссылка на УК 4.7.3')
L = load('losangeles'); r = RC.calc({ server: 'losangeles', laws: L, items: items(L, [['УК', '12.8', 'ч. 1']]) })
ok(r.bail && r.bail.sum === 125000 && /таблице УК 5\.5/.test(r.bail.how), 'Лос-Анджелес: залог по таблице УК 5.5, 4★ — $125 000')
L = load('denver'); r = RC.calc({ server: 'denver', laws: L, items: items(L, [['УК', '17.2', 'ч. 1']]) })
ok(r.bail && r.bail.sum === 75000 && /за год/.test(r.bail.how), 'Денвер: залог $25 000 за год × 3 года = $75 000')
L = load('detroit'); r = RC.calc({ server: 'detroit', laws: L, items: items(L, [['УК', '12.8'], ['УК', '10.5']]) })
ok(r.bail && r.bail.sum > 0 && /самой серьёзной/.test(r.bail.how), 'Детройт: залог из статьи, по самой серьёзной')
L = load('miami'); r = RC.calc({ server: 'miami', laws: L, items: items(L, [['УК', '10.5'], ['УК', '17.2']]) })
ok(r.term && r.term.text === '50 мес.' && r.how.some((h) => /сложение/.test(h)), 'Майами: сложение 30 + 30 мес. → 50 мес.')
L = load('denver'); r = RC.calc({ server: 'denver', laws: L, items: items(L, [['УК', '12.8', 'ч. 1'], ['УК', '17.2', 'ч. 1']]) })
ok(r.how.some((h) => /на усмотрение/.test(h)), 'Денвер: на усмотрение — сказано, и по самой строгой тоже')
// статья только со штрафом — штраф в итог
let fineHit = null
L = load('orlando')
for (const l of Object.values(L)) { if (fineHit || !l.parts || !/^(АК|ДК)/.test(l.short || '')) continue
	for (const p of l.parts) for (const c of p.chapters) for (const a of c.articles) { if (fineHit) continue; const v = RC.variants(a)[0]; if (v.fine && !v.term && !v.stars) fineHit = { law: l.id, num: a.num, part: v.part, label: l.short + ' ' + a.num } } }
r = fineHit && RC.calc({ server: 'orlando', laws: L, items: [fineHit] })
ok(r && r.fine && !r.term, 'Орландо: статья только со штрафом (' + (fineHit && fineHit.label) + ') — штраф в итог, срока нет')
r = RC.calc({ server: 'orlando', laws: L, items: [{ law: 'uk', num: '999.9', label: 'УК 999.9' }] })
ok(r.rows[0].text === 'нет в законах сервера' && !r.term, 'статьи нет — честно, без чисел')

console.log(fails ? 'ПРОВАЛОВ: ' + fails + ' из ' + n : 'Все проверки пройдены: ' + n)
process.exit(fails ? 1 : 0)

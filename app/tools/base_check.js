/**
 * Проверка новой базы глазами приложения — перед отправкой в Protocol-Data (14.12.2026).
 *
 *   node tools/base_check.js <старая data> <новая data> [сервер …]   → JSON в stdout
 *
 * Зачем. Облако (parser/auto_gate.py) проверяет базу как данные: число статей, битые файлы,
 * повторы. 13.12.2026 оно пропустило Бостон с темами «Boston | Уголовный кодекс…»: текст тот
 * же, а у приложения УК стал «BУКШ», Bodycam и памятка потеряли срок задержания. Здесь каждый
 * сервер сравнивается со СВОЕЙ прошлой версией — откат того, что уже работало:
 *   • главные кодексы — УК и ПК под своими названиями (по ним Обзор, рапорт, «Отличия», Bodycam),
 *     у документа uk сокращение «УК», у pk — «ПК»;
 *   • памятка и Bodycam — порядок задержания, Миранда, срок задержания;
 *   • рапорт — доля статей Особенной части УК, у которых прочитано наказание;
 *   • поиск — ситуации набора A (test/sits19.js) в первой восьмёрке.
 * Сравнение, а не пороги: у Денвера порядка списком нет вовсе, и это не поломка.
 *
 * Ответ: {"servers": {"boston": {"fail": [...], "warn": [...]}}}. fail — сервер не отправлять
 * (auto_gate удержит его прежним), warn — в отчёт прогона.
 */
'use strict';
const fs = require('fs');
const path = require('path');

global.window = global.window || {};
const APP = path.join(__dirname, '..');
['search/proc_hints.js', 'search/search_hints.js', 'ai_engine.js', 'bodycam/voice_procedure.js', 'bodycam/voice_model.js', 'bodycam/voice_model_data.js', 'bodycam/voice_speech.js', 'bodycam/voice_others.js', 'bodycam/voice_asks.js', 'bodycam/voice_brain.js', 'laws/memo_data.js', 'laws/law_shorts.js']
	.forEach((f) => require(path.join(APP, f)));
const MD = require(path.join(APP, 'laws', 'memo_data.js'));
const RC = require(path.join(APP, 'laws', 'report_calc.js'));
const LS = require(path.join(APP, 'laws', 'law_shorts.js'));
const { SITS, clean } = require(path.join(APP, 'test', 'sits19.js'));
const VP = window.VoiceProcedure, VB = window.VoiceBrain, EN = window.ProtocolAI;

// как в registry.py: «уголовн… кодекс» в начале названия, без приложений и поправок
const MAIN = [
	{ short: 'УК', name: 'Уголовный кодекс', re: /^\W*уголовн[а-яё]*\s+кодекс/i },
	{ short: 'ПК', name: 'Процессуальный кодекс', re: /^\W*(уголовно-)?процессуальн[а-яё]*\s+кодекс/i },
];
const NOT_CODE = /приложени|поправк|изменени|дополнени|коммент/i;
const cleanTitle = (t) => clean(String(t || '').replace(/^\s*\[[^\]]{1,40}\]\s*/, ''));

function readSet(dir, name) {
	const f = path.join(dir, name + '.json');
	if (!fs.existsSync(f)) return null;
	try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return undefined; }
}
const asList = (obj) => Object.keys(obj).map((k) => Object.assign({ id: k }, obj[k])).filter((l) => l && l.parts);

function mainCodes(list) {
	const out = {};
	MAIN.forEach((m) => { out[m.short] = list.some((l) => m.re.test(cleanTitle(l.title)) && !NOT_CODE.test(l.title || '')); });
	return out;
}

function memo(server, list) {
	const m = MD.build({ server, serverName: server, laws: list, pins: [], VP, VB, engine: EN });
	const sec = (id) => m.sections.filter((s) => s.id === id)[0];
	const order = sec('order'), mir = sec('miranda');
	const proc = VP.read(list) || {};
	return {
		steps: order ? [].concat.apply([], order.groups.map((g) => g.items)).length : 0,
		// шаги, которые Bodycam узнаёт в речи: одного счёта мало — у Сан-Франциско вместо 22 шагов
		// остались 4 названия стадий, и «меньше четырёх» этого не поймало (декабрь 2026)
		known: proc.strict ? (proc.steps || []).filter((s) => s.topics.length).length : 0,
		miranda: mir ? mir.items.length : 0,
		timers: (proc.timers || []).map((t) => t.id),
	};
}

function reportShare(list) {
	const uk = list.find((l) => l.id === 'uk') || list.find((l) => /^УК/.test(l.short || ''));
	if (!uk) return null;
	let t = 0, o = 0;
	uk.parts.forEach((p) => (p.chapters || []).forEach((c) => (c.articles || []).forEach((a) => {
		if (+String(a.num).split('.')[0] < 6) return;   // Особенная часть, как в test:report
		t++;
		try { if (RC.variants(a).some((x) => x.term || x.stars || x.fine)) o++; } catch (e) { /* не прочитано */ }
	})));
	return t ? { t, o, share: o / t } : null;
}

function searchHits(server, obj, rules) {
	const ukId = Object.keys(obj).find((k) => String(obj[k].short || '').toUpperCase() === 'УК');
	if (!ukId) return null;
	const codes = {};
	Object.keys(obj).forEach((k) => { codes['law:' + k] = obj[k]; });
	Object.keys(rules || {}).forEach((k) => { codes['rules:' + k] = rules[k]; });
	const idx = new EN.ServerIndex(server, codes);
	const arts = [];
	obj[ukId].parts.forEach((p) => p.chapters.forEach((c) => c.articles.forEach((a) => arts.push({ num: String(a.num), t: clean(a.title) }))));
	let n = 0, r8 = 0;
	SITS.forEach((s) => {
		const want = arts.filter((a) => s[2].test(a.t) && !(s[3] && s[3].test(a.t))).map((a) => a.num);
		if (!want.length) return;
		n++;
		const hits = idx.searchBalanced(s[0], 30, 8).slice(0, 8);
		if (hits.some((h) => (h.doc.code_short || '').toUpperCase() === 'УК' && want.indexOf(String(h.doc.num)) >= 0)) r8++;
	});
	return { n, r8 };
}

function compare(server, oldObj, newObj, oldRules, newRules) {
	const fail = [], warn = [];
	// приложение даёт тёзкам разные сокращения при загрузке — так же и здесь
	const oldL = LS.distinct(asList(oldObj)), newL = LS.distinct(asList(newObj));

	const mo = mainCodes(oldL), mn = mainCodes(newL);
	MAIN.forEach((m) => {
		if (mo[m.short] && !mn[m.short]) {
			const like = newL.filter((l) => new RegExp(m.re.source.replace('^\\W*', ''), 'i').test(l.title || '')).map((l) => '«' + l.title + '»');
			fail.push(`нет документа «${m.name}…» в начале названия` + (like.length ? ` (есть ${like.slice(0, 2).join(', ')})` : '') +
				' — приложение его не узнает (Обзор, главные кодексы, рапорт, «Отличия»)');
		}
	});
	[['uk', 'УК'], ['pk', 'ПК']].forEach(([id, sh]) => {
		const o = oldObj[id], n = newObj[id];
		if (o && o.short === sh && n && n.short !== sh) fail.push(`у ${id} сокращение «${n.short}» вместо «${sh}» — поиск «${sh.toLowerCase()} 12.8» его не найдёт`);
	});
	const oldLatin = new Set(oldL.filter((l) => /^[A-Z]/.test(l.short || '')).map((l) => l.short));
	const newLatin = newL.filter((l) => /^[A-Z]/.test(l.short || '') && !oldLatin.has(l.short));
	if (newLatin.length) warn.push('сокращения с латиницы: ' + newLatin.map((l) => l.short + ' «' + l.title + '»').slice(0, 4).join(', '));

	let a, b;
	try { a = memo(server, oldL); } catch (e) { a = null; }
	try { b = memo(server, newL); } catch (e) { fail.push('памятка не собирается: ' + e.message); }
	if (a && b) {
		if (a.steps >= 4 && b.steps < 4) fail.push(`порядок задержания: шагов ${a.steps} → ${b.steps} (Bodycam и памятка)`);
		else if (a.known >= 4 && b.known < a.known * 0.6) fail.push(`порядок задержания: узнаваемых шагов ${a.known} → ${b.known} — похоже, закон переписали, а читатель не понял (Bodycam и памятка)`);
		else if (b.known < a.known) warn.push(`порядок задержания: узнаваемых шагов ${a.known} → ${b.known}`);
		if (a.miranda >= 2 && b.miranda < 2) fail.push(`правило Миранды: пунктов ${a.miranda} → ${b.miranda}`);
		if (a.timers.indexOf('detention') >= 0 && b.timers.indexOf('detention') < 0) fail.push('пропал срок задержания (Bodycam и памятка)');
		const lost = a.timers.filter((t) => t !== 'detention' && b.timers.indexOf(t) < 0);
		if (lost.length) warn.push('сроки Bodycam: пропали ' + lost.join(', ') + ' — в законе убрали или читатель не понял новые слова?');
	}

	const ra = reportShare(oldL), rb = reportShare(newL);
	if (ra && rb) {
		const d = ra.share - rb.share;
		const txt = `рапорт: наказание прочитано у ${rb.o}/${rb.t} статей УК (было ${ra.o}/${ra.t})`;
		if (d >= 0.10) fail.push(txt);
		else if (d >= 0.03) warn.push(txt);
	} else if (ra && !rb) fail.push('рапорт: УК не найден');

	try {
		const sa = searchHits(server, oldObj, oldRules), sb = searchHits(server, newObj, newRules);
		if (sa && sb && sa.n >= 5) {
			const lostN = sa.r8 - sb.r8;
			const txt = `поиск: ситуаций в первой восьмёрке ${sb.r8}/${sb.n} (было ${sa.r8}/${sa.n})`;
			if (lostN >= Math.max(3, Math.ceil(sa.r8 * 0.2))) fail.push(txt);
			else if (lostN >= 2) warn.push(txt);
		} else if (sa && !sb) fail.push('поиск: УК не найден');
	} catch (e) { warn.push('поиск не проверен: ' + e.message); }
	return { fail, warn };
}

function main(argv) {
	const [oldDir, newDir, ...only] = argv;
	if (!oldDir || !newDir) { console.error('node tools/base_check.js <старая data> <новая data> [сервер …]'); return 2; }
	const names = only.length ? only : fs.readdirSync(newDir).filter((f) => /\.json$/.test(f) && f !== 'manifest.json').map((f) => f.replace(/\.json$/, ''));
	const oldRules = readSet(oldDir, 'rules') || {}, newRules = readSet(newDir, 'rules') || {};
	const out = { servers: {} };
	names.filter((s) => s !== 'rules').forEach((s) => {
		const o = readSet(oldDir, s), n = readSet(newDir, s);
		if (!o || !n) return;   // новый сервер, битый файл — это проверяет auto_gate
		try { out.servers[s] = compare(s, o, n, oldRules, newRules); }
		catch (e) { out.servers[s] = { fail: [], warn: ['проверка приложения упала: ' + e.message] }; }
	});
	process.stdout.write(JSON.stringify(out));
	return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { compare, main };

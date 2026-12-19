/**
 * search_meaning.js — фразы игроков по смыслу (19.12.2026).
 *
 * Поиск по словам не видит, что «наставил ствол на кассира» — это разбой: общих слов нет. Слой фраз (search_hints.js)
 * помогает, только когда игрок сказал похоже на одну из фраз. Здесь те же фразы сравниваются с вопросом по смыслу:
 * языковая модель voice_meaning.js (её же слушает Bodycam) переводит вопрос в 312 чисел, а числа фраз посчитаны заранее
 * (tools/gen-meaning.js → search_meaning.bin, по байту на число). Само сравнение и слияние с обычным поиском —
 * в ai_engine.js (meaningSearch, searchBalanced).
 *
 * Нет файла, модели или моста — поиск работает как раньше. Фразу к названию изменили — у этого названия смысла нет
 * (отпечаток не совпал), остальные работают; пересобрать — node tools/gen-meaning.js.
 * ES5: окно — классический <script>.
 */
(function () {
	'use strict';
	// Какие словари идут в файл. Все: со смыслом одного УК вопросы о ДК, АК и ПК уходили из пятёрки (ai_engine.js, MEAN_*)
	var SETS = ['ProtocolHints', 'ProtocolHintsRoad', 'ProtocolHintsAdm', 'ProtocolHintsProc'];

	function phrases(text) { return String(text || '').split(';').map(function (s) { return s.trim(); }).filter(Boolean); }
	// FNV-1a — отпечаток фраз одного названия: поменяли фразы — старые числа к ним не подставятся
	function hash(s) {
		var h = 0x811c9dc5;
		for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
		return h >>> 0;
	}

	/** Что считать: {phrases: [...], sets: {имя: {titles, n, h}}, sha} — для tools/gen-meaning.js. */
	function plan(win) {
		var out = { phrases: [], sets: {} }, all = '';
		SETS.forEach(function (name) {
			var src = win[name] || {}, s = { titles: [], n: [], h: [] };
			// темы ПК (proc_hints.js) — список [правило, фразы]: ключ — текст правила
			var keys = Array.isArray(src) ? src.map(function (x) { return x[0].source; }) : Object.keys(src);
			var text = Array.isArray(src) ? function (t, i) { return src[i][1]; } : function (t) { return src[t]; };
			keys.forEach(function (t, i) {
				var p = phrases(text(t, i));
				if (!p.length) return;
				s.titles.push(t); s.n.push(p.length); s.h.push(hash(p.join('\n')));
				out.phrases = out.phrases.concat(p);
				all += t + '\n' + p.join('\n') + '\n';
			});
			out.sets[name] = s;
		});
		out.sha = hash(all).toString(16) + '-' + out.phrases.length;
		return out;
	}

	/** Разобрать search_meaning.bin (Uint8Array или Buffer). */
	function open(bytes) {
		var buf = bytes.byteOffset % 4 || bytes.byteLength !== bytes.buffer.byteLength ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes.buffer;
		var hl = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)).trim());
		var at = 4 + hl, m = { d: head.d, n: head.n, sha: head.sha, rows: {} };
		m.scale = new Float32Array(buf, at, head.n);
		m.q = new Int8Array(buf, at + head.n * 4, head.n * head.d);
		var row = 0;
		Object.keys(head.sets).forEach(function (name) {
			var s = head.sets[name], by = {};
			s.titles.forEach(function (t, i) { by[t] = [row, s.n[i], s.h[i]]; row += s.n[i]; });
			m.rows[name] = by;
		});
		if (row !== head.n) throw new Error('search_meaning.bin повреждён');
		return m;
	}

	var M = null, VM = null, asked = null;
	function vm() { return VM || (typeof window !== 'undefined' && window.VoiceMeaning) || null; }

	/** Строки фраз названия key словаря name: [первая, сколько] — или null (нет файла, нет названия, фразы с тех пор другие). */
	function rows(name, key, text) {
		var by = M && M.rows[name], r = by && by[key];
		if (!r) return null;
		if (r.c === undefined) r.c = hash(phrases(text).join('\n')) === r[2];
		return r.c ? r : null;
	}
	/** Вопрос → числа, или null, пока модель не загружена. */
	function vector(text) { var v = vm(); return M && v && v.ready() ? v.vector(text) : null; }
	/** Близость фразы row к вопросу (числа вопроса — vector). */
	function dot(row, v) {
		var d = M.d, q = M.q, at = row * d, s = 0;
		for (var j = 0; j < d; j++) s += q[at + j] * v[j];
		return s * M.scale[row];
	}

	/** Окно: взять оба файла у главного процесса. Нет файла или моста — без смысла. */
	function load() {
		if (asked) return asked;
		var api = typeof window !== 'undefined' && window.winAPI && window.winAPI.searchMeaning, v = vm();
		if (!api || !v) return Promise.resolve(false);
		asked = Promise.all([api(), v.load()]).then(function (r) {
			if (r[0]) M = open(new Uint8Array(r[0]));
			return !!(M && r[1]);
		}).catch(function (e) { console.warn('search_meaning:', e && e.message); M = null; return false; });
		return asked;
	}

	if (typeof module === 'object' && module && module.exports && typeof require === 'function') {
		var fs = require('fs'), path = require('path');
		try {
			VM = require('../bodycam/voice_meaning.js');
			if (!VM.ready()) VM.set(fs.readFileSync(path.join(__dirname, '..', 'bodycam', 'voice_meaning.bin')));   // global.window стоял раньше — сама не взяла
			M = open(fs.readFileSync(path.join(__dirname, 'search_meaning.bin')));
		} catch (e) { M = null; }
	}

	var API = {
		SETS: SETS, plan: plan, open: open, load: load, rows: rows, vector: vector, dot: dot,
		ready: function () { var v = vm(); return !!(M && v && v.ready()); },
		fresh: function (win) { return !!(M && M.sha === plan(win).sha); },   // файл посчитан по этим словарям (проверки)
		set: function (bytes) { M = bytes ? open(bytes) : null; }   // для проверок: null — как без файла
	};
	if (typeof window !== 'undefined') window.SearchMeaning = API;
	if (typeof module === 'object' && module && module.exports) module.exports = API;
})();

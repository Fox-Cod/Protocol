/**
 * Свои фразы Bodycam (27.12.2026): офицер показал, что значит его реплика, — дальше она узнаётся сама.
 *
 * Правила и модели не трогаются: свои фразы — отдельный список сверху. Сравнение нарочно строгое — те же слова в том же
 * порядке, допускается одно-два расслышанных иначе: фраза «поехали в участок» не должна сделать доставкой «поехали обедать».
 * Хранится только на этом ПК и только речь своего микрофона (решает окно, lumen.html).
 *
 *   VoiceLearn.add(list, 'Так, ксиву видишь?', 'badge') → { list, ok, why }
 *   VoiceLearn.match(list, 'Ну ксиву видишь?')          → ['badge']
 */
(function () {
	'use strict';
	var MAX = 60, WORDS_MAX = 25, OVER = 0.8;
	// вставные слова: в счёт не идут ни в образце, ни в реплике
	var FILL = {};
	'а и ну так вот это э эм мм короче значит типа в во на с со к по у же бы ли да то там тут просто давай сейчас слушай слушайте смотри смотрите'.split(' ').forEach(function (w) { FILL[w] = 1; });
	// ответ, а не действие: одним таким словом этап не отмечают
	var BARE = {};
	'хорошо понятно понял поняла ладно спасибо конечно нормально привет здравствуйте ясно окей ага нет не есть можно что как где когда почему стоп стой'.split(' ').forEach(function (w) { BARE[w] = 1; });

	/** Слова реплики: без вставных и цифр; «не» — признак следующего слова. */
	function words(text) {
		var out = [], neg = false;
		String(text || '').toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z\s-]/g, ' ').split(/[\s-]+/).forEach(function (w) {
			if (!w) return;
			if (w === 'не' || w === 'ни' || w === 'без') { neg = true; return; }
			if (FILL[w]) return;
			out.push({ w: w, neg: neg }); neg = false;
		});
		return out;
	}
	function sentences(t) { return String(t || '').match(/[^.!?…]+[.!?…]*/g) || []; }
	function off(a, b) {   // расстояние не больше одной буквы
		if (Math.abs(a.length - b.length) > 1) return false;
		var i = 0; while (i < a.length && a[i] === b[i]) i++;
		return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
	}
	function same(a, b) {
		if (a.neg !== b.neg) return false;
		if (a.w === b.w) return true;
		var n = Math.min(a.w.length, b.w.length);
		return (n >= 6 && a.w.slice(0, 5) === b.w.slice(0, 5) && Math.abs(a.w.length - b.w.length) <= 3) || (n >= 4 && off(a.w, b.w));
	}
	/** Сколько слов образца идут в окне в том же порядке. */
	function common(p, u) {
		var prev = [], i, j;
		for (j = 0; j <= u.length; j++) prev[j] = 0;
		for (i = 1; i <= p.length; i++) {
			var cur = [0];
			for (j = 1; j <= u.length; j++) cur[j] = same(p[i - 1], u[j - 1]) ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
			prev = cur;
		}
		return prev[u.length];
	}
	function hits(p, u, exact) {
		if (!p.length || !u.length) return false;
		if (p.length <= 2) return exact.some(function (s) { return s.length === p.length && common(p, s) === p.length; });
		var need = Math.ceil(p.length * OVER), win = p.length + 2;
		for (var at = 0; at === 0 || at + need <= u.length; at++) {
			if (common(p, u.slice(at, at + win)) >= need) return true;
		}
		return false;
	}

	/** Годится ли фраза, чтобы её запомнить: '' — да, иначе — почему нет. */
	function why(text) {
		var w = words(text);
		if (!w.length || (w.length === 1 && (w[0].w.length < 5 || BARE[w[0].w]))) return 'short';
		if (w.length === 2 && w.every(function (x) { return BARE[x.w] || x.w.length < 4; })) return 'short';
		if (w.length > WORDS_MAX) return 'long';
		return '';
	}
	function add(list, text, topic) {
		text = String(text || '').replace(/\s+/g, ' ').trim();
		var bad = why(text), p = words(text);
		list = clean(list);
		if (bad) return { list: list, ok: false, why: bad };
		// та же фраза под другим этапом — поправка, а не вторая запись
		var rest = list.filter(function (x) { var w = words(x.t); return !(w.length === p.length && common(p, w) === p.length); });
		rest.push({ t: text, k: topic });
		return { list: rest.slice(-MAX), ok: true, why: '' };
	}
	function clean(list) {
		return (Array.isArray(list) ? list : []).filter(function (x) { return x && typeof x.t === 'string' && typeof x.k === 'string' && !why(x.t); }).slice(-MAX);
	}

	/** Этапы, которым офицер научил похожей фразой. */
	function match(list, raw) {
		if (!list || !list.length) return [];
		var u = words(raw), ss = sentences(raw), exact = ss.map(words), out = [];
		var asks = ss.map(function (s) { return /\?/.test(s); });
		list.forEach(function (x) {
			if (out.indexOf(x.k) !== -1) return;
			// сказано утверждением, а здесь вопрос: «обыск был?» — не «обыск»
			var ask = /\?/.test(x.t), src = ask ? u : [].concat.apply([], exact.filter(function (s, i) { return !asks[i]; }));
			if (hits(words(x.t), src, ask ? exact : exact.filter(function (s, i) { return !asks[i]; }))) out.push(x.k);
		});
		return out;
	}

	var API = { add: add, match: match, clean: clean, why: why, MAX: MAX };
	if (typeof window !== 'undefined') window.VoiceLearn = API;
	if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();

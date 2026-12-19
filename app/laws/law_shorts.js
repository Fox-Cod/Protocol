// Сокращение документа — одно на сервер (12.12.2026).
//
// Сокращения приходят с форума или складываются парсером из первых букв, и у разных
// документов они совпадают: в Нью-Йорке и Денвере «КШСА» — и Конституция, и
// Административный кодекс (70 и 42 общих номера), в Чикаго «КЗПШ» — три закона. Ссылка
// «КШСА ст. 5» открывала первый из них, а ИИ видел в подборке две разные статьи с одной
// пометкой. Здесь у таких документов сокращения становятся разными — при загрузке базы
// (law_loader.js), поэтому одинаково у окна, ИИ, Bodycam, памятки и рапорта. Файлы базы
// не меняются; избранное, правки и памятка держатся за id документа, не за сокращение.
//
// Прежнее сокращение остаётся в law.abbr: его пишут игроки, оно в старых чатах и черновиках.
// Вид — заглавные буквы, не больше шести: столько ждут разборы ссылок (REF_RE, citeRefs).
(function (root) {
	'use strict';
	var MAX = 6;
	// слова, которые ничего не отличают
	var STOP = /^(?:закон|законе|конституционный|кодекс|правила|штата?|сан|андреас|san|andreas|sa|о|об|обо|и|в|на|по|от|для|статусе|деятельности)$/;
	// привычные сокращения отличающего слова; остальные — первые буквы
	var KNOWN = [[/^оперативно/, 'ОРД'], [/^охотнич/, 'ОХОТ'], [/^прокур/, 'ПРОК'], [/^правительств/, 'ПРАВ'], [/^правосуди/, 'ПСУД']];

	function words(title) {
		return String(title || '').toLowerCase().replace(/ё/g, 'е').split(/[^a-zа-я]+/).filter(function (w) { return w && !STOP.test(w); });
	}
	function stem(w) { return w.slice(0, 6); }
	function prefix(title) {
		var t = String(title || '').toLowerCase();
		return /конституционный\s+закон/.test(t) ? 'КЗ' : /закон/.test(t) ? 'З' : /правила/.test(t) ? 'П' : /кодекс/.test(t) ? 'К' : '';
	}
	// кандидаты на новое сокращение, от лучшего к худшему; mates — названия тёзок
	function variants(title, mates) {
		var t = String(title || '').toLowerCase(), out = [];
		if (/^\s*конституция/.test(t)) out.push('КОНСТ');
		if (/кодекс/.test(t) && /административн/.test(t)) out.push('АК');
		var w = words(title), others = mates.map(function (m) { return words(m).map(stem); });
		// первое слово, которого нет ни у одного тёзки
		var at = -1;
		w.forEach(function (x, i) { if (at < 0 && !others.some(function (o) { return o.indexOf(stem(x)) >= 0; })) at = i; });
		if (at < 0) return out;
		var pre = prefix(title), lead = w.slice(0, at).map(function (x) { return x.charAt(0); }).join('');
		var kn = KNOWN.filter(function (k) { return k[0].test(w[at]); })[0];
		var tails = kn ? [kn[1]] : [];
		for (var n = 3; n <= MAX; n++) tails.push(w[at].slice(0, n));
		// с первыми буквами общих слов (ЗГТЕР), затем без них
		[pre + lead, pre, ''].forEach(function (head) {
			tails.forEach(function (tail) { var s = (head + tail).toUpperCase(); if (s.length >= 2 && s.length <= MAX) out.push(s); });
		});
		return out;
	}
	var norm = function (s) { return String(s || '').toUpperCase().replace(/\s+/g, ''); };

	// Меняет laws на месте и возвращает его же. Повторный вызов ничего не меняет.
	function distinct(laws) {
		if (!laws || typeof laws !== 'object') return laws;
		var groups = {}, used = {};
		Object.keys(laws).forEach(function (id) {
			var l = laws[id], s = l && norm(l.short);
			if (s) (groups[s] = groups[s] || []).push(id);
		});
		Object.keys(groups).forEach(function (s) { if (groups[s].length === 1) used[s] = 1; });
		Object.keys(groups).forEach(function (s) {
			var ids = groups[s];
			if (ids.length < 2) return;
			ids.forEach(function (id) {
				var l = laws[id];
				var mates = ids.filter(function (x) { return x !== id; }).map(function (x) { return laws[x].title; });
				var pick = variants(l.title, mates).filter(function (v) { return !used[v]; })[0];
				// названия одинаковы — отличить нечем: цифрой, чтобы ссылка не вела в чужой документ, нельзя
				// (её приняли бы за номер статьи), поэтому остаётся как было
				if (!pick) return;
				used[pick] = 1;
				l.abbr = l.short;
				l.short = pick;
			});
		});
		return laws;
	}

	var api = { distinct: distinct };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	if (root) root.LawShorts = api;
})(typeof window !== 'undefined' ? window : null);

/*
 * Закон целиком — обычным текстом и обратно (24.12.2026, просьба автора: «редактировать целые кодексы разом, чтобы можно было
 * копировать и вставить»). По нему работают «Мои правки»: человек правит текст или вставляет свой (хоть с форума), Protocol
 * собирает из него закон той же формы, что база: parts → chapters → articles, — и дальше его читают поиск, ИИ, памятка, Bodycam.
 *
 *   format(law) → текст          parse(text) → { parts, stats, warn: [{line, text}], index: [{line, num, title, chapter}] }
 *   diff(base, mine) → { added, removed, changed, same }     mark(law) — отпечаток текста (закон на форуме изменился?)
 *   bake(law, get) — закон с правками отдельных статей (get(статья) → правка или null)
 *
 * Вид текста — как на форуме:
 *   Раздел I. …            или «# любое название»   (два раздела подряд: первый — уровень над вторым, «Общая часть»)
 *   Глава V. …             или «## любое название»
 *   Статья 12.8. Название
 *   ч. 1. текст            пункты «1.», «1)», «п. 1» — тоже части; «Наказание: …», «Примечание: …»
 * format сам проверяет каждую статью обратным чтением: не сошлось (в тексте своя нумерация) — метки пишутся точно, «[[ч. 1]] …»,
 * и внутри такой статьи других меток нет. Строка с «\» в начале — просто текст, даже если похожа на заголовок.
 * Без потерь на всей базе — test/law_text_test.js.
 *
 * Без Electron: в окне — window.LawText, в Node — модуль.
 */
(function () {
	'use strict';

	var NAMED = ['Наказание', 'Исключение', 'Примечание', 'Пояснение', 'Пример', 'Уточнение', 'Дополнение', 'Комментарий', 'Оговорка', 'Толкование', 'Отягчение', 'Смягчение', 'Стадия'];
	var RE_NAMED = new RegExp('^(' + NAMED.join('|') + ')(?![А-Яа-яЁёA-Za-z])\\s*(\\d+(?:\\.\\d+)*)?\\s*[:.—–-]\\s*(.*)$', 'i');
	var RE_ART = /^(?:статья|ст\.|section)\s*(\d+(?:\.\d+)*)(\*{0,3}\s*[.):]|\s*[—–-])?\s*(.*)$/i;
	var RE_CH = /^глава\s+(?:\d|[IVXLCХІС]+(?![А-Яа-яЁёA-Za-z]))/i;
	var RE_PART = /^(?:раздел\s+(?:\d|[IVXLCХІС]+(?![А-Яа-яЁёA-Za-z]))|(?:общая|особенная|заключительная)\s+часть$)/i;
	var RE_CHAST = /^(?:ч\.|часть|п\.|пункт)\s*(\d+(?:\.\d+)*)\s*(?:[.):—–-]\s*|\s+|$)(.*)$/i;
	var RE_NUM = /^(\d+(?:\.\d+)*)\s?[.)]\s+(\S.*)$/;
	var RE_BARE2 = /^(\d+\.\d+(?:\.\d+)*)[.)]?\s+([А-ЯЁA-Z«"“(\[★*].*)$/;   // «10.1 Кража…», «10.1. (F) Кража…»
	var RE_EXACT = /^\[\[([^\[\]]{0,60})\]\]\s?(.*)$/;

	function str(s) { return String(s == null ? '' : s); }

	// заголовок ли строка: 'part' | 'ch' | 'art' | ''
	function head(s) {
		if (/^##\s/.test(s)) return 'ch';
		if (/^#\s/.test(s)) return 'part';
		if (RE_PART.test(s)) return 'part';
		if (RE_CH.test(s)) return 'ch';
		var m = RE_ART.exec(s);
		// «Статья 5 настоящего кодекса…» посреди текста — не заголовок: у заголовка после номера знак, большая буква или ничего
		if (m && (m[2] || !m[3] || /^[А-ЯЁA-Z«"“([★\d]/.test(m[3]))) return 'art';
		return '';
	}
	// метка части: { n, t } или null
	function label(s) {
		var m = RE_CHAST.exec(s) || RE_NUM.exec(s);
		if (m) return { n: 'ч. ' + m[1], t: m[2] };
		m = RE_NAMED.exec(s);
		if (m) return { n: NAMED.filter(function (w) { return w.toLowerCase() === m[1].toLowerCase(); })[0] + (m[2] ? ' ' + m[2] : ''), t: m[3] };
		return null;
	}

	// b — следующий номер после a: «10.1» → «10.2», «9.9» → «10.1»; «10» → «10.2» — нет, это часть статьи 10
	function follows(a, b) {
		if (!a || b.indexOf(a + '.') === 0) return false;
		var x = a.split('.').map(Number), y = b.split('.').map(Number);
		if (y[0] !== x[0]) return y[0] === x[0] + 1 && y[1] <= 1;
		for (var i = 1; i < y.length; i++) { var d = y[i] - (x[i] || 0); if (d) return d > 0 && d <= 3; }
		return false;
	}

	function parse(text) {
		var lines = str(text).replace(/\r\n?/g, '\n').replace(/[\u200b\ufeff]/g, '').replace(/\u00a0/g, ' ').split('\n');
		var out = [], warn = [], index = [], part = null, ch = null, art = null, exact = false;
		var kinds = lines.map(function (l) { return head(l.trim()); });
		// «Статья» в тексте нет вовсе (правила проекта, часть законов): статьи — строки «1.20 …» и «1. …»
		var bare = kinds.indexOf('art') < 0, lastNum = '', kids = false, n2 = 0, nCh = 0;
		lines.forEach(function (l) { l = l.trim(); if (RE_BARE2.test(l)) n2++; else if (/^(?:ч\.|часть)\s*\d/i.test(l)) nCh++; });
		// «3. Название», а следом «3.1 …» — статья-заголовок: её пункты 3.1, 3.2 — тоже статьи
		function opens(i, num) { for (var j = i + 1; j < lines.length; j++) { var q = lines[j].trim(); if (q) return q.indexOf(num + '.1') === 0 && RE_BARE2.test(q); } return false; }
		function needPart() { if (!part) { part = { title: 'КОДЕКС', chapters: [] }; out.push(part); } }
		function needCh() { needPart(); if (!ch) { ch = { title: 'Общие положения', articles: [] }; part.chapters.push(ch); } }
		function addArt(num, title, i) {
			needCh();
			art = { num: num, title: title.trim(), parts: [] }; exact = false;
			ch.articles.push(art); lastNum = num; kids = false;
			index.push({ line: i, num: num, title: art.title, chapter: ch.title, art: art });
		}
		lines.forEach(function (raw, i) {
			var s = raw.trim();
			if (!s) return;
			var k = kinds[i], m;
			if (s.charAt(0) === '\\') { s = s.slice(1); k = 'text'; }
			else if (k === 'part') {
				var pt = s.replace(/^#\s+/, '').trim();
				// раздел сразу под разделом — первый был уровнем над ним («Общая часть»)
				if (part && part._own && !part.chapters.length && !part.intro) { part.upper = part.title; part.title = pt; }
				else { part = { title: pt, chapters: [], _own: true }; out.push(part); }
				ch = art = null; return;
			} else if (k === 'ch') { needPart(); ch = { title: s.replace(/^##\s+/, '').trim(), articles: [] }; part.chapters.push(ch); art = null; index.push({ line: i, ch: true, title: ch.title }); return; }
			else if (k === 'art') { m = RE_ART.exec(s); addArt(m[1], m[3], i); return; }
			else if (bare && (m = RE_BARE2.exec(s) || (n2 < 3 && RE_NUM.exec(s)))) { addArt(m[1], m[2], i); return; }
			else if (n2 >= 3 && !exact && (m = /^(\d+)\.\s+(\S.*)$/.exec(s)) && (!lastNum || +m[1] === parseInt(lastNum, 10) + 1) && opens(i, m[1])) { addArt(m[1], m[2], i); kids = true; return; }
			// «10.2 Грабёж…» среди «Статей»: следующий номер, и не часть этой статьи («10» → «10.2») — отдельная статья
			else if (!exact && (m = RE_BARE2.exec(s)) && (follows(lastNum, m[1]) || (m[1].indexOf(lastNum + '.') === 0 && lastNum && (kids || (nCh > 9 && lastNum.indexOf('.') > 0))))) { var kd = kids; addArt(m[1], m[2], i); kids = kd && m[1].split('.').length < 3; return; }
			if (!art) {   // вступление главы или раздела
				if (!part && !ch) needCh();
				var box = ch || part;
				box.intro = box.intro ? box.intro + '\n' + s : s;
				return;
			}
			if (k !== 'text' && (m = RE_EXACT.exec(s))) {
				exact = true; art.parts.push({ n: m[1], t: m[2] }); return;
			}
			var lb = k === 'text' || exact ? null : label(s);
			if (lb) { art.parts.push(lb); return; }
			if (!art.title && !art.parts.length && k !== 'text') { art.title = s; index[index.length - 1].title = s; return; }   // «Статья 1.» и название строкой ниже
			var last = art.parts[art.parts.length - 1];
			if (!last) art.parts.push({ n: '', t: s });
			else last.t = last.t ? last.t + '\n' + s : s;
		});
		var st = { parts: 0, chapters: 0, articles: index.filter(function (x) { return !x.ch; }).length, chars: str(text).length };
		out.forEach(function (p) { delete p._own; p.chapters.forEach(function (c) { if (c.articles.length || c.intro) st.chapters++; }); });
		st.parts = out.filter(function (p) { return !/^кодекс$/i.test(p.title); }).length;
		var seen = {}, dup = 0;
		index.forEach(function (x) {
			if (x.ch) return;
			var key = x.chapter + '\n' + x.num;
			if (seen[key]) { if (dup++ < 20) warn.push({ line: x.line, text: 'Статья ' + x.num + ' уже есть в этой главе (строка ' + (seen[key]) + ')' }); }
			else seen[key] = x.line + 1;
			if (!x.art.title && !x.art.parts.length) warn.push({ line: x.line, text: 'Статья ' + x.num + ' пустая' });
			delete x.art;
		});
		if (/\ufffd/.test(text)) warn.push({ line: lines.findIndex(function (l) { return /\ufffd/.test(l); }), text: 'Испорченные буквы «�» — скопируйте текст заново' });
		return { parts: out, stats: st, warn: warn, index: index };
	}

	// строка обычного текста, похожая на заголовок или точную метку, — с «\»; intro — вступление: там и «1. …» не статья
	function plain(t, intro) {
		return str(t).split('\n').map(function (l) { return head(l.trim()) || RE_EXACT.test(l) || l.charAt(0) === '\\' || RE_BARE2.test(l) || (intro && RE_NUM.test(l)) ? '\\' + l : l; }).join('\n');
	}
	function fmtArt(a) {
		function put(exact) {
			var L = ['Статья ' + a.num + '.' + (a.title ? ' ' + a.title : '')];
			(a.parts || []).forEach(function (p) {
				var n = str(p.n), t = plain(p.t);
				if (exact) L.push('[[' + n + ']]' + (p.t ? ' ' + str(p.t).split('\n').map(function (l, i) { return i ? plain(l) : l; }).join('\n') : ''));
				else L.push(!n ? t : /^ч\. /.test(n) ? n + '.' + (p.t ? ' ' + str(p.t) : '') : n + ':' + (p.t ? ' ' + str(p.t) : ''));
			});
			return L.join('\n');
		}
		var s = put(false), r = parse(s), b = r.index.length === 1 && r.parts[0].chapters[0].articles[0];
		return b && canonArt(b) === canonArt(a) ? s : put(true);
	}
	function format(law) {
		var L = [];
		(law.parts || []).forEach(function (p, i) {
			var t = str(p.title);
			if (i || !/^кодекс$/i.test(t) || p.upper || p.intro) {
				if (p.upper) L.push('', '# ' + p.upper);
				L.push(p.upper ? '# ' + t : '\n' + (RE_PART.test(t) ? t : '# ' + t));
			}
			if (p.intro) L.push(plain(p.intro, true));
			(p.chapters || []).forEach(function (c) {
				var ct = str(c.title);
				L.push('', RE_CH.test(ct) && head(ct) === 'ch' ? ct : '## ' + ct);
				if (c.intro) L.push(plain(c.intro, true));
				(c.articles || []).forEach(function (a) { L.push('', fmtArt(a)); });
			});
		});
		return L.join('\n').replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n') + '\n';
	}

	function canonArt(a) { return JSON.stringify([str(a.num), str(a.title), (a.parts || []).map(function (p) { return [str(p.n), str(p.t)]; })]); }
	function canon(law) {
		return JSON.stringify((law.parts || []).map(function (p) {
			return [str(p.title), str(p.upper), str(p.intro), (p.chapters || []).map(function (c) { return [str(c.title), str(c.intro), (c.articles || []).map(canonArt)]; })];
		}));
	}
	function mark(law) {
		var t = canon(law), a = 5381, b = 52711;
		for (var i = 0; i < t.length; i++) { var c = t.charCodeAt(i); a = (a * 33 ^ c) >>> 0; b = (b * 31 + c) >>> 0; }
		return a.toString(36) + b.toString(36);
	}

	function listArts(law) {
		var out = [], n = {};
		(law.parts || []).forEach(function (p) { (p.chapters || []).forEach(function (c) { (c.articles || []).forEach(function (a) {
			var k = str(a.num); n[k] = (n[k] || 0) + 1;
			out.push({ key: k + '#' + n[k], a: a, chapter: str(c.title) });   // номер повторяется по главам — k-я с этим номером
		}); }); });
		return out;
	}
	function diff(base, mine) {
		var B = {}, M = {}, r = { added: [], removed: [], changed: [], same: 0 };
		var lb = listArts(base), lm = listArts(mine);
		lb.forEach(function (x) { B[x.key] = x; }); lm.forEach(function (x) { M[x.key] = x; });
		lm.forEach(function (x) {
			var b = B[x.key];
			if (!b) r.added.push({ num: x.a.num, chapter: x.chapter, now: x.a });
			else if (canonArt(b.a) !== canonArt(x.a)) r.changed.push({ num: x.a.num, chapter: x.chapter, was: b.a, now: x.a });
			else r.same++;
		});
		lb.forEach(function (x) { if (!M[x.key]) r.removed.push({ num: x.a.num, chapter: x.chapter, was: x.a }); });
		return r;
	}

	function bake(law, get) {
		var any = false;
		var parts = (law.parts || []).map(function (p) {
			return Object.assign({}, p, { chapters: (p.chapters || []).map(function (c) {
				var list = [];
				(c.articles || []).forEach(function (a) {
					var e = get(a);
					if (!e) { list.push(a); return; }
					any = true;
					if (!e.deleted) list.push({ num: a.num, title: e.title != null ? e.title : a.title, parts: e.parts != null ? e.parts : a.parts });
				});
				return Object.assign({}, c, { articles: list });
			}) });
		});
		return any ? Object.assign({}, law, { parts: parts }) : law;
	}

	var API = { format: format, parse: parse, diff: diff, mark: mark, bake: bake, canon: canon };
	if (typeof window !== 'undefined') window.LawText = API;
	if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();

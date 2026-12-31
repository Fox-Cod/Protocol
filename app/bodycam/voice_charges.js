/**
 * Статьи обвинения, которые офицер назвал вслух (27.12.2026, жалоба автора «не всегда распознаёт УК»).
 *
 * GigaAM пишет одно и то же очень по-разному (проверено на озвученных фразах): «17.1», «No 17.1», «17:1», «16—12», «16, 12», «17,6»,
 * «10 5», «семнадцать один», а «по УК двенадцать восемь» — «Паука 128». Здесь всё это приводится к номеру, а номер сверяется со
 * статьями УК, АК и ДК сервера: чего в кодексе нет — помечается missing, а не подменяется похожим.
 *
 *   var idx = VoiceCharges.index(rows, kindOf)                       rows: [{ law, a }]
 *   VoiceCharges.read(фраза, idx, { qualify, more }) → [{ code, num, part, row | null }]
 *     qualify — в этой же фразе слова задержания; more — статью называли только что, и это продолжение («и двенадцать восемь»)
 */
(function (root, make) {
	if (typeof module === 'object' && module.exports) module.exports = make(require('../subs/subs_refs.js'));
	else root.VoiceCharges = make(root.SubsRefs);
})(typeof self !== 'undefined' ? self : this, function (refs) {
	'use strict';

	function index(rows, kindOf) {
		var out = { uk: {}, ak: {}, dk: {} };
		rows.forEach(function (r) {
			var s = String(r.law.short || '').toUpperCase(), k = kindOf(r.law.title) || (s === 'УК' ? 'uk' : s === 'АК' ? 'ak' : s === 'ДК' ? 'dk' : ''), n = String(r.a.num);
			if (out[k] && !out[k][n]) out[k][n] = r;
		});
		return out;
	}

	/** Числа словами — цифрами, приметы записи («№», «часть») — к одному виду. */
	function plain(raw) {
		var s = ' ' + String(raw || '').toLowerCase().replace(/ё/g, 'е') + ' ';
		s = s.replace(/№|(^|[^a-z])no\.?(?=\s*\d)/g, '$1 ').replace(/(^|[^а-я])(?:паука|по ука|пука|пук)(?=[\s,]*(?:\d|[а-я]+(?:ать|емь|ять|есть|один|два|три)))/g, '$1по ук');
		// «двадцать два» — 22; «семнадцать один» — 17 1
		var last = null, end = -1;
		s = s.replace(/[а-я]+/g, function (w, i) {
			var n = w === 'раз' ? null : refs.word(w);
			if (n == null) return w;
			var glue = last != null && last >= 20 && last % 10 === 0 && n < 10 && i - end <= 1;
			last = glue ? null : n; end = i + w.length;
			return glue ? '+' + n : String(n);
		});
		s = s.replace(/(\d+)\s*\+(\d)/g, function (m, a, b) { return String(+a + +b); });
		return s.replace(/(\d)\s*точка\s*(?=\d)/g, '$1.').replace(/(\d)\s*точка\s*(?=\d)/g, '$1.')
			.replace(/(^|[^а-я])(?:част[а-я]+|ч\.?)\s*(\d+)/g, '$1ч$2').replace(/(\d+)\s*(?:-?я|-?й)?\s*част[а-я]+(?![а-я])/g, '$1');
	}

	var CODES = [['pk', /(?:уголовно[\s-]*)?процессуальн[а-я]*(?:\s+кодекс[а-я]*)?|(?:^|[^а-я])(?:упк|пк)(?![а-я])/g], ['uk', /уголовн[а-я]*(?![а-я-]*\s*-?\s*процесс)|(?:^|[^а-я])ук(?![а-я])/g],
		['ak', /административн[а-я]*|(?:^|[^а-я])(?:ак|коап)(?![а-я])/g], ['dk', /дорожн[а-я]*|(?:^|[^а-я])дк(?![а-я])/g], ['no', /(?:^|[^а-я])(?:закон(?:а|у|ом|е|ы|ов|ам|ами|ах|одательств[ао]?)?|конституци[а-я]*|устав(?:а|у|ом|е)?)(?![а-я])/g]]   // «незаконное ношение, 12.8» — не «закон о…»: статья пропадала (31.12.2026);
	function codesIn(s) {
		var out = [], m;
		CODES.forEach(function (c) { c[1].lastIndex = 0; while ((m = c[1].exec(s))) out.push({ k: c[0], i: m.index, e: m.index + m[0].length }); });
		return out.sort(function (a, b) { return a.i - b.i; });
	}
	var STAT = /(?:^|[^а-я])(?:стать[а-я]+|статей|ст\.?)(?![а-я])/;
	var CHARGE = /вменя|инкр[ио]м|обвин|наруш|задерж|задержан|арест|подозрева|подозрени|предъявл|причин|основани[ея]|розыск|квалифиц|нарушен|пойд[её](?:те|шь) по|сяд(?:ете|ешь)|светит|веша(?:ю|ем)|прилета|получа(?:ете|ешь)|(?:^|[^а-я])(?:у вас|у тебя|на вас|вам|тебе)(?: (?:еще|тут|здесь|сразу|сейчас))?[\s,:—–-]+\d+\.\d/;
	// спрашивает, пугает, рассказывает или говорит, что статьи нет, — не обвинение
	var NOT = /(?:^|[^а-я])(?:как(?:ой|ая|ие|им|ую)|что за|знаете|знаешь|сколько|если|иначе|вчера|в прошлый раз|раньше)(?![а-я])|не (?:относ|вменя|подход|примен|наруш|обвиня)|снима(?:ю|ем|ется) (?:с вас|обвинен|стать)/;
	/**
	 * Вопрос или рассказ отменяют только своё предложение: «Какая причина? Статья 12.8 УК» — обвинение, «Какая у вас статья, 12.8?» — нет.
	 * Предложение закрашивается пробелами: места остальных чисел не сдвигаются. Точка между числами («12. 8») и после «ст.» — не конец.
	 */
	function mask(s) {
		return s.replace(/(?:[^.?!…]|\.(?=\s*\d)|(?:^|[^а-я])(?:ст|ч)\.)+[.?!…]*/g, function (p) {
			return NOT.test(p.replace(/(?:как )?(?:вы|ты) (?:это |и сами |сами )?(?:знаете|знаешь)(?!\s*\?)/g, ' ')) ? p.replace(/[^\s]/g, ' ') : p;
		});
	}
	var ACCUSED = /вменя|инкр[ио]м|обвин|задерж|задержан|арест|квалифиц|предъявл/;
	var UNIT = /^[\s,]*(?:лет|год|месяц|мес|минут|час|суток|сутк|дн|ден|тысяч|тыс|миллион|доллар|бакс|\$|%|процент|звезд|раз(?![а-я])|штук|патрон|грамм|метр|километр|звон|прав|человек|адвокат)/;
	var BEFORE_NO = /(?:^|[^а-я])(?:в|до|через|после|с|около|номер[а-я]*|юнит[а-я]*|жетон[а-я]*|значок|позывной|паспорт[а-я]*|статик[а-я]*|дом(?:а|у|е|ом)?)[\s,]*$/;
	var NEG = /(?:^|[^а-я])(?:не|кроме|а не|без)(?: (?:это|по|за|стать[а-я]+|ук|ак))*[\s,]*$/;

	function read(raw, idx, ctx) {
		ctx = ctx || {};
		var s = mask(plain(raw).replace(/в какой бы то ни было/g, 'в любой')), out = [];
		if (!/\d/.test(s)) return out;
		var codes = codesIn(s), stat = STAT.test(s), own = codes.some(function (c) { return c.k !== 'no'; }), strong = !!ctx.qualify || CHARGE.test(s);
		var more = !!ctx.more && /^\s*(?:(?:и|а|также|еще|плюс|по|за|потом|ну|вот)[\s,]+)*(?:стать[а-я]+\s*)?\d/.test(s);
		if (!strong && !stat && !own && !more) return out;

		if (ACCUSED.test(s)) s = s.replace(/(^|[^\d.:])(\d{5,6}|\d{2}[ :.]\d{3,4}|\d{2}[ :.]\d{2}[ :.]\d)(?!\d|[.:]\d)(?! *(?:доллар|бакс|тысяч|тыс|\$))/g, function (all, a, d, i) {
			if (idx.uk[d.replace(/[ :]/g, '.')] || UNIT.test(s.slice(i + all.length))) return all;
			var two = pair(d.replace(/\D/g, ''), idx.uk);
			return two ? a + two.join(', ') : all;
		});
		// числа подряд: «17.1», «17 1», «16, 12»; t.x — номер записан точкой сам
		var T = [], re = /(ч)?(\d+(?:[.:]\d+)*)/g, m;
		while ((m = re.exec(s))) T.push({ i: m.index, e: re.lastIndex, part: !!m[1], x: /[.:]/.test(m[2]), n: m[2].replace(/:/g, '.').replace(/(^|\.)0+(?=\d)/g, '$1') });
		function codeAt(a, b) {
			var left = codes.filter(function (c) { return c.e <= a + 1; }).pop(), right = codes.filter(function (c) { return c.i >= b - 1; })[0];
			if (left && /^[\s.,:—–-]*(?:ст[а-я]*\.?)?[\s.,:—–-]*$/.test(s.slice(left.e, a))) return left.k;
			return right ? right.k : left ? left.k : '';
		}
		function has(code, n) { var l = code ? [code] : ['uk', 'ak'], i; for (i = 0; i < l.length; i++) if (idx[l[i]] && idx[l[i]][n]) return { code: l[i], row: idx[l[i]][n] }; return null; }
		function zero(x) { var z = x && !x.part && /^\d{1,2}\.([1-9]0)$/.exec(x.n); return z ? +z[1] : 0; }
		// соседнее число — тоже номер статьи, и между ними только запятая или «и»
		function listed(a, b, who) {
			var o = T[who];
			return !!o && !o.part && o.x && /^\s*(?:,\s*)?(?:и\s+|по\s+)?$/.test(gap(a, b)) && !!(has('', o.n) || (zero(o) > 59 && has('', o.n.slice(0, -1))));
		}
		function gap(a, b) { return s.slice(T[a].e, T[b].i); }
		for (var j = 0; j < T.length; j++) {
			var t = T[j], prev = s.slice(Math.max(0, t.i - 34), t.i);
			if (t.part) continue;
			var near = /(?:стать[а-я]+|статей|(?:^|[^а-я])(?:ст\.?|ук|ак|дк|по|за))[\s,.:—–-]*$/.test(prev), marked = stat || own;
			// самое длинное, что есть в кодексе
			var pick = null, last = j, k, n, joined = t.n;
			var code = codeAt(t.i, t.e);
			if (code === 'pk' || code === 'no') continue;
			var tries = [{ n: joined, last: j }];
			for (k = j + 1; k < T.length && k < j + 3; k++) {
				if (T[k].part || T[k].x || +T[k].n > 40 || !(t.x ? /^\s+$/ : /^(?:\s*[,.—–-]\s*|\s+)$/).test(gap(k - 1, k))) break;
				joined += '.' + T[k].n; tries.push({ n: joined, last: k });
			}
			for (k = tries.length - 1; k >= 0 && !pick; k--) {
				n = tries[k].n;
				var one = n.indexOf('.') === -1;
				if (UNIT.test(s.slice(T[tries[k].last].e)) && !(one && k)) { if (k === tries.length - 1) continue; }
				if (one && !(near && marked && (strong || own))) continue;      // одно число — только «статья 5», «УК 5»
				pick = has(code, n); if (pick) last = tries[k].last;
			}
			var p = T[last + 1] && T[last + 1].part && /^[\s,.]*$/.test(gap(last, last + 1)) ? T[last + 1] : null, num = pick ? tries.filter(function (x) { return x.last === last; })[0].n : t.n;
			// «статья 12, часть 8» — так говорят и про 12.8: самой 12 в кодексе нет, а 12.8 есть
			if (!pick && p && (pick = has(code, t.n + '.' + p.n.replace(/^ч/, '')))) { num = t.n + '.' + p.n; p = null; }
			// «17.3» служба пишет и временем — «17:30»: лишний ноль снимается, только если так стоит в списке статей («17:30, 17:1 задержан»)
			// или минут столько не бывает («12:80»). «Задержан, 17:30» и «в 17:30» — время (28.12.2026, скрин автора)
			if (!pick && zero(t) && ACCUSED.test(s) && !/врем[а-я]*[\s,:—–-]*$/.test(prev) && !UNIT.test(s.slice(t.e)) && (zero(t) > 59 || listed(j - 1, j, j - 1) || listed(j, j + 1, j + 1)) && (pick = has(code || 'uk', t.n.slice(0, -1)))) num = t.n.slice(0, -1);
			// точка потерялась: «128 УК» — 12.8, если разделить можно только одним способом
			if (!pick && !t.x && /^\d{3,4}$/.test(t.n) && (near || marked || (ACCUSED.test(s) && t.n.length === 3)) && !UNIT.test(s.slice(t.e))) {
				var cut = splits(t.n).filter(function (x) { return has(code || 'uk', x); });
				if (cut.length === 1) { num = cut[0]; pick = has(code || 'uk', num); }
			}
			if (NEG.test(prev) || (!near && !own && BEFORE_NO.test(prev))) { j = last; continue; }
			if (!pick) {
				// номер назван твёрдо, а в кодексе его нет — так и скажем
				if (strong && !UNIT.test(s.slice(t.e)) && +t.n.split('.')[0] < 100 && (/(?:стать[а-я]+|(?:^|[^а-я])(?:ст\.?|ук|ак|дк))[\s,.:—–-]*$/.test(prev) || /^[\s,]*(?:ук|ак|дк|уголовн|административн|дорожн)/.test(s.slice(t.e)))) out.push({ code: code, num: t.n, part: '', row: null });
				continue;
			}
			if (!out.some(function (x) { return x.num === num && x.code === pick.code; })) out.push({ code: pick.code, num: num, part: p && hasPart(pick.row.a, p.n) ? p.n : '', row: pick.row });
			j = last;
		}
		return out.slice(0, 8);
	}
	/**
	 * «Семнадцать один, двенадцать восемь» без «статья» служба пишет одним числом: «171128», «17128» (одинаковые цифры на стыке — раз),
	 * «17 128», а бывает и временем: «17:12:8», «17:128» (ролики автора). Две статьи, только если разложить можно ровно одним способом; общая часть УК (главы 1–5) не вменяется. 28.12.2026
	 */
	function pair(d, uk) {
		var nums = Object.keys(uk).filter(function (n) { return /^\d+\.\d+$/.test(n) && +n.split('.')[0] > 5; }), out = [];
		nums.forEach(function (a) {
			var x = a.replace('.', '');
			if (d.indexOf(x) !== 0) return;
			nums.forEach(function (b) {
				var y = b.replace('.', '');
				if (a !== b && (x + y === d || (x.slice(-1) === y.charAt(0) && x + y.slice(1) === d))) out.push([a, b]);
			});
		});
		return out.length === 1 ? out[0] : null;
	}
	function splits(d) {
		var out = [];
		for (var i = 1; i < d.length; i++) {
			var a = d.slice(0, i), b = d.slice(i);
			if (a.length > 2 || a.charAt(0) === '0' || b.charAt(0) === '0') continue;
			if (b.length <= 2) out.push(a + '.' + b);
			for (var j = 1; j < b.length; j++) if (b.charAt(j) !== '0' && j <= 2 && b.length - j <= 2) out.push(a + '.' + b.slice(0, j) + '.' + b.slice(j));
		}
		return out;
	}
	function hasPart(a, n) { return (a.parts || []).some(function (p) { return new RegExp('^\\s*(?:ч(?:асть|\\.)?\\s*)?' + n + '(?![\\d.])').test(String(p.n || '')); }); }

	/** В основании только номера и кодексы: «по статье 17.1 УК». */
	function onlyNums(text) {
		return !plain(text).replace(/(?:уголовн|административн|дорожн|кодекс|стать|штат)[а-я]*|(^|[^а-я])(?:ук|ак|дк|ст|ч|по|за|и|номер)(?![а-я])/g, '$1').replace(/(^|[^а-я])(?:ук|ак|дк|ст|ч|по|за|и|номер)(?![а-я])/g, '$1').replace(/[^а-яa-z]/g, '');
	}

	return { index: index, read: read, plain: plain, onlyNums: onlyNums };
});

/**
 * События игры с экрана (26.12.2026, просьба автора): что значат строки чата и уведомлений.
 *
 * Строки читает mouse/protocol_eyes.exe — с ошибками: чат лежит прямо на картинке игры («снял с п0яса наручники щнадел их на
 * t2DR910»). Поэтому здесь не точное сравнение, а поиск похожей фразы из короткого списка: фразы игра пишет всегда одинаково.
 * Наружу — только то, что сделал сам офицер (или кто-то с его задержанным) и только новое: строки, висевшие в чате до записи,
 * этапами не становятся. Ни ники, ни текст чата не хранятся и никуда не передаются.
 *
 *   var g = GameEvents.create({ name: 'Имя персонажа' });      имя необязательно
 *   video: true — смотрят запись: часы в её чате чужие, «за сколько до записи» по ним не судим
 *   g.read('C' | 'N', строки, Date.now()) → [{ id, t }]        id — см. TITLE (и wanted с arts и code), t — что показать в журнале
 *     late: true — самого действия на экране не было, оно следует из другого (ведут под руку — значит, уже в наручниках): время неточное
 *     at — когда это было на самом деле, если узнали позже (мс, те же часы, что у read)
 */
(function (root, make) {
	if (typeof module === 'object' && module.exports) module.exports = make();
	else root.GameEvents = make();
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	// Распознавание путает похожие буквы двух алфавитов и цифры: к одному виду приводятся обе стороны
	var MAP = {};
	'aа bв cс eе hн kк mм oо pр tт xх yу uи nп 0о 3з 4ч 6б йи ёе ъь'.split(' ').forEach(function (p) { MAP[p.charAt(0)] = MAP[p.charAt(0).toUpperCase()] = p.charAt(1); });

	/** Только буквы, приведённые к одному виду, и где каждая стояла в строке. */
	function flat(s) {
		var t = '', at = [];
		for (var i = 0; i < s.length; i++) {
			var c = MAP[s.charAt(i)] || s.charAt(i).toLowerCase();
			if (c >= 'а' && c <= 'я') { t += c; at.push(i); }
		}
		return { t: t, at: at };
	}

	// Имена в чате латиницей («John Carter»), а русское распознавание местами пишет их похожими русскими буквами («Jоhп СагТег»): обе
	// стороны — к латинице. Через flat от имени оставались одни «похожие» буквы, и чужое сходило за своё (26.12.2026).
	var LAT = {};
	'аa вb сc еe ёe нh кk мm оo рp тt хx уy иu йu пn гr зe дd лl яr іl il 0o 1l |l 3e 5s 6b 8b'.split(' ').forEach(function (p) { LAT[p.charAt(0)] = p.charAt(1); });
	function person(s) {
		return String(s || '').toLowerCase().split('').map(function (c) { return LAT[c] || c; }).join('').replace(/[^a-zа-я]/g, '');
	}

	/** Лучшее вхождение p в t с ошибками: d — доля ошибок, s и e — начало и конец. */
	function find(p, t) {
		var n = t.length, prev = [], from = [], i, j;
		for (j = 0; j <= n; j++) { prev[j] = 0; from[j] = j; }
		for (i = 1; i <= p.length; i++) {
			var cur = [i], cf = [0];
			for (j = 1; j <= n; j++) {
				var sub = prev[j - 1] + (p.charAt(i - 1) === t.charAt(j - 1) ? 0 : 1), del = prev[j] + 1, ins = cur[j - 1] + 1;
				if (sub <= del && sub <= ins) { cur[j] = sub; cf[j] = from[j - 1]; }
				else if (del <= ins) { cur[j] = del; cf[j] = from[j]; }
				else { cur[j] = ins; cf[j] = cf[j - 1]; }
			}
			prev = cur; from = cf;
		}
		var best = 0;
		for (j = 1; j <= n; j++) if (prev[j] < prev[best]) best = j;
		return { d: prev[best] / p.length, s: from[best], e: best };
	}
	function far(a, b) {   // расстояние целиком, в долях длинной строки
		if (!a || !b) return 1;
		var prev = [], i, j;
		for (j = 0; j <= b.length; j++) prev[j] = j;
		for (i = 1; i <= a.length; i++) {
			var cur = [i];
			for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
			prev = cur;
		}
		return prev[b.length] / Math.max(a.length, b.length);
	}

	// Фразы чата. who: 1 — после фразы стоит номер того, с кем это сделали. Без id — похожие, но не наши: чтобы «пристегнул ремень»
	// не принять за «пристегнул к окружению».
	var CHAT = [
		{ id: 'cuffs', who: 1, p: 'снял с пояса наручники и надел их на' },
		{ id: 'drag', who: 1, p: 'заломал руку задержанному' },
		{ id: 'putcar', who: 1, p: 'открыл дверь автомобиля и запихнул' },
		{ id: 'outcar', who: 1, p: 'открыл дверь автомобиля и вытащил' },
		{ id: 'attach', who: 1, p: 'пристегнул к окружению' },
		{ id: 'search', who: 1, p: 'прощупал верхнюю и нижнюю части тела у' },
		{ id: 'ident', who: 1, p: 'достал ID карту из кармана у' },
		{ id: 'photo', who: 1, p: 'сверил фоторобот с' },
		{ id: 'megaphone', p: 'использовал мегафон из автомобиля' },
		{ id: 'megaphone', p: 'сказал что-то по мегафону' },
		{ id: 'mask', who: 1, p: 'снял маску с' },
		{ id: 'cell', who: 1, p: 'достал ключ от КПЗ и завёл' },
		{ id: 'call', who: 1, p: 'предложил взять телефон' },
		{ id: 'lawyerCalled', p: 'оставляет заявку на защиту в приложении Адвокаты' },
		{ p: 'отстегнул от окружения' }, { p: 'пристегнул ремень безопасности' }, { p: 'начал оказывать первую медицинскую помощь для' },
		{ p: 'достал бинт и начал перевязывать рану' }, { p: 'надевает бронежилет' }, { p: 'отпустил человека' }
	];
	// Уведомления снизу: они только о своих действиях, на тёмной плашке, и читаются почти без ошибок
	var NOTE = [
		{ id: 'badge', who: 1, p: 'посмотреть ваше удостоверение', pre: 'Вы предложили' },
		{ id: 'attach', who: 1, p: 'Вы пристегнули игрока' },
		{ id: 'search', who: 1, p: 'Вы изъяли' },
		{ id: 'call', p: 'взять телефон', pre: 'Вы предложили' },
		{ id: 'lawyerCalled', p: 'Вы успешно оставили заявку по причине Адвокат' },
		{ id: 'mask', who: 1, p: 'Вы сняли маску с' },
		{ id: 'license', who: 1, p: 'лицензию на оружие', pre: 'Вы забрали' },
		{ id: 'level', who: 1, p: 'уровень розыска', pre: 'Вы успешно обновили' },
		{ id: 'base', p: 'Текущий розыск игрока' },
		{ id: 'down', p: 'Если вас никто не спасет, через некоторое время' },   // вас убили: дальше — «…Вы окажетесь в больнице!» (скрин автора 28.12.2026)
		{ p: 'Вы отстегнули игрока' }
	];
	[CHAT, NOTE].forEach(function (l) { l.forEach(function (x) { x.f = flat(x.p).t; if (x.pre) x.pf = flat(x.pre).t; }); });
	// «Посадил в машину» и «высадил» различаются одним последним словом, а начало у них общее и длинное: по всей фразе плохо
	// прочитанное «запихнул» сходило за «вытащил», и доставка отмечалась на минуту раньше (28.12.2026). Решает само слово.
	var V_IN = flat('запихнул').t, V_OUT = flat('вытащил').t, V_LEAD = flat('дверь автомобиля и').t;
	function carVerb(t, s) {
		var tail = t.slice(s), l = find(V_LEAD, tail);
		tail = tail.slice(l.d <= 0.4 ? Math.max(0, l.e - 2) : 0).slice(0, 16);
		var a = find(V_IN, tail).d, b = find(V_OUT, tail).d;
		return a <= b ? 'putcar' : a - b < 0.25 ? '' : 'outcar';
	}

	// Реплики и чужая рация: «Иван говорит: снял с пояса наручники…» — слова, а не действие
	var SAID = /говорит|крикнул|шепчет|шепнул|\(\(|\[\s*(?:фракция|департамент|семья|группа|D)\s*\]/i;

	// Объявление в розыск: «[Фракция] <кто> объявил <кого> в розыск (Уровень: 4). Причина: 15.6ч1 ук» — «ук» бывает и на следующей строке
	var W_DID = flat('объявил').t, W_IN = flat('в розыск Уровень').t, W_WHY = flat('Причина').t;
	var ARTS = /(?:^|[^0-9])([0-9]{1,2}(?:[.,:][0-9бОоOoЗз]{1,2}){1,2})(?![0-9])/g;
	function wanted(line, next) {
		if (!/^.{0,14}(?:фр|рак|кци|ция)/i.test(line.replace(STAMP, ''))) return null;
		var f = flat(line), i = find(W_IN, f.t);
		if (i.d > 0.3) return null;
		var d = find(W_DID, f.t.slice(0, i.s)), w = find(W_WHY, f.t.slice(i.e));
		if (d.d > 0.3 || w.d > 0.3) return null;
		var why = line.slice(f.at[i.e + w.e - 1] + 1) + (next && next.length < 14 ? ' ' + next : ''), arts = [], m;
		why = why.replace(/(\d[.,:]\d*)б/g, '$16').replace(/ч\.?\s*\d+/gi, ' ');   // «15.бч1» → 15.6; часть статьи не нужна
		ARTS.lastIndex = 0;
		while ((m = ARTS.exec(why))) { var n = m[1].replace(/[,:]/g, '.').replace(/б/g, '6').replace(/[ОоOo]/g, '0').replace(/[Зз]/g, '3'); if (arts.indexOf(n) === -1) arts.push(n); ARTS.lastIndex = m.index + m[0].length; }
		if (!arts.length) return null;
		return { before: line.slice(0, f.at[d.s]).replace(/^.{0,3}фракци[а-яё]?.{0,2}\s/i, ''), arts: arts, code: /(?:^|[^а-яё])[аa][кk](?![а-яёa-z])/i.test(why) ? 'ak' : 'uk' };
	}

	function best(list, line) {
		var f = flat(line), hit = null;
		if (f.t.length < 6) return null;
		list.forEach(function (x) {
			var m = find(x.f, f.t);
			if (!hit || m.d < hit.d) hit = { d: m.d, x: x, s: m.s, e: m.e };
		});
		// чем короче фраза, тем меньше ошибок прощается
		var max = hit.x.f.length >= 24 ? 0.4 : hit.x.f.length >= 16 ? 0.32 : 0.2;
		if (hit.d > max || !hit.x.id) return null;
		var id = hit.x.id === 'putcar' || hit.x.id === 'outcar' ? carVerb(f.t, hit.s) : hit.x.id;
		if (!id) return null;
		// начало уведомления бывает закрыто (полоса плеера на видео): «у #12345 лицензию на оружие»
		if (hit.x.pf && find(hit.x.pf, f.t).d > 0.3 && !(hit.x.id === 'license' && /^у.{0,3}$/.test(f.t.slice(0, hit.s)))) return null;
		return { id: id, who: hit.x.who, before: line.slice(0, f.at[hit.s] == null ? 0 : f.at[hit.s]), after: line.slice(hit.e ? f.at[hit.e - 1] + 1 : 0), d: hit.d };
	}

	// Номер игрока: «#123450» читается и как «±12345О», и как «8123450»
	var DIG = { 'О': '0', 'о': '0', 'O': '0', 'o': '0', 'Q': '0', 'З': '3', 'з': '3', 'б': '6', 'l': '1', 'I': '1', '|': '1', 'Л': '1', 'S': '5', 'В': '8', 'B': '8' };
	function number(s) {
		var runs = [], cur = '';
		for (var i = 0; i <= s.length; i++) {
			var c = s.charAt(i), d = c >= '0' && c <= '9' ? c : cur || /[0-9#]/.test(s.charAt(i + 1)) ? DIG[c] || '' : '';
			if (d) cur += d; else { if (cur.length >= 2) runs.push(cur); cur = ''; }
		}
		return runs.sort(function (a, b) { return b.length - a.length; })[0] || '';
	}
	function same(a, b) {   // один ли это номер, прочитанный дважды: у «#» часто лишняя цифра в начале
		if (!a || !b) return false;
		if (a === b) return true;
		var l = a.length > b.length ? a : b, s = l === a ? b : a;
		if (l.length - s.length === 1 && s.length >= 3 && l.slice(1) === s) return true;
		return s.length >= 5 && far(a, b) <= 0.34;
	}
	// перед временем бывает и дата: «[30.01.2025 15:42:34]» (27.12.2026, скрин автора) — её за время не принять
	var STAMP = /^\W{0,3}(?:\d\d\W\d\d\W[\dОоO]{4}\W{0,3})?(\d\d)[:.;](\d\d)[:.;](\d\d)(?!\d)/;
	function stamp(line) { var m = STAMP.exec(line); return m && +m[1] < 24 && +m[2] < 60 && +m[3] < 60 ? +m[2] * 60 + +m[3] : null; }

	var TITLE = {
		cuffs: 'наручники надеты', search: 'обыск', ident: 'ID-карта проверена', photo: 'фоторобот сверен', megaphone: 'обращение через мегафон', badge: 'удостоверение предъявлено',
		deliver: 'задержанный доставлен', call: 'телефон предоставлен', lawyerCalled: 'адвокат вызван',
		mask: 'маска снята', license: 'лицензия на оружие изъята', level: 'уровень розыска обновлён', base: 'розыск игрока показан', down: 'вас тяжело ранили'
	};
	var LATE = { cuffs: 'задержанный уже в наручниках' };
	var ASIDE = { mask: 1, license: 1, level: 1, base: 1 };   // не этапы: важно только время, и только у своего задержанного
	var WARM = 5000;        // столько после начала записи смотрим, что уже висит в чате
	var RECENT = 60;        // наручники за минуту до начала записи — та же сцена (видно, если в чате включено время)

	function create(opts) {
		opts = opts || {};
		var name = person(opts.name), t0 = null, reads = 0, noteReads = 0, old = [], oldNotes = [], mine = [], cuffed = [], done = {}, inCar = false, out1 = null, wants = {};

		function reset(at) { t0 = at == null ? null : at; reads = 0; noteReads = 0; old = []; oldNotes = []; mine = []; cuffed = []; done = {}; inCar = false; out1 = null; wants = {}; }
		function isMine(before) {
			if (!name) return null;
			var a = person(before.replace(STAMP, ''));
			return a.length >= 3 && find(name, a).d <= 0.3;   // одно имя на разных снимках расходится до 0,2–0,3, разные — от 0,4
		}
		function known(n) { return mine.some(function (m) { return same(m, n); }); }
		function take(n) { if (n && !known(n)) mine.push(n); }
		function emit(out, id, more, ex) {
			var k = id + (more || '');
			if (done[k]) return;
			done[k] = 1;
			var e = { id: id, t: ex && ex.late ? LATE[id] : TITLE[id] + (more || '') };
			if (ex && ex.late) e.late = true;
			if (ex && ex.at != null) e.at = ex.at;
			out.push(e);
		}

		function act(out, id, n, more, now) {
			if (ASIDE[id]) { if (mine.length && (!n || known(n))) emit(out, id, more); return; }
			// под руку ведут, сажают в машину и пристёгивают уже в наручниках: строку о них могли не прочитать
			if (id === 'drag' || id === 'putcar' || id === 'attach') {
				var by = cuffed.filter(function (c) { return n && same(c.n, n); })[0];   // надел напарник, и строка об этом была
				emit(out, 'cuffs', '', by ? { at: by.at } : { late: true });
			}
			if (id === 'putcar') { inCar = true; out1 = null; }
			// привезли — когда «высадил» прочиталось дважды: один раз это бывает плохо прочитанное «посадил»
			else if (id === 'outcar') { if (inCar && out1 != null && now - out1 < 30000) emit(out, 'deliver', '', { at: out1 }); else if (inCar) out1 = now; }
			else if (id === 'cell') emit(out, 'deliver');
			else if (id !== 'drag' && id !== 'attach') emit(out, id);
			take(n);
		}

		function readNotes(lines, now, out) {
			// висело ещё до записи — не новое
			var warm = now - t0 < 1500 || (!noteReads++ && now - t0 < 4000), f = lines.map(function (l) { return flat(l).t; });
			if (warm) { oldNotes = oldNotes.concat(f); return; }
			lines.forEach(function (line, i) {
				// уведомление в две строки: «Вы предложили #12345 посмотреть ваше / удостоверение»
				var h = best(NOTE, line) || (lines[i + 1] && !/^\W{0,3}вы\s/i.test(lines[i + 1]) ? best(NOTE, line + ' ' + lines[i + 1]) : null);
				if (!h || (now - t0 < 15000 && oldNotes.some(function (o) { return far(o, f[i]) < 0.2; }))) return;
				var n = h.who ? number(h.id === 'badge' ? h.before + h.after : h.id === 'license' || h.id === 'level' ? h.before : h.after) : '';
				var lv = h.id === 'level' && /текущ[а-я]*\s+уровень\D{0,3}([1-6])(?!\d)/i.exec(line + ' ' + (lines[i + 1] || ''));
				// чужое удостоверение и телефон показывают и до задержания — это не против нас; наручники по «пристегнули» — да
				act(out, h.id, h.id === 'badge' ? '' : n, lv ? ': ' + lv[1] : '', now);
			});
		}

		function readChat(lines, now, out) {
			reads++;
			var warm = now - t0 < WARM || reads < 3;
			var rows = lines.map(function (l) { return { l: l, f: flat(l.replace(STAMP, '')).t, s: stamp(l), h: SAID.test(l) ? null : best(CHAT, l) }; });
			var clock = Math.floor(now / 1000) % 3600, saw = {};
			// Строка из тех, что висели в чате до записи; всё, что выше такой, — тоже старое: новое появляется только снизу. Строки в чате
			// повторяются («… надевает бронежилет»): прежняя могла только подняться, а не опуститься, — опустилась, значит, это новая.
			var floor = -1, OLD = now - t0 < 120000 ? old : [];
			rows.forEach(function (r, i) {
				if (r.f.length < 14) return;
				var below = rows.length - 1 - i;
				if (OLD.some(function (o) { return below >= o.b - 1 && (r.s == null || o.s == null || r.s === o.s) && far(o.f, r.f) < 0.22; })) floor = i;
			});
			// Статья из розыска — только объявленного вами (без имени — никогда) и прочитанная одинаково дважды: цифры читаются с ошибками
			if (name && !warm) rows.forEach(function (r, i) {
				if (i <= floor) return;
				var w = wanted(r.l, lines[i + 1]);
				if (!w || !isMine(w.before) || person(w.before.replace(STAMP, '')).length > name.length + 6) return;
				var key = w.code + ' ' + w.arts.join(' ');
				if (saw[key]) return;
				saw[key] = 1; wants[key] = (wants[key] || 0) + 1;
				if (wants[key] === 2) out.push({ id: 'wanted', t: 'статья из розыска', arts: w.arts, code: w.code });
			});
			rows.forEach(function (r, i) {
				if (!r.h) return;
				var age = r.s == null || opts.video ? null : (clock - r.s + 3600) % 3600, had = age == null ? null : age - (now - t0) / 1000;   // сколько секунд до записи
				if (age != null && age > 3540) had = null;   // часы игры чуть впереди наших
				var fresh = (had != null && had <= (r.h.id === 'cuffs' ? RECENT : 3)) || (!warm && i > floor);
				if (!fresh) return;
				var me = isMine(r.h.before), n = r.h.who ? number(r.h.after) : '';
				if (r.h.id === 'lawyerCalled' || r.h.id === 'megaphone') { if (me) emit(out, r.h.id); return; }
				if (me === false && !known(n)) {
					// наручники надел напарник: станут нашими, когда этого задержанного возьмёте вы
					if (r.h.id === 'cuffs' && n && !cuffed.some(function (c) { return same(c.n, n); })) cuffed.push({ n: n, at: now });
					return;
				}
				// имени нет — своим считается первый, на кого при нас надели наручники, и те, кого назвали уведомления «Вы…»
				if (me == null && !known(n) && !(r.h.id === 'cuffs' && !mine.length)) return;
				act(out, r.h.id, n, '', now);
			});
			if (warm) rows.forEach(function (r, i) { if (r.f.length >= 14 && old.length < 80) old.push({ f: r.f, s: r.s, b: rows.length - 1 - i }); });
			var mate = !done.cuffs && cuffed.filter(function (c) { return known(c.n); })[0];
			if (mate) emit(out, 'cuffs', '', { at: mate.at });
		}

		return {
			reset: reset,
			setName: function (v) { name = person(v); },
			read: function (kind, lines, now) {
				if (t0 == null) t0 = now;
				var out = [];
				if (kind === 'N') readNotes(lines, now, out); else readChat(lines, now, out);
				return out;
			}
		};
	}

	return { create: create, TITLE: TITLE, _wanted: wanted, _best: function (kind, line) { return best(kind === 'N' ? NOTE : CHAT, line); }, _number: number, _same: same, _flat: flat };
});

/*
 * Переезд на другой сервер (11.12.2026, выбор автора): чем законы нового сервера отличаются
 * от прежнего — главное для первых дней, со статьями нового сервера.
 *
 *   diff({ from: {server, name, laws}, to: {server, name, laws}, VP, VB, RC })
 *     → { from, to, groups: [{ id, title, rows: [...] }], n, same }
 *
 * Сравнивается только то, что читается из законов, — без «типовых» чисел:
 *   задержание — порядок (шагов, строгий ли), пункты Миранды, сроки из ПК (VoiceProcedure,
 *                VoiceBrain — то же, что у Bodycam и памятки);
 *   наказание  — совокупность (ReportCalc.COMB) и правило залога (ReportCalc.bailRule);
 *   статьи     — номер и наказание главных статей УК. Статья находится на каждом сервере сама —
 *                по смыслу названия (правила взяты из test/search_bench19.js, там они сверены на
 *                всех 19 серверах). Не нашлась по названию хотя бы на одном — строки нет (у сервера
 *                она может быть под другим именем: «Хищение» вместо «Грабежа»).
 * Строка попадает в сводку, только если что-то правда отличается; совпавшие считаются (same).
 *
 * Без Electron: в окне — window.ServerDiff, в Node — модуль (тест test/server_diff_test.js).
 */
(function () {
	'use strict';

	// [подпись, правило названия статьи УК, исключение] — главные для задержания
	var SITS = [
		['Угон', /завлад[а-я]*[^.]{0,40}(автомоб|трансп)|^угон/i, /принадлежащ[а-я]* государств|^[^.]{0,70}(государствен|служебн|оперативн|не состоящ)|воздушн/i],
		['Убийство', /^[^.]{0,20}(убийств|причинение смерти)/i, /неосторожн|двух|нескольк|сотрудник|судь|тяжкое|угроз|покушен|аффект|групп/i],
		['Побои, вред здоровью', /^[^.]{0,60}(телесн|вред[а-я]* здоровь|побо[ея])/i, /смерт|животн|собак|дорожн|аффект|неосторожн|угроз|истязан|государственн|служащ|сотрудник/i],
		['Угроза убийством', /угроз[аы] (убийств|расправ)|^угрозы причинения вреда/i, /сотрудник|судь|служащ/i],
		['Похищение человека', /похищение человека/i],
		['Кража', /^[^.]{0,10}(кража|тайное хищение|незаконное завладение чужим имуществ)/i, /взлом|оружи|государств/i],
		['Мошенничество', /^мошенничеств/i],
		['Грабёж', /^(грабе[жё]|открытое хищение|незаконное завладение чужим имуществ)/i],
		['Разбой', /^разбо[йя]/i],
		['Оружие без лицензии', /оборот[а-я]* оружия|(хранение|ношение)[^.]{0,90}оружи|ношение или использовани/i, /^(хищени|утрат|уничтож|умышленн|организаци|создани|применени|финансир)|электронн|гражданскими лицами спец/i],
		['Хранение наркотиков', /(хранение|приобретение)[^.]{0,40}наркот/i, /сотрудник/i],
		['Сбыт наркотиков', /сбыт[^.]{0,60}наркот|наркот[^.]{0,80}сбыт|распространени[ея][^.]{0,40}наркот/i, /сотрудник/i],
		['Дача взятки', /дача[^.]{0,20}взятк/i],
		['Уклонение от задержания', /^уклонение от (расследования|задержания)/i],
		['Насилие к сотруднику', /^[^.]{0,30}применение насилия|насили[ея][^.]{0,60}(представител|сотрудник)|угроза расправой над сотрудник/i, /неосторожн|мятеж|вооруженн/i],
		['Оскорбление сотрудника', /^[^.]{0,10}оскорблени[ея][^.]{0,40}(представител|сотрудник|должностн|служащ)/i, /^[^.]{0,12}оскорблени[ея] военнослужащ/i],
		['Неповиновение', /^[^.]{0,25}(неповиновени|неподчинени)/i, /приказа начальника/i],
		['Присвоение полномочий', /присвоение[^.]{0,20}полномочий|выдача себя за/i],
		['Проникновение на закрытую территорию', /^незаконное (проникновение|нахождение)/i, /жилищ/i]
	];

	var COMB_WORD = { absorb: 'поглощение — берётся самый строгий срок', sum: 'сроки складываются', choice: 'на усмотрение — сложить или взять строгий' };

	function squash(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
	// служебные приставки в названиях: «(A, CR)», «[F/R]», «***», ★
	function clean(t) { return squash(String(t || '').replace(/[★]+/g, '').replace(/^(\s*(\([^)]{1,30}\)|\[[^\]]{1,40}\]|\*+|[.\/])\s*)+/, '')); }
	function plural(n, a, b, c) { var m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : (m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c); }
	function money(v) { return '$' + String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
	function list(laws) { return Array.isArray(laws) ? laws : Object.keys(laws || {}).map(function (k) { return laws[k]; }); }
	function asObj(laws) {
		if (!Array.isArray(laws)) return laws || {};
		var o = {}; laws.forEach(function (l, i) { o[l.id || ('l' + i)] = l; }); return o;
	}
	function uk(laws) {
		return list(laws).filter(function (l) { return String(l.short || '').toUpperCase() === 'УК'; })[0] || null;
	}

	// Наказание статьи: text — как пишет сервер («до 30 мес.», «2–6 лет», «3★», «штраф $5 000»),
	// key — для сравнения в одной мере (1 год = 10 мес. = 1★): «до 30 мес.» и «3 года» — одно и то же.
	function punSum(a, RC) { return pun(a, RC).text; }
	function pun(a, RC) {
		var vs = RC ? RC.variants(a) : [];
		var terms = [], stars = [], fines = [];
		vs.forEach(function (v) {
			if (v.term) terms.push(v.term);
			else if (v.stars) stars.push(v.stars);
			if (v.fine && !v.term) fines.push(v.fine);
		});
		if (terms.length) {
			var months = terms.some(function (t) { return t.unit === 'm'; });
			var ys = terms.map(function (t) { return t.y; });
			var lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys);
			var f = function (y) { return months ? Math.round(y * 10) : Math.round(y * 100) / 100; };
			var unit = months ? 'мес.' : plural(f(hi), 'год', 'года', 'лет');
			var key = 't' + Math.round(lo * 100) + '-' + Math.round(hi * 100);
			if (lo === hi) return { key: key, text: (terms.length === 1 && terms[0].upTo ? 'до ' : '') + f(hi) + ' ' + unit };
			return { key: key, text: f(lo) + '–' + f(hi) + ' ' + unit };
		}
		if (stars.length) {
			var s0 = Math.min.apply(null, stars), s1 = Math.max.apply(null, stars);
			return { key: 't' + s0 * 100 + '-' + s1 * 100, text: (s0 === s1 ? s1 : s0 + '–' + s1) + '★' };
		}
		if (fines.length) {
			var mn = null, mx = 0;
			fines.forEach(function (x) { if (x.min != null && (mn == null || x.min < mn)) mn = x.min; if (x.max > mx) mx = x.max; });
			return { key: 'f' + mn + '-' + mx, text: 'штраф ' + (mn != null && mn !== mx ? money(mn) + '–' + money(mx).slice(1) : (mn == null ? 'до ' : '') + money(mx)) };
		}
		return { key: '', text: '' };
	}

	// Статья УК по правилу ситуации: первая подходящая по порядку кодекса
	function findSit(law, sit) {
		if (!law) return null;
		var hit = null;
		(law.parts || []).forEach(function (p) {
			(p.chapters || []).forEach(function (c) {
				(c.articles || []).forEach(function (a) {
					if (hit) return;
					var t = clean(a.title);
					if (sit[1].test(t) && !(sit[2] && sit[2].test(t))) hit = a;
				});
			});
		});
		return hit;
	}

	function bailText(r) {
		if (!r) return { text: 'правило не найдено', ref: '' };
		if (r.kind === 'perstar') return { text: money(r.base) + ' за 1★, +' + money(r.per).slice(1) + ' за каждую следующую', ref: r.ref };
		if (r.kind === 'peryear') return { text: money(r.per) + ' за каждый год срока', ref: r.ref };
		if (r.kind === 'table') {
			var ks = Object.keys(r.table).sort(), parts = ks.slice(0, 5).map(function (k) { return k + '★ ' + (r.table[k] === 'ban' ? 'нельзя' : money(r.table[k])); });
			return { text: 'таблица по приоритету: ' + parts.join(', '), ref: r.ref };
		}
		return { text: 'словами, без суммы', ref: r.ref };
	}
	function bailKey(r) {
		if (!r) return '';
		if (r.kind === 'perstar') return 'ps' + r.base + '/' + r.per;
		if (r.kind === 'peryear') return 'py' + r.per;
		if (r.kind === 'table') return 'tb' + JSON.stringify(r.table);
		return 'tx';
	}

	function side(o, VP, VB) {
		var ls = list(o.laws);
		var proc = VP && ls.length ? VP.read(ls) : null;
		var st = null;
		try { st = VB && ls.length ? VB.create({ server: o.server, laws: ls }).state() : null; } catch (e) { st = null; }
		return { proc: proc, mir: st && st.miranda ? st.miranda : null, uk: uk(o.laws) };
	}

	function diff(o) {
		var g = typeof window !== 'undefined' ? window : {};
		var VP = o.VP || g.VoiceProcedure, VB = o.VB || g.VoiceBrain, RC = o.RC || g.ReportCalc;
		var A = o.from || {}, B = o.to || {};
		var out = { from: { server: A.server, name: A.name || A.server }, to: { server: B.server, name: B.name || B.server }, groups: [], n: 0, same: 0 };
		if (!list(A.laws).length || !list(B.laws).length) return out;
		var a = side(A, VP, VB), b = side(B, VP, VB);
		var same = 0;

		// ── задержание ──
		var det = [];
		if (a.proc && b.proc) {
			var na = a.proc.steps.length, nb = b.proc.steps.length;
			var da = na + ' ' + plural(na, 'шаг', 'шага', 'шагов') + (a.proc.strict ? '' : ', общий порядок');
			var db = nb + ' ' + plural(nb, 'шаг', 'шага', 'шагов') + (b.proc.strict ? (b.proc.stages ? ', по стадиям' : '') : ', общий порядок');
			if (a.proc.stages && a.proc.strict) da += ', по стадиям';
			if (da !== db) det.push({ label: 'Порядок задержания', was: da, now: db, ref: b.proc.source || '' });
			else same++;
		}
		if (a.mir || b.mir) {
			var ma = a.mir ? a.mir.points.length : 0, mb = b.mir ? b.mir.points.length : 0;
			if (ma !== mb) det.push({ label: 'Правило Миранды', was: ma ? ma + ' ' + plural(ma, 'пункт', 'пункта', 'пунктов') : 'не найдено',
				now: mb ? mb + ' ' + plural(mb, 'пункт', 'пункта', 'пунктов') : 'не найдено', ref: (b.mir && b.mir.ref) || '' });
			else same++;
		}
		var ta = {}, tb = {}, order = [];
		((a.proc && a.proc.timers) || []).forEach(function (t) { if (!ta[t.title]) { ta[t.title] = t; order.push(t.title); } });
		((b.proc && b.proc.timers) || []).forEach(function (t) { if (!tb[t.title]) { tb[t.title] = t; if (!ta[t.title]) order.push(t.title); } });
		order.forEach(function (k) {
			var x = ta[k], y = tb[k];
			if (x && y && x.minutes === y.minutes) { same++; return; }
			det.push({ label: k, was: x ? x.minutes + ' мин' : 'нет в кодексе', now: y ? y.minutes + ' мин' : 'нет в кодексе', ref: y ? (y.ref || '') : '' });
		});
		if (det.length) out.groups.push({ id: 'detain', title: 'Задержание', rows: det });

		// ── наказание по нескольким статьям и залог ──
		var pr = [];
		if (RC) {
			var ca = RC.COMB[A.server], cb = RC.COMB[B.server];
			var ka = ca ? ca.mode + (ca.cap || '') : '', kb = cb ? cb.mode + (cb.cap || '') : '';
			var cw = function (c) { return c ? COMB_WORD[c.mode] + (c.cap ? ', не больше ' + c.cap + '★' : '') : 'правила нет — по общему порядку'; };
			if (ka !== kb) pr.push({ label: 'Несколько статей', was: cw(ca), now: cw(cb), ref: cb ? cb.ref : '' });
			else same++;
			var ra = RC.bailRule(asObj(A.laws)), rb = RC.bailRule(asObj(B.laws));
			if (bailKey(ra) !== bailKey(rb)) { var x2 = bailText(ra), y2 = bailText(rb); pr.push({ label: 'Залог', was: x2.text, now: y2.text, ref: y2.ref }); }
			else same++;
		}
		if (pr.length) out.groups.push({ id: 'punish', title: 'Наказание', rows: pr });

		// ── главные статьи УК ──
		var arts = [];
		if (a.uk && b.uk) {
			SITS.forEach(function (s) {
				// статья не нашлась по названию хотя бы на одном — строки нет: «нет статьи» было бы
				// неправдой (у Лос-Анджелеса разбой и грабёж — одно «Хищение», взятка — «Взяточничество»)
				var x = findSit(a.uk, s), y = findSit(b.uk, s);
				if (!x || !y) return;
				var px = pun(x, RC), py = pun(y, RC);
				var numCh = String(x.num) !== String(y.num);
				var punCh = !!(px.key && py.key && px.key !== py.key);
				if (!numCh && !punCh) { same++; return; }
				arts.push({ label: s[0],
					was: 'УК ' + x.num + (px.text ? ' · ' + px.text : ''),
					now: 'УК ' + y.num + (py.text ? ' · ' + py.text : ''),
					ref: 'УК ст.' + y.num, title: clean(y.title), num: numCh, pun: punCh });
			});
		}
		if (arts.length) out.groups.push({ id: 'arts', title: 'Главные статьи', rows: arts });

		out.groups.forEach(function (gr) { out.n += gr.rows.length; });
		out.same = same;
		return out;
	}

	var API = { diff: diff, punSum: punSum, SITS: SITS };
	if (typeof window !== 'undefined') window.ServerDiff = API;
	if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();

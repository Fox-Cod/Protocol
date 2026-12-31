/*
 * Памятка офицера (10.12.2026, просьба пользователя через автора): главное для задержания
 * на одном экране — из законов выбранного сервера, а не вписанное руками.
 *
 *   порядок задержания (по стадиям, если кодекс их так пишет), правило Миранды,
 *   сроки из ПК, задержание госслужащего, задержание по ордеру, свои статьи.
 *
 * Всё, кроме своих статей, читает то же, что Bodycam: VoiceProcedure.read (порядок, сроки,
 * госслужащий, ордер) и VoiceBrain (пункты Миранды, строки режимов). Поэтому памятка и
 * Bodycam никогда не расходятся. Чего в кодексе нет — того в памятке нет: «типовые» сроки,
 * которые Bodycam подставляет для отсчёта, сюда не идут.
 *
 * Без Electron: в окне — window.MemoData, в Node — модуль (тест test/memo_data_test.js).
 */
(function () {
	'use strict';

	function squash(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

	// Шаг закона без служебного хвоста: «Надеть наручники.» → «Надеть наручники»
	function stepText(t) { return squash(t).replace(/[.;,\s]+$/, ''); }

	function cut(t, max) { return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + '…' : t; }
	function artText(a) {
		return (a.parts || []).map(function (p) {
			var n = squash(p.n), x = squash(p.t);
			return n && !/^ч\.\s?\d/i.test(n) ? n + ': ' + x : (n ? n + ' ' + x : x);
		}).join('\n');
	}

	/**
	 * Название и определение. На форуме статью часто пишут одной фразой — «Кража с проникновением…,
	 * то есть тайное хищение…», — и парсер честно кладёт её в название целиком (длиннее 90 знаков —
	 * две статьи из пяти). В памятке название — короткое, остальное — текстом под ним; слова не
	 * теряются и порядок тот же. Названия нет вовсе (одно длинное предложение) — всё текстом.
	 */
	function splitTitle(t) {
		t = squash(t);
		var m = /^(.{4,}?)[\s,;:–—-]+(то\s+есть\s.+)$/i.exec(t);
		if (!m && t.length > 90) {
			m = /^(.{6,90}?[а-яёa-z0-9)»”"]{3})[.:]\s+([«“"(]?[А-ЯЁA-Z].+)$/.exec(t) || /^(.{4,60}?)\s+[–—-]\s+(.{20,})$/.exec(t);
		}
		if (m) return { title: m[1], rest: m[2].charAt(0).toUpperCase() + m[2].slice(1) };
		return t.length > 110 ? { title: '', rest: t } : { title: t, rest: '' };
	}

	/**
	 * Своя статья памятки → строка окна. pin = {law, num, loc?}; loc — место статьи
	 * (ProtocolAI.artLoc), как у избранного: у повторённого номера статья своей главы.
	 * Нет такой статьи в базе — {gone:true}, строка не теряется молча.
	 */
	function pinRow(laws, pin, engine) {
		var r = pinFind(laws, pin, engine);
		// какой пин убрать из окна памятки (✕ у строки) — тем же ключом, что хранит главное окно
		r.pin = { law: pin.law, num: String(pin.num), loc: pin.loc || '' };
		return r;
	}
	function pinFind(laws, pin, engine) {
		var law = null;
		for (var i = 0; i < laws.length; i++) if (laws[i].id === pin.law) { law = laws[i]; break; }
		if (!law) return { key: pin.law + ':' + pin.num, gone: true, ref: (pin.short || pin.law) + ' ст.' + pin.num, title: pin.title || '' };
		var hit = null, tag = '';
		(law.parts || []).forEach(function (p) {
			(p.chapters || []).forEach(function (ch) {
				(ch.articles || []).forEach(function (a) {
					if (hit || String(a.num) !== String(pin.num)) return;
					// место статьи: {loc, tag, dup} — метка главы нужна, только если номер повторяется
					var e = engine && engine.artLoc ? engine.artLoc(law, a) : null;
					if (pin.loc && e && e.loc !== pin.loc) return;
					hit = a;
					tag = e && e.dup ? (e.tag || '') : '';
				});
			});
		});
		var ref = (law.short || '') + ' ст.' + pin.num + (tag ? ' (' + tag + ')' : '');
		if (!hit) return { key: pin.law + ':' + pin.num + ':' + (pin.loc || ''), gone: true, ref: ref, title: pin.title || '' };
		var nm = splitTitle(hit.title), own = artText(hit), full = [nm.rest, own].filter(Boolean).join('\n');
		return { key: pin.law + ':' + pin.num + ':' + (pin.loc || ''), ref: ref, title: nm.title, text: cut(full, 900),
			full: full,                                   // правится статья целиком
			src: squash(hit.title) + '\n' + own };       // по нему видно, что статья в базе изменилась
	}

	/**
	 * o = { server, serverName, laws: [законы сервера], rules: [правила проекта], pins: [своих статей], VP, VB, engine }
	 * → { server, serverName, sections: [...] }. VP/VB/engine — VoiceProcedure, VoiceBrain,
	 * ProtocolAI (в окне берутся с window).
	 */
	function build(o) {
		var g = typeof window !== 'undefined' ? window : {};
		var VP = o.VP || g.VoiceProcedure, VB = o.VB || g.VoiceBrain, EN = o.engine || g.ProtocolAI;
		var laws = o.laws || [];
		var out = { server: o.server || '', serverName: o.serverName || o.server || '', sections: [] };
		if (!laws.length) return out;
		var proc = VP ? VP.read(laws) : null;
		var brain = VB ? VB.create({ server: o.server, laws: laws }) : null;
		var st = brain ? brain.state() : null;

		// ── порядок задержания ──
		if (proc && proc.steps && proc.steps.length) {
			var groups = [], byStage = {};
			proc.steps.forEach(function (s) {
				var sn = proc.stages ? String(s.key).split('.')[0] : '';
				var gk = sn || '_';
				if (!byStage[gk]) {
					byStage[gk] = { title: sn ? 'Стадия ' + sn + (proc.stages[sn] ? ': ' + proc.stages[sn] : '') : '', items: [] };
					groups.push(byStage[gk]);
				}
				byStage[gk].items.push({ n: sn ? String(s.key).split('.')[1] : String(byStage[gk].items.length + 1),
					text: stepText(s.text), opt: !!s.optional });
			});
			out.sections.push({ id: 'order', kind: 'order', title: 'Порядок задержания',
				ref: proc.source || '', refTitle: squash(proc.sourceTitle),
				note: proc.strict ? (proc.swaps && proc.swaps.length ? 'Часть шагов можно менять местами — так пишет кодекс' : '')
					: 'В кодексе сервера порядок не найден — общий порядок, сверяйтесь с ПК',
				groups: groups });
		}

		// ── правило Миранды ──
		if (st && st.miranda && st.miranda.points.length) {
			out.sections.push({ id: 'miranda', kind: 'list', title: 'Правило Миранды', ref: st.miranda.ref || '',
				items: st.miranda.points.map(function (p) { return { text: squash(p.text) }; }) });
		}

		// ── сроки из ПК (только найденные в кодексе) ──
		if (proc && proc.timers && proc.timers.length) {
			out.sections.push({ id: 'timers', kind: 'timers', title: 'Сроки', ref: '',
				items: proc.timers.map(function (t) { return { text: t.title, min: t.minutes, ref: t.ref || '', quote: squash(t.quote) }; }) });
		}

		// ── госслужащий и ордер — те же строки, что во вкладке Bodycam ──
		var modes = brain && brain.modes ? brain.modes() : null;
		if (modes && modes.gov.items.length && modes.gov.source) {
			out.sections.push({ id: 'gov', kind: 'refs', title: 'Задержан госслужащий', ref: modes.gov.source,
				items: modes.gov.items.map(function (x) { return { text: x.t, ref: x.ref || '', quote: squash(x.quote) }; }) });
		}
		if (modes && modes.warrant.items.length) {
			out.sections.push({ id: 'warrant', kind: 'refs', title: 'Задержание по ордеру', ref: modes.warrant.source || '',
				items: modes.warrant.items.map(function (x) { return { text: x.t, ref: x.ref || '', quote: squash(x.quote) }; }) });
		}

		// ── частые статьи УК, АК и ДК — у каждого сервера свои номера и наказания (common_arts.js, 24.12.2026) ──
		var CA = o.CA || g.CommonArts;
		if (CA) CA.find(laws, { SD: o.SD || g.ServerDiff, RC: o.RC || g.ReportCalc, engine: EN }).forEach(function (x) {
			out.sections.push({ id: x.id, kind: 'refs', title: x.title, ref: '',
				items: x.rows.map(function (r) { return { text: r.label + (r.pun ? ' — ' + r.pun : ''), ref: r.ref, quote: r.title }; }) });
		});

		// ── свои статьи ──
		var pins = (o.pins || []).map(function (p) { return pinRow(laws.concat(o.rules || []), p, EN); });
		if (pins.length) out.sections.push({ id: 'pins', kind: 'pins', title: 'Мои статьи', ref: '', items: pins });
		return out;
	}

	/**
	 * Какие статьи есть у сервера: { 'УК': ['1', '12.8', …], … } — по нему окно памятки делает ссылками номера в тексте,
	 * который человек написал сам («УК 12.8»). Законы важнее правил проекта, если сокращение одно.
	 */
	function artIndex(laws, rules) {
		var out = {};
		(laws || []).concat(rules || []).forEach(function (l) {
			var k = String(l.short || '').toUpperCase(), seen = {}, list = [];
			if (!k || out[k]) return;
			(l.parts || []).forEach(function (p) { (p.chapters || []).forEach(function (c) { (c.articles || []).forEach(function (a) {
				var n = String(a.num || ''); if (n && !seen[n]) { seen[n] = 1; list.push(n); }
			}); }); });
			out[k] = list;
		});
		return out;
	}

	var API = { build: build, pinRow: pinRow, splitTitle: splitTitle, artIndex: artIndex };
	if (typeof window !== 'undefined') window.MemoData = API;
	if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();

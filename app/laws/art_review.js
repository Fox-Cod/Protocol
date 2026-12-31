/**
 * «Разбор» статьи (31.12.2026, просьба игрока): наказание сразу из закона, остальное — ИИ по нажатию: Проще, Не путать,
 * Пример, Проверить, Защите и под «Подробнее» — что должно быть, умысел, где ошибаются, о чём статья молчит.
 *   ArtReview.make(React, html) — карточка на странице статьи; остальное — без окна, проверка: test/art_review_test.js
 *
 * Разбор привязан к ТЕКСТУ статьи, а не к номеру: изменилась она, статья по ссылке или соседняя из «Не путать» — старый не показывается,
 * новый делается только по нажатию. Хранится на ПК человека (lumenRazbor). Чего нет в присланном тексте — числа, номера, реальные законы, — до
 * экрана не доходит: строка с ними выбрасывается целиком.
 */
(function (root) {
	'use strict'
	var KEY = 'lumenRazbor', PER_DAY = 20, KEEP = 400, OWN = 11000, NEAR = 700, BASE = 8000, TOTAL = 20000   // предел воркера — 24 тыс. знаков вместе с промптом
	var CODES = [[/^уголовный кодекс/i, 'uk'], [/^процессуальный кодекс/i, 'pk'], [/^дорожный кодекс/i, 'dk'], [/^административный кодекс|^кодекс[^.]{0,40} об административных/i, 'ak']]
	var UNIT = '(?:год|года|лет|мес|мин|час|сут|дн|день|зв|★|\\$|долл|тыс|процент|%)'

	function flatText(s) { return String(s || '').replace(/[★☆]+/g, function (m) { return m.replace(/☆/g, '') }).replace(/\s+/g, ' ').trim() }
	function tidyNum(n) { return String(n == null ? '' : n).replace(/[.:]+$/, '') }
	function codeOf(law) { var t = String((law && law.title) || '').replace(/^[\s«"]+/, ''), c = CODES.filter(function (x) { return x[0].test(t) })[0]; return c ? c[1] : '' }
	function artText(a) {
		return 'Статья ' + tidyNum(a.num) + '. ' + flatText(a.title) + '\n' + (a.parts || []).map(function (p) { return ((p.n ? p.n + ' ' : '') + flatText(p.t)).trim() }).filter(Boolean).join('\n')
	}
	/** Есть ли что разбирать: одна из четырёх книг и живой текст. */
	function can(law, a) {
		if (!codeOf(law) || !a) return false
		var t = flatText(a.title) + ' ' + (a.parts || []).map(function (p) { return flatText(p.t) }).join(' ')
		if (/утратил[аио]?\s+(?:свою\s+)?силу|^\W*(?:статья\s+)?(?:исключена|отменена|удалена)/i.test(t) && t.length < 200) return false
		return t.replace(/[^А-Яа-яЁёA-Za-z]/g, '').length >= 30
	}
	function sig(a) { var s = artText(a), h = 5381; for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36) + '.' + s.length }

	// Общие главы: «Судимость», «Общие начала…» говорят о сроках, но сами не наказывают (проверено по всем серверам)
	var GENERAL = /назначени[ея] |виды (?:и |наказ|админ)|освобождени[ея] от|понятие|задачи|исключающ|общ(?:ие|ая) (?:положен|част|норм)|административн(?:ое|ого) (?:наказани|правонарушение(?!й))/i
	// На что опирается защита и что закон зовёт умыслом: общие статьи того же кодекса, по названию — номера у серверов разные
	var GENERAL_ART = [/необходим\S* оборон|крайн\S* необходимост|приказ|распоряжени|задержании|обоснованн\S* риск|(?:физическ|психическ)\S*[^.]{0,20} принуждени/i,
		/форм\S* вин|соверш[её]нн\S* умышленно|соверш[её]нн\S* по неосторожн|невиновн\S* (?:причинени|вред)|соверш[её]нн\S* невиновно/i, /смягчающ/i, /примирени|судебн\S* штраф/i]
	function basics(row, rows) {
		if (GENERAL.test(row.chapter || '')) return []
		return rows.map(function (r) { for (var i = 0; i < GENERAL_ART.length; i++) if (GENERAL_ART[i].test(r.a.title || '')) return { r: r, k: i }; return null })
			.filter(function (x) { return x && !/против|посягающ|в сфере|в области/i.test(x.r.chapter || '') }).sort(function (p, q) { return p.k - q.k }).map(function (x) { return x.r })
	}
	/** Номера статей этого же закона, на которые ссылается текст: «ст. 12.8», «статьями 5.1 и 5.2»; «ст. 17 ПК» в УК — чужая. */
	function refNums(t, short) {
		var out = [], m, re = /(?:^|[^а-яё])ст(?:атья|атьи|атье|атью|атьей|атьёй|атей|атьям|атьями|атьях|\.)?\s*№?\s*(\d+(?:\.\d+)*(?:\s*(?:,|и|или)\s*\d+(?:\.\d+)*)*)\s*([А-ЯЁ]{2,})?/gi
		while ((m = re.exec(t))) {
			if (m[2] && m[2] === m[2].toUpperCase() && String(short || '').toUpperCase().indexOf(m[2]) !== 0) continue
			m[1].match(/\d+(?:\.\d+)*/g).forEach(function (n) { if (out.indexOf(n) < 0) out.push(n) })
		}
		return out
	}
	/**
	 * Что уходит ИИ: статья, соседи по главе, статьи по ссылкам. rows — строки flat(): {a, raw, loc, chapter}, row — наша.
	 * → { user, own, refs, rows: {номер → строка}, src: текст для сверки }
	 */
	function input(law, row, rows) {
		var me = artText(row.a), num = tidyNum(row.a.num), own = me.slice(0, OWN), left = TOTAL - own.length, pick = {}
		var alive = function (r) { return r.raw !== row.raw && tidyNum(r.a.num) !== num && can(law, r.a) }
		var refs = refNums(me, law.short).filter(function (n) { return n !== num }).map(function (n) {
			var c = rows.filter(function (r) { return tidyNum(r.a.num) === n && alive(r) }); return c.filter(function (r) { return r.loc === row.loc })[0] || c[0]
		}).filter(Boolean).slice(0, 8)
		var code = codeOf(law), base = code === 'uk' || code === 'ak' ? basics(row, rows).filter(function (r) { return alive(r) && refs.indexOf(r) < 0 }) : [], room = BASE
		base = base.filter(function (r) { var n = Math.min(900, artText(r.a).length); if (n > room) return false; room -= n; return true })
		var at = rows.map(function (r) { return r.raw }).indexOf(row.raw), near = rows.map(function (r, i) { return { r: r, d: Math.abs(i - at) } })
			.filter(function (x) { return x.r.loc === row.loc && alive(x.r) && refs.indexOf(x.r) < 0 && base.indexOf(x.r) < 0 }).sort(function (p, q) { return p.d - q.d })
		function take(list, max) { return list.map(function (r) { var t = artText(r.a).slice(0, max), n = tidyNum(r.a.num); if (pick[n] || t.length > left) return ''; left -= t.length + 2; pick[n] = r; return t }).filter(Boolean) }
		var rt = take(refs, 900), bt = take(base, 900), nt = take(near.map(function (x) { return x.r }), NEAR)
		var user = 'СТАТЬЯ ДЛЯ РАЗБОРА (' + law.title + (row.chapter ? ', ' + row.chapter : '') + '):\n' + own
			+ (nt.length ? '\n\nСОСЕДНИЕ СТАТЬИ ГЛАВЫ:\n' + nt.join('\n\n') : '') + (rt.length ? '\n\nСТАТЬИ, НА КОТОРЫЕ ОНА ССЫЛАЕТСЯ:\n' + rt.join('\n\n') : '')
			+ (bt.length ? '\n\nОБЩИЕ СТАТЬИ ЭТОГО КОДЕКСА:\n' + bt.join('\n\n') : '')
		return { user: user, own: own + '\n' + rt.join('\n'), all: user, num: num, refs: refs.filter(function (r) { return pick[tidyNum(r.a.num)] === r }), rows: pick }
	}

	/** Ответ строками с метками → части. live — ответ ещё идёт: недописанное слово в конце не показывать. */
	function parse(text, live) {
		var t = String(text || '').replace(/\r/g, '').replace(/\*\*|__|`/g, ''), out = { simple: '', confuse: [], example: '', check: [], defend: [], must: [], intent: '', slip: '', silent: [] }, cur = null
		if (live) t = t.replace(/\S*$/, '')
		t.split('\n').forEach(function (line) {
			var m = /^\s*(?:[-—–•]\s*)?(ПРОЩЕ|НЕ ПУТАТЬ(?: С)?|ПРИМЕР|ПРОВЕРИТЬ|ЗАЩИТЕ|НУЖНО|УМЫСЕЛ|ОШИБКА|НЕ СКАЗАНО)\s*:\s*(.*)$/i.exec(line), k, v
			if (!m) { line = line.trim(); if (cur && line) cur.v += ' ' + line; return }
			k = m[1].toUpperCase().slice(0, 7); v = m[2].trim(); cur = { k: k, v: v }; (out._ = out._ || []).push(cur)
		})
		;(out._ || []).forEach(function (c) {
			var v = c.v.trim(), m; if (!v || /^(?:нет|—|-)\.?$/i.test(v)) return
			if (c.k === 'ПРОЩЕ' && !out.simple) out.simple = v
			else if (c.k === 'ПРИМЕР' && !out.example) out.example = v
			else if (c.k === 'ПРОВЕРИ') out.check.push(v)
			else if (c.k === 'НУЖНО') out.must.push(v)
			else if (c.k === 'УМЫСЕЛ' && !out.intent) out.intent = v
			else if (c.k === 'ОШИБКА' && !out.slip) out.slip = v
			else if (c.k === 'НЕ СКАЗ') out.silent.push(v)
			else {
				m = /^(?:ст(?:атья|\.)?\s*)?(\d[\d.]*)\s*((?:ч|п)\.\s*[\d.]+)?\s*[—–:-]\s*(.+)$/i.exec(v)
				if (c.k === 'НЕ ПУТА' && m) out.confuse.push({ num: tidyNum(m[1]), diff: (m[2] ? m[2] + ' — ' : '') + m[3] })
				if (c.k === 'ЗАЩИТЕ') out.defend.push(m ? { num: tidyNum(m[1]), diff: (m[2] ? m[2] + ' — ' : '') + m[3] } : { num: '', diff: v })
			}
		})
		delete out._
		return out
	}

	// ---- сверка: каждое число и каждый номер — из присланного текста ----
	function nums(s) {
		var t = String(s).replace(/(\d)[\s\u00a0\u202f](?=\d{3}(?!\d))/g, '$1'), out = [], m, re = /\d+(?:[.,]\d+)*/g
		while ((m = re.exec(t))) { var v = m[0], tail = t.slice(m.index + v.length), head = t.slice(0, m.index)
			out.push({ v: /^\d{1,3}(?:[.,]\d{3})+$/.test(v) ? v.replace(/[.,]/g, '') : v.replace(/,/g, '.'), art: v.indexOf('.') > 0 || /ст(?:ать[а-яё]*|\.)?\s*$/i.test(head), unit: new RegExp('^\\s*' + UNIT, 'i').test(tail) || /\$\s*$/.test(head) }) }
		return out
	}
	var RF = /УК\s*РФ|КоАП|(?:^|[^А-Яа-яЁё])РФ(?![А-Яа-яЁё])|Росси|Украин|Казахстан|Беларус/
	var WORDS = /(?:^|[^а-яё])(один|одного|два|двух|три|трёх|трех|четыре|четырёх|четырех|пять|пяти|шесть|шести|семь|семи|восемь|восьми|девять|девяти|десять|десяти)\s+(год|лет|месяц|звезд|звёзд|минут|час(?!т)|сут)/gi
	function clean(s, inp, own, loose) {
		if (!s || RF.test(s)) return false
		var have = {}; nums(own).forEach(function (n) { have[n.v] = 1 })
		if (nums(s).some(function (n) { return !have[n.v] && !(n.art && !n.unit && inp.rows[n.v]) && n.v !== inp.num && !(loose && !n.unit && !n.art && +n.v <= 10) })) return false
		var low = own.toLowerCase(), m; WORDS.lastIndex = 0
		while ((m = WORDS.exec(s))) if (low.indexOf((m[1] + ' ' + m[2]).toLowerCase()) < 0) return false
		return true
	}
	function verify(p, inp) {
		var seen = {}, mine = function (c) { return clean(c, inp, inp.own) }
		return { simple: clean(p.simple, inp, inp.own) ? p.simple : '', example: clean(p.example, inp, inp.own, true) ? p.example : '',
			confuse: p.confuse.filter(function (c) { if (!inp.rows[c.num] || seen[c.num] || c.num === inp.num || !clean(c.diff, inp, inp.all)) return false; return (seen[c.num] = 1) }).slice(0, 3),
			check: p.check.filter(mine).slice(0, 2), must: p.must.filter(mine).slice(0, 4), silent: p.silent.filter(mine).slice(0, 2),
			intent: mine(p.intent) ? p.intent : '', slip: clean(p.slip, inp, inp.all) ? p.slip : '',
			defend: p.defend.filter(function (c) { return (!c.num || c.num === inp.num || inp.rows[c.num]) && clean(c.diff, inp, inp.all) }).slice(0, 3) }
	}

	// ---- хранилище на этом ПК ----
	function read() { var v = null; try { v = JSON.parse(root.localStorage.getItem(KEY)) } catch (e) {} v = v && typeof v === 'object' && !Array.isArray(v) ? v : {}; if (!v.items || typeof v.items !== 'object') v.items = {}; return v }
	function write(v) { try { root.localStorage.setItem(KEY, JSON.stringify(v)); return true } catch (e) { return false } }
	function more(v) { var s = read(); if (v == null) return !!s.more; s.more = !!v; write(s) }
	function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) }
	function left() { var v = read(); return v.day === today() ? Math.max(0, PER_DAY - (+v.n || 0)) : PER_DAY }
	function spend() { var v = read(), d = today(); v.n = v.day === d ? (+v.n || 0) + 1 : 1; v.day = d; write(v) }
	function keep(key, d, deps) {
		var v = read(); v.items[key] = { d: d, deps: deps, ts: Date.now() }
		var ks = Object.keys(v.items); if (ks.length > KEEP) ks.sort(function (a, b) { return (v.items[a].ts || 0) - (v.items[b].ts || 0) }).slice(0, ks.length - KEEP).forEach(function (k) { delete v.items[k] })
		write(v)
	}
	/** Готовый разбор: null — нет; { d, old } — old: текст закона с тех пор другой. */
	function saved(key, row, rows) {
		var it = read().items[key]; if (!it || !it.d || !it.d.simple || !Array.isArray(it.deps) || !it.deps.length) return null
		var ok = it.deps.every(function (x, i) { return x && (i ? rows.some(function (r) { return tidyNum(r.a.num) === x[0] && sig(r.a) === x[1] }) : sig(row.a) === x[1]) })
		var d = it.d, str = function (k) { return String(d[k] || '') }, list = function (k) { return [].concat(d[k] || []).filter(function (c) { return typeof c === 'string' }) }, arts = function (k) { return [].concat(d[k] || []).filter(function (c) { return c && c.diff }) }
		return { d: { simple: str('simple'), example: str('example'), intent: str('intent'), slip: str('slip'), confuse: arts('confuse'), defend: arts('defend'), check: list('check'), must: list('must'), silent: list('silent') }, ts: it.ts, old: !ok }
	}

	// Запрос живёт сам по себе: ушли со страницы статьи — ответ всё равно сохранится, вернулись — он на месте
	var JOBS = {}, subs = []
	function tell() { subs.slice().forEach(function (f) { f() }) }
	function start(key, law, row, rows, llm, sys) {
		if (JOBS[key] && JOBS[key].busy) return
		var J = JOBS[key] = { busy: true, d: null, err: '' }, inp
		function end(o) { J.busy = false; J.d = null; for (var k in o) J[k] = o[k]; if (!J.err) delete JOBS[key]; tell() }
		if (!llm) return end({ err: 'ИИ не подключён в этой сборке.' })
		if (!left()) return end({ err: 'На сегодня хватит: ' + PER_DAY + ' новых разборов в день. Готовые открываются без ограничений, новые — завтра.' })
		inp = input(law, row, rows); tell()
		Promise.resolve().then(function () { return llm(sys, inp.user, { onDelta: function (t) { if (JOBS[key] !== J) return; J.d = verify(parse(t, true), inp); tell() } }) }).then(function (t) {
			spend()
			var d = verify(parse(t), inp)
			if (!d.simple) return end({ err: 'Разбор не сошёлся с текстом закона — не показываем. Можно попробовать ещё раз.' })
			var deps = [[inp.num, sig(row.a)]]; inp.refs.concat(d.confuse.concat(d.defend).map(function (c) { return inp.rows[c.num] })).forEach(function (r) { if (r) deps.push([tidyNum(r.a.num), sig(r.a)]) })
			keep(key, d, deps); end({})
		}).catch(function (e) { end({ err: 'Не получилось: ' + ((e && e.message) || 'нет связи') + '.' }) })
	}
	function plain(d) {
		return ['Проще: ' + d.simple].concat(d.confuse.map(function (c) { return 'Не путать: ' + c.num + ' — ' + c.diff }), d.example ? ['Пример: ' + d.example] : [], d.check.map(function (c) { return 'Проверить: ' + c }),
			d.defend.map(function (c) { return 'Защите: ' + (c.num ? c.num + ' — ' : '') + c.diff }), d.must.map(function (c) { return 'Нужно: ' + c }), d.intent ? ['Умысел: ' + d.intent] : [], d.slip ? ['Ошибка: ' + d.slip] : [], d.silent.map(function (c) { return 'Не сказано: ' + c })).join('\n')
	}
	/** Наказание по частям — из закона, без ИИ: [{part, text, bail}]. */
	function punish(server, laws, law, a, chapter) {
		var RC = root.ReportCalc, c = codeOf(law); if (!RC || c === 'pk') return []
		if (c !== 'dk' && GENERAL.test(chapter || '') && !/против |посягающ/i.test(chapter)) return []
		try {
			return RC.variants(a).filter(function (v) { return v.term || v.fine || v.stars }).map(function (v) {
				var one = {}; Object.keys(laws).forEach(function (k) { one[k] = laws[k] })
				one[law.id] = { id: law.id, short: law.short, title: law.title, parts: [{ chapters: [{ articles: [a] }] }].concat(law.parts || []) }
				var r = RC.calc({ server: server, laws: one, items: [{ law: law.id, num: a.num, part: v.part, label: law.short + ' ' + a.num }] }), b = r.bail
				return { part: v.part, text: r.rows[0].text, bail: c === 'uk' && (v.term || v.bail) && b ? (b.ban ? 'залог не положен' : b.text ? 'залог ' + b.text : '') : '', how: (b && b.how) || '' }
			})
		} catch (e) { return [] }
	}

	function make(React, html) {
		/**
		 * p: rid, server, laws, law, row, rows() , go — ref: нажали кнопку (один раз), aiOn, llm(), sys, ic, I,
		 *    title(a), open(row), feedback(q, a, note) → Promise | null, ver и edits — от них меняется текст закона
		 */
		return function ArtReviewCard(p) {
			var tick = React.useState(0)[1], fb = React.useState(''), note = React.useState(''), open = React.useState(more), rows = React.useMemo(p.rows, [p.rid, p.law, p.ver, p.edits])
			React.useEffect(function () { var f = function () { tick(function (n) { return n + 1 }) }; subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f }) } }, [])
			var pun = React.useMemo(function () { return punish(p.server, p.laws, p.law, p.row.a, p.row.chapter) }, [p.rid, p.law, p.ver, p.edits, p.laws])
			var J = JOBS[p.rid], S = J && J.busy ? null : saved(p.rid, p.row, rows), d = J && J.busy ? J.d : S && !S.old ? S.d : null, busy = !!(J && J.busy)
			function run() { fb[1](''); note[1](''); start(p.rid, p.law, p.row, rows, p.llm(), p.sys) }
			React.useEffect(function () { if (!p.go.current) return; p.go.current = false; if (p.aiOn && !S && !busy) run() }, [p.rid, p.pressed])
			function byNum(n) { var c = rows.filter(function (r) { return tidyNum(r.a.num) === n }); return c.filter(function (r) { return r.loc === p.row.loc })[0] || c[0] }
			function send() {
				fb[1]('busy')
				p.feedback('Разбор: ' + p.law.short + ' ст. ' + p.row.a.num + '\n' + artText(p.row.a), plain(d), note[0]).then(function (r) { fb[1](r && r.ok ? 'sent' : 'open'); if (!r || !r.ok) p.toast('Не отправилось: ' + ((r && r.error) || 'нет связи')) }, function () { fb[1]('open'); p.toast('Не отправилось: нет связи') })
			}
			var artLine = function (c, i) { var r = c.num && tidyNum(p.row.a.num) !== c.num ? byNum(c.num) : null; return html`<p key=${i}>${r ? html`<button title="Открыть статью" onClick=${function () { p.open(r) }}>${c.num}${p.title(r.a) ? ' · ' + p.title(r.a) : ''}</button>` : c.num ? html`<b>${c.num}</b>` : null}<span>${c.diff}</span></p>` }
			var points = function (l) { return l.map(function (c, i) { return html`<p key=${i}>${c}</p>` }) }
			var extra = d ? [d.must.length && 'что должно быть', d.intent && 'умысел', d.slip && 'где ошибаются', d.silent.length && 'о чём статья молчит'].filter(Boolean) : []
			var line = function (cls, name, body) { return html`<div className=${'rzrow ' + cls} key=${cls}><span>${name}</span><div>${body}</div></div>` }
			return html`<section className="rz" id="artReview" aria-label="Разбор статьи">
				${pun.length ? line('pun', 'Наказание', pun.map(function (v, i) { return html`<p key=${i}>${v.part ? html`<i>${v.part}</i>` : null}<span><b>${v.text}</b>${v.bail ? html`<em title=${v.how}>${v.bail}</em>` : null}</span></p>` })) : null}
				${d && d.simple ? line('simple', 'Проще', d.simple) : null}
				${d && d.confuse.length ? line('conf', 'Не путать с', d.confuse.map(artLine)) : null}
				${d && d.example ? line('ex', html`Пример<small>не закон</small>`, d.example) : null}
				${d && d.check.length ? line('chk', html`Проверить<small>до обвинения</small>`, points(d.check)) : null}
				${d && d.defend.length ? line('conf def', 'Защите', d.defend.map(artLine)) : null}
				${open[0] && d ? [d.must.length ? line('chk must', html`Что должно быть<small>иначе статьи нет</small>`, points(d.must)) : null, d.intent ? line('int', 'Умысел', d.intent) : null, d.slip ? line('slip', 'Где ошибаются', d.slip) : null, d.silent.length ? line('chk sil', 'Статья молчит', points(d.silent)) : null] : null}
				${extra.length && !busy ? html`<button className="rzmore" aria-expanded=${open[0]} onClick=${function () { more(!open[0]); open[1](!open[0]) }}>${open[0] ? 'Свернуть подробности' : 'Подробнее: ' + extra.join(', ')}</button>` : null}
				${busy ? html`<div className="rzwait" role="status"><u></u>${d && d.simple ? 'Дописываю…' : 'Читаю статью и соседние, это несколько секунд…'}</div>`
					: J && J.err ? html`<div className="rzask err"><span>${J.err}</span>${left() && p.aiOn ? html`<button className="mbtn sm" onClick=${run}>Попробовать ещё раз</button>` : null}</div>`
					: S && S.old ? html`<div className="rzask"><span>Закон изменился — прежний разбор убран. Сделать новый?</span>${p.aiOn ? html`<button className="mbtn sm pri" onClick=${run}>Сделать новый</button>` : html`<span>ИИ выключен в настройках.</span>`}</div>`
					: !d ? html`<div className="rzask"><span>${p.aiOn ? 'Объяснение, отличия и пример напишет ИИ по тексту закона.' : 'ИИ выключен в настройках — объяснения и примера не будет.'}</span>${p.aiOn ? html`<button className="mbtn sm pri" onClick=${run}>Сделать разбор</button>` : null}</div>` : null}
				${d && !busy ? html`<div className="rzfoot"><span>Объяснил ИИ, может ошибиться. Решает текст закона ниже.</span>${!p.feedback ? null : fb[0] === 'sent' ? html`<span className="fbdone">${p.ic(p.I.check, 11)} Отправлено автору</span>` : fb[0] ? null : html`<button className="fbbtn" title="Ошибка или непонятно — отправить автору" onClick=${function () { fb[1]('open') }}>Плохой ответ</button>`}</div>` : null}
				${d && !busy && p.feedback && (fb[0] === 'open' || fb[0] === 'busy') ? html`<div className="fbbox"><b>Отправить автору этот разбор?</b><span>Уйдут текст статьи, разбор и сервер — больше ничего. Хранится 30 дней.</span>
					<textarea rows="2" placeholder="Что не так? (необязательно)" value=${note[0]} maxLength="500" onInput=${function (e) { note[1](e.target.value) }}></textarea>
					<div className="fbacts"><button className="mbtn sm pri" disabled=${fb[0] === 'busy'} onClick=${send}>${fb[0] === 'busy' ? 'Отправляю…' : 'Отправить'}</button><button className="mbtn sm" onClick=${function () { fb[1](''); note[1]('') }}>Отмена</button></div></div>` : null}
			</section>`
		}
	}
	var API = { make: make, can: can, codeOf: codeOf, input: input, parse: parse, verify: verify, saved: saved, start: start, left: left, punish: punish, refNums: refNums, sig: sig, JOBS: JOBS, PER_DAY: PER_DAY, KEY: KEY }
	if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.ArtReview = API
})(typeof window !== 'undefined' ? window : globalThis);

// Подсчёт срока, залога и штрафа для рапорта (10.12.2026, просьба пользователя через автора:
// «сроки, залог и штраф пишутся автоматически в зависимости от статей»).
//
// Всё — из законов выбранного сервера, и всё показывается вместе с источником: офицер видит,
// откуда число, и может поправить его руками. Если правила нет, число не придумывается.
//
//   variants(article)  — наказания статьи по частям: срок, звёзды, штраф, залог (Детройт)
//   calc({server, laws, items}) — итог по статьям рапорта:
//     term  {y, unit, text, min}      — срок (y — в «годах»: 1 год = 1★ = 10 мес. = 10 мин)
//     fine  {min, max, text} | null   — штраф по статьям, где он единственное наказание
//     bail  {sum, text, how, ref} | {ban, how, ref} | {none, how, ref}
//     rows  [{label, text}]            — по статье: что нашлось
//     how   [строки]                   — как сложено, с номерами норм
//
// Сложение сроков — по УК сервера (COMB: номер нормы и что она говорит; test/report_calc_test.js
// сверяет, что норма по этому номеру правда о совокупности), затем потолок ПГО 1.21: при
// задержании не больше 5 звёзд — 50 минут. Без Electron: в окне — window.ReportCalc, в Node — модуль.
(function (root) {
	'use strict'

	// Как складываются сроки при нескольких статьях (сверено с базой 09.12.2026).
	// absorb — поглощение: берётся самый строгий; sum — сложение; choice — на усмотрение (сложено,
	// в пояснении — и по самой строгой); cap — предел в «годах» из той же нормы.
	var COMB = {
		atlanta: { mode: 'absorb', ref: 'УК ст.5.2', part: 'ч. 3' },
		boston: { mode: 'absorb', ref: 'УК ст.5.2', part: 'ч. 4' },
		newyork: { mode: 'absorb', ref: 'УК ст.5.2', part: 'ч. 3' },
		portland: { mode: 'absorb', ref: 'УК ст.5.2', part: 'ч. 3' },
		washington: { mode: 'absorb', ref: 'УК ст.5.2', part: 'ч. 3' },
		orlando: { mode: 'absorb', ref: 'УК ст.5.2', part: 'ч. 4' },
		houston: { mode: 'absorb', ref: 'УК ст.5.2', part: 'ч. 4' },
		losangeles: { mode: 'absorb', ref: 'УК ст.2.4.2', part: 'ч. 2', cap: 5, capPart: 'ч. 1' },
		miami: { mode: 'sum', ref: 'УК ст.5.1', part: 'ч. 3' },
		chicago: { mode: 'sum', ref: 'УК ст.4.2.2', part: '' },
		dallas: { mode: 'sum', ref: 'УК ст.2.8', part: 'ч. 1' },
		memphis: { mode: 'sum', ref: 'УК ст.5.2', part: 'ч. 3', cap: 5 },
		sandiego: { mode: 'sum', ref: 'УК ст.5.2', part: 'ч. 3', cap: 5 },
		seattle: { mode: 'choice', ref: 'УК ст.5.3', part: 'ч. 4', cap: 5 },
		denver: { mode: 'choice', ref: 'УК ст.5.3', part: 'ч. 2' }
	}
	var CAP_PGO = 5        // ПГО 1.21: при задержании не больше 5 звёзд (50 минут)

	function num(s) {
		// «15.000», «$40,000», «25 000», «20.000$» — целые суммы с разделителями тысяч
		var t = String(s || '').replace(/[\s ]/g, '')
		if (/^\d{1,3}([.,]\d{3})+$/.test(t)) t = t.replace(/[.,]/g, '')
		else t = t.replace(/,/g, '.')
		var v = parseFloat(t)
		return isFinite(v) ? v : null
	}
	function money(v) {
		var s = String(Math.round(v)), out = ''
		while (s.length > 3) { out = ' ' + s.slice(-3) + out; s = s.slice(0, -3) }
		return '$' + s + out
	}
	function plural(n, a, b, c) { n = Math.abs(n); var m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : (m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c) }
	function fmtTerm(y, unit) {
		y = Math.round(y * 100) / 100
		if (unit === 'm') { var m = Math.round(y * 10); return m + ' мес.' }
		if (unit === 'star') return y + '★'
		return y + ' ' + plural(y, 'год', 'года', 'лет')
	}
	function stars(t) {
		var s = String(t || '')
		var m = /★+/.exec(s)
		if (m) return m[0].length
		m = /приоритет\s+розыска\s*[:\-—–]?\s*(\d)/i.exec(s)
		if (m) return +m[1]
		m = /(\d)\s*★/.exec(s)
		return m ? +m[1] : 0
	}
	// Наказание одной части: срок, штраф, залог
	var RE_TERM = /(?:(до)\s+)?(\d+(?:[.,]\d+)?)\s*(год|года|лет|месяц[а-яё]*|мес(?![а-яё])\.?)/i
	var RE_MONEY = /\$\s?(\d[\d.,\s]*\d|\d)|(\d[\d.,\s]*\d|\d)\s?(?:\$|долл)/g
	function punish(text) {
		var t = String(text || '').replace(/\s+/g, ' ')
		var out = { term: null, fine: null, alt: false }
		var jail = /лишени[а-яё]* свобод|заключени|арест на срок/i.test(t)
		var m = RE_TERM.exec(t)
		if (m && (jail || !/штраф/i.test(t.slice(0, m.index + 1)))) {
			var v = num(m[2]), months = /^мес/i.test(m[3])
			if (v != null) out.term = { y: months ? v / 10 : v, unit: months ? 'm' : 'y', upTo: !!m[1] }
		}
		var fi = t.search(/штраф/i)
		if (fi !== -1) {
			var seg = t.slice(fi).split(/[.;](?:\s|$)/)[0], vals = [], mm
			RE_MONEY.lastIndex = 0
			while ((mm = RE_MONEY.exec(seg))) { var v2 = num(mm[1] || mm[2]); if (v2 != null && v2 >= 100) vals.push(v2) }
			if (vals.length) {
				var upTo = /(^|[^а-яё])до\s*\$?\s*\d/i.test(seg) && !/(^|[^а-яё])от\s/i.test(seg)
				out.fine = { min: upTo ? null : vals[0], max: vals[vals.length - 1] }
				out.alt = !!out.term && /(^|[^а-яё])(или|либо)(?![а-яё])/i.test(t)
			}
		}
		return out
	}
	function bailOf(text) {
		var t = String(text || '')
		if (/залог[^.]{0,30}(не (?:предусмотрен|применяется|допускается)|запрещ)/i.test(t) || /без (?:права )?(?:выхода под )?залог/i.test(t)) return { ban: true }
		var m = /выход[а-яё]*\s+под\s+залог\s*[:\-—–]\s*\$?\s?(\d[\d.,\s]*\d)/i.exec(t)
		return m ? { sum: num(m[1]) } : null
	}

	// Наказания статьи по частям. Часть — «ч. N» и идущее за ней «Наказание»;
	// у статьи без частей — одна запись.
	function variants(a) {
		var parts = (a && a.parts) || [], out = [], cur = null
		var titleStars = stars(a && a.title)
		function flush() { if (cur && (cur.term || cur.fine || cur.stars || cur.bail)) out.push(cur); cur = null }
		parts.forEach(function (p) {
			var n = String(p.n || ''), t = String(p.t || '')
			var isPun = /наказ|санкц/i.test(n)
			if (!isPun && /^ч\.\s*\d/i.test(n)) {
				flush()
				cur = { part: n.replace(/\s+/g, ' ').trim(), stars: stars(t), term: null, fine: null, alt: false, bail: bailOf(t), text: '' }
				var pp = punish(t)
				if (pp.term && /лишени|месяц|год|лет/i.test(t) && !/приоритет/i.test(t)) { cur.term = pp.term; cur.fine = pp.fine; cur.alt = pp.alt; cur.text = t }
				return
			}
			if (isPun) {
				if (!cur || cur.text) { flush(); cur = { part: '', stars: 0, term: null, fine: null, alt: false, bail: null, text: '' } }
				var q = punish(t)
				cur.term = q.term; cur.fine = q.fine; cur.alt = q.alt; cur.text = t
				if (!cur.stars) cur.stars = stars(t)
				var b = bailOf(t); if (b) cur.bail = b
				return
			}
			var b2 = bailOf(t)
			if (b2) { if (!cur) cur = { part: '', stars: 0, term: null, fine: null, alt: false, bail: null, text: '' }; cur.bail = b2 }
		})
		flush()
		if (!out.length) out.push({ part: '', stars: 0, term: null, fine: null, alt: false, bail: null, text: '' })
		out.forEach(function (v) { if (!v.stars) v.stars = titleStars })
		// одна часть — без метки части
		if (out.length === 1) out[0].part = ''
		return out
	}
	function pick(a, part) {
		var vs = variants(a)
		return vs.filter(function (v) { return v.part === (part || '') })[0] || vs[0]
	}

	// статья закона по «УК ст.5.2»
	function findArt(laws, ref) {
		var m = /^(\S+)\s+ст\.(\S+)$/.exec(ref)
		if (!m) return null
		var hit = null
		Object.keys(laws || {}).forEach(function (k) {
			var l = laws[k]
			if (hit || !l || !l.parts || String(l.short || '').indexOf(m[1]) !== 0) return
			l.parts.forEach(function (p) { (p.chapters || []).forEach(function (c) { (c.articles || []).forEach(function (a) { if (!hit && String(a.num) === m[2]) hit = a }) }) })
		})
		return hit
	}
	// Правило залога из ПК: «не менее 25.000$» + «за каждый уровень розыска … на 25.000$»;
	// Лос-Анджелес — таблица по приоритету (УК 5.5)
	function bailRule(laws) {
		var found = null, cands = []
		Object.keys(laws || {}).forEach(function (k) {
			var l = laws[k]
			found = null
			if (!l || !l.parts || !/^(ПК|УК)/.test(String(l.short || ''))) return
			l.parts.forEach(function (p) { (p.chapters || []).forEach(function (c) { (c.articles || []).forEach(function (a) {
				var all = String(a.title || '') + ' ' + (a.parts || []).map(function (x) { return x.t }).join(' ')
				var ref = l.short + ' ст.' + a.num
				var tb = {}, n = 0, rm, re = /приоритет[а-яё]*\s+розыска\s*(\d)\s*[-—–:]\s*(?:стоимость[^\d$]{0,70})?(?:\$\s?(\d[\d.,]*\d)|(\d[\d.,]*\d)\s?\$|(выход под залог запрещ))/gi
				while ((rm = re.exec(all))) { tb[rm[1]] = rm[4] ? 'ban' : num(rm[2] || rm[3]); n++ }
				if (n >= 3) { cands.push({ kind: 'table', table: tb, ref: ref }); return }
				if (!/залог/i.test(a.title || '')) return
				var base = /не\s+(?:может\s+составлять\s+)?менее\s+\$?\s?(\d[\d.,\s]*\d)/i.exec(all)
				var per = /(?:уровень|звезд|★)[^.]{0,80}увеличивается\s+на\s+\$?\s?(\d[\d.,\s]*\d)/i.exec(all)
				var py = /(\d[\d.,\s]*\d)\s*(?:\$|долл[а-яё]*)\)?\s*за\s+каждый\s+год/i.exec(all)
				var onlyClean = /не\s+влекущ[а-яё]*\s+судимост/i.test(all)
				if (base && per) cands.push({ kind: 'perstar', base: num(base[1]), per: num(per[1]), ref: ref, more: (a.parts || []).length > 2 })
				else if (py) cands.push({ kind: 'peryear', per: num(py[1]), ref: ref, clean: onlyClean })
				else cands.push({ kind: 'text', ref: ref })
			}) }) })
		})
		// таблица и формула важнее статьи, где о залоге только словами
		var rank = { table: 0, perstar: 1, peryear: 1, text: 2 }
		cands.sort(function (p, q) { return rank[p.kind] - rank[q.kind] })
		return cands[0] || null
	}

	function calc(o) {
		var laws = o.laws || {}, items = o.items || [], rule = COMB[o.server] || null
		var rows = [], terms = [], fines = [], how = [], notes = [], bails = []
		var unit = ''
		items.forEach(function (it) {
			var l = laws[it.law], a = null
			if (l) l.parts.forEach(function (p) { (p.chapters || []).forEach(function (c) { (c.articles || []).forEach(function (x) { if (!a && String(x.num) === String(it.num) && (!it.loc || !o.locOf || o.locOf(l, x) === it.loc)) a = x }) }) })
			if (!a) { rows.push({ label: it.label, text: 'нет в законах сервера', bits: [], gone: true }); return }
			var v = pick(a, it.part)
			var bits = [], kb = []  // kb — те же куски с видом: term, fine, alt (или штраф), stars
			if (v.term) {
				// «до 4 лет», «до 1 года» — после «до» другой падеж
				bits.push(v.term.upTo ? 'до ' + (v.term.unit === 'y' ? v.term.y + ' ' + (v.term.y % 10 === 1 && v.term.y % 100 !== 11 ? 'года' : 'лет') : fmtTerm(v.term.y, v.term.unit)) : fmtTerm(v.term.y, v.term.unit))
				kb.push({ k: 'term', t: bits[bits.length - 1] })
				terms.push({ y: v.term.y, label: it.label, unit: v.term.unit })
			} else if (v.stars) {
				bits.push(v.stars + '★'); kb.push({ k: 'stars', t: bits[bits.length - 1], n: v.stars })
				terms.push({ y: v.stars, label: it.label, unit: 'star' })
			}
			if (v.fine) {
				var ft = v.fine.min != null && v.fine.min !== v.fine.max ? money(v.fine.min) + '–' + money(v.fine.max) : (v.fine.min == null ? 'до ' : '') + money(v.fine.max)
				if (v.term && v.alt) { bits.push('или штраф ' + ft); kb.push({ k: 'alt', t: bits[bits.length - 1] }) }
				else { bits.push('штраф ' + ft); kb.push({ k: 'fine', t: bits[bits.length - 1] }); fines.push(v.fine) }
			}
			if (v.stars && v.term) { bits.push(v.stars + '★'); kb.push({ k: 'stars', t: bits[bits.length - 1], n: v.stars }) }
			if (v.bail) bails.push({ y: v.term ? v.term.y : v.stars, bail: v.bail, label: it.label })
			rows.push({ label: it.label, text: bits.join(' · ') || 'наказание в статье не указано', bits: kb })
		})
		// единица итога — та, в которой пишет кодекс: годы, иначе месяцы, иначе звёзды
		unit = terms.some(function (t) { return t.unit === 'y' }) ? 'y' : terms.some(function (t) { return t.unit === 'm' }) ? 'm' : 'star'
		var res = { rows: rows, how: how, notes: notes, term: null, fine: null, bail: null, rule: rule }
		if (terms.length) {
			var max = Math.max.apply(null, terms.map(function (t) { return t.y }))
			var sum = terms.reduce(function (s, t) { return s + t.y }, 0)
			var y = max, why = ''
			if (terms.length > 1) {
				var R = rule ? rule.ref.replace(' ст.', ' ') + (rule.part ? ' ' + rule.part : '') : ''
				if (!rule) { y = sum; why = 'сложено: правила о совокупности в УК сервера нет' }
				else if (rule.mode === 'absorb') { y = max; why = 'поглощение — берётся самый строгий (' + R + ')' }
				else if (rule.mode === 'sum') { y = sum; why = 'сложение (' + R + ')' }
				else { y = sum; why = 'сложено — по ' + R + ' на усмотрение офицера; по самой строгой статье — ' + fmtTerm(max, unit) }
				how.push('Срок: ' + why)
			}
			var cap = CAP_PGO, capRef = 'ПГО 1.21'
			if (rule && rule.cap && rule.cap < cap) { cap = rule.cap; capRef = rule.ref.replace(' ст.', ' ') }
			if (y > cap + 1e-9) {
				how.push('Потолок при задержании — ' + fmtTerm(cap, unit) + ' (' + (rule && rule.cap ? rule.ref.replace(' ст.', ' ') + ((rule.capPart || rule.part) ? ' ' + (rule.capPart || rule.part) : '') + ', ' : '') + 'ПГО 1.21: 5★, 50 минут); без потолка было бы ' + fmtTerm(y, unit))
				notes.push('Больше потолка можно по решению суда, ордеру, за теракт и оскорбление госслужащих во время процессуальных действий — тогда по УК сервера.')
				y = cap
			}
			res.term = { y: y, unit: unit, text: fmtTerm(y, unit), min: Math.round(y * 10) }
			how.push('В игре — ' + res.term.min + ' ' + plural(res.term.min, 'минута', 'минуты', 'минут') + ' (1★ = 10 минут)')
		}
		if (fines.length) {
			var fmin = 0, fmax = 0, anyMin = true
			fines.forEach(function (f) { if (f.min == null) anyMin = false; fmin += f.min || 0; fmax += f.max })
			res.fine = { min: anyMin ? fmin : null, max: fmax, text: anyMin && fmin !== fmax ? money(fmin) + '–' + money(fmax) : (anyMin ? '' : 'до ') + money(fmax) }
			if (fines.length > 1) how.push('Штраф: сложены штрафы статей, где он единственное наказание')
		}
		// залог
		var stars5 = res.term ? Math.min(5, Math.round(res.term.y)) : 0
		if (bails.length) {
			// Детройт: залог указан в каждой статье; итог — по самой серьёзной (УК 5.6)
			bails.sort(function (p, q) { return (q.y || 0) - (p.y || 0) })
			var top = bails[0]
			if (top.bail.ban) res.bail = { ban: true, how: 'Залог не положен: ' + top.label }
			else res.bail = { sum: top.bail.sum, text: money(top.bail.sum), how: 'Залог — по самой серьёзной статье: ' + top.label }
		} else if (items.length && res.term) {
			var br = bailRule(laws)
			if (br && br.kind === 'table') {
				var v5 = br.table[String(stars5)]
				if (v5 === 'ban') res.bail = { ban: true, how: 'Залог при ' + stars5 + '★ запрещён (' + br.ref.replace(' ст.', ' ') + ')', ref: br.ref }
				else if (v5 != null) res.bail = { sum: v5, text: money(v5), how: 'Залог по таблице ' + br.ref.replace(' ст.', ' ') + ': ' + stars5 + '★ — ' + money(v5), ref: br.ref }
			} else if (br && br.kind === 'perstar' && stars5) {
				// «не менее $25 000, за каждый уровень увеличивается на $25 000» — минимум это 1★
				// (решение автора 10.12.2026: 1★ = $25 000, 4★ = $100 000), прибавка — со 2-й звезды
				var s = br.base + br.per * (stars5 - 1)
				var f = br.base === br.per ? money(br.per) + ' × ' + stars5 + '★' : money(br.base) + ' за 1★' + (stars5 > 1 ? ' + ' + money(br.per) + ' × ' + (stars5 - 1) + '★' : '')
				res.bail = { sum: s, text: money(s), how: 'Залог по ' + br.ref.replace(' ст.', ' ') + ': ' + f + ' = ' + money(s) + (br.more ? '; когда залог не положен — там же' : ''), ref: br.ref }
			} else if (br && br.kind === 'peryear') {
				var sy = Math.round(br.per * res.term.y)
				res.bail = { sum: sy, text: money(sy), how: 'Залог по ' + br.ref.replace(' ст.', ' ') + ': ' + money(br.per) + ' за год × ' + fmtTerm(res.term.y, 'y') + ' = ' + money(sy) + (br.clean ? '; только по статьям без судимости' : ''), ref: br.ref }
			} else if (br) res.bail = { none: true, how: 'Залог — по ' + br.ref.replace(' ст.', ' ') + ', посчитать самому', ref: br.ref }
		}
		return res
	}

	var API = { COMB: COMB, CAP_PGO: CAP_PGO, variants: variants, punish: punish, calc: calc, bailRule: bailRule, findArt: findArt, money: money, fmtTerm: fmtTerm, stars: stars }
	if (typeof module !== 'undefined' && module.exports) module.exports = API
	else root.ReportCalc = API
})(typeof window !== 'undefined' ? window : this)

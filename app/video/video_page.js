/**
 * Страница «Видео» (28.12.2026): разрезать, убрать лишнее, соединить, назвать и сохранить новым файлом. Работает и без Bodycam.
 *   var Page = ProtocolVideo.make(React, htm.bind(React.createElement)) — страница; ProtocolVideo.fromScene(api, marks, имя) — открыть видео сцены
 *
 * Полоса показывает ролики целиком: убранный кусок остаётся на ней заштрихованным, его можно вернуть. Проигрывание убранное
 * пропускает — видно ровно то, что сохранится. Место — всегда начало настоящего кадра ролика, время — до миллисекунды.
 * Монтаж не теряется: пять последних лежат в lumenVideoWork (место файла, куски, отметки — не само видео) и открываются с пустой страницы.
 */
(function (root) {
	'use strict';
	var MIN = 0.012, SPEEDS = [0.25, 0.5, 1, 1.5, 2]
	var RECENT = 5   // последних записей на виду, остальные — по кнопке (просьба автора, 28.12.2026)
	var P = { clips: [], segs: [], hist: [], redo: [], cur: 0, view: null, title: '', small: false, top: 1080, fit: 0, mute: false, vol: 1, rate: 1, id: '', busy: null, look: null, done: null, err: '', n: 0, opening: false,
		covers: [], pick: 0, draw: false, gain: [1, 1], mk: null, wink: 0, frame: '', foc: {} }   // frame — формат кадра ('' — как в ролике, '9:16'…), foc — где рамка у каждого ролика [x, y]: 0…1 от свободного места; covers — что на картинке: {n, c, a, b, x, y, w, h (доли картинки), k: '' замазать | 'zoom' приблизить | 'text' подпись t (доли готового кадра), blur}; pick — выбранное, draw — ждём, что обведут ('hide' или 'zoom'); gain — громкость дорожек
	var subs = [], bound = false, strips = {}
	function set(o) { for (var k in o) P[k] = o[k]; if (P.covers.some(blank)) P.covers = P.covers.filter(function (v) { return v.n === P.pick || !blank(v) }); if (P.id && !workT) workT = setTimeout(keepWork, 400); subs.slice().forEach(function (f) { f() }) }
	function blank(v) { return v.k === 'text' && !String(v.t || '').trim() }   // подпись без текста живёт, только пока её пишут
	function bind(api) { if (bound || !api.onVideoProgress) return; bound = true; api.onVideoProgress(function (x) { if (x.moments) { if (P.look) set({ look: { id: P.look.id, snd: x.snd, pic: x.pic } }) } else if (P.busy) set({ busy: { p: x.p, again: x.again } }) }) }

	// ---- «Продолжить монтаж»: закрыли видео или Protocol — разрезы и отметки ждут ----
	var WORK = 'lumenVideoWork', workT = 0, workWas = ''
	function read(k, d) { try { var v = JSON.parse(root.localStorage.getItem(k)); return v && typeof v === 'object' ? v : d } catch (e) { return d } }
	/** Свои ссылки «куда выложить»: адрес → { u, n }; только https, без логина в адресе. Имя — своё или сайт. */
	var LINKS = 8
	function link(u, n) {
		u = String(u || '').trim(); if (!u) return null
		if (!/^[a-z][a-z0-9+.-]*:/i.test(u) || /^[^/:]+:\d/.test(u)) u = 'https://' + u
		try { var x = new URL(u.replace(/^http:/i, 'https:')) } catch (e) { return null }
		if (x.protocol !== 'https:' || x.username || x.password || !/[^.]\.[^.]/.test(x.hostname) || /\s/.test(u)) return null
		var host = x.hostname.replace(/^www\./, '')
		return { u: x.href, n: String(n || '').trim().slice(0, 30) || host }
	}
	function links() { var l = read('lumenVideoLinks', []); return (Array.isArray(l) ? l : []).map(function (x) { return x && link(x.u, x.n) }).filter(Boolean).slice(0, LINKS) }
	function write(k, v) { try { root.localStorage.setItem(k, JSON.stringify(v)) } catch (e) {} }
	function num(x) { return typeof x === 'number' && isFinite(x) && x >= 0 }
	function works() {
		var l = read(WORK, [])
		return (Array.isArray(l) ? l : []).filter(function (w) {
			return w && typeof w.id === 'string' && Array.isArray(w.clips) && w.clips.length && w.clips.every(function (c) { return c && typeof c.path === 'string' && num(c.size) && num(c.dur) })
				&& Array.isArray(w.segs) && w.segs.length && w.segs.every(function (s) { return s && w.clips[s.c] && num(s.a) && num(s.b) && s.b > s.a })
		})
	}
	/** Есть ли что терять: разрезы, найденные отметки, название, второй ролик. */
	function worth() { return P.clips.length > 1 || P.covers.length > 0 || !!P.frame || P.segs.length > 1 || P.clips.some(function (c) { return c.touch || (c.found || []).length }) || !!P.clips.length && P.title !== base(P.clips[0].name) }
	function keepWork() {
		clearTimeout(workT); workT = 0
		if (!P.id || !P.clips.length) return
		var ids = P.clips.map(function (c) { return c.id }), mk = function (l) { return (l || []).map(function (m) { var o = { t: m.t, end: m.end || null, label: m.label }; if (m.my) { o.my = 1; if (m.was) o.was = m.was } return o }) }
		var w = { id: P.id, title: P.title, small: P.small, top: P.top, fit: P.fit, mute: P.mute, gain: P.gain, frame: P.frame, foc: P.clips.map(function (c) { return P.foc[c.id] || null }), left: left(), all: starts().all, covers: P.covers.map(function (v) { return Object.assign({}, v, { c: ids.indexOf(v.c) }) }), segs: P.segs.map(function (s) { return { c: ids.indexOf(s.c), a: s.a, b: s.b, off: !!s.off } }),
			clips: P.clips.map(function (c) { return { path: c.path, name: c.name, size: c.size, dur: c.duration, marks: mk(c.marks), found: c.found ? mk(c.found) : null, note: c.note || '', touch: c.touch ? 1 : 0 } }) }
		var has = worth(), s = has ? JSON.stringify(w) : ''
		if (s === workWas) return
		workWas = s; w.at = Date.now()
		var l = works().filter(function (x) { return x.id !== P.id }); if (has) l.unshift(w)
		write(WORK, l.slice(0, 5))
	}
	function dropWork(id) { write(WORK, works().filter(function (w) { return w.id !== id })); set({}) }
	function resume(api, w) {
		if (P.opening || P.busy || P.clips.length) return Promise.resolve(false)
		set({ opening: true, err: '' })
		var got = [], close = function () { got.forEach(function (c) { if (api.videoClose) api.videoClose(c.id) }) }
		return w.clips.reduce(function (p, c) {
			return p.then(function () { return api.videoOpen({ path: c.path, size: c.size }) }).then(function (r) {
				if (!r || !r.ok) throw new Error((r && r.error || 'не открылся') + (/«/.test(r && r.error) ? '' : ': ' + c.name))
				got.push(r)
				return can(r).then(function (ok) { var l = function (x) { return (Array.isArray(x) ? x : []).filter(function (m) { return m && num(m.t) && typeof m.label === 'string' }) }; r.exact = ok; r.touch = !!c.touch; r.marks = l(c.marks); if (c.found) { r.found = l(c.found); r.note = String(c.note || '') } })
			})
		}, Promise.resolve()).then(function () {
			workWas = ''
			var foc = {}; got.forEach(function (c, i) { var p = Array.isArray(w.foc) && w.foc[i]; if (Array.isArray(p) && num(p[0]) && num(p[1])) foc[c.id] = [Math.min(1, p[0]), Math.min(1, p[1])] })
			set({ opening: false, id: w.id, frame: ratio(w.frame) ? w.frame : '', foc: foc, title: String(w.title || ''), small: !!w.small, top: [720, 480].indexOf(w.top) < 0 ? 1080 : w.top, fit: num(w.fit) && w.fit >= 1e6 ? w.fit : 0, mute: !!w.mute, gain: [0, 1].map(function (k) { return w.gain && num(w.gain[k]) ? Math.min(2, w.gain[k]) : 1 }), clips: got, hist: [], redo: [], cur: 0, view: null, done: null, n: P.n + 1, pick: 0, draw: false,
					covers: (Array.isArray(w.covers) ? w.covers : []).filter(function (v) { return v && got[v.c] && [v.n, v.a, v.b, v.x, v.y, v.w, v.h].every(num) && v.b > v.a }).map(function (v) { return Object.assign({}, v, { c: got[v.c].id }) }),
				segs: w.segs.map(function (s) { return { c: got[s.c].id, a: s.a, b: Math.min(s.b, got[s.c].duration), off: !!s.off } }) })
			if (!precise()) setSmall(P.small)
			return true
		}).catch(function (e) { close(); set({ opening: false, err: 'Монтаж не открылся: ' + (e && e.message || e) }); return false })
	}
	if (root.addEventListener) root.addEventListener('pagehide', function () { if (workT) keepWork() })

	// ---- проект: ролики подряд, у каждого куски [a, b) по времени ролика ----
	function clip(id) { return P.clips.filter(function (c) { return c.id === id })[0] }
	function starts() { var t = 0, m = {}; P.clips.forEach(function (c) { m[c.id] = t; t += c.duration }); m.all = t; return m }
	function left() { return P.segs.reduce(function (s, x) { return s + (x.off ? 0 : x.b - x.a) }, 0) }
	// Дорожка — время нового ролика (30.12.2026, просьба автора): убранных кусков на ней нет, соседние смыкаются. T — место в исходных
	// роликах подряд (P.cur, отметки, подписи), U — место на дорожке. DRAG — куски до того, как потянули за край: пока тянут, ничего не прыгает.
	var DRAG = null
	function pieces() {
		var S = starts(), u = 0, out = [], add = function (s, i, a, b, off) { if (b - a < 1e-6) return; out.push({ i: i, c: s.c, a: a, b: b, A: S[s.c] + a, B: S[s.c] + b, u: u, off: off }); u += b - a }
		P.segs.forEach(function (s, i) {
			if (!s.off) add(s, i, s.a, s.b, false)
			else if (DRAG) DRAG.forEach(function (q) { if (!q.off && q.c === s.c) add(s, i, Math.max(s.a, q.a), Math.min(s.b, q.b), true) })
		})
		out.len = u; return out
	}
	/** Что видно на дорожке: [начало, длина]. Пока тянут за край, масштаб стоит: край — под мышкой, другая сторона не двигается. */
	function win(l) { if (DRAG) return [DRAG.v0 + (DRAG.side === 'a' ? Math.max(0, l.len - DRAG.len) : 0), DRAG.span]; return P.view ? [P.view[0], P.view[1] - P.view[0]] : [0, l.len || 1] }
	function toU(T, l) { l = l || pieces(); for (var i = 0; i < l.length; i++) { if (T < l[i].A) return l[i].u; if (T <= l[i].B) return l[i].u + T - l[i].A } return l.len }
	function toT(U, l) { l = l || pieces(); if (!l.length) return 0; for (var i = 0; i < l.length; i++) if (U < l[i].u + l[i].b - l[i].a) return l[i].A + Math.max(0, U - l[i].u); return l[l.length - 1].B }
	/** Место в убранном → ближайшее оставленное: вперёд или, если шли назад, — конец прежнего куска. */
	function near(T, back) {
		var x = at(T); if (!x || x.i < 0 || !P.segs[x.i].off) return T
		var l = pieces().filter(function (q) { return !q.off }), n = l.filter(function (q) { return q.A >= T - 1e-6 })[0], p = l.filter(function (q) { return q.B <= T + 1e-6 }).pop()
		return back && p || !n && p ? p.B - 0.002 : n ? n.A : T
	}
	function kept() { return P.segs.filter(function (s) { return !s.off }).length }
	/** Вернуть убранное на стыке. */
	function bring(list) { remember(); set({ segs: P.segs.map(function (s, k) { return list.indexOf(k) < 0 ? s : { c: s.c, a: s.a, b: s.b, off: false } }), done: null, err: '' }) }
	/** Место на полосе → {c, t, i}: ролик, его время, номер куска. */
	function at(T) {
		var S = starts(), c = P.clips[0]
		P.clips.forEach(function (x) { if (T >= S[x.id] - 1e-6) c = x })
		if (!c) return null
		var t = Math.max(0, Math.min(T - S[c.id], c.duration)), i = -1
		P.segs.forEach(function (s, k) { if (s.c === c.id && t >= s.a - 1e-6 && (t < s.b - 1e-6 || i < 0)) i = k })
		return { c: c, t: t, i: i }
	}
	function floor(k, t) { var lo = 0, hi = k.length - 1; while (lo < hi) { var m = (lo + hi + 1) >> 1; if (k[m] <= t + 5e-4) lo = m; else hi = m - 1 } return lo }
	/** Начало кадра, который виден в момент t. */
	function frame(c, t) { var f = c.pts; return !f || !f.length || t <= f[0] ? 0 : t >= c.duration - 5e-4 ? c.duration : f[floor(f, t)] }
	function key(c, t) { var k = c.keys, i = floor(k, t); return k[i + 1] != null && k[i + 1] - t < t - k[i] ? k[i + 1] : k[i] }
	function differ() { return P.clips.some(function (c) { return c.sig !== P.clips[0].sig }) }
	/** «Уместить в … МБ», а ролик и так меньше — сжимать незачем. */
	function asIs() { return !!P.fit && P.clips.every(function (c) { return c.exact }) && copied() <= P.fit * 0.9 }
	// ---- формат кадра (31.12.2026, просьба автора): 9:16, 1:1… — от картинки остаётся рамка этой формы, её двигают мышью ----
	var FRAMES = [['', 'Исходный'], ['16:9', 'YouTube'], ['9:16', 'TikTok'], ['1:1', 'Квадрат'], ['4:5', 'Лента'], ['3:4', 'Портрет'], ['4:3', 'Экран'], ['21:9', 'Кино']], FULL = { x: 0, y: 0, w: 1, h: 1 }
	function sides(f) { var m = /^\s*(\d+(?:[.,]\d+)?)\s*[:xх×\/]\s*(\d+(?:[.,]\d+)?)\s*$/i.exec(String(f || '')); return m ? [parseFloat(m[1].replace(',', '.')), parseFloat(m[2].replace(',', '.'))] : null }
	/** '9:16' → 0,5625; не формат или уже слишком узко — 0. */
	function ratio(f) { var s = sides(f), r = s && s[0] / s[1]; return r >= 0.25 && r <= 4 ? r : 0 }
	/** «1080x1920» → «9:16». */
	function tidy(f) { var s = sides(f), g = function (a, b) { return b ? g(b, a % b) : a }, d; if (!s || !ratio(f)) return ''; d = s[0] % 1 || s[1] % 1 ? 1 : g(s[0], s[1]); return s[0] / d + ':' + s[1] / d }
	/** Какой формы кадр сделать; 0 — выбран «как есть» или ролики и так такие. */
	function shape() { var r = ratio(P.frame); return r && P.clips.some(function (c) { return Math.abs(c.w / c.h / r - 1) > 0.01 }) ? r : 0 }
	/** Рамка на картинке ролика, доли; null — вся картинка. */
	function crop(c) {
		var r = shape(); if (!r) return null
		var a = c.w / c.h, w = Math.min(1, r / a), h = Math.min(1, a / r), p = P.foc[c.id] || [0.5, 0.5]
		return { x: p[0] * (1 - w), y: p[1] * (1 - h), w: w, h: h }
	}
	function setFrame(f) {
		if (f === P.frame) return
		var was = {}, now = {}; remember()
		P.clips.forEach(function (c) { was[c.id] = crop(c) || FULL }); P.frame = f; P.clips.forEach(function (c) { now[c.id] = crop(c) || FULL })
		// приближаемое место — всегда формы кадра: середина та же
		set({ pick: 0, draw: false, done: null, err: '', covers: P.covers.map(function (v) {
			if (v.k !== 'zoom') return v
			var s = v.w / was[v.c].w, w = s * now[v.c].w, h = s * now[v.c].h
			return Object.assign({}, v, { x: Math.max(0, Math.min(1 - w, v.x + (v.w - w) / 2)), y: Math.max(0, Math.min(1 - h, v.y + (v.h - h) / 2)), w: w, h: h })
		}) })
		if (!precise()) setSmall(P.small)
	}
	/** Замазано ли что-нибудь в том, что останется. */
	function hid() { return P.covers.some(function (v) { return !blank(v) && P.segs.some(function (s) { return !s.off && s.c === v.c && v.a < s.b - MIN && v.b > s.a + MIN }) }) }
	/** Без сжатия не выйдет: ролики разные или замазанное не вклеить в такой файл. */
	function must() { return differ() || !!shape() || hid() && !P.clips.every(function (c) { return c.exact }) }
	function small() { return must() || P.small && !asIs() }
	/** Режется ли ролик точно по кадру: со сжатием — всегда, без него — если есть чем пересобрать доли секунды у разреза. */
	function precise() { return small() || P.clips.every(function (c) { return c.exact }) }
	function snap(c, t) { return t <= 0 ? 0 : t >= c.duration - 1e-6 ? c.duration : precise() ? frame(c, t) : key(c, t) }

	// отметки попадают в шаг, только если меняли их самих: иначе Ctrl+Z после разреза стирал бы найденное позже
	function pack(m) { return JSON.stringify([P.segs, P.covers, m ? P.clips.map(function (c) { return { c: c.id, marks: c.marks, found: c.found || null, touch: !!c.touch } }) : 0, P.frame, P.foc]) }
	function withMarks(s) { return !!JSON.parse(s)[2] }
	function unpack(s, o) {
		var l = JSON.parse(s)
		;(l[2] || []).forEach(function (x) { var c = clip(x.c); if (!c) return; c.marks = x.marks; c.touch = x.touch; if (x.found) c.found = x.found; else delete c.found })
		return Object.assign({ segs: l[0], covers: l[1], frame: l[3], foc: l[4], draw: false, done: null, err: '', mk: null }, o)
	}
	function remember(m) { P.hist = P.hist.concat([pack(m)]).slice(-100); P.redo = [] }
	function undo() { if (!P.hist.length) return; var h = P.hist.slice(), s = h.pop(); set(unpack(s, { redo: P.redo.concat([pack(withMarks(s))]), hist: h })) }
	function redo() { if (!P.redo.length) return; var r = P.redo.slice(), s = r.pop(); set(unpack(s, { hist: P.hist.concat([pack(withMarks(s))]), redo: r })) }
	/** Разрезать в месте T. Возвращает место разреза или null: резать негде. */
	function split(T, quiet) {
		var x = at(T); if (!x || x.i < 0) return null
		var t = snap(x.c, x.t), S = starts()[x.c.id], i = -1
		P.segs.forEach(function (s, k) { if (s.c === x.c.id && t > s.a + MIN && t < s.b - MIN) i = k })
		if (i < 0) return null
		if (!quiet) remember()
		var s = P.segs[i], n = P.segs.slice()
		n.splice(i, 1, { c: s.c, a: s.a, b: t, off: s.off }, { c: s.c, a: t, b: s.b, off: s.off })
		set({ segs: n, done: null, err: '' })
		return S + t
	}
	function toggle(i) { if (!P.segs[i]) return; remember(); set({ segs: P.segs.map(function (s, k) { return k === i ? { c: s.c, a: s.a, b: s.b, off: !s.off } : s }), done: null, err: '' }) }
	/** «Начать отсюда» / «Закончить здесь»: всё до или после места — убрать. */
	function trim(T, after) {
		var was = [P.segs, P.hist, P.redo]
		remember()
		var r = split(T, true), E = r == null ? T : r, S = starts()
		var n = P.segs.map(function (s) { var m = S[s.c] + (s.a + s.b) / 2; return (after ? m > E : m < E) ? { c: s.c, a: s.a, b: s.b, off: true } : s })
		// ползунок в самом начале, а просят «Закончить здесь» — не осталось бы ничего (найдено 31.12.2026): ничего и не меняем
		if (!n.some(function (s) { return !s.off })) { P.hist = was[1]; P.redo = was[2]; set({ segs: was[0] }); return null }
		set({ segs: n, done: null, err: '' })
		return E
	}
	/** Край куска i ('a' или 'b') — на время t. Из segs, не меняя их: мышь двигает край много раз. */
	function edgeOf(segs, i, side, t) {
		var s = segs[i], c = clip(s.c), j = side === 'a' ? i - 1 : i + 1, o = segs[j] && segs[j].c === s.c ? segs[j] : null, n = segs.slice(), one = side === 'a'
		t = snap(c, t)
		var F = precise() ? c.pts : c.keys, after = function (x) { var y = F[floor(F, x) + 1]; return y == null ? c.duration : y }, before = function (x) { return Math.max(0, F[floor(F, x - 1e-3)]) }
		var far = o ? (one ? o.a : o.b) : one ? 0 : c.duration
		// от куска остаётся хотя бы один кадр
		if (one) t = Math.max(far, Math.min(t, before(s.b))); else t = Math.min(far, Math.max(t, after(s.a)))
		var end = Math.abs(t - far) < 1e-3
		if (end && o && !o.off) { t = one ? after(far) : before(far); end = false }   // соседний оставленный кусок целиком не съедаем
		n[i] = { c: s.c, a: one ? t : s.a, b: one ? s.b : t, off: s.off }
		if (o) { if (end) n.splice(j, 1); else n[j] = { c: o.c, a: one ? o.a : t, b: one ? t : o.b, off: o.off } }
		else if (!end) n.splice(one ? i : i + 1, 0, { c: s.c, a: one ? 0 : t, b: one ? t : c.duration, off: !s.off })
		return { segs: n, t: t }
	}
	// точного реза больше нет (сжатие выключили, а копировать точно нечем) — разрезы встают на ключевые кадры: так ролик и сохранится
	function setSmall(v) {
		P.small = v
		if (!precise()) {
			var out = []
			P.segs.forEach(function (s) { var c = clip(s.c), a = snap(c, s.a), b = snap(c, s.b); if (b - a > 0.03) out.push({ c: s.c, a: a, b: b, off: s.off }) })
			P.segs = out; P.hist = []; P.redo = []
		}
		set({ done: null })
	}
	var base = function (n) { return String(n || '').replace(/\.[^.]+$/, '') }
	function can(r) {
		if (!r.exact || !root.VideoEncoder) return Promise.resolve(false)
		return root.VideoEncoder.isConfigSupported({ codec: 'avc1.640034', width: r.w, height: r.h, bitrate: 3e7, framerate: Math.round(Math.min(120, r.fps)) || 30, avc: { format: 'avc' } }).then(function (x) { return !!x.supported }).catch(function () { return false })
	}
	function add(r, marks) {
		if (!r || !r.ok) { set({ opening: false, err: r && r.error || '' }); return Promise.resolve(false) }
		return can(r).then(function (ok) {
			r.exact = ok; r.marks = marks || []
			if (!P.clips.length) { workWas = ''; P.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }
			set({ opening: false, err: '', done: null, title: P.clips.length ? P.title : base(r.name), clips: P.clips.concat([r]), segs: P.segs.concat([{ c: r.id, a: 0, b: r.duration, off: false }]), hist: [], redo: [], view: null, n: P.n + 1 })
			if (!precise()) setSmall(P.small)
			return true
		})
	}
	function forget(api, id) { if (P.look && P.look.id === id) { P.look = null; api.videoCancel() } if (strips[id]) { strips[id].close(); delete strips[id] } if (api.videoClose) api.videoClose(id) }
	function clear(api) { keepWork(); P.id = ''; P.clips.forEach(function (c) { forget(api, c.id) }); set({ clips: [], segs: [], hist: [], redo: [], cur: 0, view: null, title: '', done: null, err: '', small: false, mute: false, gain: [1, 1], covers: [], pick: 0, draw: false, mk: null, frame: '', foc: {} }) }
	function drop(api, id) {
		var g = P.segs.filter(function (s) { return s.c !== id })
		if (!g.some(function (s) { return !s.off })) g = g.map(function (s) { return { c: s.c, a: s.a, b: s.b, off: false } })   // у остальных всё было убрано — пустой дорожка не остаётся
		forget(api, id); set({ clips: P.clips.filter(function (c) { return c.id !== id }), segs: g, covers: P.covers.filter(function (v) { return v.c !== id }), pick: 0, draw: false, mk: null, hist: [], redo: [], cur: 0, view: null, done: null })
	}
	function first(id) {   // ролик — на одно место раньше
		var i = P.clips.map(function (c) { return c.id }).indexOf(id); if (i < 1) return
		var c = P.clips.slice(); c.splice(i - 1, 0, c.splice(i, 1)[0])
		var s = []; c.forEach(function (x) { P.segs.forEach(function (g) { if (g.c === x.id) s.push(g) }) })
		set({ clips: c, segs: s, hist: [], redo: [], cur: 0, view: null, done: null })
	}
	function took(p, marks) {
		return p.then(function (r) { if (!r || r.cancelled) { set({ opening: false }); return false } return add(r, marks) }).catch(function () { set({ opening: false, err: 'не удалось открыть файл' }); return false })
	}
	function open(api, o, marks) {
		if (P.opening || P.busy) return Promise.resolve(false)
		set({ opening: true, err: '' })
		return took(o.file ? api.videoDrop(o.file) : api.videoOpen(o), marks)
	}
	/** Видео сцены Bodycam, отметки этапов — на полосе. Уже открыто это же — правки остаются; начата обрезка другого — не стираем. */
	function fromScene(api, marks, name) {
		if (P.busy || P.opening) return Promise.resolve(false)
		if (P.clips.length === 1 && P.clips[0].name === name) { if (!P.clips[0].touch) P.clips[0].marks = marks || []; set({ err: '' }); return Promise.resolve(true) }
		if (P.hist.length) { set({ err: 'Здесь открыто другое видео с вашими разрезами. Сохраните или закройте его, затем нажмите «Обрезать» ещё раз.', done: null }); return Promise.resolve(false) }
		clear(api)
		return open(api, { scene: true }, marks)
	}
	// ---- «Замазать»: чат, ник, номер — на всём ролике или на части ----
	function cover(n) { return P.covers.filter(function (v) { return v.n === n })[0] }
	function setCover(n, o) { set({ covers: P.covers.map(function (v) { return v.n === n ? Object.assign({}, v, o) : v }), done: null, err: '' }) }
	/** Плашки под кадрами: те, что идут одновременно, — на разных строках (до четырёх). */
	function rows(S) {
		var ends = [], list = P.covers.slice().sort(function (x, y) { return S[x.c] + x.a - S[y.c] - y.a || y.b - x.b || x.n - y.n }).map(function (v) {
			var a = S[v.c] + v.a, i = 0; while (i < ends.length && ends[i] > a + 1e-3) i++
			i = Math.min(i, 3); ends[i] = Math.max(ends[i] || 0, S[v.c] + v.b); return { v: v, i: i }
		})
		return { list: list, n: ends.length }
	}
	/** Край времени: на начало кадра, хотя бы один кадр остаётся. */
	function coverEdge(n, side, t) { var v = cover(n); if (!v || !clip(v.c)) return; var o = edgeAt(v, side, t); remember(); setCover(n, o) }
	function edgeAt(v, side, t) {
		var c = clip(v.c)
		t = frame(c, Math.max(0, Math.min(t, c.duration)))
		if (side === 'a') t = Math.min(t, Math.max(0, c.pts[floor(c.pts, v.b - 1e-3)])); else t = Math.max(t, c.pts[floor(c.pts, v.a) + 1] || c.duration)
		var o = {}; o[side] = t; return o
	}
	/** Сдвинуть целиком: длина та же. */
	function slide(v, a) { var c = clip(v.c), len = v.b - v.a; a = frame(c, Math.max(0, Math.min(a, c.duration - len))); if (a >= c.duration) a = c.pts[c.pts.length - 1]; var b = frame(c, Math.min(c.duration, a + len + 1e-4)); return { a: a, b: b > a ? b : c.duration } }
	function uncover(n) { remember(); set({ covers: P.covers.filter(function (v) { return v.n !== n }), pick: 0, done: null, err: '' }) }
	/** Новое на картинке: замазать — на весь ролик; приблизить и подписать — на 5 секунд с места ползунка. */
	function born(k, o) {
		var x = at(P.cur), c = x.c, n = P.covers.reduce(function (m, v) { return Math.max(m, v.n) }, 0) + 1, a = k ? Math.min(frame(c, x.t), c.pts[c.pts.length - 1]) : 0, b = k ? frame(c, Math.min(c.duration, a + 5)) : c.duration
		if (b <= a) b = c.duration
		set({ covers: P.covers.concat([Object.assign({ n: n, c: c.id, a: a, b: b, k: k, blur: !k }, o)]), pick: n, draw: false, done: null, err: '' })
		return n
	}
	function covers(id) { return P.covers.filter(function (v) { return !blank(v) && (id == null || v.c === id) }).map(function (v) { return { id: v.c, a: v.a, b: v.b, x: v.x, y: v.y, w: v.w, h: v.h, blur: !!v.blur, k: v.k || '', t: v.t || '' } }) }

	// ---- «Собрать ролик»: остаются только отмеченные моменты ----
	var A0 = read('lumenVideoAround', {})
	P.around = { b: num(A0.b) ? Math.min(30, A0.b) : 5, a: num(A0.a) ? Math.min(60, A0.a) : 8 }
	/** Самое тихое место рядом с t (в сторону dir) — чтобы не обрывать фразу на полуслове. */
	function quiet(c, t, dir) {
		var pk = strips[c.id] && strips[c.id].peaks, W = 25, best = t, low = Infinity
		if (!pk || t <= 0 || t >= c.duration) return t
		for (var d = 0; d <= 2.5; d += 0.1) {
			var x = t + dir * d, i = Math.round(x * 100), s = 0
			if (x <= 0 || x >= c.duration || i < W || i + W >= pk.length) break
			for (var k = i - W; k < i + W; k++) s += pk[k]
			if (s < low * 0.8) { low = s; best = x }
		}
		return best
	}
	/** Куски вокруг отметок. Отметки в убранном — не в счёт: их убрал сам человек. */
	function around() {
		var out = [], n = 0, keys = !precise()
		P.clips.forEach(function (c) {
			var r = []
			marksOf(c).forEach(function (m) {
				if (P.segs.some(function (s) { return s.off && s.c === c.id && m.t >= s.a - 1e-6 && m.t < s.b - 1e-6 })) return
				var a = quiet(c, Math.max(0, m.t - P.around.b), -1), b = quiet(c, Math.min(c.duration, Math.max(m.t, Math.min(m.end || 0, m.t + 120)) + P.around.a), 1), l = r[r.length - 1]
				if (keys) { a = c.keys[floor(c.keys, a)]; b = c.keys[floor(c.keys, b) + 1]; if (b == null) b = c.duration } else { a = snap(c, a); b = snap(c, b) }
				if (l && a - l[1] < 1.5) l[1] = Math.max(l[1], b); else if (b - a > MIN) r.push([a, b])
			})
			var at = 0; n += r.length
			r.forEach(function (x) { if (x[0] - at > MIN) out.push({ c: c.id, a: at, b: x[0], off: true }); else x[0] = at; out.push({ c: c.id, a: x[0], b: x[1], off: false }); at = x[1] })
			if (c.duration - at > MIN) out.push({ c: c.id, a: at, b: c.duration, off: true }); else if (out.length) out[out.length - 1].b = c.duration
		})
		return { segs: out, n: n, len: out.reduce(function (s, x) { return s + (x.off ? 0 : x.b - x.a) }, 0) }
	}
	function gather() { var r = around(); if (!r.n) return false; remember(); set({ segs: r.segs, done: null, err: '' }); return true }

	// ---- «Найти моменты»: наручники, права, статьи — отметками на полосе (moments_main.js читает, moments.js понимает) ----
	function nickIs(v) { return (String(v || '').match(/[a-zа-яё]/gi) || []).length >= 3 }
	var NOTE = { nonick: 'искали без ника — возможны ошибки, проверьте отметки', nosound: 'в ролике нет звука — только то, что видно в чате', novoice: 'речь не распознана: Bodycam не скачан', nospeech: 'речь распознать не вышло — только то, что видно в чате', noeyes: 'чат прочитать не вышло — только то, что слышно', nopicture: 'этот ПК не раскодирует картинку ролика — только то, что слышно', nolang: 'чат не прочитан: в Windows нет распознавания русского текста' }
	/** o.find({utts, eyes, name}) → отметки; правила и законы — у того, кто дал страницу. */
	function seekMoments(api, o, id) {
		if (P.look || P.busy || !clip(id)) return Promise.resolve(false)
		endMark(); set({ look: { id: id, snd: null, pic: null }, err: '' })
		return api.videoMoments({ id: id }).then(function (r) {
			if (!r || !r.ok) { if (r && r.error) set({ err: 'Поиск моментов остановлен: ' + r.error }); return false }
			return o.find({ utts: r.utts, eyes: r.eyes, name: o.nick }).then(function (l) {
				var c = clip(id); if (!c) return false
				// отметка сцены Bodycam о том же уже стоит — второй не надо; исправленная человеком прежней не возвращается
				var near = function (x, m, d) { return x && x.label === m.label && Math.abs(x.t - m.t) < d }
				c.found = l.filter(function (m) { return m.t <= c.duration && !c.marks.some(function (x) { return x.my ? near(x, m, 20) || near(x.was, m, 5) : x.label === m.label }) })
				var f = function (s) { return !withMarks(s) }   // отменить теперь значило бы стереть найденное
				P.hist = P.hist.filter(f); P.redo = P.redo.filter(f)
				c.note = (!nickIs(o.nick) && !/noeyes|nopicture|nolang/.test(r.notes.join()) ? ['nonick'] : []).concat(r.notes).map(function (n) { return NOTE[n] }).filter(Boolean).join('; ')
				return true
			})
		}).catch(function () { set({ err: 'Найти моменты не получилось — попробуйте ещё раз' }); return false }).then(function (ok) { if (P.look && P.look.id === id) set({ look: null }); return ok })
	}
	function marksOf(c) { return c.marks.concat(c.found || []).filter(function (m) { return m.t >= 0 && m.t <= c.duration }).sort(function (a, b) { return a.t - b.t }) }
	function without(c, m) { var f = function (x) { return x !== m }, n = c.marks.length; c.marks = c.marks.filter(f); if (c.marks.length < n) c.touch = true; if (c.found) c.found = c.found.filter(f) }
	function unmark(c, m) { remember(true); without(c, m); set({}) }

	// ---- поправить момент (28.12.2026, просьба автора): название, время, свой. P.mk — открытая правка {c, m, n, add, at}; вся правка — один шаг Ctrl+Z ----
	var mkN = 0
	function openMark(c, m) { endMark(); set({ pick: 0, mk: { c: c, m: m, n: ++mkN } }) }
	function addMark(T) {
		var x = at(T); if (!x) return
		endMark(); remember(true)
		var m = { t: x.t, end: null, label: 'Момент', my: 1 }
		x.c.marks = x.c.marks.concat([m]); x.c.touch = true
		set({ pick: 0, mk: { c: x.c.id, m: m, n: ++mkN, add: true, at: P.hist[P.hist.length - 1] } })
	}
	/** Поменять отметку e.m на p; to — ролик, куда её перенесли. Найденная становится своей: новый поиск её не тронет. */
	function editMark(e, p, to) {
		var c = clip(e.c), m = e.m, n = Object.assign({}, m, p); to = to || c
		if (!e.at) { remember(true); e.at = P.hist[P.hist.length - 1] }
		if (!m.my) { n.my = 1; n.was = { t: m.t, label: m.label } }
		n.t = Math.max(0, Math.min(n.t, to.duration)); if (m.end) n.end = Math.min(to.duration, n.t + m.end - m.t)
		without(c, m); to.marks = to.marks.concat([n]); to.touch = true
		e.c = to.id; e.m = n; set({})
	}
	function moveMark(e, T) { var x = at(T); if (x) editMark(e, { t: x.t }, x.c) }
	/** back — передумали: вернуть как было до правки. */
	function endMark(back) {
		var e = P.mk; if (!e) return
		if (back && e.at && P.hist[P.hist.length - 1] === e.at) { undo(); P.redo = []; set({}); return }
		var l = e.m.label.trim().replace(/\s*:$/, ''); if (l !== e.m.label || !l) editMark(e, { label: l || 'Момент' })
		set({ mk: null })
	}
	function dropMark() { var e = P.mk; if (e.add) { endMark(true); if (!P.mk) return } P.mk = null; if (!e.at) remember(true); without(clip(e.c), e.m); set({}) }
	/** Время ролика — временем нового файла: убранные куски не считаются. Попало в убранный — null. */
	function outTime(id, t) {
		for (var i = 0, s = 0; i < P.segs.length; i++) { var g = P.segs[i]; if (g.off) continue; if (g.c === id && t >= g.a - 1e-6 && t < g.b) return s + t - g.a; s += g.b - g.a }
		return null
	}
	function codes() { var l = []; P.clips.forEach(function (c) { marksOf(c).forEach(function (m) { var t = outTime(c.id, m.t); if (t != null) l.push({ t: t, s: fmt(Math.floor(t)) + ' — ' + m.label }) }) }); return l.sort(function (a, b) { return a.t - b.t }).map(function (x) { return x.s }).join('\n') }
	/** Соседние целые куски — одним: лишний шов ни к чему. */
	function parts() {
		var out = []
		P.segs.forEach(function (s) { if (s.off) return; var l = out[out.length - 1]; if (l && l.id === s.c && Math.abs(l.b - s.a) < 1e-6) l.b = s.b; else out.push({ id: s.c, a: s.a, b: s.b }) })
		return out
	}
	function save(api) {
		if (P.busy || P.look || !parts().length) return
		set({ busy: { p: 0 }, done: null, err: '' })
		api.videoSave({ parts: parts(), small: small(), exact: precise() && !small(), mute: P.mute, name: P.title, covers: covers(), crops: shape() ? P.clips.map(function (c) { return Object.assign({ id: c.id }, crop(c)) }) : null, gain: P.gain, top: P.top, fit: P.small || must() ? P.fit : 0 }).then(function (r) { set({ busy: null, done: r && r.ok ? r : null, err: r && !r.ok && !r.cancelled ? r.error || 'не получилось' : '' }) })
			.catch(function () { set({ busy: null, err: 'не получилось сохранить' }) })
	}

	// ---- числа словами ----
	function two(n) { return ('0' + n).slice(-2) }
	function fmt(s, d) {   // d — знаков после секунд: 0 или 3
		var k = d ? 1000 : 1, q = Math.round(Math.max(0, s) * k + (d ? 0 : 1e-6)), x = Math.floor(q / k), h = Math.floor(x / 3600), m = Math.floor(x / 60) % 60
		return (h ? h + ':' + two(m) : m) + ':' + two(x % 60) + (d ? '.' + ('00' + q % 1000).slice(-3) : '')
	}
	/** «1:02.350», «62,35», «1:02:03» → секунды; не время — null. */
	function parse(t) {
		t = String(t || '').trim().replace(',', '.')
		if (!/^(\d+:){0,2}\d+(\.\d*)?$/.test(t)) return null
		return t.split(':').reduce(function (s, x) { return s * 60 + parseFloat(x) }, 0)
	}
	function size(b) { return b >= 1073741824 ? (b / 1073741824).toFixed(1).replace('.', ',') + ' ГБ' : Math.max(1, Math.round(b / 1048576)) + ' МБ' }
	function mb(b) { return Math.round(b / 1e6) + ' МБ' }   // предел — в «круглых» мегабайтах: так считают не все сайты, но в этот размер войдёт у любого
	/** Чем будет сжато — та же арифметика, что при сохранении (fit.js). */
	function press(top) {   // top — примерить качество, не выбирая его
		var W = 0, H = 0, f = 0, r = Infinity
		P.clips.forEach(function (c) { var q = crop(c) || FULL; W = Math.max(W, c.w * q.w); H = Math.max(H, c.h * q.h); f = Math.max(f, c.fps); r = Math.min(r, c.size * 8 / c.duration) })
		return root.ProtocolFit.plan({ w: W, h: H, fps: f, rate: r, len: left(), top: top || P.top, fit: top ? 0 : P.fit, up: !!shape(), sound: !P.mute && P.clips.some(function (c) { return c.audio }) })
	}
	function guess() { return small() ? press().bytes : copied() }
	function copied() {
		return P.segs.reduce(function (s, x) { var c = clip(x.c); return s + (x.off ? 0 : c.size * (x.b - x.a) / c.duration) }, 0)
	}
	function loud() { return P.gain.some(function (g) { return g !== 1 }) }
	var NAME = { '': 'Замазано', text: 'Подпись', zoom: 'Приближено' }
	var STEPS = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600]

	var IC = {
		cut: 'M6 3a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM6 15a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM8.6 7.6L20 19M8.6 16.4L20 5', play: 'M7 4.5v15l12-7.5z', pause: 'M8 5v14M16 5v14',
		trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', back: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', fwd: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3', from: 'M5 4v16M20 12H9M13 8l-4 4 4 4', to: 'M19 4v16M4 12h11M11 8l4 4-4 4',
		folder: 'M3 6h6l2 2h10v11H3z', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', x: 'M6 6l12 12M18 6L6 18', film: 'M3 5h18v14H3zM8 5v14M16 5v14M3 12h18', save: 'M12 4v11M7 11l5 5 5-5M5 20h14', check: 'M5 12.5l4.5 4.5L19 7.5', left: 'M15 6l-6 6 6 6',
		chev: 'M6 9.5l6 6 6-6', prev: 'M17 6l-8 6 8 6zM6 6v12', next: 'M7 6l8 6-8 6zM18 6v12', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', unfull: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5', crop: 'M7 2v15h15M2 7h15v15', vol: 'M4 9.5v5h3.5L12 19V5L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11', novol: 'M4 9.5v5h3.5L12 19V5L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
		hide: 'M3 5h18v14H3zM7.5 9.5h9v5h-9zM9 14.5l3.2-5M12.8 14.5l3.2-5', shot: 'M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 16.5a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6z', cap: 'M3 5h18v14H3zM8 15.5h8M7 12.5h10', find: 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13zM15.4 15.4L20.5 20.5', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', flag: 'M6 21V4h12l-2.5 4.5L18 13H6', mouse: 'M12 3a5.5 5.5 0 0 1 5.5 5.5v7a5.5 5.5 0 0 1-11 0v-7A5.5 5.5 0 0 1 12 3zM12 3v7M12 10h5.5', keys: 'M3 7h18v10H3zM7 14h10M7 10.5h.01M11 10.5h.01M15 10.5h.01', pen: 'M4 20l1-4L16.5 4.5l3 3L8 19z', yt: 'M6 5.5h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3zM10.3 9.2v5.6l4.6-2.8z', ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6'
	}
	var NAMES = ['Надеты наручники', 'Представился, предъявил удостоверение', 'Объявлено основание задержания', 'Обыск', 'Зачитаны права', 'Вызван адвокат', 'Прибыл адвокат', 'Прибыл прокурор', 'Доставка в участок', 'Названа статья: ']   // те же слова, что ставит Bodycam
	var KEYS = [['Правая кнопка', 'быстрые действия — на полосе, картинке, отметке'], ['Пробел', 'смотреть, пауза'], ['←  →', 'на секунду, с Shift — на 5'], ['<  >  (Б, Ю)', 'на один кадр'], ['S', 'разрезать'], ['N', 'отметить момент'], ['Delete', 'убрать кусок или выбранное на картинке'], ['I  /  O', 'начать отсюда / закончить здесь'], ['Ctrl+Z  /  Ctrl+Y', 'отменить / повторить'], ['Колесо', 'на полосе — ближе и дальше, с Shift — вбок'], ['F', 'на весь экран'], ['M', 'звук просмотра']]

	function make(React, html) {
		function ic(n, s) { return html`<svg width=${s || 14} height=${s || 14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d=${IC[n]}/></svg>` }
		/** Подпись в просмотре — тем же рисунком, что и в файле. */
		/** Строка отметок: не влезла — стрелки по краям, крутится и колёсиком. */
		function Row(p) {
			var ref = React.useRef(null), e0 = React.useState(''), end = e0[0], setEnd = e0[1]
			function look() { var b = ref.current; if (b) setEnd((b.scrollLeft > 2 ? 'l' : '') + (b.scrollLeft + b.clientWidth < b.scrollWidth - 2 ? 'r' : '')) }
			React.useEffect(look)
			React.useEffect(function () {
				var b = ref.current, w = function (e) { if (b.scrollWidth <= b.clientWidth + 1 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault(); b.scrollLeft += e.deltaMode ? e.deltaY * 40 : e.deltaY }
				b.addEventListener('wheel', w, { passive: false }); var ro = new ResizeObserver(look); ro.observe(b)
				return function () { b.removeEventListener('wheel', w); ro.disconnect() }
			}, [])
			function go(d) { var b = ref.current; b.scrollBy({ left: d * Math.max(120, b.clientWidth * 0.8), behavior: window.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }) }
			var arr = function (d, k, t) { return end ? html`<button className=${'vecha ' + k} disabled=${end.indexOf(k) < 0} title=${t} aria-label=${t} onClick=${function () { go(d) }}>${ic('chev', 12)}</button>` : null }
			return html`<div className="vechw">${arr(-1, 'l', 'Предыдущие отметки')}<div className="vechips" ref=${ref} onScroll=${look}>${p.children}</div>${arr(1, 'r', 'Следующие отметки')}</div>`
		}
		function Cap(p) {
			var r = React.useRef(null), t = String(p.t || '').trim()
			React.useEffect(function () { var g = r.current.getContext('2d'); g.clearRect(0, 0, p.w, p.h); root.ProtocolPaint.text(g, t || 'Текст подписи', 0, 0, p.w, p.h) }, [t, p.w, p.h])
			return html`<canvas ref=${r} width=${p.w} height=${p.h} className=${t ? '' : 'dim'}></canvas>`
		}
		/** Поле времени: правится числом, ↑ ↓ — по кадру. */
		function Time(props) {
			var st = React.useState(null), ed = st[0], setEd = st[1], val = props.live ? props.live() : props.value, bad = ed != null && parse(ed) == null
			function done(keep) { var v = ed == null ? null : parse(ed); setEd(null); if (keep && v != null && Math.abs(v - val) > 4e-4) props.on(v) }
			return html`<input className=${'vetm' + (bad ? ' bad' : '') + (props.big ? ' big' : '')} aria-label=${props.label} title=${props.label + ' — впишите время, например 1:02.350'} spellCheck="false" disabled=${props.disabled} ref=${props.r}
				value=${ed != null ? ed : fmt(val, 3)} size="8" onFocus=${function (e) { setEd(fmt(props.live ? props.live() : val, 3)); var t = e.target; setTimeout(function () { t.select() }, 0) }} onInput=${function (e) { setEd(e.target.value) }} onChange=${function () {}} onBlur=${function () { done(true) }}
				onKeyDown=${function (e) {
					e.stopPropagation()
					if (e.key === 'Enter') e.target.blur()
					else if (e.key === 'Escape') { e.preventDefault(); e.nativeEvent.stopImmediatePropagation(); setEd(null); var t = e.target; setTimeout(function () { t.blur() }, 0) }
					else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && props.step) { e.preventDefault(); var v = parse(ed); setEd(null); props.step(v == null ? val : v, e.key === 'ArrowUp' ? 1 : -1); setTimeout(function () { setEd(null) }, 0) }
				}} />`
		}

		function Page(props) {
			var api = props.api, toast = props.toast || function () {}
			var st = React.useState(0), again = function () { st[1](function (n) { return n + 1 }) }
			var vRef = React.useRef(null), stageRef = React.useRef(null), barRef = React.useRef(null), cvRef = React.useRef(null), headRef = React.useRef(null), timeRef = React.useRef(null), ghostRef = React.useRef(null), fsRef = React.useRef(null), covRef = React.useRef(null), zmRef = React.useRef(null), cvDrag = React.useRef(null)
			var wantRef = React.useRef(null), pendRef = React.useRef(null), playRef = React.useRef(false), dragRef = React.useRef(null), curI = React.useRef(-1), dirty = React.useRef(true), laneRef = React.useRef(null), typed = React.useRef(false)
			var pl = React.useState(false), playing = pl[0], setPlaying = pl[1]
			var rc = React.useState(null), recent = rc[0], setRecent = rc[1]
			var rm = React.useState(''), rest5 = rm[0], setRest5 = rm[1]   // остальные записи: '' — нет, 'more' — есть, 'busy' — читаются, 'open' — показаны, 'shut' — свёрнуты
			var ve = React.useState(false), vErr = ve[0], setVErr = ve[1]
			var fs = React.useState(false), full = fs[0], setFull = fs[1]
			var kh = React.useState(false), help = kh[0], setHelp = kh[1]   // открытое окошко: 'keys' — клавиши, 'find' — «Найти моменты», 'around' — «Собрать ролик», 'fit' — размер файла
			var sk = React.useState(false), seekOn = sk[0], setSeek = sk[1]   // справа вместо моментов — «Найти моменты»
			var ov = React.useState(false), over = ov[0], setOver = ov[1]
			var idle = React.useRef(0), vepRef = React.useRef(null), w2 = React.useState(true), cols2 = w2[0], setTwo = w2[1], lkRef = React.useRef(null), lnRef = React.useRef(null), wl = React.useState(links), myLinks = wl[0], setMyLinks = wl[1], wb = React.useState(false), badLink = wb[0], setBadLink = wb[1]   // cols2 — справа место для второй колонки
			var cs = React.useState(null), ctx = cs[0], setCtx = cs[1], ctxRef = React.useRef(null)   // меню правой кнопки: { x, y, on: 'bar' | 'pic' | 'cov' | 'mk', … }
			var mkRef = React.useRef(null), mkNo = P.mk ? P.mk.n : 0
			React.useEffect(function () { var i = mkRef.current; if (mkNo && i) { i.focus(); i.select() } }, [mkNo])
			React.useEffect(function () { bind(api); subs.push(again); return function () { subs.splice(subs.indexOf(again), 1) } }, [])
			// again в каждом рендере своя, но хватает первой: она лишь просит перерисовать
			var empty = !P.clips.length
			React.useEffect(function () { if (empty && api.videoRecent) api.videoRecent(RECENT).then(function (r) { setRecent(r.list); setRest5(r.more ? 'more' : '') }).catch(function () { setRecent([]) }) }, [empty])
			React.useLayoutEffect(function () {
				var b = vepRef.current; if (!b) return
				var f = function () { setTwo(b.clientWidth >= 740 && b.clientHeight >= 480) }, ro = new ResizeObserver(f)
				f(); ro.observe(b); return function () { ro.disconnect() }
			}, [empty])
			function allRecent() {
				if (rest5 === 'open') return setRest5('shut')
				if (rest5 === 'shut') return setRest5('open')
				setRest5('busy'); api.videoRecent().then(function (r) { setRecent(r.list); setRest5(r.list.length > RECENT ? 'open' : '') }).catch(function () { setRest5('more') })
			}
			var S = starts(), all = S.all || 1, PC = pieces(), L = PC.len || 1
			if (P.view && !DRAG && P.view[1] > L + 1e-6) { var vz = P.view[1] - P.view[0]; P.view = vz >= L * 0.999 ? null : [L - vz, L] }   // кусок убрали — дорожка короче
			var W0 = win(PC), V0 = W0[0], span = W0[1], V1 = V0 + span
			dirty.current = true

			// ---- просмотр ----
			// место на полосе рисуется мимо React: 60 раз в секунду
			function paint() {
				var h = headRef.current, l = pieces(), U = toU(P.cur, l), w = win(l), a = w[0], z = w[1]
				if (h) { var k = (U - a) / z; h.style.left = k * 100 + '%'; h.style.display = k < -0.001 || k > 1.001 ? 'none' : '' }
				var ti = timeRef.current; if (ti && document.activeElement !== ti) ti.value = fmt(U, 3)
				if (fsRef.current) fsRef.current.style.width = U / (l.len || 1) * 100 + '%'
				veil()
				var x = at(P.cur), i = x ? x.i : -1
				if (i !== curI.current) { curI.current = i; again() }
			}
			/** Замазанное видно, когда оно есть в этом месте; выбранное — всегда, вне своего времени — пунктиром. */
			function veil() {
				var el = covRef.current, x = el && at(P.cur); if (!x) return
				var near = zooms(x)
				;[].forEach.call(el.children, function (d) {
					var v = cover(+d.dataset.n), on = v && v.c === x.c.id && x.t >= v.a - 1e-3 && x.t < v.b - 1e-3
					d.style.display = !near && (on && v.k !== 'zoom' || v && v.n === P.pick) ? '' : 'none'; d.classList.toggle('away', !on)
				})
			}
			React.useEffect(veil)
			/** Здесь приближено, и ничего не правят — картинку рисует тот же код, что и файл. */
			function zooms(x) { return !P.pick && !P.draw && P.covers.some(function (v) { return v.k === 'zoom' && v.c === x.c.id && x.t >= v.a - 1e-3 && x.t < v.b - 1e-3 }) }
			function lens() {
				var cv = zmRef.current, v = vRef.current, x = cv && at(P.cur), z = x && !vErr && zooms(x) && v && v.readyState >= 2 && !wantRef.current
				if (!cv) return
				cv.style.display = z ? '' : 'none'; if (!z) return
				var r = cv.getBoundingClientRect(), D = window.devicePixelRatio || 1, W = Math.round(r.width * D), H = Math.round(r.height * D); if (!W || !H) return
				if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
				var g = cv.getContext('2d', { alpha: false }); g.imageSmoothingQuality = 'medium'
				root.ProtocolPaint.frame(g, v, v.videoWidth, v.videoHeight, covers(x.c.id), x.t, 1e-3, 0, 0, W, H, crop(x.c))
			}
			/** Полоса ближе — место должно оставаться видным. */
			function follow() {
				if (!P.view || DRAG) return
				var a = P.view[0], z = P.view[1] - a, l = pieces(), U = toU(P.cur, l)
				if (U < a || U > a + z) { a = Math.max(0, Math.min(U - z * (playRef.current ? 0.05 : 0.5), l.len - z)); set({ view: [a, a + z] }) }
			}
			function put(v, t) { if (v.seeking) pendRef.current = t; else v.currentTime = t + 0.001 }   // +1 мс: ровно начало кадра Chromium округляет к прошлому
			/** Показать место T: своему ролику — своё время. */
			function seek(T, play) {
				T = Math.max(0, Math.min(T, all - 0.001)); T = near(T, T < P.cur)
				var x = at(T), v = vRef.current
				if (!x) return
				if (!play) { var ft = frame(x.c, Math.min(x.t, x.c.duration - 0.002)); T = S[x.c.id] + ft; x.t = ft }
				P.cur = T
				if (!v) return
				if (v.dataset.id !== String(x.c.id)) { v.dataset.id = String(x.c.id); wantRef.current = { t: x.t, play: play }; pendRef.current = null; setVErr(false); v.src = x.c.url }
				else if (wantRef.current) wantRef.current = { t: x.t, play: play }
				else { put(v, x.t); if (play) v.play().catch(function () {}) }
				follow(); paint()
			}
			function step(n) {
				halt()
				var x = at(P.cur); if (!x) return
				var i = floor(x.c.pts, x.t) + n, k = P.clips.indexOf(x.c)
				if (i < 0) { if (k > 0) seek(S[x.c.id] - 0.002); else seek(0) } else if (i >= x.c.pts.length) { if (P.clips[k + 1]) seek(S[P.clips[k + 1].id]) } else seek(S[x.c.id] + Math.max(0, x.c.pts[i]))
			}
			/** Ближайшее место, которое останется в ролике, начиная с T; нет — null. */
			function keep(T) {
				var Z = starts()
				for (var i = 0; i < P.segs.length; i++) { var s = P.segs[i], a = Z[s.c] + s.a, b = Z[s.c] + s.b; if (!s.off && T < b - 0.01) return Math.max(a, T) }
				return null
			}
			function strip(x) { Object.keys(strips).forEach(function (k) { strips[k].pause(x) }) }
			function play() {
				var v = vRef.current; if (!v) return
				if (playRef.current) { halt(); return }
				var T = keep(P.cur); if (T == null || T > all - 0.05) T = keep(0)
				if (T == null) return
				playRef.current = true; setPlaying(true); strip(true); v.playbackRate = P.rate
				if (Math.abs(T - P.cur) > 0.01) seek(T, true); else if (wantRef.current) wantRef.current.play = true; else v.play().catch(function () {})
			}
			function halt() { if (playRef.current) { playRef.current = false; setPlaying(false); strip(false) } var v = vRef.current; if (v && !v.paused) v.pause() }
			var tickRef = React.useRef(null)
			tickRef.current = function () {
				if (dirty.current) draw()
				lens()
				var v = vRef.current; if (!v || wantRef.current || v.seeking || dragRef.current || !playRef.current) return
				var c = clip(+v.dataset.id); if (!c) return
				P.cur = S[c.id] + Math.min(v.currentTime, c.duration)
				var T = v.ended ? keep(S[c.id] + c.duration + 0.001) : keep(P.cur)
				if (T == null) { halt(); paint(); return }
				if (T > P.cur + 0.02 || v.ended) { seek(T, true); return }
				follow(); paint()
			}
			React.useEffect(function () { var id, f = function () { if (tickRef.current) tickRef.current(); id = requestAnimationFrame(f) }; f(); return function () { cancelAnimationFrame(id); strip(false) } }, [])
			React.useEffect(function () { if (!empty) seek(Math.min(P.cur, all)); return function () { playRef.current = false } }, [P.n, P.clips.map(function (c) { return c.id }).join()])
			// ползунок оказался в убранном (убрали кусок, отменили, собрали ролик) — на ближайшее оставленное
			React.useEffect(function () { if (!empty && !dragRef.current && Math.abs(near(P.cur) - P.cur) > 1e-6) seek(P.cur) })
			React.useEffect(function () { return function () { DRAG = null; var v = vRef.current; if (v) { v.pause(); v.removeAttribute('src'); v.load() } } }, [])
			React.useEffect(function () { var v = vRef.current; if (v) { v.volume = P.mute ? 0 : P.vol * Math.min(1, P.gain[0]); v.muted = !P.vol; v.playbackRate = P.rate } })
			var x0 = at(P.cur); curI.current = x0 ? x0.i : -1
			function loaded() { var w = wantRef.current, v = vRef.current; if (!w || !v) return; wantRef.current = null; v.playbackRate = P.rate; v.currentTime = w.t + 0.001; if (w.play && playRef.current) v.play().catch(function () {}) }
			function seeked() { var t = pendRef.current, v = vRef.current; if (t == null || !v) return; pendRef.current = null; v.currentTime = t + 0.001 }

			// ---- весь экран ----
			function screen() { if (document.fullscreenElement) document.exitFullscreen(); else if (stageRef.current) stageRef.current.requestFullscreen().catch(function () { toast('Windows не дала открыть на весь экран') }) }
			React.useEffect(function () {
				var f = function () { setFull(!!document.fullscreenElement); setOver(true) }
				// Esc на весь экран — только выйти из него, а не свернуть Protocol
				var k = function (e) { if (e.key === 'Escape' && document.fullscreenElement) { e.preventDefault(); e.stopImmediatePropagation(); document.exitFullscreen() } }
				document.addEventListener('fullscreenchange', f); window.addEventListener('keydown', k, true)
				return function () { document.removeEventListener('fullscreenchange', f); window.removeEventListener('keydown', k, true); if (document.fullscreenElement) document.exitFullscreen() }
			}, [])
			// окошко закрывает Esc и щелчок мимо; Protocol при этом не сворачивается
			React.useEffect(function () {
				if (!help) return
				var k = function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setHelp(false) } }, d = function (e) { if (!e.target.closest || !e.target.closest('.vekw')) setHelp(false) }
				window.addEventListener('keydown', k, true); window.addEventListener('pointerdown', d, true)
				return function () { window.removeEventListener('keydown', k, true); window.removeEventListener('pointerdown', d, true) }
			}, [help])
			React.useEffect(function () { if (empty) setSeek(false) }, [empty])
			React.useEffect(function () {
				if (!seekOn || !cols2 || help) return
				var k = function (e) { if (e.key === 'Escape' && !P.pick && !P.draw && !document.fullscreenElement) { e.preventDefault(); e.stopImmediatePropagation(); setSeek(false) } }
				window.addEventListener('keydown', k, true); return function () { window.removeEventListener('keydown', k, true) }
			}, [seekOn, cols2, help])
			// меню правой кнопки: Esc, щелчок мимо, колесо, другая клавиша — закрыть; встаёт у мыши, но целиком в окне
			React.useEffect(function () {
				if (!ctx) return
				var shut = function () { setCtx(null) }, off = function (e) { if (!e.target.closest || !e.target.closest('.vectx')) shut() }
				var k = function (e) {
					var l = [].slice.call(ctxRef.current ? ctxRef.current.querySelectorAll('button') : []), i = l.indexOf(document.activeElement), d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
					if (d) { e.preventDefault(); e.stopImmediatePropagation(); l[(i < 0 ? d > 0 ? 0 : l.length - 1 : i + d + l.length) % l.length].focus() }
					else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); shut() }
					else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) e.stopImmediatePropagation()
					else if (!/^(Shift|Control|Alt|Meta|Tab)$/.test(e.key)) shut()
				}
				window.addEventListener('keydown', k, true); window.addEventListener('pointerdown', off, true); window.addEventListener('wheel', off, true); window.addEventListener('resize', shut); window.addEventListener('blur', shut)
				return function () { window.removeEventListener('keydown', k, true); window.removeEventListener('pointerdown', off, true); window.removeEventListener('wheel', off, true); window.removeEventListener('resize', shut); window.removeEventListener('blur', shut) }
			}, [ctx])
			React.useLayoutEffect(function () {
				var m = ctxRef.current; if (!m || !ctx) return
				m.style.left = m.style.top = '0px'
				var r = m.getBoundingClientRect(), x = Math.min(ctx.x + 2, window.innerWidth - r.width - 8), y = ctx.y + 2 + r.height > window.innerHeight - 8 ? ctx.y - r.height - 2 : ctx.y + 2
				m.style.left = Math.max(8, x) - r.left + 'px'; m.style.top = Math.max(8, y) - r.top + 'px'
			}, [ctx])
			/** Правая кнопка: на полосе — ползунок встаёт сюда, на отметке и месте — они выбираются. */
			function menu(e) {
				var el = e.target.closest ? e.target : null, q; if (!el || el.closest('input')) return
				e.preventDefault(); if (P.busy || full) return
				if (P.draw) { set({ draw: false }); return }
				var o = { x: e.clientX, y: e.clientY }; setHelp(false); halt()
				if (el.closest('.vegap')) { el.closest('.vegap').click(); return }
				if (q = el.closest('[data-mk]')) { var K = marks[+q.dataset.mk]; if (!K || P.look) return; o.on = 'mk'; o.c = K.c.id; o.m = K.m }
				else if (q = el.closest('[data-cv],[data-n]')) { o.on = 'cov'; o.n = +(q.dataset.cv || q.dataset.n); if (!cover(o.n)) return; o.T = q.dataset.cv ? place(e) : P.cur; set({ pick: o.n }) }
				else if (el.closest('.vebar')) { o.on = 'bar'; seek(place(e)) }
				else if (el.closest('.vepic') && x0) {
					o.on = 'pic'; o.p = cAt(e); var near = at(P.cur), z = near && zooms(near) && P.covers.filter(function (v) { return v.k === 'zoom' && v.c === near.c.id && near.t >= v.a - 1e-3 && near.t < v.b - 1e-3 }).pop()
					if (z) { var zq = crop(near.c) || FULL, zi = function (n) { return Math.max(0, Math.min(1, n)) }; o.z = z.n; o.p = { x: z.x + zi((o.p.x - zq.x) / zq.w) * z.w, y: z.y + zi((o.p.y - zq.y) / zq.h) * z.h } }
				} else return
				setCtx(o)
			}
			/** Место на картинке — сразу там, где щёлкнули. */
			function here(k, w, h) { var p = ctx.p, x = at(P.cur); if (!x) return; var q = crop(x.c) || FULL; if (k === 'text') p = { x: (p.x - q.x) / q.w, y: (p.y - q.y) / q.h }; else if (k === 'zoom') { w *= q.w; h *= q.h } remember(); wink(born(k, { x: Math.max(0, Math.min(1 - w, p.x - w / 2)), y: Math.max(0, Math.min(1 - h, p.y - h / 2)), w: w, h: h, t: '' })) }
			function ctxItems() {
				var i = at(P.cur), v, C, l
				if (ctx.on === 'gap') return [['back', 'Вернуть убранное · ' + fmt(ctx.len), function () { bring(ctx.list) }]]
				if (ctx.on === 'mk') { var T = S[ctx.c] + ctx.m.t; return [['pen', 'Исправить', function () { seek(T); openMark(ctx.c, ctx.m) }], ['to', 'Перенести к ползунку', function () { moveMark({ c: ctx.c, m: ctx.m }, P.cur) }], ['trash', 'Убрать отметку', function () { unmark(clip(ctx.c), ctx.m) }, '', 1]] }
				if (ctx.on === 'cov') {
					v = cover(ctx.n); if (!v) return []; C = clip(v.c); l = []
					if (v.k === 'text') l.push(['pen', 'Изменить текст', function () { setTimeout(function () { var t = document.querySelector('.vep .vect'); if (t) { t.focus(); t.select() } }, 0) }])
					if (!v.k) l.push(['hide', v.blur ? 'Сделать чёрным' : 'Размыть', function () { remember(); setCover(v.n, { blur: !v.blur }) }])
					if (i && i.c.id === v.c) l.push(['from', 'Начало — здесь', function () { coverEdge(v.n, 'a', ctx.T - S[v.c]) }], ['to', 'Конец — здесь', function () { coverEdge(v.n, 'b', ctx.T - S[v.c]) }])
					if (v.a > 1e-3 || v.b < C.duration - 1e-3) l.push(['film', 'На весь ролик', function () { remember(); setCover(v.n, { a: 0, b: C.duration }) }])
					return l.concat([['trash', 'Убрать', function () { uncover(v.n) }, 'Delete', 1]])
				}
				l = [['cut', 'Разрезать здесь', doSplit, 'S']].concat(ctx.on === 'bar' ? (kept() > 1 ? [['trash', 'Убрать этот кусок', doOff, 'Delete', 2]] : []).concat([['from', 'Начать отсюда', function () { doTrim(false) }, 'I'], ['to', 'Закончить здесь', function () { doTrim(true) }, 'O']]) : [])
				if (!P.look) l.push(['plus', 'Отметить момент', mark, 'N'])
				if (ctx.on === 'bar') return l.concat([['cap', 'Подпись отсюда', caption]], P.hist.length ? [['back', 'Отменить последнее', undo, 'Ctrl+Z']] : [])
				return (ctx.z ? [['find', 'Изменить приближение', function () { set({ pick: ctx.z }) }]] : [['find', 'Приблизить здесь', function () { here('zoom', 0.5, 0.5) }]]).concat([['hide', 'Замазать здесь', function () { here('', 0.26, 0.14) }], ['cap', 'Подпись здесь', function () { here('text', 0.6, 0.1) }]], l, [['shot', 'Сохранить кадр', shot], ['full', 'Смотреть на весь экран', screen, 'F']])
			}
			// Esc — бросить обводить или снять выбор с замазанного; Protocol при этом не сворачивается
			React.useEffect(function () {
				if (!P.draw && !P.pick) return
				var k = function (e) { if (e.key === 'Escape' && !document.fullscreenElement && !/^INPUT$/.test(e.target.tagName || '')) { e.preventDefault(); e.stopImmediatePropagation(); set({ draw: false, pick: 0 }) } }
				window.addEventListener('keydown', k, true); return function () { window.removeEventListener('keydown', k, true) }
			}, [P.draw, P.pick])
			// ---- замазать: обвести мышью, подвинуть, потянуть за угол ----
			function cAt(e) { var r = covRef.current.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) } }
			function cDown(e) {
				var el = e.target.closest('[data-n]'); if (e.button || P.busy || (!el && !P.draw)) return
				e.stopPropagation(); halt()
				try { covRef.current.setPointerCapture(e.pointerId) } catch (x) {}
				var p = cAt(e), v = !P.draw && el && cover(+el.dataset.n)
				if (v) set({ pick: v.n })
				cvDrag.current = { p: p, v: v || null, k: v ? e.target.dataset.k || 'move' : 'new', moved: false }
			}
			function cMove(e) {
				var d = cvDrag.current; if (!d) return
				var p = cAt(e), dx = p.x - d.p.x, dy = p.y - d.p.y, v = d.v, o
				if (!d.moved) {
					if (Math.abs(dx) < 0.004 && Math.abs(dy) < 0.004) return
					d.moved = true; d.was = [P.hist, P.redo]; remember()
				}
				if (d.k === 'new') {
					o = { x: Math.min(d.p.x, p.x), y: Math.min(d.p.y, p.y), w: Math.abs(dx), h: Math.abs(dy) }
					if (P.draw === 'zoom' || d.zoom) { d.zoom = true; o = same(d.p.x, d.p.y, dx < 0, dy < 0, o.w, o.h) }
					if (!d.n) d.n = born(d.zoom ? 'zoom' : '', o); else setCover(d.n, o)
					return
				}
				if (v.k === 'text') { var q = crop(clip(v.c)) || FULL; dx /= q.w; dy /= q.h }   // место подписи — в долях готового кадра
				if (d.k === 'move') o = { x: Math.max(0, Math.min(1 - v.w, v.x + dx)), y: Math.max(0, Math.min(1 - v.h, v.y + dy)) }
				else {
					if (v.k === 'zoom') { var L = d.k[1] === 'w', U = d.k[0] === 'n'; setCover(v.n, same(L ? v.x + v.w : v.x, U ? v.y + v.h : v.y, L, U, v.w + (L ? -dx : dx), v.h + (U ? -dy : dy))); return }
					var x0 = v.x, x1 = v.x + v.w, y0 = v.y, y1 = v.y + v.h
					if (d.k[1] === 'w') x0 = Math.max(0, Math.min(x1 - 0.01, x0 + dx)); else x1 = Math.min(1, Math.max(x0 + 0.01, x1 + dx))
					if (d.k[0] === 'n') y0 = Math.max(0, Math.min(y1 - 0.01, y0 + dy)); else y1 = Math.min(1, Math.max(y0 + 0.01, y1 + dy))
					o = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
				}
				setCover(v.n, o)
			}
			/** Приближаемое место — той же формы, что кадр: от угла (x, y) влево / вверх или вправо / вниз. */
			function same(x, y, L, U, w, h) { var q = crop(at(P.cur).c) || FULL, s = Math.max(0.12, Math.min(Math.max(w / q.w, h / q.h), 1)); s = Math.min(s, Math.max(0.12, Math.min((L ? x : 1 - x) / q.w, (U ? y : 1 - y) / q.h))); w = s * q.w; h = s * q.h; return { x: Math.max(0, Math.min(1 - w, L ? x - w : x)), y: Math.max(0, Math.min(1 - h, U ? y - h : y)), w: w, h: h } }
			/** Новое на картинке — кнопки под ней подмигивают дважды: иначе их ищут глазами (просьба автора, 28.12.2026). */
			function wink(n) { set({ wink: n }); setTimeout(function () { if (P.wink === n) set({ wink: 0 }) }, 1300) }
			function caption() { halt(); if (P.draw) set({ draw: false }); var x = at(P.cur); if (!x) return; remember(); var q = crop(x.c) || FULL, tall = x.c.w * q.w < x.c.h * q.h; wink(born('text', { t: '', x: tall ? 0.08 : 0.2, y: tall ? 0.78 : 0.84, w: tall ? 0.84 : 0.6, h: 0.1 })) }
			function cUp() {
				var d = cvDrag.current, v = d && d.n && cover(d.n); cvDrag.current = null
				if (d && d.moved) set({})
				if (v && (v.w < 0.01 || v.h < 0.01)) { P.hist = d.was[0]; P.redo = d.was[1]; set({ covers: P.covers.filter(function (x) { return x !== v }), pick: 0, draw: 'hide' }) }   // случайный щелчок — не область
				else if (v) wink(d.n)
			}
			// рамку формата тянут прямо за картинку: щелчок по-прежнему смотрит и ставит на паузу
			var panRef = React.useRef(null), panned = React.useRef(false)
			function pDown(e) {
				panned.current = false
				var x = at(P.cur), q = x && crop(x.c); if (e.button || !q || P.busy || P.draw || zooms(x) || !covRef.current) return
				var r = covRef.current.getBoundingClientRect()
				panRef.current = { c: x.c, x: e.clientX, y: e.clientY, p: P.foc[x.c.id] || [0.5, 0.5], w: (1 - q.w) * r.width, h: (1 - q.h) * r.height, moved: false }
			}
			function pMove(e) {
				var d = panRef.current; if (!d) return
				var dx = e.clientX - d.x, dy = e.clientY - d.y
				if (!d.moved) { if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return; d.moved = panned.current = true; halt(); remember(); try { e.currentTarget.setPointerCapture(e.pointerId) } catch (x) {} }
				var go = function (p, n, room) { return room < 2 ? p : Math.max(0, Math.min(1, p + n / room)) }, f = Object.assign({}, P.foc)
				f[d.c.id] = [go(d.p[0], dx, d.w), go(d.p[1], dy, d.h)]; set({ foc: f, done: null, err: '' })
			}
			function pUp() { panRef.current = null }
			function wake() { if (!full) return; setOver(true); clearTimeout(idle.current); idle.current = setTimeout(function () { setOver(false) }, 2200) }

			// ---- правка ----
			function doSplit() { var r = split(P.cur); if (r == null) { toast('Здесь уже край куска — передвиньте ползунок'); return } halt(); seek(r) }
			function doOff() { var i = curI.current; if (i < 0) return; if (kept() < 2) { toast(P.segs.length > 1 ? 'Это последний кусок — убрать его нельзя' : 'Сначала разрежьте видео'); return } halt(); toggle(i) }
			function doTrim(after) { halt(); var r = trim(P.cur, after); if (r == null) { toast(after ? 'Сначала передвиньте ползунок туда, где ролик закончится' : 'Сначала передвиньте ползунок туда, где ролик начнётся'); return } if (!after) seek(r) }
			/** Край куска — на время t (по ролику); показать кадр на краю. */
			function doEdge(from, i, side, t) {
				var r = edgeOf(from, i, side, t), c = clip(from[i].c)
				set({ segs: r.segs, done: null, err: '' })
				var f = side === 'a' ? r.t : r.t - 0.002; seek(starts()[c.id] + f)
			}
			function setEdge(i, side, t) { halt(); remember(); doEdge(P.segs, i, side, t) }
			function shot() { halt(); var x = at(P.cur); if (!x || !api.videoFrame) return; api.videoFrame({ id: x.c.id, t: x.t, name: P.title, covers: covers(x.c.id), crop: crop(x.c) }).then(function (r) { if (r && r.ok) toast('Кадр сохранён: ' + r.name); else if (r && r.error) toast(r.error) }) }

			// ---- полоса ----
			function zoom(k, T) {
				var a = P.view ? P.view[0] : 0, z = P.view ? P.view[1] - a : L, nz = Math.max(Math.min(0.4, L), Math.min(L, z * k)), U = toU(P.cur)
				if (T == null) T = U >= a && U <= a + z ? U : a + z / 2   // T здесь — место на дорожке
				if (nz >= L * 0.999) { set({ view: null }); return }
				var na = Math.max(0, Math.min(T - (T - a) / z * nz, L - nz)); set({ view: [na, na + nz] })
			}
			function pan(d) { if (!P.view) return; var z = P.view[1] - P.view[0], a = Math.max(0, Math.min(P.view[0] + d, L - z)); set({ view: [a, a + z] }) }
			function placeU(e) { var r = barRef.current.getBoundingClientRect(); return Math.max(0, Math.min(L, V0 + (e.clientX - r.left) / r.width * span)) }
			function place(e) { return toT(placeU(e)) }
			function pct(U) { return Math.max(0, Math.min(100, (U - V0) / span * 100)) + '%' }
			var wheelRef = React.useRef(null)
			wheelRef.current = function (e) { e.preventDefault(); if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) pan((e.deltaX || e.deltaY) / 800 * span); else zoom(e.deltaY > 0 ? 1.25 : 0.8, placeU(e)) }
			React.useEffect(function () { var b = barRef.current; if (!b) return; var f = function (e) { wheelRef.current(e) }; b.addEventListener('wheel', f, { passive: false }); var ro = new ResizeObserver(function () { dirty.current = true }); ro.observe(b); return function () { b.removeEventListener('wheel', f); ro.disconnect() } }, [empty])
			function down(e) {
				if (e.button || P.busy) return
				if (e.target.closest && e.target.closest('.vegap')) return
				var g = e.target.closest && e.target.closest('[data-edge]'), q = e.target.closest && e.target.closest('[data-cv]'), k = e.target.closest && e.target.closest('[data-mk]'); halt()
				try { barRef.current.setPointerCapture(e.pointerId) } catch (x) {}
				if (k) {   // щелчок — к этому месту, потянули — отметка едет, и картинка вместе с ней
					var K = marks[+k.dataset.mk]; seek(K.T); if (P.look) return
					if (P.mk && P.mk.m !== K.m) openMark(K.c.id, K.m)
					dragRef.current = { mk: P.mk || { c: K.c.id, m: K.m }, x: e.clientX, d: placeU(e) - toU(K.T), moved: false }; return
				}
				if (q) {
					var v = cover(+q.dataset.cv), a = S[v.c] + v.a, b = S[v.c] + v.b
					set({ pick: v.n, draw: false }); if (P.cur < a - 1e-3 || P.cur >= b - 1e-3) seek(a)
					dragRef.current = { cv: v, side: e.target.dataset.s || 'm', x: e.clientX, T: place(e), moved: false }; return
				}
				if (g) { var i = +g.dataset.i, sg = P.segs[i]; dragRef.current = { i: i, side: g.dataset.edge, from: P.segs, base: S[sg.c], x: e.clientX, t: g.dataset.edge === 'a' ? sg.a : sg.b, k: span / barRef.current.getBoundingClientRect().width, moved: false }; return }
				dragRef.current = { seek: true }; seek(place(e))
			}
			function move(e) {
				var d = dragRef.current, h = ghostRef.current, U = placeU(e), T = toT(U)
				if (h) { h.style.left = pct(U); h.dataset.t = fmt(U, 3) }
				if (!d) return
				if (d.seek) { seek(T); return }
				if (d.mk) {
					if (!d.moved) { if (Math.abs(e.clientX - d.x) < 3) return; d.moved = true }
					var MU = Math.max(0, Math.min(U - d.d, L - 0.001)), M = toT(MU); moveMark(d.mk, M); seek(M)
					if (h) { h.dataset.t = fmt(MU, 3); h.style.left = pct(MU) }
					return
				}
				if (d.cv) {
					if (!d.moved) { if (Math.abs(e.clientX - d.x) < 3) return; d.moved = true; remember() }
					// ползунок притягивает: край встаёт ровно на него
					var w = d.cv, B = S[w.c], ph = P.cur - B, tie = 7 / barRef.current.getBoundingClientRect().width * span, o, t = T - B
					if (d.side === 'm') { t = w.a + T - d.T; if (Math.abs(t - ph) < tie) t = ph; else if (Math.abs(t + w.b - w.a - ph) < tie) t = ph - w.b + w.a; o = slide(w, t) } else o = edgeAt(w, d.side, Math.abs(t - ph) < tie ? ph : t)
					setCover(w.n, o); if (h) { var Q = toU(B + (d.side === 'b' ? o.b : o.a)); h.dataset.t = fmt(Q, 3); h.style.left = pct(Q) }
					return
				}
				if (!d.moved) { if (Math.abs(e.clientX - d.x) < 2) return; d.moved = true; P.segs = d.from; remember(); DRAG = d.from.slice(); DRAG.len = L; DRAG.side = d.side; DRAG.v0 = V0; DRAG.span = span }
				doEdge(d.from, d.i, d.side, d.t + (e.clientX - d.x) * d.k)
				if (h) { var x = at(P.cur); h.dataset.t = fmt(d.side === 'a' ? x.t : P.segs[x.i].b, 3) }
			}
			/** Время под мышкой — целиком над полосой: у края подпись сдвигается внутрь. */
			function tip() { var h = ghostRef.current, b = barRef.current; if (!h || !b) return; var w = b.clientWidth, x = parseFloat(h.style.left) / 100 * w || 0; h.style.setProperty('--s', Math.max(0, 36 - x) - Math.max(0, 36 - w + x) + 'px') }
			function up() { var d = dragRef.current; dragRef.current = null; if (DRAG) { DRAG = null; set({}) } if (d && d.cv && d.moved) { var v = cover(d.cv.n), el = document.activeElement; if (el && el.classList.contains('vect')) el.blur(); set({}); if (v && (P.cur < S[v.c] + v.a - 1e-3 || P.cur >= S[v.c] + v.b - 1e-3)) seek(S[v.c] + v.a) } }
			function draw() {
				dirty.current = false
				var cv = cvRef.current; if (!cv || !root.ProtocolStrip) return
				var r = cv.getBoundingClientRect(), D = window.devicePixelRatio || 1, W = Math.round(r.width * D), H = Math.round(r.height * D)
				if (!W || !H) return
				if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
				var g = cv.getContext('2d'); g.clearRect(0, 0, W, H)
				var want = {}
				P.clips.forEach(function (c) { strips[c.id] = strips[c.id] || root.ProtocolStrip.of(c, api, function () { dirty.current = true }); want[c.id] = [] })
				pieces().forEach(function (q) {
					var c = clip(q.c), a = Math.max(V0, q.u), b = Math.min(V1, q.u + q.b - q.a), s = strips[q.c], O = q.u - q.a   // O — где на дорожке было бы начало ролика
					if (b <= a) return
					var X = function (U) { return (U - V0) / span * W }, w = Math.max(24, H * c.w / c.h), x0 = X(a), x1 = X(b)
					g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, H); g.clip()
					for (var x = X(O) + Math.floor((x0 - X(O)) / w) * w; x < x1; x += w) {
						var t = Math.max(0, Math.min(c.duration, V0 + (x + w / 2) / W * span - O)), im = s.pick(t); want[q.c].push(t)
						if (im) g.drawImage(im, x, 0, w, H)
					}
					// волна — по низу полосы: по ней видно, где говорят
					if (s.peaks) {
						g.fillStyle = 'rgba(8,8,14,.55)'; g.fillRect(x0, H * 0.62, x1 - x0, H * 0.38); g.fillStyle = '#8fe3b6'
						for (var px = Math.floor(x0); px < x1; px += D) { var k0 = ((V0 + px / W * span) - O) * 100 | 0, k1 = Math.max(k0 + 1, ((V0 + (px + D) / W * span) - O) * 100 | 0), m = 0; for (var k = Math.max(0, k0); k < k1 && k < s.peaks.length; k++) if (s.peaks[k] > m) m = s.peaks[k]; var y = Math.sqrt(m / 255) * H * 0.34; g.fillRect(px, H - y, D, y) }
					}
					g.restore()
				})
				P.clips.forEach(function (c) { if (want[c.id].length) strips[c.id].want(want[c.id]) })
			}

			// ---- клавиши (по коду: раскладка бывает русской) ----
			var keyRef = React.useRef(null)
			keyRef.current = function (e) {
				if (!P.clips.length || P.busy || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '') || e.target.isContentEditable || document.querySelector('.modalbg,.cxsheetwrap')) return
				var k = e.code
				if (e.ctrlKey || e.metaKey) { if (k === 'KeyZ') { if (e.shiftKey) redo(); else undo(); e.preventDefault() } else if (k === 'KeyY') { redo(); e.preventDefault() } return }
				if (k === 'Space') play()
				else if (k === 'KeyS') doSplit()
				else if (k === 'KeyN') { if (!P.look) mark() }
				else if (k === 'KeyI') doTrim(false)
				else if (k === 'KeyO') doTrim(true)
				else if (k === 'KeyF') screen()
				else if (k === 'KeyM') set({ vol: P.vol ? 0 : 1 })
				else if (k === 'Delete' || k === 'Backspace') { if (P.pick) uncover(P.pick); else doOff() }
				else if (k === 'Comma' || k === 'Period') step(k === 'Comma' ? -1 : 1)
				else if (k === 'Home' || k === 'End') { halt(); seek(k === 'Home' ? 0 : all) }
				else if (k === 'ArrowLeft' || k === 'ArrowRight') { halt(); seek(toT(Math.max(0, Math.min(L - 0.001, toU(P.cur) + (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1))))) }
				else return
				e.preventDefault(); wake()
			}
			React.useEffect(function () { var f = function (e) { keyRef.current(e) }; window.addEventListener('keydown', f); return function () { window.removeEventListener('keydown', f) } }, [])
			// файл можно просто перетащить в окно
			function hover(e) { if ([].indexOf.call(e.dataTransfer.types || [], 'Files') !== -1) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }
			function dropped(e) { var f = e.dataTransfer.files && e.dataTransfer.files[0]; if (!f) return; e.preventDefault(); if (P.clips.length > 9) return; halt(); open(api, { file: f }) }

			function mark() { halt(); setHelp(false); setSeek(false); if (document.fullscreenElement) document.exitFullscreen(); addMark(P.cur) }
			/** Строка правки момента — на месте строки отметок: видео и полоса остаются на виду. */
			function marking() {
				var e = P.mk, T = S[e.c] + e.m.t, name = function (v) { editMark(e, { label: v.slice(0, 90) }) }
				return html`<div className=${(cols2 ? 'vecard ' : '') + 'vefnd vemked'}><b>Момент</b>
					<span className="vekw"><input ref=${mkRef} aria-label="Название момента" placeholder="Название: своё или из списка" maxLength="90" spellCheck="false" disabled=${lock} value=${e.m.label} onFocus=${function () { if (!cols2) setHelp('names') }} onClick=${function () { if (!cols2) setHelp('names') }} onInput=${function (x) { name(x.target.value) }} onChange=${function () {}}
						onKeyDown=${function (x) { x.stopPropagation(); if (x.key !== 'Enter' && x.key !== 'Escape') return; x.preventDefault(); x.nativeEvent.stopImmediatePropagation(); setHelp(false); endMark(x.key === 'Escape') }} />
						${cols2 || help === 'names' ? html`<div className=${(cols2 ? '' : 'vekeys ') + 'venames'}>${NAMES.map(function (n) { return html`<button key=${n} type="button" className=${e.m.label === n ? 'on' : ''} onMouseDown=${function (x) { x.preventDefault() }} onClick=${function () { name(n); setHelp(false); if (mkRef.current) mkRef.current.focus({ preventScroll: true }); setTimeout(function () { setHelp(false) }, 0) }}>${n.trim()}${/: $/.test(n) ? ' …' : ''}</button>` })}</div>` : null}</span>
					<div className="vemkt"><${Time} label="Время момента" value=${toU(T)} disabled=${lock} on=${function (v) { v = toT(Math.min(v, L - 0.001)); moveMark(e, v); seek(v) }} />
					<button className="cxghost" disabled=${lock} title="Поставить момент туда, где ползунок" onClick=${function () { halt(); moveMark(e, P.cur) }}>Это сейчас</button></div><div className="vemkt">
					<button className="cxghost del" disabled=${lock} aria-label="Убрать отметку" title="Убрать отметку" onClick=${function () { setHelp(false); dropMark() }}>${ic('trash', 13)}</button>
					<button className="cxdone" aria-label="Готово" onClick=${function () { setHelp(false); endMark() }}>${ic('check', 13)}<span className="vel">Готово</span></button></div></div>`
			}

			/** «Найти моменты» — ролик под ползунком. */
			function hunt() { var x = at(P.cur); setHelp(false); setSeek(false); if (x) seekMoments(api, props.look, x.c.id) }
			var LK = props.look && api.videoMoments ? props.look : null
			function doGather() { setHelp(false); halt(); if (!gather()) { toast('Все отметки — в убранных кусках'); return } write('lumenVideoAround', P.around); seek(keep(0) || 0); toast('Остались только моменты. Вернуть как было — Ctrl+Z') }
			function own(v, say) { if (!String(v).trim()) return; var f = tidy(v); if (f) setFrame(f); else if (say) toast('Впишите две стороны, например 3:2. Не уже 1:4 и не шире 4:1') }
			function setFit(b, top) { set({ fit: b, top: top || P.top, done: null }); setSmall(true); setHelp(false) }
			function pick(k, name, max) { var v = P.around[k]; return html`<p className="verow"><span>${name}</span><button className="veib2" aria-label=${name + ' — меньше'} disabled=${v <= 0} onClick=${function () { P.around[k] = Math.max(0, v - (v > 10 ? 5 : 1)); set({}) }}>${ic('minus', 12)}</button><b>${v} с</b><button className="veib2" aria-label=${name + ' — больше'} disabled=${v >= max} onClick=${function () { P.around[k] = Math.min(max, v + (v >= 10 ? 5 : 1)); set({}) }}>${ic('plus', 12)}</button></p>` }
			function when(ms) { var d = new Date(ms); return (d.toDateString() === new Date().toDateString() ? 'сегодня' : two(d.getDate()) + '.' + two(d.getMonth() + 1)) + ', ' + two(d.getHours()) + ':' + two(d.getMinutes()) }

			var wk = empty ? works().slice(0, 3) : []
			if (empty) return html`<div className="vep empty" data-noappear onDragOver=${hover} onDrop=${dropped}>
				<div className="vehero"><span className="vebig">${ic('film', 26)}</span>
					<h1>Видео</h1>
					<p>Вырежьте лишнее, соедините куски и сохраните ролик для форума или жалобы. Без входа и подписки — всё происходит на вашем ПК, исходный файл не меняется.</p>
					<button className="cxdone vebtn" disabled=${P.opening} onClick=${function () { open(api, { pick: true }) }}>${ic('folder', 15)}${P.opening ? 'Открываю…' : 'Открыть файл'}</button>
					${P.err ? html`<p className="veerr">${P.err}</p>` : html`<p className="vedropt">или перетащите видео сюда</p>`}
				</div>
				${wk.length ? html`<div className="verec work"><h2>Продолжить монтаж</h2><div className="veli">${wk.map(function (w) {
					return html`<span key=${w.id}><button title=${w.clips.map(function (c) { return c.path }).join('\n')} disabled=${P.opening} onClick=${function () { resume(api, w) }}>${ic('cut', 15)}<b>${w.title || w.clips[0].name}</b><i>${when(w.at)}</i><em>${w.left < w.all - 0.05 ? fmt(w.left) + ' из ' + fmt(w.all) : fmt(w.all)}</em></button><button className="x" aria-label=${'Забыть монтаж «' + (w.title || w.clips[0].name) + '»'} title="Забыть этот монтаж — само видео останется" onClick=${function () { dropWork(w.id) }}>${ic('x', 12)}</button></span>` })}</div></div>` : null}
				${recent && recent.length ? html`<div className="verec"><h2>Последние записи</h2><div className="veli">${(rest5 === 'open' ? recent : recent.slice(0, RECENT)).map(function (x) {
					return html`<button key=${x.k} title=${x.name} onClick=${function () { open(api, { k: x.k }) }}>${ic('film', 15)}<b>${x.name}</b><i>${when(x.mtimeMs)}</i><em>${fmt(x.duration)}</em><em>${size(x.size)}</em></button>`
				})}</div>${rest5 ? html`<button className="bcbtn ghost sm vemo" aria-expanded=${rest5 === 'open' ? 'true' : 'false'} disabled=${rest5 === 'busy'} onClick=${allRecent}>${rest5 === 'busy' ? 'Читаю…' : rest5 === 'open' ? 'Свернуть' : rest5 === 'shut' ? 'Показать остальные · ' + (recent.length - RECENT) : 'Показать остальные'}</button>` : null}</div>` : recent ? html`<p className="venone">В папке «Видео» записей за месяц нет. Файл из другого места — кнопкой «Открыть файл».</p>` : null}
			</div>`

			var ci = curI.current, cur = P.segs[ci], sm = small(), dif = differ(), rest = left(), force = must(), pk = P.pick && cover(P.pick), offN = P.segs.filter(function (s) { return s.off }).length, lone = kept() < 2
			var cr0 = x0 && crop(x0.c), box0 = x0 && { width: 'min(100cqw,' + x0.c.w / x0.c.h * 100 + 'cqh)', aspectRatio: x0.c.w + '/' + x0.c.h }, shp = shape()
			var gap = Math.max.apply(null, P.clips.map(function (c) { return c.gap })), two2 = P.clips.some(function (c) { return c.audio > 1 }), snd = P.clips.some(function (c) { return c.audio })
			var busy = P.busy, lock = !!busy, X = function (T) { return (toU(T, PC) - V0) / span * 100 }, marks = [], ticks = []
			P.clips.forEach(function (c) { marksOf(c).forEach(function (m) { var T = S[c.id] + m.t, x = at(T); if (x && x.i >= 0 && P.segs[x.i].off && !DRAG) return; marks.push({ T: T, U: toU(T, PC), l: m.label, c: c, m: m }) }) })
			var look = P.look, looked = P.clips.some(function (c) { return c.found }), notes = P.clips.map(function (c) { return c.found && c.note }).filter(Boolean).join('; ')
			var stp = STEPS.filter(function (x) { return span / x <= 9 })[0] || 7200
			for (var q = Math.ceil(V0 / stp - 1e-6) * stp; q <= V1; q += stp) ticks.push(q)
			var shown = function (T) { T = toU(T, PC); return T >= V0 - 1e-6 && T <= V1 + 1e-6 }
			// стыки: здесь убрано — значок, которым можно вернуть
			var gaps = [], keptN = 0, num0 = 0
			P.segs.forEach(function (x, k) {
				if (!x.off) { keptN++; if (k <= ci) num0 = keptN; return }
				var g = gaps[gaps.length - 1], u = toU(S[x.c] + x.a, PC); if (g && g.last === k - 1) { g.list.push(k); g.len += x.b - x.a; g.last = k } else gaps.push({ list: [k], last: k, len: x.b - x.a, u: u })
			})
			if (DRAG) gaps = []
			// пока тянут мышью, строки не пересчитываются: картинка и плашки не прыгают под рукой
			var dg = dragRef.current && dragRef.current.cv && dragRef.current.moved || cvDrag.current && cvDrag.current.moved, lanes = dg && laneRef.current ? { n: laneRef.current.n, list: laneRef.current.list.map(function (L) { return { v: cover(L.v.n), i: L.i } }).filter(function (L) { return L.v }) } : (laneRef.current = rows(S))
			var plan0 = help === 'around' ? around() : null, comp = P.small || force, pr = sm ? press() : null
			/** Куда выложить: сайт открывается в браузере, видео Protocol сам никуда не отправляет. */
			function goLink(u) { if (api.openExternal) api.openExternal(u) }
			function addLink() {
				var u = lkRef.current, n = lnRef.current, x = link(u.value, n.value)
				if (!x) { setBadLink(true); u.focus(); return }
				if (myLinks.some(function (y) { return y.u === x.u })) { toast('Такая кнопка уже есть'); u.focus(); return }
				var l = myLinks.concat([x]); write('lumenVideoLinks', l); setMyLinks(l); setHelp(cols2 ? false : 'link')
			}
			var linkBtns = html`<button className="velk" title="Открыть загрузку на YouTube в браузере" onClick=${function () { goLink('https://www.youtube.com/upload') }}>${ic('yt', 14)}<s>YouTube</s></button>${myLinks.map(function (x) { return html`<span key=${x.u} className="velk"><button title=${'Открыть в браузере: ' + x.u} onClick=${function () { goLink(x.u) }}>${ic('ext', 12)}<s>${x.n}</s></button><button className="x" aria-label=${'Убрать кнопку «' + x.n + '»'} title="Убрать кнопку" onClick=${function () { var l = myLinks.filter(function (y) { return y !== x }); write('lumenVideoLinks', l); setMyLinks(l) }}>${ic('x', 9)}</button></span>` })}`
			var linkKey = function (e) { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); addLink() } }
			var linkForm = html`<label>Ссылка<input ref=${lkRef} autoFocus aria-label="Ссылка" placeholder="forum.example.com" maxLength="2000" spellCheck="false" className=${badLink ? 'bad' : ''} onInput=${function () { if (badLink) setBadLink(false) }} onKeyDown=${linkKey} /></label>
				${badLink ? html`<em>Не похоже на ссылку. Скопируйте её из браузера целиком.</em>` : null}
				<label>Название кнопки<input ref=${lnRef} aria-label="Название кнопки" placeholder="Можно не писать" maxLength="30" spellCheck="false" onKeyDown=${linkKey} /></label><button className="cxdone" onClick=${addLink}>${ic('plus', 13)}Добавить кнопку</button>`
			var openAdd = function () { setBadLink(false); setHelp(help === 'linkadd' ? false : 'linkadd') }
			var addBtn = myLinks.length < LINKS ? html`<button className=${'velk add' + (help === 'linkadd' ? ' on' : '')} aria-label="Своя ссылка" title="Добавить кнопку со своей ссылкой" aria-expanded=${help === 'linkadd'} onClick=${openAdd}>${ic('plus', 12)}${cols2 && myLinks.length ? null : html`<s>Своя ссылка</s>`}</button>` : null
			var askFind = function () { if (cols2) { setHelp(false); setSeek(!seekOn) } else setHelp(help === 'find' ? false : 'find') }, askOn = LK && (cols2 ? seekOn : help === 'find')
			var askTop = !askOn ? null : html`<p>Protocol прослушает ролик и прочитает в нём чат игры, а наручники, права, обыск и названные статьи отметит на полосе. Всё — на этом ПК. Это подсказки: перед отправкой проверьте.</p>
							<label><span>Ник того, кто записывал</span><input value=${LK.nick} maxLength="40" spellCheck="false" placeholder="Lee Meller" onInput=${function (e) { LK.setNick(e.target.value) }} onChange=${function () {}} onKeyDown=${function (e) { if (e.key === 'Escape') return; e.stopPropagation(); if (e.key === 'Enter' && LK.find) hunt() }} />${/[а-яё]/i.test(LK.nick) ? html`<i className="warn">В чате имена латиницей — впишите так же, как там: Имя Фамилия.</i>`
								: nickIs(LK.nick) ? html`<i className="ok">Ник сохранён — в следующий раз вписывать не нужно.</i>`
								: html`<i className="warn"><b>Без ника возможны ошибки.</b> Действия другого офицера рядом могут попасть в отметки, а часть ваших — нет.</i>`}</label>
							<p>Законы и порядок — сервера <b>${LK.server}</b>, он выбран в Protocol.${LK.speech ? '' : ' Распознавание речи не скачано (вкладка Bodycam) — найдётся только то, что видно в чате.'}</p>`
			var askGo = !askOn ? null : html`<button className="cxghost" title="Поставить момент туда, где ползунок (N)" onClick=${mark}>${ic('plus', 13)}Отметить самому</button><button className="cxdone" disabled=${!LK.find} onClick=${hunt}>${ic('find', 14)}${LK.find ? 'Найти' : 'Законы загружаются…'}</button>`
			var ask = askOn && !cols2 ? html`<div className="vekeys vefind"><b>Найти моменты задержания</b>${askTop}<div className="vefgo two">${askGo}</div></div>` : null
			var tools = html`<span className="vepx">${[['hide', 'Замазать', 'Замазать чат, ник или номер — на всём ролике или на его части', 'hide'], ['text', 'Подпись', 'Подпись на картинке — с места ползунка', 'cap'], ['zoom', 'Приблизить', 'Показать часть картинки крупно — с места ползунка', 'find']].map(function (b) { return html`<button key=${b[0]} className=${'veib ' + b[0] + (P.draw === b[0] ? ' on' : '')} disabled=${lock || vErr} title=${b[2]} aria-label=${b[1]} aria-pressed=${P.draw === b[0]} onClick=${function () { if (b[0] === 'text') { caption(); return } halt(); set({ draw: P.draw === b[0] ? false : b[0], pick: 0 }) }}>${ic(b[3], 16)}<span>${b[1]}</span></button>` })}</span>`
			var CV = !pk ? null : { inp: pk.k === 'text' ? html`<input key=${'t' + pk.n} className="vect" autoFocus aria-label="Текст подписи" placeholder="Текст подписи" maxLength="120" disabled=${lock} value=${pk.t} onFocus=${function () { typed.current = false }} onInput=${function (e) { if (!typed.current) { typed.current = true; if (pk.t) remember() } setCover(pk.n, { t: e.target.value }) }} onChange=${function () {}} onKeyDown=${function (e) { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.nativeEvent.stopImmediatePropagation(); set({ pick: 0 }) } }} />` : null,
				a: html`<${Time} key=${'ca' + pk.n} label=${NAME[pk.k || ''] + ' с'} disabled=${lock} value=${toU(S[pk.c] + pk.a, PC)} on=${function (v) { coverEdge(pk.n, 'a', toT(v) - S[pk.c]) }} step=${function (v, d) { v = toT(v); var c = clip(pk.c); coverEdge(pk.n, 'a', c.pts[Math.max(0, floor(c.pts, v - S[pk.c]) + d)]) }} />`,
				b: html`<${Time} key=${'cb' + pk.n} label=${NAME[pk.k || ''] + ' по'} disabled=${lock} value=${toU(S[pk.c] + pk.b, PC)} on=${function (v) { coverEdge(pk.n, 'b', toT(v) - S[pk.c]) }} step=${function (v, d) { v = toT(v); var c = clip(pk.c), k = (v - S[pk.c] >= c.duration - 5e-4 ? c.pts.length : floor(c.pts, v - S[pk.c])) + d; coverEdge(pk.n, 'b', k >= c.pts.length ? c.duration : c.pts[Math.max(1, k)]) }} />`,
				from: html`<button className="veib2" aria-label="Отсюда" title="Отсюда — с места ползунка" disabled=${lock || !x0 || x0.c.id !== pk.c} onClick=${function () { coverEdge(pk.n, 'a', at(P.cur).t) }}>${ic('from', 13)}<span className="ve2">Отсюда</span></button>`,
				to: html`<button className="veib2" aria-label="Досюда" title="Досюда — до места ползунка" disabled=${lock || !x0 || x0.c.id !== pk.c} onClick=${function () { coverEdge(pk.n, 'b', at(P.cur).t) }}>${ic('to', 13)}<span className="ve2">Досюда</span></button>`,
				whole: html`<button className="veib2 txt whole" title="На всём ролике" disabled=${lock || !pk.a && pk.b >= clip(pk.c).duration - 1e-3} onClick=${function () { remember(); setCover(pk.n, { a: 0, b: clip(pk.c).duration }) }}>Весь ролик</button>`,
				look: pk.k ? null : html`<button className="veib2 txt look" title=${pk.blur ? 'Закрасить сплошным чёрным вместо размытия' : 'Размыть вместо чёрного'} disabled=${lock} onClick=${function () { remember(); setCover(pk.n, { blur: !pk.blur }) }}>${pk.blur ? html`<span className="ve9">Сделать чёрным</span><span className="ve8">Чёрным</span>` : 'Размыть'}</button>`,
				del: html`<button className="veib2" aria-label="Убрать с картинки" title="Убрать (Delete)" disabled=${lock} onClick=${function () { uncover(pk.n) }}>${ic('trash', 13)}<span className="ve2">Убрать</span></button>`,
				ok: html`<button className="veib2" aria-label="Готово" title="Готово (Esc)" onClick=${function () { set({ pick: 0 }) }}>${ic('check', 14)}<span className="vel">Готово</span></button>` }
			/** Справа: настройки места на картинке — вместо моментов, пока его правят. */
			function setting() {
				return html`<div className=${'vecard veset cov ' + (pk.k || 'hide') + (P.wink === pk.n ? ' wink' + pk.n % 2 : '')}><b>${NAME[pk.k || '']}</b>${CV.inp}
					<p><span>с</span>${CV.a}${CV.from}</p><p><span>по</span>${CV.b}${CV.to}</p>
					${CV.whole}${CV.look}<div className="vefoot">${CV.del}${CV.ok}</div></div>`
			}
			/** Справа: «Найти моменты» — на месте списка, а не окошком поверх. */
			function asking() {
				return html`<div className="vecard vefnd vefind veask"><div className="vehead2"><span className="vebdg">${ic('find', 14)}</span><b>Найти моменты задержания</b><button className="veib2" aria-label="Закрыть поиск" title="Назад к моментам (Esc)" onClick=${function () { setSeek(false) }}>${ic('x', 13)}</button></div>
					<div className="veaskb">${askTop}</div><div className="vefgo">${askGo}</div></div>`
			}
			/** Справа: моменты списком. */
			function moments() {
				return html`<div className="vecard vefnd"><div className="vehead2"><span className="vebdg">${ic('flag', 14)}</span><b>${marks.length ? html`Моменты<i> · ${marks.length}</i>` : looked ? 'Моментов не нашлось' : 'Моменты'}</b>
						${!looked ? null : html`<button className="veib2" disabled=${lock} title="Убрать найденные отметки. Вернуть — Ctrl+Z" aria-label="Убрать найденные отметки" onClick=${function () { remember(true); P.clips.forEach(function (c) { delete c.found }); set({}) }}>${ic('trash', 13)}</button>`}
						${LK && (marks.length || looked) ? html`<button className="veib2" disabled=${lock} aria-label="Найти моменты" title="Найти моменты: наручники, права, обыск, названные статьи" onClick=${askFind}>${ic('find', 13)}</button>` : null}
						${marks.length ? html`<button className="veib2 veadd" disabled=${lock} title="Отметить место под ползунком (N)" aria-label="Добавить момент" onClick=${mark}>${ic('plus', 13)}</button>` : null}</div>
					${notes && !marks.length ? html`<em title=${notes}>${notes}</em>` : null}
					${marks.length ? html`<div className="velist">${notes ? html`<em>${notes}</em>` : null}${marks.map(function (m, i) { return html`<span key=${m.c.id + ':' + m.m.t + m.l} data-mk=${i}><button title=${m.l + ' — перейти к этому месту'} onClick=${function () { halt(); seek(m.T) }}><i>${fmt(Math.floor(m.U))}</i><s>${m.l}</s></button><button className="ed" disabled=${lock} aria-label=${'Исправить отметку «' + m.l + '»'} title="Исправить название или время" onClick=${function () { halt(); seek(m.T); openMark(m.c.id, m.m) }}>${ic('pen', 11)}</button><button className="x" disabled=${lock} aria-label=${'Убрать отметку «' + m.l + '»'} title="Убрать отметку. Вернуть — Ctrl+Z" onClick=${function () { unmark(m.c, m.m) }}>${ic('x', 10)}</button></span>` })}</div>`
						: html`<div className="venomk"><p>${looked ? 'Отметьте сами: ползунок на место и «＋» или клавиша N.' : 'Отметьте важное — и соберите из этого короткий ролик.'}</p>
							${LK && !looked ? html`<button className="cxghost main" disabled=${lock} onClick=${askFind}>${ic('find', 13)}Найти моменты</button>` : null}<button className="cxghost" disabled=${lock} onClick=${mark}>${ic('plus', 13)}Отметить самому</button><p className="tipr" title="Правой кнопкой мыши — на полосе, картинке или отметке">${ic('mouse', 15)}<span>Правая кнопка — быстрые действия</span></p></div>`}
					${marks.length ? html`<div className="vefoot">${marks.length ? html`<span className="vekw"><button className=${'cxghost' + (help === 'around' ? ' on' : '')} disabled=${lock} aria-label="Собрать ролик" aria-expanded=${help === 'around'} title="Оставить только отмеченные моменты — короткий ролик" onClick=${function () { setHelp(help === 'around' ? false : 'around') }}>${ic('cut', 13)}<span className="vel">Собрать ролик</span></button>
							${help === 'around' ? html`<div className="vekeys vefind vearo"><b>Короткий ролик из моментов</b>
								<p>Останутся отмеченные места, остальное уберётся. Лишнюю отметку сначала закройте крестиком.</p>
								${pick('b', 'До момента', 30)}${pick('a', 'После него', 60)}
								<div className="vefgo"><i>${plan0.n ? html`Получится <b>${fmt(plan0.len)}</b> из ${fmt(all)}` : 'Все отметки — в убранных кусках.'}</i><button className="cxdone" disabled=${!plan0.n} onClick=${doGather}>${ic('cut', 14)}Собрать</button></div></div>` : null}</span>` : null}
						${marks.length ? html`<button className="cxghost" title="Скопировать тайм-коды — уже с учётом вырезанного" aria-label="Скопировать тайм-коды" onClick=${function () { var t = codes(); if (!t) { toast('Все отметки — в убранных кусках'); return } (props.copy || function () { return Promise.reject() })(t).then(function () { toast('Тайм-коды скопированы') }).catch(function () { toast('Windows не дала скопировать') }) }}>${ic('copy', 13)}<span className="vel">Тайм-коды</span></button>` : null}</div>` : null}</div>`
			}
			return html`<div className=${'vep' + (cols2 ? ' two' : '') + (cols2 && pk ? ' edit' : '') + (cols2 && askOn && !pk && !look && !P.mk ? ' ask' : '')} ref=${vepRef} data-noappear onContextMenu=${menu} onDragOver=${hover} onDrop=${dropped}>
				<div className="vehd"><label className="vetitle" title="Название — так будет называться новый файл">${ic('pen', 13)}<input aria-label="Название видео" placeholder="Название видео" maxLength="120" spellCheck="false" value=${P.title} disabled=${lock} onInput=${function (e) { set({ title: e.target.value, done: null }) }} onChange=${function () {}} onKeyDown=${function (e) { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.nativeEvent.stopImmediatePropagation(); e.target.blur() } }} /></label>
					${LK && !cols2 ? html`<span className="vekw st"><button className=${'cxghost' + (help === 'find' ? ' on' : '')} disabled=${lock || !!look} aria-expanded=${help === 'find'} title="Наручники, права, обыск, названные статьи — отметками на полосе" onClick=${askFind}>${ic('find', 13)}Найти моменты</button>${ask}</span>` : null}
					<button className="cxghost" disabled=${lock || P.opening || P.clips.length > 9} title="Второй ролик встанет после первого" aria-label="Добавить ролик" onClick=${function () { open(api, { pick: true }) }}>${ic('plus', 13)}<span className="vel">Добавить ролик</span></button>
					${props.onWide ? html`<button className=${'cxghost' + (props.wide ? ' on' : '')} aria-label=${props.wide ? 'Обычный размер' : 'Развернуть'} aria-pressed=${!!props.wide} title=${props.wide ? 'Вернуть обычный размер окна и боковую панель' : 'Protocol на весь экран, без боковой панели — удобнее монтировать'} onClick=${function () { props.onWide(!props.wide) }}>${ic(props.wide ? 'unfull' : 'full', 13)}<span className="vel">${props.wide ? 'Обычный размер' : 'Развернуть'}</span></button>` : null}
					<button className="cxghost del" disabled=${lock} title="Закрыть это видео и открыть другое" onClick=${function () { halt(); if (props.wide) props.onWide(false); clear(api) }}>${ic('x', 13)}Закрыть</button></div>
				<div className="veduo"><div className="vemain">
				<div className=${'vestage' + (full ? ' full' : '') + (full && !over && playing ? ' hush' : '')} ref=${stageRef} onPointerMove=${wake}>
					<div className=${'vepic' + (P.draw ? ' draw' : cr0 ? ' pan' : '')} onPointerDown=${pDown} onPointerMove=${pMove} onPointerUp=${pUp} onPointerCancel=${pUp} onClick=${function () { if (panned.current) { panned.current = false; return } if (P.draw) return; if (P.pick) set({ pick: 0 }); else play() }} onDoubleClick=${function () { if (!P.draw && !P.pick) screen() }}><video ref=${vRef} preload="auto" onLoadedMetadata=${loaded} onSeeked=${seeked} onError=${function () { if (vRef.current && vRef.current.getAttribute('src')) { wantRef.current = null; setVErr(true) } }}></video>
						${vErr ? html`<p className="venov">Это видео Protocol показать не может, но разрезать и сохранить — да.</p>` : null}
						${cr0 ? html`<div className=${'vecrop' + (playing ? ' play' : '')} style=${box0}><i style=${{ left: cr0.x * 100 + '%', top: cr0.y * 100 + '%', width: cr0.w * 100 + '%', height: cr0.h * 100 + '%' }}></i></div>` : null}
						${x0 ? html`<div className="vecv" ref=${covRef} style=${box0} onPointerDown=${cDown} onPointerMove=${cMove} onPointerUp=${cUp} onPointerCancel=${cUp} onClick=${function (e) { e.stopPropagation() }} onDoubleClick=${function (e) { e.stopPropagation() }}>
							${P.covers.filter(function (v) { return v.c === x0.c.id }).map(function (v) { var q = v.k === 'text' && cr0 || FULL; return html`<div key=${v.n} data-n=${v.n} className=${'vecov' + (v.k ? ' ' + v.k : v.blur ? ' blur' : '') + (v.n === P.pick ? ' on' : '')} title=${NAME[v.k || ''] + ': потяните, чтобы подвинуть'} style=${{ left: (q.x + v.x * q.w) * 100 + '%', top: (q.y + v.y * q.h) * 100 + '%', width: v.w * q.w * 100 + '%', height: v.h * q.h * 100 + '%' }}>${v.k === 'text' ? html`<${Cap} t=${v.t} w=${Math.round(v.w * 1600)} h=${Math.round(v.h * 1600 * x0.c.h * q.h / x0.c.w / q.w)} />` : null}${v.n === P.pick ? ['nw', 'ne', 'sw', 'se'].map(function (k) { return html`<u key=${k} data-k=${k}></u>` }) : null}</div>` })}</div>` : null}
						${x0 ? html`<div className="vezm" style=${box0}><canvas ref=${zmRef} style=${{ left: (cr0 || FULL).x * 100 + '%', top: (cr0 || FULL).y * 100 + '%', width: (cr0 || FULL).w * 100 + '%', height: (cr0 || FULL).h * 100 + '%', display: 'none' }}></canvas></div>` : null}
						${P.draw ? html`<span className="vecvh">${P.draw === 'zoom' ? 'Обведите мышью то, что приблизить' : 'Обведите мышью то, что закрыть'}<i>Esc — отмена</i></span>` : null}
						</div>
					${full ? html`<div className="vefsbar" onPointerDown=${function (e) { var r = e.currentTarget.getBoundingClientRect(); halt(); seek(toT((e.clientX - r.left) / r.width * L)) }}><i ref=${fsRef} style=${{ width: toU(P.cur, PC) / L * 100 + '%' }}></i></div>` : null}
					<div className="veplr">
						<button className="veib" aria-label="Кадр назад" title="Кадр назад ( < )" onClick=${function () { step(-1) }}>${ic('prev', 16)}</button>
						<button className="veplay" aria-label=${playing ? 'Пауза' : 'Смотреть'} title=${(playing ? 'Пауза' : 'Смотреть, что останется') + ' (Пробел)'} onClick=${play}>${ic(playing ? 'pause' : 'play', 16)}</button>
						<button className="veib" aria-label="Кадр вперёд" title="Кадр вперёд ( > )" onClick=${function () { step(1) }}>${ic('next', 16)}</button>
						<span className="vetime"><${Time} big r=${timeRef} label="Место в видео" live=${function () { return toU(P.cur) }} on=${function (v) { halt(); seek(toT(v)) }} step=${function (v, d) { step(d) }} /><i> / ${fmt(PC.len, 3)}</i></span>
						<span className="vesp"></span>
						${cols2 ? null : tools}
						<button className="veib" aria-label=${P.vol ? 'Выключить звук просмотра' : 'Включить звук просмотра'} title="Звук просмотра (M) — на сохранённый файл не влияет" onClick=${function () { set({ vol: P.vol ? 0 : 1 }) }}>${ic(P.vol ? 'vol' : 'novol', 17)}</button>
						<input className="vevol" type="range" min="0" max="1" step="0.05" aria-label="Громкость просмотра" value=${P.vol} style=${{ '--p': P.vol * 100 + '%' }} onInput=${function (e) { set({ vol: +e.target.value }) }} onChange=${function () {}} onKeyDown=${function (e) { e.stopPropagation() }} />
						<button className="veib txt" title="Скорость просмотра — на сохранённый файл не влияет" onClick=${function () { set({ rate: SPEEDS[(SPEEDS.indexOf(P.rate) + 1) % SPEEDS.length] }) }}>${String(P.rate).replace('.', ',')}×</button>
						<button className="veib" aria-label="Сохранить кадр картинкой" title="Сохранить этот кадр картинкой" disabled=${lock || !!look} onClick=${shot}>${ic('shot', 17)}</button>
						<button className="veib" aria-label=${full ? 'Выйти из полного экрана' : 'На весь экран'} title=${full ? 'Выйти из полного экрана (Esc)' : 'На весь экран (F или двойной щелчок)'} onClick=${screen}>${ic(full ? 'unfull' : 'full', 16)}</button>
					</div>
				</div>
				${P.clips.length > 1 ? html`<div className="veclips">${P.clips.map(function (c, i) { return html`<span key=${c.id} title=${c.name}>${i ? html`<button aria-label="Поставить раньше" title="Поставить раньше" disabled=${lock} onClick=${function () { first(c.id) }}>${ic('left', 11)}</button>` : null}<b>${i + 1}. ${c.name}</b><button aria-label="Убрать ролик" title="Убрать ролик" disabled=${lock} onClick=${function () { drop(api, c.id) }}>${ic('x', 11)}</button></span>` })}</div>` : null}
				<div className=${'vepc' + (pk && !cols2 ? ' cov ' + (pk.k || 'hide') + (P.wink === pk.n ? ' wink' + pk.n % 2 : '') : '')}>
					${pk && !cols2 ? html`<b>${NAME[pk.k || '']}</b>${CV.inp}<span className="vel">с</span>${CV.a}<span className="vel">по</span>${CV.b}${CV.from}${CV.to}${CV.whole}${CV.look}${CV.del}${CV.ok}`
					: cur ? html`<b>${keptN > 1 ? 'Кусок ' + num0 + ' из ' + keptN : P.segs.length > 1 ? 'Кусок' : 'Весь ролик'}</b>
						<span title="Время в исходной записи">${P.segs.length > 1 ? html`<span className="vel">в записи </span>` : null}с</span><${Time} key=${'a' + P.n} label="Начало куска" disabled=${lock} value=${cur.a} on=${function (v) { setEdge(ci, 'a', v) }} step=${function (v, d) { var c = clip(cur.c); setEdge(ci, 'a', c.pts[Math.max(0, Math.min(c.pts.length - 1, floor(c.pts, v) + d))]) }} />
						<span>по</span><${Time} key=${'b' + P.n} label="Конец куска" disabled=${lock} value=${cur.b} on=${function (v) { setEdge(ci, 'b', v) }} step=${function (v, d) { var c = clip(cur.c), k = v >= c.duration - 5e-4 ? c.pts.length : floor(c.pts, v); k += d; setEdge(ci, 'b', k >= c.pts.length ? c.duration : c.pts[Math.max(1, k)]) }} />
						<span className="veln">длина ${fmt(cur.b - cur.a, 3)}</span>` : null}
					<span className="vesp"></span>
					<button className="veib2 vz" aria-label="Дальше" title="Полоса дальше (колесо мыши)" disabled=${!P.view} onClick=${function () { zoom(1.8) }}>${ic('minus', 13)}</button>
					<button className="veib2 vz" aria-label="Ближе" title="Полоса ближе (колесо мыши) — до отдельных кадров" onClick=${function () { zoom(0.55) }}>${ic('plus', 13)}</button>
					<button className="veib2 vz txt" title="Показать весь ролик" disabled=${!P.view} onClick=${function () { set({ view: null }) }}>Всё</button>
				</div>
				<div className=${'vebar' + (busy ? ' lock' : '')} style=${{ '--ln': lanes.n }} ref=${barRef} onPointerDown=${down} onPointerMove=${function (e) { move(e); tip() }} onPointerUp=${up} onPointerCancel=${up} role="slider" aria-label="Место в видео" aria-valuemin="0" aria-valuemax=${Math.round(L)} aria-valuenow=${Math.round(toU(P.cur, PC))}>
					<div className="verul">${ticks.map(function (T) { return html`<span key=${T.toFixed(3)} style=${{ left: (T - V0) / span * 100 + '%' }}>${fmt(T, stp < 1 ? 3 : 0).replace(/(\.\d\d)0$/, '$1')}</span>` })}</div>
					<div className="vetrk"><canvas ref=${cvRef}></canvas>
						${PC.map(function (s) {
							var i = s.i, a = s.u, b = s.u + s.b - s.a; if (b < V0 || a > V1) return null
							var here = i === ci, wide = (b - a) / span
							return html`<span key=${'s' + i + (s.off ? ':' + s.a : '')} className=${'veseg' + (s.off ? ' off' : '') + (here && !s.off ? ' cur' : '')} style=${{ left: (a - V0) / span * 100 + '%', width: wide * 100 + '%' }}>
								${wide > 0.07 ? html`<i>${fmt(s.b - s.a, s.b - s.a < 10 ? 3 : 0)}</i>` : null}
								${wide > 0.02 && !s.off ? html`<u data-edge="a" data-i=${i} title="Потяните — начало куска"></u><u data-edge="b" data-i=${i} title="Потяните — конец куска"></u>` : null}</span>` })}</div>
					${lanes.list.map(function (L) { var v = L.v, a = S[v.c] + v.a, b = S[v.c] + v.b, ua = toU(a, PC), ub = toU(b, PC); return ub <= V0 || ua >= V1 || ub - ua < 1e-3 ? null : html`<span key=${'c' + v.n} data-cv=${v.n} className=${'vecvb ' + (v.k || 'hide') + (v.n === P.pick ? ' on' : '')} title=${NAME[v.k || ''] + (v.t ? ' «' + v.t + '»' : '') + ': ' + fmt(ua) + ' — ' + fmt(ub) + '. Потяните — подвинуть, за край — длиннее или короче'} style=${{ '--i': L.i, left: Math.max(0, X(a)) + '%', width: Math.min(100, X(b)) - Math.max(0, X(a)) + '%' }}><u data-s="a"></u><i>${v.t || NAME[v.k || '']}</i><u data-s="b"></u></span>` })}
					${marks.map(function (m, i) { return shown(m.T) ? html`<span key=${'m' + i} data-mk=${i} className=${'vemk' + (P.mk && P.mk.m === m.m ? ' on' : '')} title=${fmt(m.U) + ' — ' + m.l + '. Потяните — подвинуть'} style=${{ left: X(m.T) + '%' }}></span>` : null })}
					${gaps.map(function (g) { return g.u < V0 - 1e-6 || g.u > V1 + 1e-6 ? null : html`<button key=${'g' + g.list[0]} type="button" className="vegap" disabled=${lock} aria-label=${'Здесь убрано ' + fmt(g.len) + ' — вернуть'} title=${'Здесь убрано ' + fmt(g.len) + '. Нажмите, чтобы вернуть'} style=${{ left: 'clamp(9px,' + (g.u - V0) / span * 100 + '%,calc(100% - 9px))' }} onClick=${function (e) { var q = e.currentTarget.getBoundingClientRect(); setCtx({ x: q.left, y: q.top, on: 'gap', list: g.list, len: g.len }) }}>${ic('cut', 10)}</button>` })}
					<span className="veghost" ref=${ghostRef}></span>
					<span className="vehead" ref=${headRef} style=${{ left: X(P.cur) + '%', display: shown(P.cur) ? '' : 'none' }}></span>
				</div>
				${P.view ? html`<div className="vescr" onPointerDown=${function (e) { var el = e.currentTarget, r = el.getBoundingClientRect(), go = function (ev) { var z = P.view ? P.view[1] - P.view[0] : L, a = Math.max(0, Math.min((ev.clientX - r.left) / r.width * L - z / 2, L - z)); if (P.view) set({ view: [a, a + z] }) }; try { el.setPointerCapture(e.pointerId) } catch (x) {} go(e); el.onpointermove = go; el.onpointerup = el.onpointercancel = function () { el.onpointermove = null } }}><i style=${{ left: V0 / L * 100 + '%', width: Math.max(2, span / L * 100) + '%' }}></i></div>` : null}
				<div className="vectl">
					<button className="cxghost cutb" disabled=${lock} title="Разрезать там, где ползунок (S)" onClick=${doSplit}>${ic('cut', 14)}Разрезать</button>
					<button className="cxghost del" disabled=${lock || !cur || lone} title=${lone ? 'Сначала разрежьте видео или потяните за край полосы' : 'Убрать кусок под ползунком (Delete)'} onClick=${doOff}>${ic('trash', 14)}<span>Убрать<em className="vel"> кусок</em></span></button>
					<button className="cxghost" disabled=${lock} title="Начать отсюда: убрать всё, что до ползунка (I)" onClick=${function () { doTrim(false) }}>${ic('from', 14)}<span className="vel">Начать отсюда</span></button>
					<button className="cxghost" disabled=${lock} title="Закончить здесь: убрать всё, что после ползунка (O)" onClick=${function () { doTrim(true) }}>${ic('to', 14)}<span className="vel">Закончить здесь</span></button>
					<span className="vesp"></span>
					<button className="cxghost" disabled=${lock || !P.hist.length} title="Отменить (Ctrl+Z)" aria-label="Отменить" onClick=${undo}>${ic('back', 14)}</button>
					<button className="cxghost" disabled=${lock || !P.redo.length} title="Повторить (Ctrl+Y)" aria-label="Повторить" onClick=${redo}>${ic('fwd', 14)}</button>
					${cols2 ? null : html`<span className="vekw"><button className=${'cxghost' + (help === 'link' ? ' on' : '')} title="Куда выложить: YouTube и свои ссылки" aria-label="Куда выложить" aria-expanded=${help === 'link' || help === 'linkadd'} onClick=${function () { setHelp(help === 'link' || help === 'linkadd' ? false : 'link') }}>${ic('ext', 14)}</button>
						${help === 'link' ? html`<div className="vekeys velkf"><b>Куда выложить</b><div className="velks">${linkBtns}${addBtn}</div></div>` : help === 'linkadd' ? html`<div className="vekeys velkf"><b>Кнопка со своей ссылкой</b>${linkForm}</div>` : null}</span>`}
					<span className="vekw"><button className=${'cxghost' + (help === 'keys' ? ' on' : '')} title="Клавиши" aria-label="Клавиши" aria-expanded=${help === 'keys'} onClick=${function () { setHelp(help === 'keys' ? false : 'keys') }}>${ic('keys', 15)}</button>
						${help === 'keys' ? html`<div className="vekeys" onClick=${function () { setHelp(false) }}>${KEYS.map(function (k) { return html`<p key=${k[0]}><kbd>${k[0]}</kbd><span>${k[1]}</span></p>` })}</div>` : null}</span>
				</div>
				</div>
				<aside className="veside">
					${cols2 ? html`${tools}${pk ? setting() : look ? html`<div className="vecard vefnd look"><b>Ищу моменты</b><span>${[look.snd == null ? '' : 'речь ' + Math.floor(look.snd * 100) + ' %', look.pic == null ? '' : 'чат ' + Math.floor(look.pic * 100) + ' %'].filter(Boolean).join(' · ') || 'открываю ролик…'}</span>
						<span className="vefbar"><i style=${{ width: ((look.snd == null ? look.pic || 0 : look.pic == null ? look.snd : (look.snd + look.pic) / 2)) * 100 + '%' }}></i></span><button className="cxghost" onClick=${function () { api.videoCancel() }}>Отменить</button></div>` : P.mk ? marking() : askOn ? asking() : moments()}` : look ? html`<div className="vefnd"><b>Ищу моменты</b><span>${[look.snd == null ? '' : 'речь ' + Math.floor(look.snd * 100) + ' %', look.pic == null ? '' : 'чат ' + Math.floor(look.pic * 100) + ' %'].filter(Boolean).join(' · ') || 'открываю ролик…'}</span>
						<span className="vefbar"><i style=${{ width: ((look.snd == null ? look.pic || 0 : look.pic == null ? look.snd : (look.snd + look.pic) / 2)) * 100 + '%' }}></i></span><button className="cxghost" onClick=${function () { api.videoCancel() }}>Отменить</button></div>`
				: P.mk ? marking() : looked || marks.length ? html`<div className="vefnd"><b>${marks.length ? 'Моменты · ' + marks.length : 'Моментов не нашлось'}</b><button className="veib2 veadd" disabled=${lock} title="Отметить место под ползунком (N)" aria-label="Добавить момент" onClick=${mark}>${ic('plus', 13)}${marks.length ? null : html`<span>Отметить самому</span>`}</button>${notes && !marks.length ? html`<em title=${notes}>${notes}</em>` : null}
						<${Row}>${notes && marks.length ? html`<em key="note" title=${notes}>${notes}</em>` : null}${marks.map(function (m, i) { return html`<span key=${m.c.id + ':' + m.m.t + m.l} data-mk=${i}><button title=${m.l + ' — перейти к этому месту'} onClick=${function () { halt(); seek(m.T) }}><i>${fmt(Math.floor(m.U))}</i><s>${m.l}</s></button><button className="ed" disabled=${lock} aria-label=${'Исправить отметку «' + m.l + '»'} title="Исправить название или время" onClick=${function () { halt(); seek(m.T); openMark(m.c.id, m.m) }}>${ic('pen', 11)}</button><button className="x" disabled=${lock} aria-label=${'Убрать отметку «' + m.l + '»'} title="Убрать отметку. Вернуть — Ctrl+Z" onClick=${function () { unmark(m.c, m.m) }}>${ic('x', 10)}</button></span>` })}<//>
						${marks.length ? html`<span className="vekw"><button className=${'cxghost' + (help === 'around' ? ' on' : '')} disabled=${lock} aria-label="Собрать ролик" aria-expanded=${help === 'around'} title="Оставить только отмеченные моменты — короткий ролик" onClick=${function () { setHelp(help === 'around' ? false : 'around') }}>${ic('cut', 13)}<span className="vel">Собрать ролик</span></button>
							${help === 'around' ? html`<div className="vekeys vefind vearo"><b>Короткий ролик из моментов</b>
								<p>Останутся отмеченные места, остальное уберётся. Лишнюю отметку сначала закройте крестиком.</p>
								${pick('b', 'До момента', 30)}${pick('a', 'После него', 60)}
								<div className="vefgo"><i>${plan0.n ? html`Получится <b>${fmt(plan0.len)}</b> из ${fmt(all)}` : 'Все отметки — в убранных кусках.'}</i><button className="cxdone" disabled=${!plan0.n} onClick=${doGather}>${ic('cut', 14)}Собрать</button></div></div>` : null}</span>` : null}
						${marks.length ? html`<button className="cxghost" title="Скопировать тайм-коды — уже с учётом вырезанного" aria-label="Скопировать тайм-коды" onClick=${function () { var t = codes(); if (!t) { toast('Все отметки — в убранных кусках'); return } (props.copy || function () { return Promise.reject() })(t).then(function () { toast('Тайм-коды скопированы') }).catch(function () { toast('Windows не дала скопировать') }) }}>${ic('copy', 13)}<span className="vel">Тайм-коды</span></button>` : null}
						${!looked ? null : html`<button className="cxghost" disabled=${lock} title="Убрать найденные отметки. Вернуть — Ctrl+Z" aria-label="Убрать найденные отметки" onClick=${function () { remember(true); P.clips.forEach(function (c) { delete c.found }); set({}) }}>${ic('trash', 13)}</button>`}</div>` : null}
				<div className="veft">
					${busy ? html`<div className="veprog"><b>${busy.again ? 'Вышло больше — сжимаю сильнее' : sm ? 'Сжимаю и сохраняю' : 'Сохраняю'} · ${Math.floor(busy.p * 100)} %</b><span><i style=${{ width: busy.p * 100 + '%' }}></i></span><button className="cxghost" onClick=${function () { api.videoCancel() }}>Отменить</button></div>`
					: P.done ? html`<div className="vedone">${ic('check', 17)}<div><b>Готово · ${fmt(P.done.duration)}, ${size(P.done.size)}</b><i title=${P.done.name}>${P.done.name}</i></div><button className="cxdone" onClick=${function () { api.videoReveal() }}>${ic('folder', 13)}Показать в папке</button><button className="cxghost" onClick=${function () { set({ done: null }) }}>Править дальше</button></div>`
					: html`<div className="veopt">
							<span className="vekw"><button className=${'vesz snd' + (help === 'snd' ? ' on' : '')} disabled=${!snd} aria-expanded=${help === 'snd'} title=${snd ? 'Звук в новом файле: громкость игры и микрофона' : 'В этом видео звука нет'} onClick=${function () { setHelp(help === 'snd' ? false : 'snd') }}>${ic(P.mute || !snd ? 'novol' : 'vol', 14)}${P.mute || !snd ? 'Без звука' : loud() ? 'Звук изменён' : 'Звук'}${ic('chev', 11)}</button>
								${help === 'snd' ? html`<div className="vekeys vefit vesnd"><b>Звук в новом файле</b>
									${(two2 ? ['Дорожка 1 — обычно игра', 'Дорожка 2 — обычно микрофон'] : ['Громкость']).map(function (t, k) { var v = Math.round(P.gain[k] * 100), put = function (n) { P.gain = P.gain.map(function (g, i) { return i === k ? n : g }); set({ done: null }) }; return html`<label key=${k} className=${P.mute ? 'dim' : ''}><span>${t}</span><b>${v} %</b><input type="range" min="0" max="200" step="5" disabled=${P.mute} aria-label=${t} value=${v} style=${{ '--p': v / 2 + '%' }} onInput=${function (e) { put(+e.target.value / 100) }} onChange=${function () {}} onDoubleClick=${function () { put(1) }} /></label>` })}
									<label className="mute"><span>Совсем без звука</span><button type="button" role="switch" aria-checked=${P.mute} aria-label="Без звука" className=${'sw' + (P.mute ? ' on' : '')} onClick=${function () { set({ mute: !P.mute, done: null }) }}><span></span></button></label>
									<small>${two2 ? 'В просмотре слышна только первая дорожка — итог послушайте в готовом файле.' : 'Двойной щелчок по ползунку — снова 100 %.'}</small></div>` : null}</span>
							<span className="vekw"><button className=${'vesz frm' + (help === 'frame' ? ' on' : '')} aria-expanded=${help === 'frame'} aria-label=${'Формат' + (P.frame ? ' ' + P.frame : '')} title="Формат кадра: вертикальный для TikTok и Shorts, квадрат и другие" onClick=${function () { setHelp(help === 'frame' ? false : 'frame') }}>${ic('crop', 14)}${P.frame ? html`<s>${P.frame}</s>` : html`<s className="vel">Формат</s>`}${ic('chev', 11)}</button>
								${help === 'frame' ? html`<div className="vekeys vefit vefmt"><b>Формат кадра</b>
									<div className="vefg">${FRAMES.map(function (f) { var r = f[0] ? ratio(f[0]) : P.clips[0].w / P.clips[0].h; return html`<button key=${f[0]} className=${P.frame === f[0] ? 'on' : ''} aria-pressed=${P.frame === f[0]} onClick=${function () { setFrame(f[0]) }}><span><s style=${{ width: Math.round(22 * Math.min(1, r)) + 'px', height: Math.round(22 * Math.min(1, 1 / r)) + 'px' }}></s></span><b>${f[0] || 'Как есть'}</b><i>${f[1]}</i></button>` })}</div>
									<label><span>Свой</span><input key=${P.frame} aria-label="Свой формат" maxLength="11" placeholder="3:2" spellCheck="false" defaultValue=${FRAMES.some(function (f) { return f[0] === P.frame }) ? '' : P.frame} onKeyDown=${function (e) { if (e.key === 'Escape') return; e.stopPropagation(); if (e.key === 'Enter') own(e.target.value, true) }} onBlur=${function (e) { own(e.target.value) }} /></label>
									<small>${shp ? 'Что за рамкой — в ролик не войдёт. Рамку двигайте мышью прямо на картинке.' : 'Лишнее по краям обрежется, рамку можно будет подвинуть.'}</small></div>` : null}</span>
							<label title="Файл в несколько раз меньше — удобнее загружать на сайты"><button type="button" role="switch" aria-checked=${comp} aria-label="Сжать" disabled=${force} className=${'sw' + (comp ? ' on' : '')} onClick=${function () { setSmall(!P.small) }}><span></span></button><span>Сжать</span></label>
							<span className="vekw"><button className=${'vesz' + (help === 'fit' ? ' on' : '')} aria-expanded=${help === 'fit'} title="Насколько сжать: качество картинки или свой размер файла" onClick=${function () { setHelp(help === 'fit' ? false : 'fit') }}>до ${P.fit ? mb(P.fit) : P.top + 'p'}${ic('chev', 11)}</button>
								${help === 'fit' ? html`<div className="vekeys vefit"><b>Насколько сжать</b>
									${[1080, 720, 480].map(function (t) { var x = press(t); return html`<button key=${t} className=${comp && !P.fit && P.top === t ? 'on' : ''} onClick=${function () { setFit(0, t) }}><b>${t}p</b><i>${x.w}×${x.h}</i><i>около ${size(x.bytes)}</i></button>` })}
									<label><span>Свой размер</span><input inputMode="numeric" aria-label="Свой размер, МБ" maxLength="5" placeholder="100" defaultValue=${P.fit ? Math.round(P.fit / 1e6) : ''} onKeyDown=${function (e) { if (e.key === 'Escape') return; e.stopPropagation(); if (e.key === 'Enter') { var v = parseInt(e.target.value, 10); if (v >= 1) setFit(v * 1e6) } }} onBlur=${function (e) { var v = parseInt(e.target.value, 10); if (v >= 1 && v * 1e6 !== P.fit) setFit(v * 1e6) }} /><span>МБ</span></label><small>Чем меньше МБ, тем хуже качество</small></div>` : null}</span>
						</div>
						<div className="vesum"><b><span>Останется </span><u>${fmt(rest)}</u><s>${offN ? ' из ' + fmt(all) + ' · ' : html`<small> · </small>`}около ${size(guess())}</s></b>
							<i className=${P.err ? 'veerr' : ''}>${P.err ? P.err : shp && !P.fit ? 'Формат ' + P.frame + ', ' + pr.w + '×' + pr.h + '. Рамку двигайте прямо на картинке.' : dif ? 'Ролики сняты по-разному — соединю со сжатием, это займёт время.' : force && !P.small && !P.fit ? 'Правки на картинке в таком файле — только со сжатием, это займёт время.' : pr && P.fit && pr.level === 'no' ? 'В ' + mb(P.fit) + ' столько не уместить. Оставьте до ' + fmt(pr.good) + ' или выберите размер больше.' : pr && P.fit && pr.level ? 'Уместится, но картинка станет мутной. Хорошо выйдет до ' + fmt(pr.good) + '.' : pr && P.fit ? 'Уместится в ' + mb(P.fit) + ': ' + pr.w + '×' + pr.h + ', ' + Math.round(pr.fps) + ' кадров/с. Займёт время.'
								: P.small && !sm ? 'И так меньше ' + mb(P.fit) + ' — сожму только если понадобится, качество то же.' : sm ? P.top === 480 ? 'Самый маленький файл, но чат и ники могут не читаться. Займёт время.' : 'Меньше файл, но займёт время — до нескольких минут.' : !precise() ? 'Этот файл режется с шагом до ' + (gap < 1 ? String(Math.round(gap * 10) / 10).replace('.', ',') : Math.round(gap)) + ' с. Точнее — со «Сжать».' : hid() ? 'Места с правками на картинке сожмутся заново — это займёт время. Остальное — как есть.' : loud() && !P.mute ? 'Картинка та же, звук — с вашей громкостью' + (two2 ? ', одной дорожкой.' : '.') : two2 && !P.mute ? 'Качество то же. Игра и микрофон — вместе, одной дорожкой.' : 'Качество то же, сохранится быстро.'}</i></div>
						<button className="cxdone vebtn" title=${look ? 'Сначала закончится поиск моментов' : ''} disabled=${rest < 0.03 || !!look || !!(pr && P.fit && pr.level === 'no')} onClick=${function () { halt(); save(api) }}>${ic('save', 15)}Сохранить</button>`}
					${cols2 ? html`<div className="velks">${linkBtns}${addBtn ? html`<span className="vekw">${addBtn}</span>` : null}</div>
						${help === 'linkadd' ? html`<span className="vekw st"><div className="vekeys velkf"><b>Кнопка со своей ссылкой</b>${linkForm}</div></span>` : null}` : null}
				</div>
				</aside></div>
				${ctx && P.clips.length ? root.ReactDOM.createPortal(html`<div className="vectx" role="menu" ref=${ctxRef}>${ctx.on === 'cov' && cover(ctx.n) ? html`<b>${NAME[cover(ctx.n).k || '']}</b>` : ctx.on === 'mk' ? html`<b>${ctx.m.label}</b>` : null}${ctxItems().map(function (x) { return html`<button key=${x[1]} role="menuitem" className=${x[4] ? (x[4] > 1 ? 'del red' : 'del') : ''} onClick=${function () { setCtx(null); x[2]() }}>${ic(x[0], 14)}<span>${x[1]}</span>${x[3] ? html`<kbd>${x[3]}</kbd>` : null}</button>` })}</div>`, document.body) : null}
			</div>`
		}
		return Page
	}
	root.ProtocolVideo = { make: make, fromScene: fromScene, has: function () { return P.clips.length > 0 }, busy: function () { return !!(P.busy || P.look) }, _: { P: P, link: link, toU: toU, toT: toT, pieces: pieces, bring: bring, cover: cover, setCover: setCover, coverEdge: coverEdge, covers: covers, hid: hid, setFrame: setFrame, shape: shape, crop: crop, tidy: tidy, split: split, toggle: toggle, trim: trim, around: around, gather: gather, works: works, keepWork: keepWork, resume: resume, press: press, small: small, undo: undo, redo: redo, edgeOf: edgeOf, parts: parts, add: add, setSmall: setSmall, left: left, at: at, set: set, parse: parse, fmt: fmt, strips: strips, seekMoments: seekMoments, codes: codes, outTime: outTime } }
})(typeof window !== 'undefined' ? window : module.exports);

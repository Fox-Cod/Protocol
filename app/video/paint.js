/**
 * Что нарисовано поверх кадра (28.12.2026): замазанное, приближение, подпись. Один рисунок у просмотра и у сохранения — видно ровно то, что будет в файле.
 * list — [{k, a, b, x, y, w, h, blur, t}]: k — '' (замазать), 'zoom' (этот кусок картинки — на весь кадр), 'text' (подпись t); время — исходного ролика, места — доли картинки.
 * cr — рамка формата (9:16 и другие), доли картинки {x, y, w, h}: в кадр идёт только она. Место приближения — той же формы, поэтому оно её просто заменяет. Подпись — в долях готового кадра.
 */
(function (root) {
	'use strict'
	var tiny = null
	function on(c, t, eps) { return t >= c.a - eps && t < c.b - eps }
	/** Кадр img (iw × ih точек) — на место x, y, w, h холста g. */
	function frame(g, img, iw, ih, list, t, eps, x, y, w, h, cr) {
		var now = (list || []).filter(function (c) { return on(c, t, eps) }), z = now.filter(function (c) { return c.k === 'zoom' }).pop() || cr || { x: 0, y: 0, w: 1, h: 1 }
		if (z.w === 1 && z.h === 1) g.drawImage(img, x, y, w, h); else g.drawImage(img, z.x * iw, z.y * ih, z.w * iw, z.h * ih, x, y, w, h)
		now.forEach(function (c) { if (!c.k) hide(g, c, x + (c.x - z.x) / z.w * w, y + (c.y - z.y) / z.h * h, c.w / z.w * w, c.h / z.h * h, x, y, w, h, z.h) })
		now.forEach(function (c) { if (c.k === 'text') text(g, c.t, x + c.x * w, y + c.y * h, c.w * w, c.h * h) })
	}
	/** Замазать. Размытие — крупными клетками: буквы по ним не восстановить; при приближении клетки крупнее во столько же раз. */
	function hide(g, c, cx, cy, cw, ch, x, y, w, h, zh) {
		var X = Math.max(Math.round(x), Math.floor(cx)), Y = Math.max(Math.round(y), Math.floor(cy)), W = Math.min(Math.round(x + w), Math.ceil(cx + cw)) - X, H = Math.min(Math.round(y + h), Math.ceil(cy + ch)) - Y
		if (W < 1 || H < 1) return
		if (!c.blur) { g.fillStyle = '#0b0b10'; g.fillRect(X, Y, W, H); return }
		var cell = Math.max(8, h / 30 / zh), n = Math.max(1, Math.round(W / cell)), m = Math.max(1, Math.round(H / cell))
		tiny = tiny || new root.OffscreenCanvas(1, 1); tiny.width = n; tiny.height = m
		var q = tiny.getContext('2d', { alpha: false }); q.imageSmoothingQuality = 'high'; q.drawImage(g.canvas, X, Y, W, H, 0, 0, n, m)
		g.imageSmoothingEnabled = false; g.drawImage(tiny, 0, 0, n, m, X, Y, W, H); g.imageSmoothingEnabled = true
	}
	/** Подпись: белым по тёмной плашке, шрифт — самый крупный, с каким текст входит в рамку (до трёх строк). */
	function text(g, t, X, Y, W, H) {
		t = String(t || '').trim().replace(/\s+/g, ' '); if (!t || W < 2 || H < 2) return
		var font = function (p) { return '600 ' + p + 'px "Segoe UI", Arial, sans-serif' }, words = t.split(' '), best = null
		g.save(); g.font = font(100)
		for (var n = 1; n <= 3 && n <= words.length; n++) {
			// поделить слова на n строк так, чтобы самая длинная была короче
			var len = g.measureText(t).width / n, lines = [], l = ''
			words.forEach(function (s) { var z = l ? l + ' ' + s : s; if (l && lines.length < n - 1 && g.measureText(z).width > len * 1.08) { lines.push(l); l = s } else l = z }); lines.push(l)
			var wide = Math.max.apply(null, lines.map(function (s) { return g.measureText(s).width })), p = Math.min(H * 0.86 / (lines.length * 1.24), W * 0.93 / wide * 100)
			if (!best || p > best.p) best = { p: p, lines: lines }
		}
		g.fillStyle = 'rgba(11,11,16,.82)'; g.beginPath(); g.roundRect(X, Y, W, H, Math.min(H * 0.2, W * 0.05)); g.fill()
		g.fillStyle = '#fff'; g.font = font(best.p); g.textAlign = 'center'; g.textBaseline = 'middle'
		best.lines.forEach(function (s, i) { g.fillText(s, X + W / 2, Y + H / 2 + (i - (best.lines.length - 1) / 2) * best.p * 1.24 + best.p * 0.03) })
		g.restore()
	}
	root.ProtocolPaint = { frame: frame, text: text, on: on }
})(window)

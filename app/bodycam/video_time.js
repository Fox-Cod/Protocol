/**
 * Тайм-коды Bodycam: когда началось видео и как перевести время сцены во
 * время видео (04.12.2026).
 *
 * Bodycam знает время каждого события по часам (начало сцены + секунды). Видео
 * пишет игрок сам — OBS, NVIDIA (ShadowPlay), запись Xbox. Начало видео:
 *   1) время изменения файла минус длительность — файл дописывается до конца
 *      записи, так что это верно и для OBS, и для «повтора» NVIDIA, который
 *      сохраняют уже после сцены; копирование файла время изменения хранит;
 *   2) время в имени файла: «2026-12-04 18-30-12» (OBS, Xbox) — начало,
 *      «… 2026.12.04 - 18.30.12.03.DVR» (повтор NVIDIA) — время сохранения,
 *      то есть конец.
 * Пересохранённый или перекодированный файл время изменения теряет — поэтому
 * проверяется, перекрывает ли видео сцену, и время любой строки можно
 * поправить руками (окно сдвигает остальные).
 *
 * Без Electron и без файловой системы: чтение файла даёт вызывающий
 * (readAt(pos, len) → байты). Работает и в окне (window.VideoTime), и в Node.
 */
(function (root) {
	'use strict';

	function u32(b, o) { return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]; }
	function u64(b, o) { return u32(b, o) * 4294967296 + u32(b, o + 4); }
	function str4(b, o) { return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]); }

	/**
	 * Длительность mp4/mov в секундах — из moov/mvhd (если 0 — фрагментированный
	 * файл: moov/mvex/mehd). moov бывает и в конце файла, поэтому обход идёт по
	 * верхним коробкам чтением с места. null — не mp4 или длительности нет.
	 */
	function mp4Duration(readAt, size) {
		var pos = 0, guard = 0;
		while (pos + 8 <= size && guard++ < 10000) {
			var h = readAt(pos, 16);
			if (!h || h.length < 8) return null;
			var len = u32(h, 0), type = str4(h, 4), hdr = 8;
			if (len === 1) { if (h.length < 16) return null; len = u64(h, 8); hdr = 16; }
			else if (len === 0) len = size - pos;
			if (len < hdr) return null;
			if (guard === 1 && type !== 'ftyp' && type !== 'moov' && type !== 'free' && type !== 'mdat' && type !== 'wide' && type !== 'skip') return null;
			if (type === 'moov') {
				var body = readAt(pos + hdr, Math.min(len - hdr, 64 * 1024 * 1024));
				return moovDuration(body);
			}
			pos += len;
		}
		return null;
	}
	function boxes(b, from, to, cb) {
		var p = from;
		while (p + 8 <= to) {
			var len = u32(b, p), type = str4(b, p + 4), hdr = 8;
			if (len === 1) { len = u64(b, p + 8); hdr = 16; } else if (len === 0) len = to - p;
			if (len < hdr || p + len > to) return;
			if (cb(type, p + hdr, p + len) === false) return;
			p += len;
		}
	}
	function moovDuration(b) {
		var dur = null, frag = null, scale = null;
		boxes(b, 0, b.length, function (type, s, e) {
			if (type === 'mvhd') {
				var v = b[s];
				if (v === 1) { scale = u32(b, s + 20); dur = u64(b, s + 24); }
				else { scale = u32(b, s + 12); dur = u32(b, s + 16); }
			} else if (type === 'mvex') {
				boxes(b, s, e, function (t2, s2) {
					if (t2 === 'mehd') frag = b[s2] === 1 ? u64(b, s2 + 4) : u32(b, s2 + 4);
				});
			}
		});
		if (!scale) return null;
		// «неизвестно» в mvhd — все единицы
		if (dur === 0xffffffff) dur = 0;
		var d = dur ? dur / scale : frag ? frag / scale : 0;
		return d > 0 ? d : null;
	}

	// ── Matroska / WebM ──
	function vint(b, p, keepMarker) {
		var first = b[p];
		if (first == null || first === 0) return null;
		var n = 1, mask = 0x80;
		while (!(first & mask)) { n++; mask >>= 1; }
		if (p + n > b.length) return null;
		var v = keepMarker ? first : first & (mask - 1), unknown = (first & (mask - 1)) === mask - 1;
		for (var i = 1; i < n; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 255) unknown = false; }
		return { v: v, n: n, unknown: !keepMarker && unknown };
	}
	function readFloat(b, p, n) {
		var dv = new DataView(b.buffer, b.byteOffset + p, n);
		return n === 4 ? dv.getFloat32(0) : n === 8 ? dv.getFloat64(0) : null;
	}
	/** Длительность mkv/webm в секундах — Segment/Info/Duration × TimecodeScale.
	 *  b — начало файла (Info обычно в первых килобайтах). */
	function mkvDuration(b) {
		if (!(b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3)) return null;
		var p = 0, guard = 0;
		while (p < b.length && guard++ < 10000) {
			var id = vint(b, p, true); if (!id) return null;
			var sz = vint(b, p + id.n); if (!sz) return null;
			var body = p + id.n + sz.n;
			if (id.v === 0x18538067) {          // Segment — заходим внутрь
				p = body; continue;
			}
			if (id.v === 0x1549a966) {          // Info
				var end = sz.unknown ? b.length : Math.min(b.length, body + sz.v), q = body, scale = 1e6, dur = null;
				while (q < end) {
					var cid = vint(b, q, true); if (!cid) break;
					var cs = vint(b, q + cid.n); if (!cs) break;
					var cb = q + cid.n + cs.n;
					if (cid.v === 0x2ad7b1) { scale = 0; for (var i = 0; i < cs.v; i++) scale = scale * 256 + b[cb + i]; }
					else if (cid.v === 0x4489) dur = readFloat(b, cb, cs.v);
					q = cb + cs.v;
				}
				return dur > 0 && scale > 0 ? dur * scale / 1e9 : null;
			}
			if (id.v === 0x1f43b675) return null; // Cluster — Info уже не будет
			if (sz.unknown) return null;
			p = body + sz.v;
		}
		return null;
	}

	/**
	 * Время в имени файла (местное). kind: 'start' — так называют начало записи
	 * (OBS «2026-12-04 18-30-12», Xbox), 'end' — повтор NVIDIA («….DVR»):
	 * имя — время сохранения, то есть конец видео.
	 */
	function nameTime(name) {
		name = String(name || '');
		var m = name.match(/(20\d\d)[-.](\d\d)[-.](\d\d)[ _]+(?:-[ _]+)?(\d\d)[-.](\d\d)[-.](\d\d)/);
		if (!m) return null;
		var d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
		if (isNaN(d.getTime()) || d.getMonth() !== +m[2] - 1) return null;
		return { ms: d.getTime(), kind: /\.DVR(?:\.|$)/i.test(name) ? 'end' : 'start' };
	}

	/**
	 * Когда началось видео (мс по часам). info: {name, mtimeMs, duration (с)}.
	 * scene: {wall0, end} — начало и конец сцены по часам (мс), для проверки.
	 * → {start, how, overlap: true|false|null, alt: [{start, how}]}
	 *   how — 'mtime' (изменение файла − длительность), 'name' (имя файла).
	 */
	function videoStart(info, scene) {
		var c = [], dur = info.duration > 0 ? info.duration * 1000 : null;
		if (dur && info.mtimeMs) c.push({ start: info.mtimeMs - dur, how: 'mtime' });
		var nt = nameTime(info.name);
		if (nt) {
			if (nt.kind === 'start') c.push({ start: nt.ms, how: 'name' });
			else if (dur) c.push({ start: nt.ms - dur, how: 'name' });
		}
		if (!c.length) return null;
		function over(x) {
			if (!scene || scene.wall0 == null) return null;
			var vEnd = x.start + (dur || 0), sEnd = scene.end != null ? scene.end : scene.wall0;
			// без длительности — хотя бы начало видео до конца сцены и не раньше суток
			if (!dur) return x.start <= sEnd && x.start >= scene.wall0 - 86400000;
			return x.start <= sEnd && vEnd >= scene.wall0;
		}
		c.forEach(function (x) { x.overlap = over(x); });
		// время изменения главнее, если сходится со сценой; иначе — что сходится
		var best = c.filter(function (x) { return x.overlap !== false; })[0] || c[0];
		return { start: best.start, how: best.how, overlap: best.overlap,
			alt: c.filter(function (x) { return x !== best && Math.abs(x.start - best.start) > 2000; }) };
	}

	/** Время видео строкой: «0:56», «12:04», «1:02:15». */
	function fmt(sec) {
		var neg = sec < 0;
		sec = Math.floor(Math.abs(sec) + 1e-6);
		var h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
		var t = h ? h + ':' + ('0' + m).slice(-2) + ':' + ('0' + s).slice(-2) : m + ':' + ('0' + s).slice(-2);
		return (neg ? '−' : '') + t;
	}
	/** «18:31:05» — время по часам. */
	function clock(ms) {
		var d = new Date(ms), p = function (n) { return ('0' + n).slice(-2); };
		return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
	}
	/** Разобрать время, введённое руками: «1:05», «01:02:03», «65» (секунды). */
	function parse(s) {
		s = String(s || '').trim().replace(/[.,]/g, ':');
		if (!/^\d{1,3}(?::\d{1,2}){0,2}$/.test(s)) return null;
		var p = s.split(':').map(Number), v = 0;
		for (var i = 0; i < p.length; i++) {
			if (i > 0 && p[i] > 59) return null;
			v = v * 60 + p[i];
		}
		return v;
	}

	/**
	 * Текст для обращения: строка на событие.
	 * items — из brain.timecodes() (t, end — секунды сцены), shift — сколько
	 * секунд прибавить, чтобы получить время видео. mode 'clock' — по часам
	 * (wall0 — начало сцены, мс).
	 */
	function text(items, opt) {
		opt = opt || {};
		return items.map(function (x) {
			var a, b;
			if (opt.mode === 'clock') { a = clock(opt.wall0 + x.t * 1000); b = x.end != null ? clock(opt.wall0 + x.end * 1000) : null; }
			else { a = fmt(x.t + (opt.shift || 0)); b = x.end != null ? fmt(x.end + (opt.shift || 0)) : null; }
			return (b && b !== a ? a + '–' + b : a) + ' — ' + x.label;
		}).join('\n');
	}

	var api = { mp4Duration: mp4Duration, mkvDuration: mkvDuration, nameTime: nameTime,
		videoStart: videoStart, fmt: fmt, clock: clock, parse: parse, text: text };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.VideoTime = api;
})(typeof window !== 'undefined' ? window : this);

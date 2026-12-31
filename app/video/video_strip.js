/**
 * Полоса раздела «Видео»: кадры и волна звука (28.12.2026). Только для показа — в сохранённый файл ничего отсюда не идёт.
 * Кадры берутся из самого ролика по ключевым (быстро) и только те, что видны; волна — из первой и второй дорожек вместе.
 *   var s = ProtocolStrip.of(clip, api, onNew)   s.want([время…])  s.pick(t) → canvas | null  s.peaks (100 в секунду)  s.pause(true)  s.close()
 */
(function (root) {
	'use strict';
	var TH = 90, KEEP = 500, LONG = 3 * 3600
	function of(c, api, onNew) {
		var shots = new Map(), queue = [], v = null, now = null, stop = false, held = false, H = TH, W = Math.max(40, Math.round(TH * c.w / c.h))
		var me = { peaks: null, want: want, pick: pick, pause: pause, close: close, count: function () { return shots.size } }
		function near(t) { var k = c.keys, lo = 0, hi = k.length - 1; while (lo < hi) { var m = (lo + hi + 1) >> 1; if (k[m] <= t + 1e-6) lo = m; else hi = m - 1 } return lo }
		function want(times) {
			var seen = {}
			queue = times.map(near).filter(function (i) { if (seen[i] || shots.has(i) || i === now) return false; seen[i] = 1; return true })
			next()
		}
		function next() {
			if (stop || held || now != null || !queue.length) return
			now = queue.shift()
			if (!v) {
				v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = c.url
				v.onseeked = function () { shoot() }
				v.onerror = function () { stop = true }
				v.onloadeddata = function () { if (now != null) v.currentTime = c.keys[now] + 0.001 }
				return
			}
			if (v.readyState >= 1) v.currentTime = c.keys[now] + 0.001
		}
		function shoot() {
			if (stop || now == null) return
			try {
				var cv = document.createElement('canvas'); cv.width = W; cv.height = H
				cv.getContext('2d').drawImage(v, 0, 0, W, H)
				if (shots.size > KEEP) shots.delete(shots.keys().next().value)
				shots.set(now, cv)
			} catch (e) {}
			now = null; onNew(); setTimeout(next, 0)
		}
		/** Кадр для времени t: свой ключевой, а пока его нет — ближайший готовый. */
		function pick(t) {
			var i = near(t), best = null, d = Infinity
			if (shots.has(i)) return shots.get(i)
			shots.forEach(function (cv, k) { var x = Math.abs(k - i); if (x < d) { d = x; best = cv } })
			return best
		}
		function pause(x) { held = x; if (!x) next() }
		function close() { stop = true; if (v) { v.removeAttribute('src'); v.load(); v = null } shots.clear() }

		async function wave() {
			if (!api.videoAudio || !root.AudioDecoder || !c.tracks || !c.tracks.length || c.duration > LONG) return
			var P = new Uint8Array(Math.ceil(c.duration * 100) + 1), any = false
			for (var n = 0; n < Math.min(2, c.tracks.length) && !stop; n++) {
				var T = c.tracks[n], cfg = { codec: T.codec, sampleRate: T.rate, numberOfChannels: T.channels || 2 }
				if (T.conf) cfg.description = T.conf
				try { if (!T.codec || !(await AudioDecoder.isConfigSupported(cfg)).supported) continue } catch (e) { continue }
				var bad = false, dec = new AudioDecoder({ error: function () { bad = true }, output: function (d) {
					var m = d.numberOfFrames, b = new Float32Array(m), sr = d.sampleRate, t = d.timestamp / 1e6
					try { d.copyTo(b, { planeIndex: 0, format: 'f32-planar' }) } catch (e) { bad = true }
					d.close()
					for (var i = 0; i < m; i += 4) { var a = Math.abs(b[i]), k = (t + i / sr) * 100 | 0; if (k >= 0 && k < P.length) { a = a > 1 ? 255 : a * 255 | 0; if (a > P[k]) P[k] = a } }
				} })
				dec.configure(cfg)
				for (var from = 0; from != null && !stop && !bad;) {
					var r = await api.videoAudio({ id: c.id, n: n, from: from })
					if (!r) break
					var o = 0
					for (var i = 0; i < r.size.length; i++) { dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(r.pts[i] * 1e6), data: r.data.subarray(o, o + r.size[i]) })); o += r.size[i] }
					while (!bad && dec.decodeQueueSize > 200) await new Promise(function (f) { setTimeout(f, 4) })
					from = r.next; any = true; me.peaks = P; onNew()
				}
				try { if (!bad) await dec.flush(); dec.close() } catch (e) {}
			}
			if (any && !stop) { me.peaks = P; onNew() }
		}
		wave().catch(function () {})
		return me
	}
	root.ProtocolStrip = { of: of }
})(typeof window !== 'undefined' ? window : module.exports);

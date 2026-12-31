/**
 * Каким сжимать ролик: размер картинки, кадры в секунду, битрейт. Одно место у страницы (сколько выйдет) и у сохранения (как сжать).
 *   ProtocolFit.plan({ w, h, fps, rate, len, top, fit, sound }) → { w, h, fps, cap, bitrate, audio, bytes, level, good }
 *     w, h, fps — самый большой из роликов; rate — битрейт исходника; len — секунд останется; top — качество: 1080, 720 или 480; fit — не больше скольких байт (0 — по качеству)
 *     up — рамка формата (9:16…): вертикальному кадру можно подрасти до двух раз — от лежачей картинки остаётся узкая полоса
 *     cap — кадры прореживаются до fps; level — '' хорошо, 'low' — заметно хуже, 'no' — не уместить; good — сколько секунд выйдет хорошо
 */
(function (root, make) {
	if (typeof module === 'object' && module.exports) module.exports = make();
	else root.ProtocolFit = make();
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';
	var even = function (x) { return Math.max(2, Math.round(x / 2) * 2) };
	var BPP = 0.04, AUDIO = [192000, 160000, 128000, 96000];   // меньше 96 кбит/с кодек звука Windows не умеет
	var STEPS = [1, 0.8334, 0.6667, 0.5, 0.4445, 0.3334];     // 1080, 900, 720, 540, 480, 360

	function plan(o) {
		var top = !o.fit && o.top || 1080, tall = o.h > o.w, long = top * 16 / 9, k = Math.min(o.up && tall ? 2 : 1, (tall ? top : long) / o.w, (tall ? long : top) / o.h), W = o.w * k, H = o.h * k, f = Math.min(60, o.fps), len = Math.max(0.05, o.len);
		var full = Math.max(1e6, Math.min(12e6, o.rate || Infinity, W * H * f * 0.09));
		var r = { w: even(W), h: even(H), fps: f, cap: false, bitrate: Math.round(full), audio: o.sound ? 192000 : 0, level: '', good: Infinity };
		if (o.fit) {
			// 16 байт на кадр и 10 на кусочек звука — оглавление файла; 3 % — запас: кодек держит битрейт не ровно
			var room = function (fps, a) { return (o.fit * 0.97 - 2048) * 8 / len - (fps * 16 + (a ? 470 : 0)) * 8 - a };
			var a = r.audio && (AUDIO.filter(function (x) { return x * len / 8 <= o.fit * 0.12 })[0] || 96000);
			var low = f > 40 ? f / 2 : f, set = null;
			// чат и ники должны читаться: сначала вдвое меньше кадров, потом уже мельче картинка
			STEPS.some(function (s) { return [f, low].some(function (fps) { var b = room(fps, a); if (b >= W * s * H * s * fps * BPP) set = { s: s, fps: fps, b: b }; return !!set }) });
			if (!set) set = { s: STEPS[STEPS.length - 1], fps: low, b: room(low, a) };
			r.w = even(W * set.s); r.h = even(H * set.s); r.fps = set.fps; r.cap = set.fps < f; r.audio = a;
			r.level = set.b < 120000 ? 'no' : set.s < 0.6 ? 'low' : '';
			r.bitrate = Math.round(Math.max(60000, Math.min(full, set.b)));
			var S = Math.min(1, 720 / Math.min(W, H)); r.good = o.fit * 0.97 * 8 / (W * S * H * S * low * BPP + (a ? 96000 : 0) + low * 128);
		}
		r.bytes = Math.min(o.fit || Infinity, len * (r.bitrate + r.audio + r.fps * 128) / 8);
		return r;
	}
	return { plan: plan };
});

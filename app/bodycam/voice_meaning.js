/**
 * voice_meaning.js — смысл фразы числами (19.12.2026).
 *
 * Правила и voice_model.js знают слова, которые в них вписаны: «паспорт покажите» — да, «ксиву покажи» — нет. Здесь маленькая языковая
 * модель (rubert-tiny-turbo, MIT): она переводит фразу в 312 чисел так, что близкие по смыслу оказываются рядом, а наши верхние веса
 * (voice_model_data.js → meaning, их делает npm run train:speech) говорят, какой это этап. Работает в самом приложении, на процессоре,
 * без сети; видеокарту не занимает. Файл voice_meaning.bin — 11 МБ, его делает tools/speech/pack_meaning.py.
 *
 * В окне файл читает главный процесс (load), до этого и без него Bodycam работает как раньше — на правилах и voice_model.js.
 * ES5: окно — классический <script>.
 */
(function () {
	'use strict';
	var M = null;

	/** Разобрать voice_meaning.bin (Uint8Array или Buffer). */
	function open(bytes) {
		var buf = bytes.byteOffset % 4 || bytes.byteLength !== bytes.buffer.byteLength ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes.buffer;
		var n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), base = 4 + n, m = { d: head.d, h: head.h, ff: head.ff, layers: head.layers, pos: head.pos, w: {}, id: new Map() };
		head.vocab.split('\n').forEach(function (t, i) { m.id.set(t, i); });
		Object.keys(head.at).forEach(function (k) {
			var a = head.at[k], at = base + a[0], rows = a[1], cols = a[2], i, j, s, z, out;
			if (a[3] === 32) { m.w[k] = new Float32Array(buf, at, rows * cols); return; }
			s = new Float32Array(buf, at, rows);
			if (a[3] === 4) { m.scale = s; m.words = new Uint8Array(buf, at + rows * 4, rows * cols / 2); return; }   // словарь остаётся сжатым: строка нужна редко
			z = new Int8Array(buf, at + rows * 4, rows * cols); out = new Float32Array(rows * cols);
			for (i = 0; i < rows; i++) for (j = 0; j < cols; j++) out[i * cols + j] = z[i * cols + j] * s[i];
			m.w[k] = out;
		});
		if (!m.words || !m.id.has('[CLS]')) throw new Error('voice_meaning.bin повреждён');
		return m;
	}

	/** Части слов, как у самой модели: самое длинное начало из словаря, дальше — «##продолжение». */
	function tokens(m, text) {
		var list = String(text || '').toLowerCase().match(/[a-zа-яё0-9]+|[^\sa-zа-яё0-9]/g) || [], out = [m.id.get('[CLS]')], unk = m.id.get('[UNK]');
		for (var i = 0; i < list.length && out.length < m.pos - 1; i++) {
			var w = list[i], at = 0, part = [], end, id;
			while (at < w.length) {
				for (end = w.length; end > at; end--) if ((id = m.id.get((at ? '##' : '') + w.slice(at, end))) !== undefined) break;
				if (end === at) { part = [unk]; break; }
				part.push(id); at = end;
			}
			out = out.concat(part);
		}
		out = out.slice(0, m.pos - 1); out.push(m.id.get('[SEP]'));
		return out;
	}

	// y[L×out] = x[L×inp]·Wᵀ + b
	function mul(x, L, inp, W, b, outN) {
		var y = new Float32Array(L * outN), four = inp - inp % 4;
		for (var i = 0; i < L; i++) for (var o = 0, xi = i * inp; o < outN; o++) {
			var s0 = 0, s1 = 0, s2 = 0, s3 = 0, wo = o * inp, j = 0;
			for (; j < four; j += 4) { s0 += x[xi + j] * W[wo + j]; s1 += x[xi + j + 1] * W[wo + j + 1]; s2 += x[xi + j + 2] * W[wo + j + 2]; s3 += x[xi + j + 3] * W[wo + j + 3]; }
			for (; j < inp; j++) s0 += x[xi + j] * W[wo + j];
			y[i * outN + o] = s0 + s1 + s2 + s3 + b[o];
		}
		return y;
	}
	function norm(x, L, d, wb) {
		for (var i = 0; i < L; i++) {
			var m = 0, v = 0, j, p = i * d, t;
			for (j = 0; j < d; j++) m += x[p + j];
			m /= d;
			for (j = 0; j < d; j++) { t = x[p + j] - m; v += t * t; }
			v = 1 / Math.sqrt(v / d + 1e-12);
			for (j = 0; j < d; j++) x[p + j] = (x[p + j] - m) * v * wb[j] + wb[d + j];
		}
	}
	function gelu(x) {
		var z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.3275911 * z);
		var e = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
		return x * 0.5 * (1 + (x < 0 ? -e : e));
	}

	/** Фраза → числа (длина 1). */
	function encode(m, text) {
		var id = tokens(m, text), L = id.length, d = m.d, h = m.h, dh = d / h, w = m.w, x = new Float32Array(L * d), i, j, k, l, c;
		for (i = 0; i < L; i++) for (j = 0; j < d; j++) {
			c = m.words[(id[i] * d + j) >> 1];
			x[i * d + j] = ((j & 1 ? c >> 4 : c & 15) - 8) * m.scale[id[i]] + w.pos[i * d + j];
		}
		norm(x, L, d, w.n0);
		for (l = 0; l < m.layers; l++) {
			var q = mul(x, L, d, w['q' + l], w['q' + l + 'b'], d), key = mul(x, L, d, w['k' + l], w['k' + l + 'b'], d), v = mul(x, L, d, w['v' + l], w['v' + l + 'b'], d), a = new Float32Array(L * d), row = new Float32Array(L);
			for (var hd = 0; hd < h; hd++) for (i = 0; i < L; i++) {
				var top = -Infinity, sum = 0, qi = i * d + hd * dh, s;
				for (j = 0; j < L; j++) { for (s = 0, k = 0; k < dh; k++) s += q[qi + k] * key[j * d + hd * dh + k]; row[j] = s / Math.sqrt(dh); if (row[j] > top) top = row[j]; }
				for (j = 0; j < L; j++) sum += row[j] = Math.exp(row[j] - top);
				for (j = 0; j < L; j++) for (s = row[j] / sum, k = 0; k < dh; k++) a[qi + k] += s * v[j * d + hd * dh + k];
			}
			a = mul(a, L, d, w['o' + l], w['o' + l + 'b'], d);
			for (i = 0; i < a.length; i++) x[i] += a[i];
			norm(x, L, d, w['a' + l]);
			var f = mul(x, L, d, w['f' + l], w['f' + l + 'b'], m.ff);
			for (i = 0; i < f.length; i++) f[i] = gelu(f[i]);
			f = mul(f, L, m.ff, w['g' + l], w['g' + l + 'b'], d);
			for (i = 0; i < f.length; i++) x[i] += f[i];
			norm(x, L, d, w['z' + l]);
		}
		var out = new Float32Array(d), len = 0;
		for (i = 0; i < L; i++) for (j = 0; j < d; j++) out[j] += x[i * d + j];
		for (j = 0; j < d; j++) len += out[j] * out[j];
		len = 1 / (Math.sqrt(len) || 1);
		for (j = 0; j < d; j++) out[j] *= len;
		return out;
	}

	// Одну и ту же фразу спрашивают несколько раз подряд: целиком, по частям, для каждого этапа
	var seen = new Map(), kept = null;   // kept — посчитанное при обучении: только для проверок, чтобы не считать тысячи фраз заново
	function vector(text) {
		var k = String(text || '').toLowerCase(), v = seen.get(k) || (kept && kept.get(k));
		if (!v) { v = encode(M, k); if (kept) kept.set(k, v); if (seen.size > 300) seen.clear(); seen.set(k, v); }
		return v;
	}
	/** head: { labels, bias, w: [веса меток подряд] } → {метка: логит} или null, пока модель не загружена. */
	function score(head, text) {
		if (!M || !head) return null;
		var v = vector(text), out = {}, d = M.d;
		head.labels.forEach(function (l, k) { var z = head.bias[k]; for (var j = 0; j < d; j++) z += v[j] * head.w[k * d + j]; out[l] = z; });
		return out;
	}

	function set(bytes) { M = open(bytes); seen.clear(); return true; }
	var asked = null;
	/** Окно: взять файл у главного процесса. Нет файла или моста — работаем без модели. */
	function load() {
		if (M || asked) return asked || Promise.resolve(true);
		var api = typeof window !== 'undefined' && window.winAPI && window.winAPI.voiceMeaning;
		if (!api) return Promise.resolve(false);
		asked = api().then(function (b) { return b ? set(new Uint8Array(b)) : false; }).catch(function (e) { console.warn('voice_meaning:', e && e.message); return false; });
		return asked;
	}
	if (typeof window === 'undefined' && typeof require === 'function') {
		try { set(require('fs').readFileSync(require('path').join(__dirname, 'voice_meaning.bin'))); } catch (e) { M = null; }
	}

	var API = { load: load, set: set, keep: function (map) { kept = map; }, ready: function () { return !!M; }, vector: vector, score: score, tokens: function (t) { return tokens(M, t); } };
	if (typeof window !== 'undefined') window.VoiceMeaning = API;
	if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();

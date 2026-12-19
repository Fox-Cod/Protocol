/**
 * voice_model.js — обученный помощник правил Bodycam (17.12.2026).
 *
 * Правила (voice_speech.js) узнают то, что в них записано, а одно и то же говорят сотней способов. Здесь — маленькая
 * линейная модель: по словам фразы даёт вероятность каждой метки. Веса — voice_model_data.js, их делает
 * `npm run train:speech` из tools/speech/phrases_*.txt. Без сети и без видеокарты, доли миллисекунды на фразу.
 *
 * features() — один и тот же код при обучении и в приложении: поправили — переобучить. ES5: окно — классический <script>.
 */
(function () {
	'use strict';

	function stem(w) {
		if (w.length <= 4) return w;
		return w.replace(/(ыми|ими|ого|его|ему|ому|ете|ите|ешь|ишь|етесь|итесь|ешься|ишься|ться|тся|ами|ями|ах|ях|ом|ем|ей|ой|ый|ий|ая|яя|ое|ее|ые|ие|ую|юю|ть|ся|ов|ев|[аеиоуыэюяьй])$/, '');
	}
	// Чужая речь (lean): сами по себе ничего не значат — без этого «Я тебя понял» было угрозой — в угрозах почти всегда есть «тебя»
	var EMPTY = {};
	'я мы ты вы он она они меня мне мной нас нам тебя тебе тобой вас вам вами его ее их себя себе ему ей им мой твой ваш наш это этот так же ли бы и а но да ну у в во на с со к по за из от до о об для что как или то тут там вот уже еще все всё'.split(' ').forEach(function (x) { EMPTY[x] = 1; });

	/** Признаки фразы: слова без окончаний, их пары (и через одно), начала длинных слов, вопрос, начало фразы. */
	function features(text, lean) {
		var empty = lean ? EMPTY : {}, t = String(text || '').toLowerCase().replace(/ё/g, 'е'), out = {}, i;
		var w = (t.match(/[а-яa-z]+|\d+/g) || []).map(function (x) { return /^\d/.test(x) ? '0' : x; }), s = w.map(stem);
		for (i = 0; i < w.length; i++) {
			if (!empty[w[i]]) out[s[i]] = 1;
			if (w[i].length > 5) out[w[i].slice(0, 4) + '*'] = 1;
			if (i + 1 < w.length && !(empty[w[i]] && empty[w[i + 1]])) out[s[i] + ' ' + s[i + 1]] = 1;
			if (i + 2 < w.length && !(empty[w[i]] && empty[w[i + 2]])) out[s[i] + ' _ ' + s[i + 2]] = 1;
		}
		if (w.length && !empty[w[0]]) out['^' + s[0]] = 1;
		if (/\?\s*$/.test(t)) { out['?'] = 1; for (i = 0; i < s.length; i++) if (!empty[w[i]]) out['?' + s[i]] = 1; }
		out[w.length < 4 ? '#1' : w.length < 8 ? '#2' : '#3'] = 1;
		return Object.keys(out);
	}

	/** model: { labels, bias, w: {признак: [вес по меткам]} } → {метка: вероятность}. Веса хранятся целыми, ×1/scale. */
	function predict(model, text) {
		var f = features(text, model.lean), n = Math.sqrt(f.length) || 1, z = model.bias.slice(), out = {}, i, k, row;
		for (i = 0; i < f.length; i++) {
			row = Object.prototype.hasOwnProperty.call(model.w, f[i]) ? model.w[f[i]] : null;
			if (row) for (k = 0; k < z.length; k++) z[k] += row[k] / model.scale / n;
		}
		for (k = 0; k < z.length; k++) out[model.labels[k]] = 1 / (1 + Math.exp(-z[k]));
		return out;
	}

	var API = { features: features, predict: predict };
	if (typeof window !== 'undefined') window.VoiceModel = API;
	if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();

/**
 * Пример сцены для знакомства с Bodycam (27.12.2026, просьба автора: «помощь для новичков»).
 *
 * Не картинка и не заготовленные ответы: придуманные реплики разбирает тот же voice_brain.js по кодексу выбранного сервера, поэтому
 * этапы, срок и ответ в примере — настоящие. Свой brain, со сценой пользователя не связан, микрофон не нужен.
 *
 *   VoiceDemo.build(VoiceBrain, { server, laws, search }) → { frames: [{ who, text, done: ['Обыск'], timer, tip, rows }], more } | null
 *     кадр ещё несёт t — секунду сцены, и law { num, title } у обвинения: из них же собран пример «Показать запись» (четвёртый шаг)
 *     who: 'you' | 'game' | 'other'; rows: [{ k, on }] — этапы после этой реплики; more — сколько этапов сервера в список не вошло
 */
(function (root, make) {
	if (typeof module === 'object' && module.exports) module.exports = make(function () { return require('../subs/subs_refs.js'); });
	else root.VoiceDemo = make(function () { return root.SubsRefs; });
})(typeof self !== 'undefined' ? self : this, function (refs) {
	'use strict';
	var SHOW = 6, STEP = 6;

	/** Статья об угоне в УК сервера: номер в примере обязан существовать. Не нашлась — причина без номера. */
	function theft(laws) { var a = theftArt(laws); return a ? a.num : ''; }
	function theftArt(laws) {
		var R = refs(), hit = null;
		(laws || []).forEach(function (l) {
			if (hit || !((R && R.kindOf(l.title) === 'uk') || String(l.short || '').toUpperCase() === 'УК')) return;
			(l.parts || []).forEach(function (p) { (p.chapters || []).forEach(function (c) { (c.articles || []).forEach(function (a) {
				if (!hit && /угон|неправомерн[а-я]* завладени[а-я]* (?:транспорт|авто)/i.test(a.title || '') && /^\d+(\.\d+)+$/.test(String(a.num))) hit = { num: String(a.num), title: String(a.title).replace(/[★☆*]+|\([A-Z]{1,3}(?:\s*[\/,]\s*[A-Z]{1,3})*\)|\|.*$|\[[^\]]*\]/g, ' ').replace(/^[\s—–.\-]+/, '').replace(/\s+/g, ' ').trim() };
			}); }); });
		});
		return hit;
	}
	function lines(num) {
		return [
			{ who: 'game', text: 'Вы надели наручники на John Smith' },
			{ who: 'you', text: 'Сержант Картер, полиция. Вот моё удостоверение.' },
			{ who: 'you', text: 'Сейчас я вас обыщу.' },
			{ who: 'you', text: 'Вы задержаны за угон' + (num ? ', статья ' + num + ' УК.' : ' автомобиля.') },
			{ who: 'you', text: 'Вы имеете право хранить молчание, на адвоката и на звонок. Права понятны?' },
			{ who: 'other', text: 'За что вы меня задержали?' }
		];
	}
	function build(VB, o) {
		if (!VB || !o || !(o.laws || []).length) return null;
		var b = VB.create({ server: o.server, laws: o.laws, search: o.search }), was = {}, frames = [], all = [], art = theftArt(o.laws);
		lines(art ? art.num : '').forEach(function (l, i) {
			var t = 2 + i * STEP;
			if (l.who === 'game') b.gameEvent('cuffs', t, 'наручники');
			else b.feed({ n: i + 1, track: l.who === 'you' ? 'you' : 'around', spk: l.who === 'you' ? undefined : 'S2', t0: t, t1: t + 3, text: l.text, sure: true });
			var rows = b.summary().filter(function (r) { return r.id != null; }), done = [];
			rows.forEach(function (r) { if (r.st === 'done' && !was[r.id]) { was[r.id] = 1; done.push(r.k); } });
			// наручники или обыск бывают не этапом, а пунктом внутри другого: отметка есть, а в списке этапов её нет
			if (!done.length && l.who !== 'other') b.state().steps.forEach(function (s) { if (l.who === 'game' ? s.got.cuffs != null : i === 2 && s.got.search != null) done = [l.who === 'game' ? 'Наручники' : 'Обыск']; });
			if (!done.length && l.who === 'you') return;     // порядок сервера этого не требует (Денвер, обыск) — и в примере не показываем
			var tm = l.who === 'game' ? b.timers(t).filter(function (x) { return x.id === 'detention' && x.running; })[0] : null;
			var q = l.who === 'other' ? b.state().questions.slice(-1)[0] : null;
			all = rows.map(function (r) { return { id: r.id, k: r.k }; });
			frames.push({ who: l.who, t: t, law: art && l.text.indexOf(art.num) > 0 ? art : null, text: l.text, done: done, timer: tm ? 'пошёл срок: ' + tm.minutes + ' мин' : '', tip: q ? b.draftAnswer(q) : '', on: Object.assign({}, was) });
		});
		// в список — всё, что отметится в примере, и ближайшие следующие этапы: у Детройта и Лас-Вегаса их по двадцать
		var keep = all.filter(function (r) { return was[r.id]; }).length, room = Math.max(1, SHOW - keep);
		var list = all.filter(function (r) { return was[r.id] || room-- > 0; });
		frames.forEach(function (f) { f.rows = list.map(function (r) { return { k: r.k, on: !!f.on[r.id] }; }); delete f.on; });
		return { frames: frames, more: all.length - list.length };
	}
	return { build: build, theft: theft };
});

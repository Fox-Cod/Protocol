/**
 * Что произошло в ролике: реплики и строки чата (moments_main.js) → отметки на полосе. Правила те же, что у живой Bodycam:
 * voice_brain.js и game_events.js, поэтому исправленное там работает и здесь.
 *
 *   ProtocolMoments.find({ brain, events, utts, eyes }) → Promise [{ t, label }]
 *     brain — VoiceBrain.create(…) нового разбора, events — GameEvents.create({ name, video: true })
 */
(function (root, make) {
	if (typeof module === 'object' && module.exports) module.exports = make();
	else root.ProtocolMoments = make();
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';
	var T0 = 1e12;   // часы ролика: чужие, важны только разницы

	/** Всё по порядку времени. Реплика известна, когда договорена; «это один голос» — сразу за репликой, после которой узнали. */
	function order(utts, eyes) {
		var out = [], last = 0;
		utts.forEach(function (u) { if (u.kind === 'utt') last = Math.max(last, u.t1 || u.t0 || 0); out.push({ t: last, u: u, i: out.length }) });
		eyes.forEach(function (e) { out.push({ t: e.t, e: e, i: out.length }) });
		return out.sort(function (a, b) { return a.t - b.t || a.i - b.i });
	}

	function find(o) {
		var list = order(o.utts || [], o.eyes || []), b = o.brain, g = o.events, i = 0;
		g.reset(T0);
		function one(x) {
			if (x.u) { if (x.u.kind === 'spkmerge') b.mergeVoices(x.u.from, x.u.to); else b.feed(x.u); return }
			g.read(x.e.k, x.e.l, T0 + x.t * 1000).forEach(function (v) {
				var t = v.at ? (v.at - T0) / 1000 : x.t;
				if (v.id === 'wanted') b.gameWanted(v, t); else b.gameEvent(v.id, t, v.t, v.late);
			});
		}
		return new Promise(function (ok, no) {
			(function go() {   // понемногу: окно не должно замирать на длинном ролике
				try {
					var end = Date.now() + 25;
					while (i < list.length && Date.now() < end) one(list[i++]);
					if (i < list.length) setTimeout(go, 0); else ok(marks(b));
				} catch (e) { no(e) }
			})();
		});
	}

	var SAY = { qualify: 'Объявлено основание задержания' };
	/** end — где момент кончается, если он длится (права читают полминуты).
	 *  Этапы и названные статьи — без вопросов и чужих фраз: это отметки, а не выводы. */
	function marks(b) {
		var out = b.timecodes().filter(function (x) { return x.kind === 'stage' || x.kind === 'key' }).map(function (x) { return { t: x.t, end: x.end || null, label: x.label } }), groups = [];
		(b.state().charges || []).forEach(function (c) {
			if (c.missing) return;
			var g = groups.filter(function (x) { return Math.abs(x.t - c.at) < 5 })[0];
			if (!g) groups.push(g = { t: c.at, l: [] });
			g.l.push(c.short + ' ' + c.num + (c.part ? ' ч.' + c.part : ''));
		});
		groups.forEach(function (g) {
			var why = out.filter(function (x) { return x.label === SAY.qualify && Math.abs(x.t - g.t) < 5 })[0];
			if (why) why.label = 'Объявлено основание: ' + g.l.join(', ');
			else out.push({ t: g.t, label: (g.l.length > 1 ? 'Названы статьи: ' : 'Названа статья: ') + g.l.join(', ') });
		});
		return out.sort(function (x, y) { return x.t - y.t });
	}

	return { find: find, order: order, marks: marks };
});

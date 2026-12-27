// Знакомые голоса Bodycam (24.11.2026, «Bodycam учится на ваших поправках»).
//
// Голос, которому офицер сам поставил «Напарник», запоминается: после остановки
// записи служба отдаёт центр этого голоса — отпечаток, набор чисел, по которому
// голос узнаётся (не звук и не текст), — и он ложится сюда. В следующей сцене
// служба получает знакомые голоса готовыми, и напарник узнаётся с первой реплики.
//
// Хранится только на этом ПК, в userData/bodycam_voices.json; наружу не уходит
// никогда. Запоминаются только напарники — решение автора 24.11.2026 (адвокатов,
// прокуроров и задержанных — нет: это чужие люди, а не свой экипаж).
'use strict';
const fs = require('fs');

const MAX = 12;          // больше знакомых не держим — уходит тот, кого дольше не было
const SAME = 0.72;       // центры двух записей одного человека похожи сильнее (см. MERGE_AT службы)
const OLD_W = 30;        // вес накопленного против новой сцены: голос уточняется, а не переписывается
const NEW_W = 10;

function norm(v) {
	let s = 0;
	for (const x of v) s += x * x;
	s = Math.sqrt(s) || 1;
	return v.map((x) => x / s);
}
function dot(a, b) {
	let s = 0;
	for (let i = 0; i < a.length; i++) s += a[i] * b[i];
	return s;
}
function valid(vec) {
	return Array.isArray(vec) && vec.length >= 16 && vec.length <= 4096 && vec.every((x) => typeof x === 'number' && isFinite(x));
}

function empty() { return { v: 1, voices: [] }; }

function load(file) {
	try {
		const st = JSON.parse(fs.readFileSync(file, 'utf8'));
		if (!st || !Array.isArray(st.voices)) return empty();
		st.voices = st.voices.filter((x) => x && typeof x.id === 'string' && valid(x.vec));
		return st;
	} catch (e) {
		return empty();
	}
}

function save(file, st) {
	const tmp = file + '.part';
	fs.writeFileSync(tmp, JSON.stringify(st));
	fs.renameSync(tmp, file);
}

/**
 * Запомнить голос сцены. id — знакомый голос, который служба узнала в этой сцене
 * (тогда уточняем именно его); без id — ищем похожего среди знакомых, нет — новый.
 * src 'pc' — голос из «Видео на ПК»: свой список (26.12.2026), с напарниками из игры не смешивается.
 * Возвращает id записи.
 */
function remember(st, got, id, now, src) {
	src = src === 'pc' ? 'pc' : '';
	now = now || Date.now();
	if (!got || !valid(got.vec)) return null;
	const vec = norm(got.vec);
	const n = Math.max(1, Math.min(Number(got.n) || 1, 1000));
	let hit = id ? st.voices.find((x) => x.id === id && x.vec.length === vec.length) : null;
	if (!hit) {
		let best = null, sim = -1;
		for (const x of st.voices) {
			if (x.vec.length !== vec.length || (x.src || '') !== src) continue;
			const s = dot(x.vec, vec);
			if (s > sim) { best = x; sim = s; }
		}
		if (best && sim >= SAME) hit = best;
	}
	if (hit) {
		const wo = Math.min(hit.n, OLD_W), wn = Math.min(n, NEW_W);
		hit.vec = norm(hit.vec.map((x, i) => x * wo + vec[i] * wn));
		hit.n += n;
		if (hit.lastScene !== now) hit.scenes = (hit.scenes || 0) + 1;
		hit.last = now;
		hit.lastScene = now;
		return hit.id;
	}
	const nid = 'k' + now.toString(36) + Math.floor(Math.random() * 1296).toString(36);
	const one = { id: nid, vec, n, scenes: 1, first: now, last: now, lastScene: now };
	if (src) one.src = src;
	st.voices.push(one);
	const mine = st.voices.filter((x) => (x.src || '') === src).sort((a, b) => b.last - a.last);
	if (mine.length > MAX) { const out = new Set(mine.slice(MAX)); st.voices = st.voices.filter((x) => !out.has(x)); }
	return nid;
}

/** Для службы в начале сцены: id, отпечаток — только своего источника: офицер из ролика в игре не напарник. */
function seeds(st, src) {
	return st.voices.filter((x) => (x.src || '') === (src === 'pc' ? 'pc' : '')).map((x) => ({ id: x.id, vec: x.vec.map((v) => Math.round(v * 1e5) / 1e5) }));
}

/** Для окна: без отпечатков — им там делать нечего. */
function list(st) {
	return st.voices
		.map((x) => ({ id: x.id, n: x.n, scenes: x.scenes || 1, first: x.first, last: x.last, src: x.src || '' }))
		.sort((a, b) => b.last - a.last);
}

function forget(st, id) {
	if (id === 'all') st.voices = [];
	else st.voices = st.voices.filter((x) => x.id !== id);
	return st;
}

module.exports = { load, save, remember, seeds, list, forget, MAX, SAME };

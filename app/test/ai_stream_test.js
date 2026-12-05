// Ответ ИИ потоком (ai_client.js, 04.12.2026) — без сети: поддельный воркер.
//   node test/ai_stream_test.js
// Русские буквы режутся посреди байтов (на стыке кусков сети они превращались в «�» —
// так ломалась скачанная база до 4.2.0), комментарии OpenRouter, старый воркер с JSON,
// обрыв посреди ответа, ошибка в потоке, ошибка до начала ответа.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

let fails = 0;
const ok = (c, m, extra) => { console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + m + (c || extra === undefined ? '' : ' — ' + JSON.stringify(extra))); if (!c) fails++; };

// поток из кусков байтов; drop — оборвать после стольких кусков (ошибка чтения)
function sse(chunks, drop) {
	let i = 0;
	return new ReadableStream({
		pull(c) {
			if (drop != null && i === drop) { c.error(new Error('сеть пропала')); return; }
			if (i >= chunks.length) { c.close(); return; }
			c.enqueue(chunks[i++]);
		},
	});
}
// весь текст событий → куски байтов по n байт (режут и буквы, и строки)
function bytes(text, n) {
	const b = Buffer.from(text, 'utf8'), out = [];
	for (let i = 0; i < b.length; i += n) out.push(new Uint8Array(b.subarray(i, i + n)));
	return out;
}
const ev = (s) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: s } }] }) + '\n\n';
const ANSWER = ['ГЛАВНОЕ: УК ст. 12.8 — Незаконный оборот оружия\n', 'НАКАЗАНИЕ: до 4 лет', ' лишения свободы\n', 'ПОЧЕМУ: ношение без лицензии ёмко и щёлк'];
const FULL = ANSWER.join('');

function load(fetchImpl) {
	const win = { AI_CONFIG: { PROXY_URL: 'https://worker.example/', APP_SECRET: 's', MODEL: 'gpt-5.4-mini' } };
	const ctx = vm.createContext({ window: win, fetch: fetchImpl, AbortController, TextDecoder, setTimeout, clearTimeout, Promise, JSON, Object, Error, console });
	vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'ai_client.js'), 'utf8'), ctx);
	return win.makeProxyLLM();
}

(async () => {
	const bodies = [];
	let mode = 'stream';
	const llm = load(async (url, init) => {
		const body = JSON.parse(init.body);
		bodies.push(body);
		if (mode === 'err403') return new Response('{"error":"доступ запрещён"}', { status: 403, headers: { 'Content-Type': 'application/json' } });
		if (!body.stream || mode === 'old') return new Response(JSON.stringify({ text: FULL }), { status: 200, headers: { 'Content-Type': 'application/json' } });
		const text = ': OPENROUTER PROCESSING\n\n' + ANSWER.map(ev).join('') + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10}}\n\n' + (mode === 'nodone' ? '' : 'data: [DONE]\n\n');
		if (mode === 'drop') return new Response(sse(bytes(text, 7), 6), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
		if (mode === 'evterr') return new Response(sse(bytes(ev('Начало') + 'data: {"error":{"message":"server_error"}}\n\n', 5)), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
		return new Response(sse(bytes(text, 7)), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
	});

	// 1. поток: куски по 7 байт режут русские буквы пополам
	let seen = [];
	let t = await llm('sys', 'вопрос', { onDelta: (s) => seen.push(s) });
	ok(t === FULL, 'поток собран целиком, без «�»', t);
	ok(seen.length >= 4 && seen.every((s, i) => i === 0 || s.startsWith(seen[i - 1])) && seen[seen.length - 1] === FULL, 'onDelta: текст растёт кусками (' + seen.length + ' раз), последний — весь ответ');
	ok(!seen.some((s) => s.includes('�')), 'ни в одном куске нет «�»');
	ok(bodies[0].stream === true && bodies[0].system === 'sys' && bodies[0].user === 'вопрос', 'воркеру ушло stream: true');

	// 2. без onDelta — как раньше, без stream
	bodies.length = 0;
	t = await llm('sys', 'вопрос');
	ok(t === FULL && !bodies[0].stream, 'без onDelta — обычный запрос (аудит, Alt+Q, прочее)');

	// 3. старый воркер: stream проигнорирован, пришёл JSON
	mode = 'old'; seen = []; bodies.length = 0;
	t = await llm('sys', 'вопрос', { onDelta: (s) => seen.push(s) });
	ok(t === FULL && seen.length === 1 && seen[0] === FULL && bodies.length === 1, 'старый воркер (JSON) — ответ целиком, один запрос');

	// 4. обрыв посреди потока — кусок с экрана убран, один обычный запрос
	mode = 'drop'; seen = []; bodies.length = 0;
	t = await llm('sys', 'вопрос', { onDelta: (s) => seen.push(s) });
	ok(t === FULL, 'обрыв посреди — ответ получен обычным запросом', t);
	ok(bodies.length === 2 && bodies[0].stream === true && !bodies[1].stream, 'второй запрос — без потока');
	ok(seen.includes('') && seen[seen.length - 1] === FULL, 'показанный кусок убран (onDelta(\'\')), потом весь ответ');

	// 5. поток кончился без [DONE] — считается обрывом
	mode = 'nodone'; bodies.length = 0;
	t = await llm('sys', 'вопрос', { onDelta: () => {} });
	ok(t === FULL && bodies.length === 2, 'нет [DONE] — повтор обычным запросом');

	// 6. ошибка внутри потока
	mode = 'evterr'; bodies.length = 0; seen = [];
	t = await llm('sys', 'вопрос', { onDelta: (s) => seen.push(s) });
	ok(t === FULL && bodies.length === 2 && seen[0] === 'Начало', 'ошибка в потоке — повтор обычным запросом');

	// 7. ошибка до начала ответа — понятный текст, без повтора
	mode = 'err403'; bodies.length = 0;
	let err = null;
	try { await llm('sys', 'вопрос', { onDelta: () => {} }); } catch (e) { err = e; }
	ok(err && /APP_SECRET/.test(err.message) && bodies.length === 1, 'отказ воркера до потока — та же ошибка, что раньше', err && err.message);

	// 8. onDelta, бросающий исключение, не ломает приём
	mode = 'stream';
	t = await llm('sys', 'вопрос', { onDelta: () => { throw new Error('окно упало'); } });
	ok(t === FULL, 'исключение в onDelta не рвёт ответ');

	console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'ответ потоком: всё в порядке');
	process.exit(fails ? 1 : 0);
})();

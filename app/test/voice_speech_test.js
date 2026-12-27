/**
 * Понимает ли Bodycam офицера (voice_speech.js) и не врёт ли «не прозвучало». Запуск: npm run test:speech
 *
 * Фразы — speech_phrases.js. Часть набора писалась отложенной, после правок: на незнакомых фразах выходило
 * 83 → 85 → 91 % (до 17.12.2026 — 42 → 48 → 51 %), ложных отметок 11 → 12 → 5 % (было 33, 18, 23 %). Новую фразу,
 * которую Bodycam не понял, дописывать сюда.
 */
const fs = require('fs');
const path = require('path');
const VB = require('../bodycam/voice_brain.js');
const VP = require('../bodycam/voice_procedure.js');
const VS = require('../bodycam/voice_speech.js');
const P = require('./speech_phrases.js');

const DATA = path.join(__dirname, '..', 'data');
let fails = 0;
require('../tools/speech/train.js').warm();
function ok(c, what) { if (!c) fails++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + what); }
function load(s) {
	const d = JSON.parse(fs.readFileSync(path.join(DATA, s + '.json'), 'utf8')), x = d.sets || d;
	return Object.keys(x).map((k) => Object.assign({ id: k }, x[k])).filter((l) => l && l.parts);
}
const base = {};
const SERVERS = fs.readdirSync(DATA).filter((f) => /\.json$/.test(f) && !/manifest|rules/.test(f)).map((f) => f.slice(0, -5));
SERVERS.forEach((s) => { base[s] = load(s); });
function scene(server, texts) {
	const b = VB.create({ server, laws: base[server] });
	texts.forEach((t, i) => b.feed({ n: i + 1, track: 'you', t0: i * 12, t1: i * 12 + 6, text: t, sure: true }));
	return b;
}
// что отметила последняя фраза
function marks(text, before) {
	const all = (before || []).concat(text), b = scene('orlando', all), at = (all.length - 1) * 12, st = b.state(), o = {};
	st.steps.forEach((s) => Object.keys(s.got).forEach((k) => { if (s.got[k] === at) o[k] = 1; }));
	Object.keys(st.seen).forEach((k) => { if (st.seen[k] === at) o[k] = 1; });
	return o;
}

console.log('\n── фразы офицера ──');
const ARR = ['Руки за спину.'], READ = ['Руки за спину.', 'Вы имеете право хранить молчание.', 'Сержант Браун, вот жетон.', 'Назовите имя и фамилию.', 'Едем в участок.'];
const CTX = { call: READ, lawyerMeet: ['Руки за спину.', 'Вызываю адвоката.'], cuffs: [], badge: [], qualify: [] };
// чего не узнаёт и так оставлено: «руки за голову» говорят и без наручников, «адвоката будем ждать?» — не предложение прав
const KNOWN_MISS = ['Руки за голову, медленно повернитесь ко мне спиной.', 'Адвоката будем ждать или нет?'];
Object.keys(P.say).forEach((k) => {
	const bad = P.say[k].filter((t) => KNOWN_MISS.indexOf(t) < 0 && !marks(t, CTX[k] || ARR)[k]);
	ok(!bad.length, k + ': ' + (P.say[k].length - bad.length) + ' из ' + P.say[k].length + (bad.length ? ' — нет: ' + bad.join(' | ') : ''));
});
const lie = P.not.filter(([t, k]) => marks(t)[k] || (k !== 'cuffs' && marks(t, ARR)[k]));
ok(!lie.length, 'лишнего не отмечает: ' + P.not.length + ' фраз' + (lie.length ? ' — отметил: ' + lie.map((x) => x[1] + ' «' + x[0] + '»').join(' | ') : ''));
ok(scene('orlando', ['Снимаю с вас наручники, вы свободны.']).state().startAt == null, '«Снимаю наручники» задержания не начинает');

// само чтение прав не отмечает ни звонка, ни адвоката: их только пообещали
const loud = [];
SERVERS.forEach((s) => {
	const pts = VB.create({ server: s, laws: base[s] }).state().miranda.points.map((p) => p.text);
	[pts, [pts.join(' ')], ['Вы можете хранить молчание.', 'Если вам нужен адвокат, он будет предоставлен.', 'У вас есть право на один телефонный звонок.', 'Вам ясны ваши права?']].forEach((texts) => {
		const st = scene(s, ['Руки за спину.'].concat(texts)).state();
		['rights', 'call', 'lawyerCalled', 'lawyerMeet'].forEach((k) => { if (st.seen[k] != null) loud.push(s + ' ' + k); });
	});
});
ok(!loud.length, 'чтение прав не отмечает звонок и адвоката — дословно, по фразам и своими словами, 19 серверов' + (loud.length ? ': ' + loud.join(', ') : ''));

console.log('\n── обученная модель ──');
{
	const T = require('../tools/speech/train.js'), D = require('../bodycam/voice_model_data.js');
	ok(D.stamp === T.stamp(), 'веса сделаны из нынешних фраз (иначе — npm run train:speech)');
	const heard = (t) => { const h = VS.heard(t, { norm: (x) => VB.deslang(x).text, started: true, seen: {}, mic: true }); return Object.keys(h.topics).concat(Object.keys(h.events)); };
	const rows = T.read('phrases_officer.txt');
	const got = rows.filter((r) => { const h = heard(r.text); return r.y.every((k) => h.indexOf(k) >= 0 || k === 'lawyerMeet'); });
	ok(got.length / rows.length > 0.95, 'обучающие фразы узнаются: ' + got.length + ' из ' + rows.length);
	const chat = T.chat(), odd = chat.filter((r) => heard(r.text).length);
	ok(odd.length / chat.length < 0.02, 'обычный разговор этапами не считается: лишних ' + odd.length + ' из ' + chat.length + (odd.length ? ' — ' + odd.map((r) => r.text).join(' | ') : ''));
	const VO = require('../bodycam/voice_others.js'), blame = T.read('phrases_others.txt').filter((r) => !r.y.length && VO.heard(r.text, (x) => VB.deslang(x).text).length);
	ok(blame.length <= 8, 'невиновные в чужой речи: обвинено ' + blame.length + (blame.length ? ' — ' + blame.map((r) => r.text).join(' | ') : ''));
}

console.log('\n── вопрос ли это к офицеру и что ответить ──');
{
	const T = require('../tools/speech/train.js'), VA = require('../bodycam/voice_asks.js'), norm = (x) => VB.deslang(x).text;
	const rows = T.read('phrases_asks.txt'), ask = (t, role) => VA.heard(t, { norm, role });
	const need = rows.filter((r) => r.y.length), idle = rows.filter((r) => !r.y.length);
	const got = need.filter((r) => ask(r.text, 'lawyer') === r.y[0]), odd = idle.filter((r) => ask(r.text, 'lawyer'));
	ok(got.length / need.length > 0.95, 'вопросы по делу: тема верна у ' + got.length + ' из ' + need.length);
	const blind = ['Куда тут машину поставить?', 'Вы меня нанимаете?', 'Какой у вас кабинет?', 'Во сколько суд?', 'Коллега, у вас есть зарядка?'].filter((t) => ask(t, 'lawyer'));
	ok(!blind.length, 'тему модель не узнала — молчим, а не отвечаем наугад' + (blind.length ? ': ' + blind.join(' | ') : ''));
	ok(odd.length / idle.length < 0.06, 'не вопросы («где у вас парковка?»): лишних ' + odd.length + ' из ' + idle.length);
	const chat = T.chat().filter((r, i) => i % 4 === 0), loud = chat.filter((r) => ask(r.text, 'lawyer'));
	ok(loud.length / chat.length < 0.03, 'обычный разговор адвоката ИИ не тратит: ' + loud.length + ' из ' + chat.length);
	['Как дела?', 'Вы меня слышите?', 'Куда мне машину поставить?', 'Где здесь туалет?'].forEach((t) => ok(!ask(t, 'lawyer') && !ask(t, 'prosecutor'), 'адвокат и прокурор, не по делу: «' + t + '»'));

	// одна карточка на один вопрос
	const b = VB.create({ server: 'orlando', laws: base.orlando });
	const say = (track, t, text, spk) => b.feed({ track, t0: t, t1: t + 2, text, sure: true, spk });
	say('you', 1, 'Руки за спину, вы задержаны по подозрению в угоне.');
	say('around', 10, 'Я адвокат задержанного.', 'S2');
	say('around', 20, 'Задержание незаконное!', 'S2'); say('around', 23, 'Вы нарушили процедуру.', 'S2');
	ok(b.state().questions.length === 1 && /процедуру/.test(b.state().questions[0].text), 'фраза, разорванная паузой, — одна карточка: ' + b.state().questions.map((q) => q.text).join(' | '));
	say('around', 40, 'Ему звонок предоставили?', 'S2'); say('around', 60, 'Звонок ему предоставили или нет?', 'S2');
	ok(b.state().questions.length === 2, 'переспросил то же самое — новой карточки и запроса к ИИ нет');
	say('around', 80, 'Почему не дали позвонить?', 'S2');
	ok(b.state().questions.length === 3, 'а другой вопрос о звонке — отдельно');

	// трудный разговор: ответ — факты и статья сервера, совет — отдельно и не для чтения вслух
	const c = b.overlay(90).questions.filter((q) => /незаконное/.test(q.text))[0];
	ok(/угон/.test(c.answer) && !/права/i.test(c.answer) && /Не слышно: права, удостоверение/.test(c.tip), '«незаконно» без прав: в ответе права не выдуманы, в совете — что не прозвучало: ' + c.answer + ' ▸ ' + c.tip);
	// настоящие ответы ИИ с живого замера 18.12.2026: чего офицеру вслух говорить не надо
	const cq = b.state().questions[0].id, said = (id, t) => { b.setAi(id, t); return b.state().questions.filter((q) => q.id === id)[0].ai; };
	ok(said(cq, 'Права не зачитывались, это подтверждается. Наручники надеты в 21:30, задержан по подозрению в угоне.') === 'Наручники надеты в 21:30, задержан по подозрению в угоне.',
		'на «вы нарушили порядок» офицер сам на себя не наговаривает — об этом ему говорит совет');
	say('around', 200, 'Права моему клиенту зачитали?', 'S2'); say('around', 220, 'Под залог его выпустите?', 'S2');
	const rq = b.state().questions.filter((q) => q.topic === 'rights')[0], bq = b.state().questions.filter((q) => q.topic === 'bail')[0];
	ok(said(rq.id, 'Права ещё не зачитывались.') === 'Права ещё не зачитывались.', 'на прямой вопрос о правах ответ честный');
	ok(said(bq.id, 'Это решите вы. Сумма — не менее 25.000$.') === 'Сумма — не менее 25.000$.', 'залог: адвокату не говорится «это решите вы»');
	say('around', 240, 'Мой клиент хочет залог.', 'S2');
	ok(said(bq.id, 'Выход под залог — не менее 25.000$. Решение по залогу — за вами.') === 'Выход под залог — не менее 25.000$.', 'то же другими словами: «решение — за вами» адвокату не говорится');
	ok(said(cq, 'Процедура задержания — ПК ст.17.') !== 'Процедура задержания — ПК ст.17.' && b.state().questions[0].aiState !== 'ready', 'на возражение без единого факта ответ ИИ не берётся — остаётся ответ по записи');

	// трудные положения (18.12.2026): новичок теряется на них, а не на «права зачитали?»
	const hard = (srv, text, role, before) => {
		const h = VB.create({ server: srv, laws: base[srv] }), f = (track, t, x, spk) => h.feed({ track, t0: t, t1: t + 2, text: x, sure: true, spk });
		f('you', 1, 'Руки за спину, вы задержаны по подозрению в краже.'); f('you', 20, 'Вызываю адвоката.'); (before || []).forEach((x, i) => f('you', 25 + i * 5, x));
		f('around', 60, 'Угу, слышу.', 'S1'); h.setVoiceRole('S1', role || 'detainee');
		const found = f('around', 400, text, 'S1').filter((x) => x.type === 'question')[0];
		const card = h.overlay(402).questions.filter((x) => x.text === text)[0];
		return { topic: found ? h.state().questions.filter((x) => x.id === found.id)[0].topic : '', ai: found && found.ai, answer: card ? card.answer : '', tip: card ? card.tip : '' };
	};
	let hq = hard('orlando', 'Мне плохо, вызовите медика!');
	ok(hq.topic === 'medic' && hq.ai === false && /Вызываю медика/.test(hq.answer) && /рации/.test(hq.tip), 'ранен: ответ сразу, без ИИ, и совет вызвать медика');
	hq = hard('orlando', 'Где медики, человек ранен!', 'lawyer', ['Вызываю медиков на место задержания.']);
	ok(/^Медик вызван в /.test(hq.answer) && !hq.tip, 'медик уже вызван — говорится время, совета нет: ' + hq.answer);
	hq = hard('orlando', 'Давай я тебе денег дам, и ты меня отпустишь.');
	ok(hq.topic === 'bribe' && /^Нет\. Это дача взятки — УК ст\.15\.5/.test(hq.answer), 'взятка: отказ и статья сервера: ' + hq.answer);
	ok(/деньги я не возьму/.test(hard('losangeles', 'Давай я тебе денег дам, и ты меня отпустишь.').answer), 'Лос-Анджелес: статьи о взятке нет — номер не выдуман');
	hq = hard('orlando', 'У меня неприкосновенность, я сенатор.');
	ok(hq.topic === 'immune' && /удостоверение/.test(hq.answer) && /ПК ст\.19/.test(hq.tip), '«я сенатор» — проверить удостоверение, порядок для служащих — статьёй: ' + hq.tip);
	hq = hard('orlando', 'Зачем вы избили моего клиента?', 'lawyer');
	ok(hq.topic === 'force' && /ПК ст\.37/.test(hq.answer) && /Скажите сами/.test(hq.tip), 'сила: не выдумана и не отрицается, стадии — статьёй: ' + hq.answer);
	ok(/ПК ст\.17.*продолжается/.test(hard('dallas', 'А если адвокат не приедет?').answer), 'Даллас: адвокат не приедет — словами кодекса');
	ok(/^Адвокат вызван/.test(hard('orlando', 'А если адвокат не приедет?').answer), 'Орландо: в кодексе об этом ни слова — ответ по записи, ничего не выдумано');
	['Отпусти меня, и разойдёмся.', 'Денег у меня нет.', 'Я работаю в такси.', 'Врач уже приехал.', 'Он первый меня ударил.'].forEach((t) => ok(!hard('orlando', t).topic, 'не трудное положение: «' + t + '»'));
	const noBribe = SERVERS.filter((s) => !/ст\./.test(VB.create({ server: s, laws: base[s] }).draftAnswer({ topic: 'bribe', text: '' })));
	ok(noBribe.join() === 'losangeles', 'дача взятки — статьёй у всех, кроме Лос-Анджелеса: ' + noBribe.join(', '));
	const noBail = [], noCompl = [];
	SERVERS.forEach((s) => {
		const x = VB.create({ server: s, laws: base[s] });
		if (!/ст\./.test(x.draftAnswer({ topic: 'bail', text: 'Можно выйти под залог?' }))) noBail.push(s);
		if (!/ст\./.test(x.draftAnswer({ topic: 'complaint', text: 'Я подам жалобу' }))) noCompl.push(s);
	});
	ok(!noBail.length, 'залог — со статьёй сервера везде (у Чикаго — УК ст.5.4, с 19.12.2026): ' + (noBail.join(', ') || 'все'));
	ok(!noCompl.length, 'жалоба — со статьёй сервера на всех' + (noCompl.length ? ' — нет: ' + noCompl.join(', ') : ''));

	// роли: догадка модели — всегда с «?», кодовое слово её перекрывает
	const v = VB.create({ server: 'orlando', laws: base.orlando });
	['Не отвечайте на их вопросы.', 'Он будет отвечать только при мне.', 'Прошу больше его не допрашивать.'].forEach((t, i) => v.feed({ track: 'around', t0: 10 + i * 20, t1: 12 + i * 20, text: t, sure: true, spk: 'S1' }));
	ok(v.who({ track: 'around', spk: 'S1' }).role === 'lawyer', 'адвокат узнан без слова «адвокат»: ' + v.who({ track: 'around', spk: 'S1' }).label);
	const g = VB.create({ server: 'orlando', laws: base.orlando });
	g.feed({ track: 'you', t0: 1, t1: 4, text: 'Руки за спину. Вы задержаны за угон автомобиля.', sure: true });   // без задержания задержанного нет (19.12.2026)
	['Вы меня с кем-то перепутали.', 'Я просто рядом стоял.', 'И что теперь со мной будет?'].forEach((t, i) => g.feed({ track: 'around', t0: 10 + i * 20, t1: 12 + i * 20, text: t, sure: true, spk: 'S1' }));
	const gw = g.who({ track: 'around', spk: 'S1' });
	ok(gw.role === 'detainee' && gw.how !== 'words' && /\?$/.test(gw.label), 'роль от модели — догадка: ' + gw.label);
	g.feed({ track: 'around', t0: 90, t1: 92, text: 'Я его адвокат.', sure: true, spk: 'S1' });
	ok(g.who({ track: 'around', spk: 'S1' }).label === 'Адвокат', '«Я его адвокат» перекрывает догадку модели');
}

console.log('\n── основание ──');
[['Вы задержаны по статье двенадцать восемь.', 'по статье двенадцать восемь', 'УК 12.8'],
	['Вы задержаны, статья 10.5 уголовного кодекса.', 'статья 10.5 уголовного кодекса', 'УК 10.5'],
	['Вы задержаны по статье 12 8 уголовного кодекса.', 'по статье 12 8 уголовного кодекса', 'УК 12.8'],
	['Вы задержаны, шесть один, девять два УК.', 'шесть один, девять два УК', 'УК 6.1, УК 9.2'],
	['Причина задержания — незаконное ношение оружия.', 'незаконное ношение оружия', ''],
	['Вы задержаны. По статье 12.8.', 'По статье 12.8', 'УК 12.8'],
	['За нападение на меня вы задержаны.', 'За нападение на меня', ''],
	['Вы в розыске, поэтому я вас задерживаю.', 'в розыске', '']
].forEach(([t, want, art]) => {
	const f = scene('orlando', [t]).state().fabula;
	const a = f ? (f.named || []).map((x) => x.short + ' ' + x.num).join(', ') : '';
	ok(f && f.text === want && a === art, '«' + t + '» → ' + (f ? '«' + f.text + '» ' + a : 'нет'));
});
ok(!scene('orlando', ['Вы задержаны, понятно?']).state().fabula, '«Вы задержаны, понятно?» — задержан, но основания в этом нет');
ok(VS.sentences('По ст. 12.8 УК. Руки!').length === 2, 'предложения: номер и «ст.» не рвутся');

console.log('\n── сцена своими словами на всех серверах ──');
[['полная', ['Здравствуйте, офицер Джонсон, полиция Лос-Сантоса, вот моё удостоверение.', 'Я вас задерживаю за угон автомобиля.', 'Надеваю наручники.', 'Обыскиваю вас.',
	'Вы имеете право хранить молчание, всё что скажете будет использовано против вас в суде. У вас есть право на адвоката и на звонок. Права понятны?',
	'Как вас зовут? Покажите паспорт.', 'Садитесь в машину, едем в участок.', 'Хотите воспользоваться своими правами, звонок или адвоката?', 'Сейчас вызову вам адвоката.']],
['грубая', ['Руки за спину.', 'Сержант Браун, департамент полиции.', 'Короче, ты арестован по статье двенадцать восемь.',
	'Можете хранить молчание, всё сказанное используют против вас. Есть право на звонок и на адвоката.', 'Имя, фамилия?', 'Везу тебя в департамент.', 'Адвокат нужен?', 'Вызываю адвоката.']]
].forEach(([name, texts]) => {
	const bad = SERVERS.filter((s) => scene(s, texts).overlay(texts.length * 12).missed.length);
	ok(!bad.length, name + ': ложного «не прозвучало» нет ни на одном из ' + SERVERS.length + (bad.length ? ' — есть: ' + bad.join(', ') : ''));
	const no = SERVERS.filter((s) => { const st = scene(s, texts).state(); return st.startAt == null || !st.fabula || st.seen.lawyerCalled == null; });
	ok(!no.length, name + ': задержание, основание и вызов адвоката — везде' + (no.length ? ' — нет: ' + no.join(', ') : ''));
});
{	// настоящий пропуск по-прежнему виден
	const b = scene('orlando', ['Руки за спину.', 'Вы задержаны за угон.', 'Имя, фамилия?']);
	ok(b.overlay(40).missed.some((m) => /удостоверени/i.test(m.title)), 'не представился — «не прозвучало» есть');
}

console.log('\n── порядок и сроки из новых ПК ──');
{
	const sf = VP.read(base.sanfrancisco), f = sf.steps[0];
	ok(sf.steps.length >= 14 && f.need[0] === 'cuffs' && /ст\.18/.test(f.ref), 'Сан-Франциско: шаги из «Стадия I…IV», а не названия стадий: ' + sf.steps.length + ', первый — ' + f.ref);
	ok(sf.stages && /Начало/.test(sf.stages[1]) && sf.swaps.length === 3, 'Сан-Франциско: названия стадий, порядок внутри первых трёх свободный');
	['houston', 'lasvegas', 'phoenix'].forEach((s) => {
		const t = VP.read(base[s]).timers.filter((x) => x.id === 'detention')[0];
		ok(t && t.minutes === 60, s + ': срок задержания 60 минут — ' + (t ? t.ref : 'нет'));
	});
	const need = (s, k) => (VP.read(base[s]).steps.filter((x) => x.key === k)[0] || { need: [] }).need.join('+');
	ok(need('losangeles', '5') === 'miranda', 'Лос-Анджелес п.5 «уведомление о правах» — права');
	ok(need('chicago', '4') === 'qualify' && need('chicago', '6') === 'deliver' && need('chicago', '7') === 'rights', 'Чикаго: основание, доставка, права');
	ok(need('boston', 'б') === 'badge' && need('boston', 'д') === 'search' && need('boston', 'з') === 'rights', 'Бостон: представиться, досмотр, права');
}

console.log('\n── вопросы адвоката ──');
[['Права ему читали?', 'rights'], ['Есть видеофиксация нарушения?', 'video'], ['Покажите бодикамеру.', 'video'], ['Предоставьте запись задержания.', 'video'], ['Какие у вас доказательства?', 'proof'],
	['Свидетели есть?', 'proof'], ['Где вы его задержали?', 'where'], ['Кто проводил задержание?', 'badge'], ['На каком основании задержан мой клиент?', 'basis'], ['Обыск проводили?', 'search']
].forEach(([t, want]) => {
	const b = VB.create({ server: 'orlando', laws: base.orlando });
	b.feed({ n: 1, track: 'around', spk: 'S1', t0: 5, t1: 8, text: t, sure: true });
	const q = b.state().questions[0];
	ok(q && q.topic === want, '«' + t + '» — ' + (q ? q.topic : 'не замечен'));
});

console.log('\n── права своими словами, основание по номеру, место адвоката ──');
{
	const play = (s, lines) => { const b = VB.create({ server: s, laws: base[s] }); lines.forEach((t, i) => b.feed({ n: i + 1, track: 'you', t0: i * 9, t1: i * 9 + 5, text: t, sure: true })); return b; };
	const done = (b, re) => b.state().miranda.points.filter((p) => re.test(p.text) && !/^Если/.test(p.text)).every((p) => p.done);
	const all = (what, f) => { const bad = SERVERS.filter((s) => !f(s)); ok(!bad.length, what + (bad.length ? ': ' + bad.join(', ') : ' — все ' + SERVERS.length)); };
	all('«право на адвоката и на звонок» — оба пункта', (s) => { const b = play(s, ['Вы имеете право хранить молчание, всё что скажете будет использовано против вас в суде. У вас есть право на адвоката и на звонок.']); return done(b, /молчани|против вас|звонок|адвокат/i); });
	all('по одному пункту в реплике', (s) => done(play(s, ['Можете хранить молчание.', 'Всё что скажете обернётся против вас.', 'Есть право на один звонок.', 'И на адвоката, частного или государственного.', 'Права понятны?']), /молчани|против вас|звонок|адвокат|понимаете|ясны/i));
	const count = (b) => b.state().miranda.points.filter((p) => p.done).length;
	all('«Хотите звонок или адвоката?» — не чтение прав', (s) => count(play(s, ['Вы имеете право хранить молчание.', 'Хотите воспользоваться правом на звонок или адвоката?', 'Вам нужен адвокат?', 'Понятно, едем.'])) <= 1);
	all('разговор об адвокате до прав — ничего', (s) => count(play(s, ['Адвокат приедет, звонок потом.', 'Понимаете?'])) === 0);
	const arts = (s, t) => ((play(s, [t]).state().fabula || {}).articles || []).map((x) => x.short + ' ' + x.num).join(', ');
	ok(arts('orlando', 'Я вас задерживаю, шесть один УК.') === 'УК 6.1', 'назван номер — основание по нему, а не по словам: ' + arts('orlando', 'Я вас задерживаю, шесть один УК.'));
	ok(arts('orlando', 'Я вас задерживаю, девяносто девять один УК.') === '', 'такого номера нет — посторонней статьи не показываем');
	all('адвокат — сразу за «Предложите реализовать права»', (s) => { const t = play(s, []).overlay(0).stages.map((x) => x.id), i = t.indexOf('lawyerCalled'), st = play(s, []).overlay(0).stages; return /реализовать права/.test(st[i - 1].title) && t[i + 1] === 'lawyerMeet'; });
	const sf = play('sanfrancisco', ['Руки за спину.']);
	for (let i = 0; i < 30 && sf.overlay(60).next.kind !== 'done'; i++) { const n = sf.overlay(60).next; if (n.stage !== sf.overlay(60).stages.findIndex((x) => x.id === n.id) + 1) { ok(false, 'номер этапа не совпал: ' + n.title); break; } sf.stage(60 + i); }
	ok(sf.overlay(99).next.kind === 'done' && sf.overlay(99).stages.every((x) => x.status === 'done'), 'Сан-Франциско: клавишей проходится вся процедура, номера по порядку');
}

console.log('\n── адвокат на месте, ответы без прокурора ──');
{
	const scene = (s, off, law) => { const b = VB.create({ server: s, laws: base[s] }); off.forEach((t, i) => b.feed({ n: i + 1, track: 'you', t0: i * 20, t1: i * 20 + 5, text: t, sure: true })); (law || []).forEach((t, i) => b.feed({ n: 50 + i, track: 'around', spk: 'S2', t0: 200 + i * 10, t1: 204 + i * 10, text: t, sure: true })); b.overlay(230); return b; };
	const OFF = ['Руки за спину.', 'Обыскиваю вас, изымаю пистолет.', 'Вызываю адвоката.'];
	const last = (b) => (b.state().questions.slice(-1)[0] || {}).answer || '—';
	const bad = SERVERS.filter((s) => scene(s, OFF, ['Здравствуйте, я адвокат задержанного.']).state().seen.lawyerMeet !== 200);
	ok(!bad.length, 'адвокат представился — прибыл, срок беседы пошёл: ' + (bad.join(', ') || 'все ' + SERVERS.length));
	ok(scene('orlando', OFF, ['Я адвокат, уже еду к вам, буду через пять минут.']).state().seen.lawyerMeet == null, '«адвокат, уже еду» — ещё не прибыл');
	ok(scene('orlando', OFF.slice(0, 1), ['Здравствуйте, я адвокат задержанного.']).state().seen.lawyerMeet == null, 'вызов не отмечен — прибытие само не ставится');
	const ask = (q, off) => last(scene('orlando', off || OFF, ['Здравствуйте, я адвокат задержанного.', q]));
	ok(!/прокурор/i.test(ask('Когда вы его отпустите?')) && /истекает/.test(ask('Когда вы его отпустите?')), 'обычное задержание, «когда отпустите» — срок, а не прокурор: ' + ask('Когда вы его отпустите?'));
	ok(/3 мин назад/.test(ask('Сколько он уже задержан?')), 'сколько задержан — готовым числом: ' + ask('Сколько он уже задержан?'));
	ok(/изымаю пистолет/.test(ask('Что вы у него изъяли?')) && /не отмечено/.test(ask('Что вы у него изъяли?', ['Руки за спину.'])), 'что изъяли — словами офицера или «не отмечено»');
	ok(/на месте/.test(ask('Адвоката когда вызвали?', ['Руки за спину.'])), 'адвокат уже здесь, вызов не отмечен — не «ещё не вызывали»');
}

console.log('\n── целые сцены: что окно отвечает новичку (18.12.2026) ──');
{
	// [track/голос, реплика] → последний вопрос с ответом и советом
	const play = (server, lines) => {
		const b = VB.create({ server, laws: load(server) }); let t = 0;
		lines.forEach(([who, text]) => { t += 6; b.feed({ track: who === 'ВЫ' ? 'you' : 'around', spk: who === 'ВЫ' ? undefined : who, t0: t, t1: t + 3, text, sure: true }); });
		const q = b.state().questions.slice(-1)[0], o = q && b.overlay(t + 1).questions.find((x) => x.id === q.id);
		return { b, q, a: (o && o.answer) || '', tip: (o && o.tip) || '' };
	};
	const ARR2 = [['ВЫ', 'Руки за спину. Вы задержаны за угон автомобиля.']], SHORT = ['ВЫ', 'Короче, можешь молчать, всё что скажешь пойдёт против тебя. Адвоката можешь позвать и позвонить один раз. Понял?'];
	let r = play('orlando', ARR2.concat([SHORT, ['S2', 'Я адвокат задержанного. Права ему когда зачитали?']]));
	ok(/Права зачитаны в 0:12/.test(r.a), '«можешь молчать, всё пойдёт против тебя» — права зачитаны: ' + r.a);
	ok(r.b.state().seen.rights == null, '…и это чтение прав, а не предложенный звонок');
	r = play('orlando', [['ВЫ', 'Добрый день, документы на машину.'], ['S1', 'А что я нарушил?']]);
	ok(/Назовите нарушение/.test(r.a) && !/Права/.test(r.a), 'остановка: до задержания прав и основания не требует');
	r = play('losangeles', [['ВЫ', 'Ты витрину разбил. Короче, арестован.'], ['S1', 'За что меня задержали?']]);
	ok(/Ты витрину разбил/.test(r.a), 'причина — предыдущим предложением: ' + r.a);
	ok(play('orlando', [['ВЫ', 'Ты угнал полицейскую машину. Ты арестован.']]).b.state().fabula, '«ты угнал машину. Ты арестован» — причина есть');
	ok(!/«/.test((play('orlando', [['ВЫ', 'Вы меня не поняли. Вы задержаны.'], ['S1', 'За что меня задержали?']]).b.state().fabula || { text: '' }).text), '«вы меня не поняли» — не причина');
	r = play('orlando', ARR2.concat([['S1', 'Отпустите меня, я ничего не делал.'], ['S1', 'Мой отец — губернатор, вас всех уволят!']]));
	ok(r.q.topic !== 'immune' || !/предъявите удостоверение/.test(r.a), 'должность отца — удостоверение не спрашиваем: ' + r.a);
	r = play('orlando', ARR2.concat([['S2', 'Я адвокат задержанного. Медиков вызывали?']]));
	ok(/не отмечен/.test(r.a), 'медиков не вызывали — так и говорим: ' + r.a);
	r = play('orlando', ARR2.concat([['ВЫ', 'Сейчас я тебя обыщу.'], ['ВЫ', 'Так, отмычка, пистолет.'], ['S2', 'Я адвокат задержанного. Что вы у него изъяли?']]));
	ok(/отмычка, пистолет/.test(r.a), 'найденное при обыске: ' + r.a);
	r = play('orlando', ARR2.concat([SHORT, ['S1', 'Отпустите меня, я ничего не делал.'], ['S1', 'Я отказываюсь от адвоката.']]));
	ok(/отказываетесь/.test(r.a) && r.tip, 'отказ от адвоката: ' + r.a);
	// обыск машины: у серверов разное — строка их ПК
	const car = (s) => play(s, ARR2.concat([['S1', 'А ордер на обыск машины у вас есть?']]));
	ok(/только|является ордер/.test(car('lasvegas').a) && /Нет ордера — не обыскивайте/.test(car('lasvegas').tip), 'обыск машины, Лас-Вегас — только по ордеру');
	ok(/без ордера/.test(car('dallas').a) && /Назовите ваш случай/.test(car('dallas').tip), 'обыск машины, Даллас — бывает и без ордера');
	ok(/сопротивление/.test(car('detroit').a), 'обыск машины, Детройт — случаи идут следующими пунктами');
	const VO2 = require('../bodycam/voice_others.js'), nn = VB.norm;
	ok(VO2.heard('Отвали, мусор, я никуда не поеду!', nn).sort().join() === 'disobey,insult', 'оскорбление рядом с отказом — оба');
	ok(!VO2.heard('Там бумага, мусор, банки.', nn).length, '«бумага, мусор, банки» — не оскорбление');
	// Похожие слова — другой смысл. Автор спросил, не усугубят ли новые правила путаницу (18.12.2026): усугубляли — из 38 таких
	// случаев 16 ошибок, окно утверждало то, чего не было. Сомнительное обязано остаться нейтральным.
	const STOP2 = ['S1', 'Отпустите меня, я ничего не делал.'], LAW = ['S2', 'Я адвокат задержанного.'], SEARCH = ['ВЫ', 'Провожу обыск.'];
	[
		['«можешь молчать сколько угодно» — не права', [['ВЫ', 'Можешь молчать сколько угодно, мне всё равно.'], LAW, ['S2', 'Права ему зачитали?']], /ещё не зачитывались/],
		['«можете молчать, адвокат уже едет» — не права', [['ВЫ', 'Можете молчать, адвокат ваш уже едет.'], LAW, ['S2', 'Права ему зачитали?']], /ещё не зачитывались/],
		['«я против вас ничего не имею» — не права', [['ВЫ', 'Я против вас ничего не имею.'], LAW, ['S2', 'Вы зачитали ему права?']], /ещё не зачитывались/],
		['«садитесь в машину» рядом — не обыск машины', [STOP2, ['ВЫ', 'Садитесь в машину.'], ['S1', 'А ордер на моё задержание где?']], /Задержание по ордеру не отмечено/],
		['«встаньте у машины» — обыск человека, не машины', [STOP2, ['ВЫ', 'Встаньте у машины.'], ['S1', 'А ордер на обыск у вас есть?']], /личному обыску/],
		['«нарушили порядок при обыске» — обо всём задержании', [LAW, ['S2', 'Вы нарушили порядок при обыске.']], /^Задержан в/],
		['«полезли не в своё дело» — не обыск', [LAW, ['S2', 'Вы полезли не в своё дело, задержание незаконное.']], /^Задержан в/],
		['«отец губернатор, а я сам сенатор» — должность своя', [STOP2, ['S1', 'Мой отец губернатор, а я сам сенатор, у меня неприкосновенность!']], /предъявите удостоверение/],
		['«мой клиент — брат губернатора, работает в прокуратуре» — своя', [LAW, ['S2', 'Мой клиент — брат губернатора, он сам работает в прокуратуре.']], /его должность/],
		['«вот телефон, звоните» — не изъятое', [SEARCH, ['ВЫ', 'Вот телефон, звоните.'], LAW, ['S2', 'Что вы у него изъяли?']], /Изъятие не отмечено/],
		['«оружие при себе есть?» — не находка', [SEARCH, ['ВЫ', 'Наркотики, оружие при себе есть?'], LAW, ['S2', 'Что вы у него изъяли?']], /Изъятие не отмечено/],
		['«у вашего друга был пистолет» — не находка', [SEARCH, ['ВЫ', 'У вашего друга был пистолет.'], LAW, ['S2', 'Что вы у него изъяли?']], /Изъятие не отмечено/],
		['«пистолет в кобуру уберу» — не находка', [SEARCH, ['ВЫ', 'Сейчас пистолет в кобуру уберу.'], LAW, ['S2', 'Что вы у него изъяли?']], /Изъятие не отмечено/],
		['«я НЕ отказываюсь от адвоката»', [STOP2, ['S1', 'Я не отказываюсь от адвоката, зовите его!']], /Право на адвоката у вас есть/],
		['«не хочу говорить без адвоката» — адвокат нужен', [STOP2, ['S1', 'Не хочу говорить без адвоката.']], /Право на адвоката у вас есть/],
		['«заплачу тебе за беспокойство» — взятка', [STOP2, ['S1', 'Давай я заплачу тебе за беспокойство, и разойдёмся.']], /^Нет/]
	].forEach(([name, lines, want]) => { const x = play('orlando', ARR2.concat(lines)); ok(want.test(x.a), name + (want.test(x.a) ? '' : ': ' + x.a)); });
	ok(!(play('orlando', [['ВЫ', 'Вы хорошо припарковались. Вы задержаны.'], ['S1', 'За что меня задержали?']]).b.state().fabula), '«вы хорошо припарковались» — не причина');
	['Защита у нас хорошая, броню купил.', 'Я представляю интересы фирмы, чья это машина?', 'Добрый день, защита от угонов интересует?'].forEach((s) => {
		const x = play('orlando', ARR2.concat([['S3', s]])); ok(x.b.who({ track: 'around', spk: 'S3' }).role !== 'lawyer', '«' + s + '» — не адвокат');
	});
	ok(!play('orlando', ARR2.concat([['S1', 'За витрину? Да я заплачу за неё!']])).b.state().questions.some((q) => q.topic === 'bribe'), '«заплачу за витрину» — не взятка');
}

console.log('\n── Финикс: ПК переписан целиком (форум 21.12.2026) ──');
{
	// «Стадия первая — …» отдельными статьями, шаги — подпункты «1)» со строчной буквы
	const pk = require('./fixtures/pk_stages_words.json'), p = VP.read([pk]);
	const by = (k) => p.steps.find((s) => s.key === k) || { need: [] };
	ok(p.steps.length === 19 && by('1.1').need[0] === 'cuffs' && by('2.1').need[0] === 'miranda' && by('4.4').key, 'четыре стадии, шагов ' + p.steps.length);
	ok(p.stages && p.stages[1] === 'Начало задержания' && p.stages[4] === 'Арест' && by('1.2').ref === 'ПК ст.3.5 ч.1 п.2', 'названия стадий и ссылка на пункт: ' + by('1.2').ref);
	ok(by('2.6').optional === false && by('3.1').optional === false && by('3.2').optional === true, 'доставка и предложение адвоката обязательны, вызов адвоката — по запросу');
	ok(p.swaps.length === 2 && p.swaps.some((g) => g.join() === '4.1,4.2,4.3'), 'перестановка: стадии 1–2 и пункты 1–3 четвёртой');
	const t = {}; p.timers.concat(p.gov.timers).forEach((x) => { t[x.id] = x.minutes; });
	ok(t.detention === 60 && t.call === 3 && t.lawyerAnswer === 3 && t.lawyerWait === 7, 'сроки: ' + JSON.stringify(t));
	ok(t.prosAnswer === 3 && t.prosWait === 10 && t.bossWait === 20, 'прокурору 3 + 10, начальству 10 + 10 — числа не перепутаны');
	ok(p.freeze && /не учитывается/.test(p.freeze.pros), 'на третьей стадии срок стоит');
	const m = VB.create({ server: 'phoenix', laws: [pk] }).state().miranda.points.map((x) => x.text).join(' ');
	ok(/вы скажете/.test(m) && !/имеет право/.test(m), 'Миранда — обращением к задержанному: ' + m);
}

console.log('\n── как это пишет распознавание ──');
// 672 озвученные фразы через настоящую GigaAM (17.12.2026): так она записала сказанное
[['Вечер добрый, вас беспокоит сержант Хофман Эль Эспиди.', 'badge'], ['Вас приветствует офицер Нельсон.', 'badge'], ['Капитан Росс, Ширифский департамент.', 'badge'], ['Задержан под 12:8.', 'qualify'],
	['Сейчас я вас закою, не дергайтесь.', 'cuffs'], ['Я взял у вас оружие и патроны.', 'search'], ['Можете сделать один звонок?', 'call'], ['Можете поговорить с клиентом наедине?', 'lawyerMeet']
].forEach(([t, k]) => ok(marks(t, CTX[k] || ARR)[k], '«' + t + '» — ' + k));
{
	const b = scene('orlando', ['Вы задержаны по статье 12:8.']), f = b.state().fabula;
	ok(f && f.articles[0] && f.articles[0].num === '12.8', '«12:8» — статья 12.8');
}

console.log(fails ? '\nПРОВАЛОВ: ' + fails : '\nвсе проверки пройдены');
process.exit(fails ? 1 : 0);

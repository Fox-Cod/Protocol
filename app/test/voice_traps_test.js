/**
 * Не путает ли Bodycam смысл: «адвокат здесь не поможет», «рейс задержан», «мой клиент ждёт такси», «залог мы уже внесли».
 * Запуск: npm run test:speech. Фразы — voice_traps.txt. Новую путаницу дописывать туда — вместе с похожей верной фразой
 * ([pos], [posasks]): правило, которое убирает ложное, легко убирает и нужное.
 */
'use strict';
const fs = require('fs'), path = require('path');
const VB = require('../bodycam/voice_brain.js'), VO = require('../bodycam/voice_others.js'), VA = require('../bodycam/voice_asks.js');
let fails = 0;
function ok(c, what) { if (!c) fails++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + what); }
const d = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/orlando.json'), 'utf8')), sets = d.sets || d;
const laws = Object.keys(sets).map((k) => Object.assign({ id: k }, sets[k])).filter((l) => l.parts);
const box = {}; let cur = '';
fs.readFileSync(path.join(__dirname, 'voice_traps.txt'), 'utf8').split(/\r?\n/).forEach((l) => {
	if (!l || l[0] === '#') return;
	const h = l.match(/^\[(\w+)\]$/); if (h) { cur = h[1]; box[cur] = []; return; }
	box[cur].push(l.split('|'));
});
function scene(gov) {
	const b = VB.create({ server: 'orlando', laws }); let t = 0;
	if (gov) b.setMode({ gov: true });
	b.say = (who, text) => { t += 6; b.feed({ track: who ? 'around' : 'you', spk: who || undefined, t0: t, t1: t + 3, text, sure: true }); };
	return b;
}
const ARR = 'Руки за спину. Вы задержаны за угон автомобиля.', LAWYER = 'Вызываю адвоката.';
function has(st, k) { return k === 'miranda' ? st.miranda.points.filter((p) => p.done).length : (st.seen[k] != null || st.steps.some((s) => s.got[k] != null)) ? 1 : 0; }
function show(name, bad, all, max) { ok(bad.length <= max, name + ': ложного ' + bad.length + ' из ' + all + (bad.length ? ' — ' + bad.join(' | ') : '')); }

console.log('\n── ловушки: слова те же, смысл другой ──');
show('этапы', box.officer.filter(([k, text]) => [[], [ARR], [ARR, LAWYER]].some((pre) => {
	const b = scene(); pre.forEach((p) => b.say('', p)); const was = has(b.state(), k);
	if (was && k !== 'miranda') return false;
	b.say('', text); return has(b.state(), k) > was;
})).map((x) => x.join(': ')), box.officer.length, 0);
show('госслужащий', box.gov.filter(([k, text]) => {
	const b = scene(true); b.say('', ARR); if (/Arrived|Accepted/.test(k)) b.say('', k[0] === 'b' ? 'Вызываю его начальство.' : 'Вызываю прокурора.');
	b.say('', text); return b.state().seen[k] != null;
}).map((x) => x.join(': ')), box.gov.length, 0);
show('основание', box.fabula.filter(([want, text]) => {
	const b = scene(); b.say('', text); const f = b.state().fabula;
	return want === '-' ? f : !f || f.text.toLowerCase().indexOf(want) === -1;
}).map((x) => x[1]), box.fabula.length, 0);
show('роли', box.roles.filter(([role, text]) => { const b = scene(); b.say('', ARR); b.say('S3', text); return b.who({ track: 'around', spk: 'S3' }).role === role; }).map((x) => x.join(': ')), box.roles.length, 0);
show('обвинения', box.others.filter(([, text]) => VO.heard(text, VB.norm).length).map((x) => x.join(': ')), box.others.length, 0);
show('вопросы', box.asks.filter(([role, , text]) => VA.heard(text, { norm: VB.norm, role })).map((x) => x[0] + ': ' + x[2]), box.asks.length, 0);

// никого не задерживают: ставки, рынок, гонка, клуб — ни вопросов к офицеру, ни «Задержанный?», ни этапов
const civil = [], lines = {};
box.civil.forEach(([name, who, text]) => (lines[name] = lines[name] || []).push([who, text]));
Object.keys(lines).forEach((name) => {
	const b = scene();
	lines[name].forEach(([who, text]) => {
		const was = b.state().questions.length; b.say(who === 'Я' ? '' : 'S' + who, text);
		if (b.state().questions.length > was) civil.push(name + ': вопрос «' + text + '»');
		if (who !== 'Я' && b.who({ track: 'around', spk: 'S' + who }).role !== 'unknown') civil.push(name + ': роль «' + text + '»');
	});
	if (Object.keys(b.state().seen).length || b.state().fabula) civil.push(name + ': этап');
});
show('разговоры без задержания', civil, box.civil.length, 2);
const early = box.early.filter(([topic, text]) => { const b = scene(); b.say('S3', text); return !b.state().questions.some((q) => q.topic === topic); });
ok(!early.length, 'взятка, ранение и «за что меня?» слышны и до задержания' + (early.length ? ' — нет: ' + early.map((x) => x[1]).join(' | ') : ''));

console.log('\n── похожие, но верные ──');
let miss = box.pos.filter(([k, text]) => {
	const b = scene(/^(pros|boss)/.test(k));
	if (!/cuffs|badge|qualify|search|ident/.test(k)) b.say('', 'Вы задержаны за кражу.');
	if (/^(pros|boss)(Arr|Acc)/.test(k)) b.say('', k[0] === 'b' ? 'Вызываю его начальство.' : 'Вызываю прокурора.');
	if (k === 'lawyerMeet') b.say('', LAWYER);
	b.say('', text); return !has(b.state(), k);
});
ok(miss.length <= 1, 'этапы узнаны: ' + (box.pos.length - miss.length) + ' из ' + box.pos.length + (miss.length ? ' — ' + miss.map((x) => x.join(': ')).join(' | ') : ''));
miss = box.posasks.filter(([role, text]) => !VA.heard(text, { norm: VB.norm, role }));
ok(!miss.length, 'просьбы к офицеру услышаны: ' + (box.posasks.length - miss.length) + ' из ' + box.posasks.length + (miss.length ? ' — ' + miss.map((x) => x[1]).join(' | ') : ''));

console.log('\n── другими словами (voice_meaning.js) ──');
const VM = require('../bodycam/voice_meaning.js'), VS = require('../bodycam/voice_speech.js');
ok(VM.ready(), 'языковая модель на месте: voice_meaning.bin');
ok(VM.tokens('Наручники, 12.8 ФИБ!').length > 8 && Math.abs(VM.vector('Покажите документы').reduce((a, x) => a + x * x, 0) - 1) < 1e-3, 'фраза разбирается и переводится в числа');
{
	const near = (a, b) => VM.vector(a).reduce((s, x, i) => s + x * VM.vector(b)[i], 0);
	ok(near('Ксиву свою покажи.', 'Покажите ваши документы.') > near('Ксиву свою покажи.', 'Погода сегодня хорошая.') + 0.1, '«ксива» ближе к документам, чем к погоде');
	const heard = (k, text) => { const h = VS.heard(text, { norm: VB.norm, started: !/cuffs|badge|search|qualify|ident/.test(k), seen: k === 'lawyerMeet' ? { lawyerCalled: 1 } : {}, mic: true }); return Object.keys(h.topics).concat(Object.keys(h.events)).filter((x) => x !== 'lawyer' && x !== 'investigate'); };
	const yes = box.words.filter(([k]) => k !== '-'), not = box.words.filter(([k]) => k === '-'), hit = yes.filter(([k, t]) => heard(k, t).indexOf(k) >= 0), extra = not.filter(([k, t]) => heard(k, t).length);
	ok(hit.length >= 25, 'незнакомые слова: узнано ' + hit.length + ' из ' + yes.length + ' (без модели — 20)');
	ok(extra.length <= 1, 'ложного ' + extra.length + ' из ' + not.length + (extra.length ? ' — ' + extra.map((x) => x[1]).join(' | ') : ''));
	const ay = box.wordasks.filter(([, w]) => w !== '-'), an = box.wordasks.filter(([, w]) => w === '-');
	const right = ay.filter(([role, w, text]) => VA.heard(text, { norm: VB.norm, role }) === w), more = an.filter(([role, , text]) => VA.heard(text, { norm: VB.norm, role }));
	ok(right.length >= 27, 'вопросы незнакомыми словами: тема верна у ' + right.length + ' из ' + ay.length + ' (без модели — 24)');
	ok(!more.length, 'лишних ответов ' + more.length + ' из ' + an.length + (more.length ? ' — ' + more.map((x) => x[2]).join(' | ') : ''));
	const t = Date.now(); for (let i = 0; i < 20; i++) VM.vector('Проверка скорости номер ' + i + ', поедем в участок сейчас.');
	console.log('          ' + ((Date.now() - t) / 20).toFixed(0) + ' мс на фразу');
}

console.log('\n── в разговоре ──');
function ask(lines) { const b = scene(); lines.forEach(([w, t]) => b.say(w, t)); const q = b.state().questions.slice(-1)[0]; return { b, q, a: q ? b.draftAnswer(q) : '' }; }
let r = ask([['', 'По базе вы в розыске. Вы арестованы.'], ['S1', 'За что меня арестовали?']]);
ok(/розыск/.test(r.a), '«вы в розыске. Вы арестованы» — причина есть: ' + r.a);
ok(!ask([['', 'Вы не в розыске. Вы задержаны.']]).b.state().fabula, '«вы не в розыске» — не причина');
r = ask([['', ARR], ['', 'Поехали.']]); ok(has(r.b.state(), 'deliver'), '«Поехали.» после задержания — доставка');
r = ask([['', ARR], ['S2', 'Добрый день. Я защищаю Маркова, где он?']]);
ok(r.q && r.q.topic === 'deliver', '«я защищаю Маркова, где он?» — где задержанный, а не «предъявите удостоверение»: ' + r.a);
ok(r.b.who({ track: 'around', spk: 'S2' }).role === 'lawyer', '…и это адвокат');
r = ask([['', ARR], ['S4', 'Прокурор Хейл. Что у вас тут?']]);
ok(r.q && r.q.topic === 'basis', 'прокурор просит изложить дело: ' + r.a);
r = ask([['', ARR], ['S1', 'Мой отец — губернатор, вас всех уволят!']]); ok(!!r.q, 'давление должностью отца замечено: ' + r.a);

r = ask([['', ARR], ['S1', 'Отпустите меня, я ничего не делал.'], ['S1', 'Адвокат мне не понадобится.']]); ok(/отказываетесь/.test(r.a), '«адвокат мне не понадобится» — отказ, его подтверждают: ' + r.a);
r = ask([['', ARR], ['S1', 'Он придурок, а вы нормальный.']]);
ok(!/17\.3/.test(JSON.stringify(r.b.summary())), 'обругал третьего — не оскорбление офицера');

console.log(fails ? '\nПРОВАЛОВ: ' + fails : '\nвсе проверки пройдены');
process.exit(fails ? 1 : 0);

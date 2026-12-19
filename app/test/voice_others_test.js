/**
 * Статьи в чужой речи (voice_others.js): узнаётся нарушение, не обвиняется невиновный, статья — та. Запуск: npm run test:speech
 */
const fs = require('fs');
const path = require('path');
const VB = require('../bodycam/voice_brain.js');
const P = require('./others_phrases.js');

const DATA = path.join(__dirname, '..', 'data');
let fails = 0;
function ok(c, what) { if (!c) fails++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + what); }
const base = {};
fs.readdirSync(DATA).filter((f) => /\.json$/.test(f) && !/manifest|rules/.test(f)).forEach((f) => {
	const d = JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')), x = d.sets || d;
	base[f.slice(0, -5)] = Object.keys(x).map((k) => Object.assign({ id: k }, x[k])).filter((l) => l && l.parts);
});
const SERVERS = Object.keys(base);
const KIND = { insult: 'оскорбление', threat: 'угроза', disobey: 'неповиновение', falsecall: 'ложный вызов' };
function hits(t, s) {
	const b = VB.create({ server: s || 'orlando', laws: base[s || 'orlando'] });
	b.feed({ n: 1, track: 'around', spk: 'S1', t0: 5, t1: 8, text: t, sure: true });
	return b.state().hits;
}

console.log('── что сказано ──');
Object.keys(P.hits).forEach((k) => {
	const miss = P.hits[k].filter((t) => !hits(t).some((h) => h.kind === KIND[k]));
	ok(!miss.length, KIND[k] + ': ' + (P.hits[k].length - miss.length) + ' из ' + P.hits[k].length + (miss.length ? ' — мимо: ' + miss.join(' | ') : ''));
});
const lie = P.none.filter((t) => hits(t).length);
ok(!lie.length, 'невиновные: ' + (P.none.length - lie.length) + ' из ' + P.none.length + (lie.length ? ' — обвинены: ' + lie.join(' | ') : ''));
ok(!hits('Я не буду ничего говорить без адвоката.').length && !hits('Отказываюсь от адвоката.').length, 'молчать и отказаться от адвоката — право, а не неповиновение');

console.log('\n── какая статья, все серверы ──');
const bad = [];
SERVERS.forEach((s) => {
	const c = VB.create({ server: s, laws: base[s] }).catalogue();
	const t = (k) => (c[k] ? c[k].title.toLowerCase().replace(/^\([^)]*\)\s*/, '') : '');
	if (!c.insult_power || !/власти|служащ|сотрудник/.test(t('insult_power'))) bad.push(s + ' insult_power ' + t('insult_power'));
	if (!/^угроз/.test(t('threat')) || /судьи|должностн/.test(t('threat'))) bad.push(s + ' threat ' + t('threat'));
	if (!/непови|неподчин/.test(t('disobey')) || /адвокат/.test(t('disobey'))) bad.push(s + ' disobey ' + t('disobey'));
	if (c.falsecall && /похищ|залож|свободы/.test(t('falsecall'))) bad.push(s + ' falsecall ' + t('falsecall'));
	if (c.insult_plain && /власти|служащ/.test(t('insult_plain'))) bad.push(s + ' insult_plain ' + t('insult_plain'));
});
ok(!bad.length, 'оскорбление, угроза, неповиновение, ложный вызов — ' + (bad.length ? bad.join('; ') : SERVERS.length + ' серверов'));
const a = (t, s) => { const h = hits(t, s)[0]; return h && h.article ? h.article.short + ' ' + h.article.num : '—'; };
ok(a('Вызов был ложный, извините.') === 'АКШS 5.8', 'Орландо, ложный вызов — административная статья, а не похищение людей: ' + a('Вызов был ложный, извините.'));
ok(a('Я не выйду из машины.', 'losangeles') === 'УК 17.6', 'Лос-Анджелес, неповиновение — не «деятельность адвоката»: ' + a('Я не выйду из машины.', 'losangeles'));
ok(a('Я тебя убью, коп.', 'phoenix') === 'УК 6.6.1', 'Финикс: угроза должностному лицу — своя статья');

console.log(fails ? '\nПРОВАЛОВ: ' + fails : '\nчужая речь: всё в порядке');
process.exit(fails ? 1 : 0);

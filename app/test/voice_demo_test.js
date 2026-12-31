'use strict';
// Пример сцены в знакомстве с Bodycam (bodycam/voice_demo.js): на каждом сервере этапы, срок и ответ — настоящие. Запуск: npm run test:demo
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const VB = require('../bodycam/voice_brain.js'), D = require('../bodycam/voice_demo.js');
let n = 0, bad = 0;
const ok = (c, t, got) => { n++; if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
const dir = path.join(__dirname, '..', 'data'), base = {};
fs.readdirSync(dir).forEach((f) => {
	const s = f.replace(/\.json(\.br)?$/, ''); if (/manifest|rules|pravila/i.test(s) || base[s]) return;
	const b = fs.readFileSync(path.join(dir, f)), d0 = JSON.parse(/br$/.test(f) ? zlib.brotliDecompressSync(b) : b), d = d0.sets || d0;
	base[s] = Object.keys(d).map((k) => Object.assign({ id: k }, d[k]));
});
const S = Object.keys(base); let nums = 0;
ok(S.length === 19, 'серверов 19', S.length);
S.forEach((s) => {
	const d = D.build(VB, { server: s, laws: base[s] }), F = d && d.frames, all = F ? [].concat(...F.map((f) => f.done)) : [], E = F && F[F.length - 1];
	if (process.argv[2] === '-v') console.log(s, JSON.stringify(F.map((f) => f.law).filter(Boolean)), JSON.stringify(F.map((f) => [f.done, f.timer, f.tip])), E.rows.map((r) => (r.on ? '+' : '') + r.k).join(', '), d.more);
	if (D.theft(base[s])) nums++;
	const want = ['Наручники', 'Удостоверение', 'Основание', 'Права'].filter((k) => !all.includes(k));
	ok(F && F.length === (s === 'denver' ? 5 : 6) && !want.length && F.slice(0, -1).every((f) => f.done.length) && (s === 'detroit' || /^пошёл срок: \d+ мин$/.test(F[0].timer)) && /угон/.test(E.tip)
		&& E.rows.length <= 7 && E.rows.some((r) => !r.on) && !F[0].rows.slice(1).some((r) => r.on), s + ': этапы, срок и ответ на месте', { want, F });
});
S.forEach((s) => {
	const F = D.build(VB, { server: s, laws: base[s] }).frames, L = F.filter((f) => f.law);
	if (F.some((f, i) => !(f.t > (i ? F[i - 1].t : 0))) || L.length !== (D.theft(base[s]) ? 1 : 0) || L.some((f) => !f.text.includes(f.law.num) || !/^[А-ЯЁа-яё«]/.test(f.law.title) || /[★☆]/.test(f.law.title))) ok(false, s + ': время и статья для показа записи', L.map((f) => f.law));
});
ok(nums >= 4, 'номер статьи об угоне — где он есть в УК: ' + nums);
ok(D.build(VB, { server: 'x', laws: [] }) === null, 'законов нет — примера нет');
console.log(bad ? '\nПРОВАЛОВ: ' + bad + ' из ' + n : '\nвсе ' + n + ' проверок пройдены');
process.exit(bad ? 1 : 0);

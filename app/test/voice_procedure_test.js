/**
 * Порядок задержания, как его читает Bodycam, — все 19 серверов (сверено с форумом 27.12.2026).
 *   node test/voice_procedure_test.js [папка data]
 * Кодекс на форуме переписали — провал здесь повод перечитать статью глазами и поправить ожидание.
 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
global.window = {};
require('../ai_engine.js'); require('../bodycam/voice_procedure.js');
const VP = window.VoiceProcedure, DATA = process.argv[2] || path.join(__dirname, '..', 'data');
const load = (s) => { const j = path.join(DATA, s + '.json'), d = JSON.parse(fs.existsSync(j) ? fs.readFileSync(j, 'utf8') : zlib.brotliDecompressSync(fs.readFileSync(j + '.br')).toString('utf8'));
	return Object.keys(d).map((k) => Object.assign({ id: k }, d[k])).filter((l) => l && l.parts); };
let bad = 0, n = 0; const ok = (c, t, got) => { n++; if (!c) { bad++; console.log('  ПРОВАЛ  ' + t + (got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); } };

// главное действие каждого пункта; «·» — действие, которого Bodycam сам не узнаёт; скобки — пункты, которые кодекс разрешает переставлять
const COMMON = '(cuffs badge) (search qualify+miranda) ident deliver rights investigate deliver';
const WANT = {
	atlanta: COMMON, memphis: COMMON, newyork: COMMON, orlando: COMMON, portland: COMMON, sandiego: COMMON,
	boston: 'cuffs badge qualify miranda search deliver ident rights investigate ·',
	chicago: 'cuffs badge search qualify miranda deliver rights ·',
	dallas: '(cuffs badge) (search qualify+miranda) deliver ident rights investigate deliver',
	denver: 'cuffs badge qualify+miranda ident deliver rights',   // общий: в кодексе списка нет
	detroit: 'cuffs badge qualify miranda search · deliver ident ident ident · rights lawyer · · investigate search · qualify deliver',
	houston: '(cuffs badge) (search qualify+miranda) ident deliver rights rights ·',
	lasvegas: '(cuffs badge qualify miranda search ident ident · deliver) rights · · · · · investigate (search · ·) ·',
	losangeles: 'cuffs (badge qualify search) miranda deliver rights · · ·',
	miami: 'cuffs (badge search qualify+miranda deliver ident) rights investigate',
	phoenix: '(cuffs badge qualify miranda search ident ident · deliver) rights · · · · investigate (search · ·) ·',
	sanfrancisco: '(cuffs badge qualify) (miranda deliver · search ident) (rights · · investigate ·) search · · ·',
	seattle: 'cuffs (badge miranda search qualify deliver ident ident investigate) rights rights',
	washington: '(cuffs badge search qualify+miranda deliver ident rights investigate) deliver'
};
// сроки: задержание, звонок, ответ адвоката, его приезд, беседа; «-» — в кодексе срока нет
const TIMES = {
	atlanta: '60 3 3 8 10', boston: '60 - - - 10', chicago: '60 3 3 5 5', dallas: '60 2 3 7 10', denver: '60 - 3 10 5', detroit: '60 5 3 10 10', houston: '60 3 - 10 10',
	lasvegas: '60 3 3 7 10', losangeles: '60 3 3 7 5', memphis: '60 3 3 10 10', miami: '60 3 3 10 10', newyork: '60 3 3 8 10', orlando: '60 3 3 10 10', phoenix: '60 3 3 7 -',
	portland: '60 3 3 10 10', sandiego: '60 3 3 10 10', sanfrancisco: '60 3 3 10 10', seattle: '60 3 3 10 10', washington: '60 2 - 10 -'
};
Object.keys(WANT).forEach((s) => {
	const p = VP.read(load(s)), by = {}; p.steps.forEach((x) => { by[x.rank] = (by[x.rank] || 0) + 1; });
	let out = '', prev = null;
	p.steps.forEach((x, i) => {
		const open = by[x.rank] > 1 && prev !== x.rank, next = p.steps[i + 1];
		out += (i ? ' ' : '') + (open ? '(' : '') + (x.need.join('+') || '·') + (by[x.rank] > 1 && (!next || next.rank !== x.rank) ? ')' : ''); prev = x.rank;
	});
	ok(out === WANT[s], s + ': порядок', out);
	const t = {}; p.timers.forEach((x) => { t[x.id] = x.minutes; });
	const tt = ['detention', 'call', 'lawyerAnswer', 'lawyerWait', 'lawyerMeet'].map((k) => t[k] || '-').join(' ');
	ok(tt === TIMES[s], s + ': сроки', tt);
	ok(!!p.source === (s !== 'denver'), s + ': из кодекса', p.source);
	const ugly = p.steps.filter((x) => /согласно$|ч\. ?\d+\.\d+\.\d|\d\.[А-ЯЁ]|подчасть|[;+]$/.test(x.text)).map((x) => x.key);
	ok(!ugly.length, s + ': в пунктах нет чужих хвостов', ugly);
});
console.log(bad ? 'ПРОВАЛОВ: ' + bad + ' из ' + n : 'порядок задержания, 19 серверов: всё в порядке (' + n + ')');
process.exit(bad ? 1 : 0);

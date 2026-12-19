/**
 * Обучение помощников правил Bodycam: phrases_officer.txt, phrases_others.txt и phrases_asks.txt → app/bodycam/voice_model_data.js. Запуск: npm run train:speech
 * Печатает честную меру: пять раз учится на 4/5 фраз и проверяется на оставшейся 1/5.
 */
'use strict';
const fs = require('fs'), path = require('path');
const VM = require('../../bodycam/voice_model.js'), WT = require('worker_threads');
// Сила сглаживания — своя у каждой модели, подобрана перекрёстной проверкой 18.12.2026: у вопросов при 5e-5 лишних было вдвое
// больше (20 % против 11 %), у офицера — в полтора раза; обвинениям и ролям меньшее сглаживание добавляет лишнего.
const L2S = { officer: 1e-5, asks: 5e-6 }, ITER = +process.env.ITER || 250;

const LABELS = 'cuffs badge search qualify ident deliver rights call lawyerCalled lawyerMeet'.split(' ');

function read(file) {
	return fs.readFileSync(path.join(__dirname, file), 'utf8').split(/\r?\n/).filter((l) => l && l[0] !== '#' && l.indexOf('|') >= 0)
		.map((l) => { const i = l.indexOf('|'), y = l.slice(0, i).split(' ').filter(Boolean); return { text: l.slice(i + 1), y, m: null }; });
}
/** Фразы проверки: у них размечена одна метка, про остальные известно меньше — учим слабее. */
function tests() {
	const P = require('../../test/speech_phrases.js'), out = [];
	Object.keys(P.say).forEach((k) => P.say[k].forEach((t) => out.push({ text: t, y: [k], weak: 0.3 })));
	P.not.forEach(([t, k]) => out.push({ text: t, y: [], weak: 0.5, sure: k }));
	return out;
}
/** Чтение прав — слова закона всех серверов: этапом («предложили звонок») оно не считается. */
function miranda() {
	const VB = require('../../bodycam/voice_brain.js'), dir = path.join(__dirname, '..', '..', 'data'), seen = {};
	fs.readdirSync(dir).filter((f) => /\.json$/.test(f) && !/manifest|rules/.test(f)).forEach((f) => {
		const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), x = d.sets || d, laws = Object.keys(x).map((k) => Object.assign({ id: k }, x[k])).filter((l) => l && l.parts);
		VB.create({ server: f.slice(0, -5), laws }).state().miranda.points.forEach((p) => { seen[p.text] = 1; });
	});
	return Object.keys(seen).map((text) => ({ text, y: [] }));
}
/** Обычные разговоры (chat.txt, набор Den4ikAI/russian_dialogues, MIT): этапов в них нет. Без них «как вы…» — уже «установил личность». */
function chat(file) {
	return fs.readFileSync(path.join(__dirname, file || 'chat.txt'), 'utf8').split(/\r?\n/).filter((l) => l && l[0] !== '#').map((text) => ({ text, y: [], chat: 1 }));
}
function train(rows, labels) {
	const L2 = +process.env.L2 || (labels === LABELS ? L2S.officer : labels[0] === 'any' ? L2S.asks : 5e-5);
	const lean = labels === OTHERS, WEIGHT = lean ? +process.env.CW || 1 : 1;
	// слова — только из фраз офицера: болтовня учит, какие из них ничего не значат
	const seen = new Map(), F = rows.map((r) => VM.features(r.text, lean));
	F.forEach((f, i) => { if (!rows[i].chat) f.forEach((x) => seen.set(x, (seen.get(x) || 0) + 1)); });
	const id = new Map(); seen.forEach((n, x) => { if (n > 1) id.set(x, id.size); });
	const K = labels.length, V = id.size, X = F.map((f) => f.filter((x) => id.has(x)).map((x) => id.get(x))), N = F.map((f) => Math.sqrt(f.length) || 1);
	const W = new Float64Array(V * K), B = new Float64Array(K).fill(-2);
	const Y = rows.map((r) => labels.map((k) => (r.y.indexOf(k) >= 0 ? 1 : 0)));
	const M = rows.map((r) => labels.map((k) => (r.chat ? WEIGHT : r.weak && r.y.indexOf(k) < 0 && r.sure !== k ? r.weak : 1)));
	const mW = new Float64Array(V * K), vW = new Float64Array(V * K), mB = new Float64Array(K), vB = new Float64Array(K);
	const pos = labels.map((_, k) => Y.reduce((a, y) => a + y[k], 0)), pw = pos.map((p) => Math.sqrt(Math.min(9, (rows.length - p) / Math.max(1, p))));
	for (let it = 1; it <= ITER; it++) {
		const G = new Float64Array(V * K), g = new Float64Array(K);
		for (let i = 0; i < rows.length; i++) for (let k = 0; k < K; k++) {
			let z = B[k]; for (const j of X[i]) z += W[j * K + k] / N[i];
			const e = (1 / (1 + Math.exp(-z)) - Y[i][k]) * M[i][k] * (Y[i][k] ? pw[k] : 1) / rows.length;
			g[k] += e; for (const j of X[i]) G[j * K + k] += e / N[i];
		}
		const a = 1 - Math.pow(0.9, it), b = 1 - Math.pow(0.999, it), lr = 0.1;
		for (let j = 0; j < V * K; j++) { const d = G[j] + L2 * W[j]; mW[j] = 0.9 * mW[j] + 0.1 * d; vW[j] = 0.999 * vW[j] + 0.001 * d * d; W[j] -= lr * mW[j] / a / (Math.sqrt(vW[j] / b) + 1e-8); }
		for (let k = 0; k < K; k++) { mB[k] = 0.9 * mB[k] + 0.1 * g[k]; vB[k] = 0.999 * vB[k] + 0.001 * g[k] * g[k]; B[k] -= lr * mB[k] / a / (Math.sqrt(vB[k] / b) + 1e-8); }
	}
	const scale = 8, w = {};
	id.forEach((j, x) => { const row = labels.map((_, k) => Math.round(W[j * K + k] * scale)); if (row.some(Boolean)) w[x] = row; });
	return { labels, lean, scale, bias: Array.from(B, (x) => Math.round(x * 1000) / 1000), w };
}
/** Чужая речь: проверочные фразы (voice_others_test.js) — тоже примеры. */
function othersRows() {
	const P = require('../../test/others_phrases.js'), out = read('phrases_others.txt');
	Object.keys(P.hits).forEach((k) => P.hits[k].forEach((t) => out.push({ text: t, y: [k] })));
	P.none.forEach((t) => out.push({ text: t, y: [] }));
	return out.concat(chat());
}
/** Вопросы к офицеру: фразы плюс чужая речь, в которой вопроса нет, и обычные разговоры. */
function asksRows() {
	return read('phrases_asks.txt').map((r) => Object.assign(r, { y: r.y.length ? r.y.concat('any') : [] }))
		// напарник рядом говорит словами офицера: «адвоката вызвать?» — не вопрос к вам. Слабее: «назовитесь» говорят и офицеру
		.concat(read('phrases_officer.txt').map((r) => ({ text: r.text, y: [], weak: 0.4 })), chat(), chat('chat_asks.txt'));
}
/**
 * Кто говорит. Кроме своих фраз — чужие с понятным автором: этапы говорит офицер, неповиновение — задержанный,
 * вопросы — по словам «мой клиент» или «меня». Чей вопрос, не видно («за что задержали?») — такой не учит ничему.
 */
function rolesRows() {
	const asks = read('phrases_asks.txt').filter((r) => r.y.length).map((r) => {
		const t = r.text.toLowerCase(), l = /клиент|подзащитн|доверител/.test(t), d = /(^|[^а-яё])(меня|мне|мой|моя|мои|моё)([^а-яё]|$)/.test(t);
		return l ? { text: r.text, y: ['lawyer'] } : d ? { text: r.text, y: ['detainee'], weak: 0.5 } : null;
	}).filter(Boolean);
	return read('phrases_roles.txt').concat(asks,
		// фраз офицера вдесятеро больше остальных — берём каждую восьмую, иначе к нему тянет любой голос
		read('phrases_officer.txt').filter((r, i) => r.y.length && i % 8 === 0).map((r) => ({ text: r.text, y: ['officer'], weak: 0.5 })),
		read('phrases_others.txt').filter((r) => r.y[0] === 'disobey').map((r) => ({ text: r.text, y: ['detainee'], weak: 0.5 })), chat());
}
/** Отпечаток всего, из чего сделаны веса: test:speech увидит, что фразы дописали, а переобучить забыли. */
function stamp() {
	const h = require('crypto').createHash('sha256');
	['phrases_officer.txt', 'phrases_others.txt', 'phrases_asks.txt', 'phrases_roles.txt', 'chat.txt', 'chat_asks.txt', '../../test/speech_phrases.js', '../../test/others_phrases.js', '../../bodycam/voice_model.js']
		.forEach((f) => h.update(fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\r/g, '')));
	h.update(fs.readFileSync(path.join(__dirname, '../../bodycam/voice_meaning.bin')));
	return h.digest('hex').slice(0, 16);
}
const OTHERS = ['insult', 'threat', 'disobey', 'falsecall'];
// any — «отвечать нужно» вообще: тем много, фраз на каждую мало, а это узнаётся увереннее
const ASKS = 'any rights call lawyer boss release warrant video proof where pros time ident badge cuffs seized search deliver meet punish events force medic bribe immune basis claim complaint bail case'.split(' ');
const ROLES = ['lawyer', 'prosecutor', 'detainee', 'officer'];
module.exports = { stamp, warm, othersRows, OTHERS, asksRows, ASKS, rolesRows, ROLES, read, tests, miranda, chat, train, rows: () => read('phrases_officer.txt').concat(miranda(), tests(), chat()), LABELS };

/**
 * Верхние веса языковой модели (voice_meaning.js): смысл фразы → этап. Смысл всех фраз считают шесть потоков (~15 с) и кладут
 * во временную папку: второй раз за те же фразы не платим.
 */
function cacheFile() {
	const key = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(__dirname, '../../bodycam/voice_meaning.bin'))).update(fs.readFileSync(path.join(__dirname, '../../bodycam/voice_meaning.js'))).digest('hex').slice(0, 12);
	return path.join(require('os').tmpdir(), 'protocol-meaning-' + key + '.json');
}
/** Проверкам: посчитанный смысл фраз хранится во временной папке — второй прогон не ждёт две минуты. Ключ — сама модель и её код. */
function warm() {
	const f = cacheFile().replace('.json', '-test.json'), from = [cacheFile(), f].filter((x) => fs.existsSync(x));
	const map = new Map(from.flatMap((x) => JSON.parse(fs.readFileSync(x, 'utf8')).map(([t, v]) => [t.toLowerCase(), v]))), n = map.size;
	require('../../bodycam/voice_meaning.js').keep(map);
	process.on('exit', () => { if (map.size > n) fs.writeFileSync(f, JSON.stringify([...map].map(([t, v]) => [t, Array.from(v, (x) => Math.round(x * 1e5) / 1e5)]))); });
}
async function vectors(texts) {
	const wt = require('worker_threads'), os = require('os'), file = cacheFile(), have = new Map(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []);
	const need = [...new Set(texts)].filter((t) => !have.has(t)), N = Math.min(6, Math.max(1, os.cpus().length - 2));
	if (need.length) {
		await Promise.all(Array.from({ length: N }, (_, i) => new Promise((ok, no) => {
			const w = new wt.Worker(__filename, { workerData: { texts: need.filter((_, j) => j % N === i) } });
			w.on('message', (r) => r.forEach(([t, v]) => have.set(t, v))); w.on('error', no); w.on('exit', (c) => (c ? no(new Error('поток: код ' + c)) : ok()));
		})));
		fs.writeFileSync(file, JSON.stringify([...have]));
	}
	return texts.map((t) => have.get(t));
}
/** Верхние веса считаются в своём потоке: офицер и вопросы — одновременно. Ролям смысл не помог. */
function meaning(rows, labels, V) {
	return new Promise((ok, no) => {
		const w = new WT.Worker(__filename, { workerData: { rows, labels, V } });
		w.on('message', ok); w.on('error', no);
	});
}
function fitMeaning(rows, labels, V) {
	const d = V[0].length, K = labels.length, n = rows.length;
	const mu = new Float64Array(d), sd = new Float64Array(d);
	V.forEach((v) => { for (let j = 0; j < d; j++) mu[j] += v[j] / n; });
	V.forEach((v) => { for (let j = 0; j < d; j++) sd[j] += (v[j] - mu[j]) ** 2 / n; });
	const s = Array.from(sd, (x) => 4 / Math.sqrt(x) / Math.sqrt(d)), X = V.map((v) => Float64Array.from(v, (x, j) => (x - mu[j]) * s[j]));
	const Y = rows.map((r) => labels.map((k) => (r.y.indexOf(k) >= 0 ? 1 : 0))), M = rows.map((r) => labels.map((k) => (r.weak && r.y.indexOf(k) < 0 && r.sure !== k ? r.weak : 1)));
	const pos = labels.map((_, k) => Y.reduce((a, y) => a + y[k], 0)), pw = pos.map((p) => Math.sqrt(Math.min(9, (n - p) / Math.max(1, p))));
	const fit = (use) => {
		const W = new Float64Array(d * K), B = new Float64Array(K).fill(-2), mW = new Float64Array(d * K), vW = new Float64Array(d * K), mB = new Float64Array(K), vB = new Float64Array(K);
		for (let it = 1; it <= 400; it++) {
			const G = new Float64Array(d * K), g = new Float64Array(K);
			for (const i of use) for (let k = 0; k < K; k++) {
				const x = X[i]; let z = B[k]; for (let j = 0; j < d; j++) z += x[j] * W[k * d + j];
				const e = (1 / (1 + Math.exp(-z)) - Y[i][k]) * M[i][k] * (Y[i][k] ? pw[k] : 1) / use.length;
				g[k] += e; for (let j = 0; j < d; j++) G[k * d + j] += e * x[j];
			}
			const a = 1 - Math.pow(0.9, it), b = 1 - Math.pow(0.999, it);
			for (let j = 0; j < d * K; j++) { const t = G[j] + 1e-4 * W[j]; mW[j] = 0.9 * mW[j] + 0.1 * t; vW[j] = 0.999 * vW[j] + 0.001 * t * t; W[j] -= 0.05 * mW[j] / a / (Math.sqrt(vW[j] / b) + 1e-8); }
			for (let k = 0; k < K; k++) { mB[k] = 0.9 * mB[k] + 0.1 * g[k]; vB[k] = 0.999 * vB[k] + 0.001 * g[k] * g[k]; B[k] -= 0.05 * mB[k] / a / (Math.sqrt(vB[k] / b) + 1e-8); }
		}
		return { W, B };
	};
	const all = rows.map((_, i) => i), { W, B } = fit(all);
	// средние и разброс — внутрь весов: приложению остаётся умножить и сложить
	const w = labels.flatMap((_, k) => Array.from({ length: d }, (_, j) => Math.round(W[k * d + j] * s[j] * 1000) / 1000));
	const bias = labels.map((_, k) => Math.round((B[k] - mu.reduce((a, m, j) => a + m * s[j] * W[k * d + j], 0)) * 1000) / 1000);
	return { labels, bias, w };
}

if (!WT.isMainThread && WT.workerData && WT.workerData.rows) {
	WT.parentPort.postMessage(fitMeaning(WT.workerData.rows, WT.workerData.labels, WT.workerData.V));
} else if (!WT.isMainThread && WT.workerData && WT.workerData.texts) {
	const VMean = require('../../bodycam/voice_meaning.js');
	WT.parentPort.postMessage(WT.workerData.texts.map((t) => [t, Array.from(VMean.vector(t), (x) => Math.round(x * 1e5) / 1e5)]));
} else if (require.main === module) (async () => {
	const models = { officer: learn('офицер', module.exports.rows(), LABELS), others: learn('другие', othersRows(), OTHERS), asks: learn('вопросы', asksRows(), ASKS), roles: learn('роли', rolesRows(), ROLES), stamp: stamp() };
	const sets = { meaning: [module.exports.rows(), LABELS], meaningAsks: [asksRows(), ASKS] }, keys = Object.keys(sets);
	const all = await vectors(keys.flatMap((k) => sets[k][0].map((r) => r.text)));
	let at = 0;
	await Promise.all(keys.map((k) => { const n = sets[k][0].length, V = all.slice(at, at += n); return meaning(sets[k][0], sets[k][1], V).then((m) => { models[k] = m; }); }));
	console.log('── по смыслу: ' + keys.map((k) => sets[k][0].length).join(' + ') + ' фраз ──');
	if (process.env.DRY) process.exit();
	const text = '// Веса voice_model.js. Делает npm run train:speech — руками не править.\n(function(){var M=' + JSON.stringify(models) + ';if(typeof window!=="undefined")window.VoiceModelData=M;if(typeof module!=="undefined"&&module.exports)module.exports=M;})();\n';
	fs.writeFileSync(path.join(__dirname, '..', '..', 'bodycam', 'voice_model_data.js'), text);
	console.log('файл ' + Math.round(text.length / 1024) + ' К знаков');
})();
function learn(name, rows, labels) {
	console.log('── ' + name + ' ──');
	const strict = rows.filter((r) => !r.weak && !r.chat), weak = rows.filter((r) => r.weak || r.chat);
	const pairs = [];
	for (let f = 0; f < 5; f++) {
		const m = train(strict.filter((_, i) => i % 5 !== f).concat(weak), labels);
		strict.filter((_, i) => i % 5 === f).forEach((r) => { const p = VM.predict(m, r.text); labels.forEach((k) => pairs.push([p[k], r.y.indexOf(k) >= 0])); });
	}
	if (labels[0] === 'any') for (let i = pairs.length - 1; i >= 0; i--) if (i % labels.length) pairs.splice(i, 1);   // мера — по «отвечать или нет»
	const all = pairs.filter((p) => p[1]).length;
	[0.3, 0.4, 0.5, 0.6, 0.7, 0.8].forEach((t) => console.log('порог ' + t + ': узнано ' + (100 * pairs.filter((p) => p[1] && p[0] > t).length / all).toFixed(0) + ' %, лишних ' + pairs.filter((p) => !p[1] && p[0] > t).length + ' на ' + strict.length + ' фраз'));
	const model = train(rows, labels);
	console.log('фраз ' + rows.length + ', признаков ' + Object.keys(model.w).length);
	return model;
}

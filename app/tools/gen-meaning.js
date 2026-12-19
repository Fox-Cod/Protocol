/**
 * Смысл фраз игроков заранее (19.12.2026): search_hints.js → search_meaning.bin.
 *
 * Поиск сравнивает вопрос с фразами, какими игроки говорят о статье (search_hints.js), не по
 * словам, а по смыслу — языковой моделью voice_meaning.js. Фраз тысячи, а модель считает одну
 * за ~20 мс, поэтому их числа считаются здесь, один раз, и едут в сборку готовыми (int8 —
 * по байту на число). Вопрос игрока модель переводит в числа уже в приложении.
 *
 *   node tools/gen-meaning.js            — пересобрать (≈20 с, в потоках)
 *   node tools/gen-meaning.js --check    — только проверить, что файл соответствует search_hints.js
 *
 * После любой правки search_hints.js файл нужно пересобрать: иначе поиск по смыслу молча
 * выключается (отпечаток не совпал) — search_bench19 это ловит.
 */
'use strict';
const WT = require('worker_threads');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'search', 'search_meaning.bin');

if (!WT.isMainThread) {
  const VM = require(path.join(ROOT, 'bodycam', 'voice_meaning.js'));
  WT.parentPort.postMessage(WT.workerData.map((t) => Array.from(VM.vector(t))));
  return;
}

const SM = require(path.join(ROOT, 'search', 'search_meaning.js'));
global.window = {};
require(path.join(ROOT, 'search', 'proc_hints.js'));
require(path.join(ROOT, 'search', 'search_hints.js'));
const plan = SM.plan(global.window);

if (process.argv.includes('--check')) {
  const ok = SM.open(fs.readFileSync(OUT)).sha === plan.sha;
  console.log(ok ? 'search_meaning.bin соответствует search_hints.js' : 'search_meaning.bin устарел: node tools/gen-meaning.js');
  process.exit(ok ? 0 : 1);
}

const texts = plan.phrases;
const N = Math.max(1, Math.min(6, require('os').cpus().length - 1));
const vecs = new Array(texts.length);
const t0 = Date.now();
Promise.all(Array.from({ length: N }, (_, i) => new Promise((ok, bad) => {
  const idx = texts.map((_, j) => j).filter((j) => j % N === i);
  const w = new WT.Worker(__filename, { workerData: idx.map((j) => texts[j]) });
  w.on('message', (r) => { r.forEach((v, k) => { vecs[idx[k]] = v; }); ok(); });
  w.on('error', bad);
}))).then(() => {
  const d = vecs[0].length, n = vecs.length;
  const head = Buffer.from(JSON.stringify({ d, n, sha: plan.sha, sets: plan.sets }), 'utf8');
  const pad = (4 - ((4 + head.length) % 4)) % 4;
  const scale = new Float32Array(n), q = new Int8Array(n * d);
  vecs.forEach((v, i) => {
    let m = 0; v.forEach((x) => { if (Math.abs(x) > m) m = Math.abs(x); });
    const s = m / 127 || 1; scale[i] = s;
    v.forEach((x, j) => { q[i * d + j] = Math.round(x / s); });
  });
  const len = Buffer.alloc(4); len.writeUInt32LE(head.length + pad, 0);
  fs.writeFileSync(OUT, Buffer.concat([len, head, Buffer.alloc(pad, 32), Buffer.from(scale.buffer), Buffer.from(q.buffer)]));
  console.log('фраз', n, '· названий', Object.keys(plan.sets).map((k) => k + ' ' + plan.sets[k].titles.length).join(', '),
    '·', (fs.statSync(OUT).size / 1048576).toFixed(1), 'МБ ·', ((Date.now() - t0) / 1000).toFixed(0), 'с');
}).catch((e) => { console.error(e); process.exit(1); });

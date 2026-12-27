// Знакомые голоса Bodycam (voice_known.js): запомнить, уточнить, узнать того же человека,
// не перепутать с чужим, ограничить список, забыть. Без Electron и без службы.
//   npm run test:known
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const VK = require('../bodycam/voice_known');

let fails = 0;
function ok(c, name) { if (!c) { fails++; console.log('  ПРОВАЛ  ' + name); } else console.log('  ок      ' + name); }

let seed = 7;
function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; }
function unit(v) { const s = Math.sqrt(v.reduce((a, x) => a + x * x, 0)); return v.map((x) => x / s); }
function voice() { return unit(Array.from({ length: 192 }, rnd)); }
function near(v, k) { return unit(v.map((x) => x + k * rnd() * 0.10)); }   // как у живых центров одного человека: ~0.85
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

const A = voice(), B = voice();
const st = { v: 1, voices: [] };
const id1 = VK.remember(st, { vec: near(A, 1), n: 5 }, null, 1000);
ok(id1 && st.voices.length === 1, 'первый напарник запомнен');
const id2 = VK.remember(st, { vec: near(A, 1), n: 4 }, null, 2000);
ok(id2 === id1 && st.voices.length === 1 && st.voices[0].scenes === 2, 'тот же человек в другой сцене — уточнён, а не заведён второй раз');
ok(dot(st.voices[0].vec, A) > 0.95, 'отпечаток держится у настоящего голоса: ' + dot(st.voices[0].vec, A).toFixed(2));
const id3 = VK.remember(st, { vec: near(B, 1), n: 3 }, null, 3000);
ok(id3 !== id1 && st.voices.length === 2, 'другой человек — своя запись');
const id4 = VK.remember(st, { vec: near(B, 1), n: 3 }, id1, 4000);
ok(id4 === id1, 'узнан службой как знакомый — уточняется именно он (id из сцены)');
ok(VK.remember(st, { vec: [1, 2, 3], n: 1 }) === null && VK.remember(st, { vec: near(A, 1).map(() => NaN) }) === null, 'битый отпечаток не сохраняется');

const many = { v: 1, voices: [] };
for (let i = 0; i < VK.MAX + 3; i++) VK.remember(many, { vec: voice(), n: 2 }, null, 10000 + i);
ok(many.voices.length === VK.MAX && many.voices.every((x) => x.last >= 10003), 'больше ' + VK.MAX + ' не держим — уходят те, кого дольше не было');

const vid = { v: 1, voices: [] };
const g1 = VK.remember(vid, { vec: near(A, 1), n: 3 }, null, 1, 'game'), v1 = VK.remember(vid, { vec: near(A, 1), n: 3 }, null, 2, 'pc');
ok(g1 !== v1 && vid.voices.length === 2 && VK.seeds(vid, 'game').length === 1 && VK.seeds(vid, 'pc')[0].id === v1, 'голос из видео — отдельным списком, в игре его не ищут');
for (let i = 0; i < VK.MAX + 2; i++) VK.remember(vid, { vec: voice(), n: 2 }, null, 100 + i, 'pc');
ok(VK.seeds(vid, 'pc').length === VK.MAX && VK.seeds(vid, 'game')[0].id === g1, 'видео напарников из игры не вытесняет');

const L = VK.list(st);
ok(L.length === 2 && L.every((x) => !('vec' in x)) && L[0].last >= L[1].last, 'список для окна — без отпечатков, свежие сверху');
const S = VK.seeds(st);
ok(S.length === 2 && S.every((x) => x.id && x.vec.length === 192 && !('n' in x)), 'для службы — id и отпечаток');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'protocol_vk_'));
const f = path.join(dir, 'bodycam_voices.json');
VK.save(f, st);
ok(VK.load(f).voices.length === 2 && !fs.existsSync(f + '.part'), 'сохранение через .part и обратно');
fs.writeFileSync(f, '{испорчено');
ok(VK.load(f).voices.length === 0, 'испорченный файл — пустой список, а не сбой');
VK.forget(st, id3);
ok(st.voices.length === 1 && st.voices[0].id === id1, '«Забыть» одного');
VK.forget(st, 'all');
ok(st.voices.length === 0, '«Забыть всех»');
fs.rmSync(dir, { recursive: true, force: true });

console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'все проверки пройдены');
process.exit(fails ? 1 : 0);

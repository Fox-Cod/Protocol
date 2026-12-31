/** OBS вместе с Bodycam: system/obs_link.js на поддельном OBS.   npm run test:obs */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const fake = require('./fake_obs.js'), OL = require('../system/obs_link.js');
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'protocol_obs_'));
setTimeout(() => { console.log('ПРЕРВАНО'); process.exit(1); }, 60000).unref();
let n = 0;
function make(crypt) {
  const sent = [], saved = [], dirs = [], file = path.join(DIR, 'obs' + (++n) + '.json');
  const L = OL.create({ file: () => file, send: (m) => sent.push(m), saved: (f) => saved.push(f), folder: (d) => dirs.push(d), log: () => {}, slow: 0.2,
    crypt: crypt || { on: () => true, enc: (s) => Buffer.from(s).reverse().toString('base64'), dec: (s) => Buffer.from(s, 'base64').reverse().toString() } });
  return { L, sent, saved, dirs, file, last: () => (sent[sent.length - 1] || {}).s };
}
(async () => {
  console.log('связь и пароль:');
  const O = await fake({ path: 'D:/Видео/2026-12-28 18-00-00.mp4', dir: 'D:/Видео', slow: 60 }).listen();
  let a = make(); a.L.save({ port: O.port });
  let r = await a.L.check(); ok(!r.ok && r.code === 'nopass', 'без пароля — просит пароль', r);
  a.L.save({ pass: 'не тот' }); r = await a.L.check(); ok(!r.ok && r.code === 'auth', 'не тот пароль — так и сказано', r);
  a.L.save({ pass: ' тайна ' }); r = await a.L.check(); ok(r.ok && r.version === '32.0.1' && r.format === 'MP4' && r.cuts && !r.active, 'верный — связь есть, формат известен', r);
  ok(!O.log.some((x) => /Start|Stop|Set/.test(x)), 'проверка ничего не включает и не меняет', O.log);
  ok(!fs.readFileSync(a.file, 'utf8').includes('тайна') && a.L.has().pass === true && a.L.has().port === O.port, 'на диске пароля открытым текстом нет', fs.readFileSync(a.file, 'utf8'));
  O.o.format = 'mkv'; r = await a.L.check(); ok(r.format === 'MKV' && !r.cuts, 'MKV — «Видео» такой не режет', r); O.o.format = 'fragmented_mp4'; ok(!(await a.L.check()).cuts, 'кусочный MP4 — тоже'); O.o.format = 'hybrid_mp4'; ok((await a.L.check()).cuts, 'гибридный — режет');
  let b = make({ on: () => false }); b.L.save({ port: O.port, pass: 'тайна' }); ok((await b.L.check()).ok && !/тайна/.test(fs.readFileSync(b.file, 'utf8')), 'шифра нет — пароль только в памяти');
  b = make(); b.L.save({ port: 1 }); r = await b.L.check(); ok(!r.ok && r.code === 'refused', 'OBS закрыт — понятно', r);

  console.log('запись:');
  O.log.length = 0; await a.L.begin(); ok(O.active && a.last() === 'rec' && a.L.mine() && a.dirs[0] === 'D:/Видео', 'начал и дождался, что OBS правда пишет', a.sent);
  await a.L.begin(); ok(O.log.filter((x) => x === 'StartRecord').length === 1, 'второй раз не начинает');
  await a.L.end(); ok(!O.active && a.last() === 'saved' && a.saved[0] === O.o.path && !a.L.mine(), '«Стоп» — остановил, путь файла известен', [a.sent, a.saved]);
  a.L.begin(); await a.L.end(); await wait(150); ok(!O.active, 'отменили, пока начиналось, — OBS не остаётся писать');
  await a.L.begin(); a.L.end(); await a.L.begin(); ok(O.active && a.last() === 'rec' && a.L.mine(), 'новая сцена сразу после «Стоп» — своя запись, а не «уже писал»', a.last()); await a.L.end();

  console.log('чужую запись не трогает:');
  O.start(); O.log.length = 0; await a.L.begin(); ok(a.last() === 'already' && !a.L.mine(), 'OBS уже писал — так и сказано', a.last());
  await a.L.end(); await wait(100); ok(O.active && !O.log.some((x) => /StartRecord|StopRecord/.test(x)), 'и «Стоп» её не останавливает', O.log); O.stop();
  await a.L.begin(); O.stop(); await wait(60); ok(a.last() === 'ended' && !a.L.mine(), 'человек остановил сам — запись больше не наша'); O.start(); O.log.length = 0; await a.L.end(); await wait(80); ok(O.active && !O.log.includes('StopRecord'), 'начал свою — «Стоп» её не тронул'); O.stop();
  await a.L.begin(); O.cut(); await wait(80); await a.L.end(); ok(!O.active && a.last() === 'saved', 'связь рвалась, запись та же — остановил', a.last());
  await a.L.begin(); O.cut(); await wait(50); O.active = false; O.active = true; O.since = Date.now() - 60000; await a.L.end(); ok(O.active && a.last() === 'left', 'связь рвалась, а запись другая — оставил и сказал', a.last()); O.active = false;

  console.log('не вышло:');
  O.o.never = true; await a.L.begin(); ok(a.last() === 'error' && !a.L.mine() && /не начал/.test(a.sent[a.sent.length - 1].text), 'OBS согласился, но не пишет — сказано', a.sent[a.sent.length - 1]);
  const said = new Set(), slow0 = O.o.slow; for (let i = 0; i < 40; i++) { O.o.slow = i % 4; const from = a.sent.length; await a.L.begin(); a.sent.slice(from).forEach((m) => said.add(m.s + ' ' + m.text)); } O.o.slow = slow0;
  ok(said.size === 2 && [...said].some((x) => /^error OBS не начал/.test(x)), 'отказал сразу, пока ещё спрашиваем, — тоже «не начал», а не «связь оборвалась»', [...said]); O.o.never = false;
  O.o.refuse = 'Папка записи недоступна'; await a.L.begin(); ok(a.last() === 'error' && /Папка/.test(a.sent[a.sent.length - 1].text), 'отказ OBS — его словами'); O.o.refuse = '';
  await a.L.begin(); a.L.quit(); await wait(150); ok(!O.active, 'Protocol закрывают — запись остановлена');
  await a.L.begin(); await O.close(); await wait(50); await a.L.end(); ok(a.last() === 'left' || a.last() === 'ended', 'OBS закрыли посреди — не висит', a.last());
  await a.L.begin(); ok(a.last() === 'error' && a.sent[a.sent.length - 1].code === 'refused', 'OBS закрыт — ошибка, а не ожидание');
  a.L.forget(); ok(!fs.existsSync(a.file) && !a.L.has().pass, 'сброс забывает пароль');
  fs.rmSync(DIR, { recursive: true, force: true });
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'Все проверки пройдены'); process.exit(bad ? 1 : 0);
})();

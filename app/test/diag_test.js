// Проверки «Отчёта о проблеме» (diag.js): в текст не просачивается личное,
// отчёт собирается из неполных сведений. Без Electron и без сети.
//   npm run test:diag
'use strict';
const os = require('os');
const D = require('../system/diag.js');

let fails = 0;
function ok(cond, name) { if (!cond) { fails++; console.log('НЕ ПРОШЛО:', name); } }

const home = os.homedir();
const c = D.clean('не открылся ' + home + '\\AppData\\Roaming\\protokol\\x.json; ' + home.replace(/\\/g, '/') + '/y');
ok(c.indexOf(home) < 0 && c.indexOf(home.replace(/\\/g, '/')) < 0, 'путь профиля убран');
ok(/%USERPROFILE%\\AppData/.test(c), 'вместо пути — %USERPROFILE%');
ok(D.clean('C:\\Users\\Иван Петров\\Desktop\\a.txt').indexOf('Иван') < 0, 'чужой профиль тоже');
ok(D.clean('D:\\Пользователи\\vasya\\x').indexOf('vasya') < 0, 'русская папка профилей');
ok(D.clean('ошибка https://secret-proxy.example.workers.dev/v1?key=abc').indexOf('secret') < 0, 'адрес убран');
ok(D.clean('wss://protocol-duo.example.dev/room').indexOf('protocol-duo') < 0, 'адрес WebSocket убран');
ok(D.clean('id 0123456789abcdef0123456789abcdef').indexOf('0123456789abcdef0123') < 0, 'длинный хеш убран');
ok(D.clean('connect 10.0.0.5:443').indexOf('10.0.0.5') < 0 && D.clean('127.0.0.1:8777').indexOf('127.0.0.1') >= 0, 'внешний ip убран, свой оставлен');
ok(D.clean('драйвер 32.0.21036.18').indexOf('32.0.21036.18') >= 0, 'версия драйвера не путается с ip');

const log = D.makeLog(3);
log.add('a', 'одно'); log.add('a', 'одно'); log.add('b', 'два'); log.add('c', 'три'); log.add('d', 'четыре');
const l = log.list();
ok(l.length === 3 && l[0].src === 'b', 'журнал держит последние');
const log2 = D.makeLog(5); log2.add('a', 'x'); log2.add('a', 'x');
ok(log2.list().length === 1 && log2.list()[0].n === 2, 'повтор складывается');

const t = D.format({});
ok(/отчёт о проблеме/.test(t) && /Ошибки за этот запуск/.test(t), 'пустые сведения — отчёт всё равно есть');
const t2 = D.format({
  app: { version: '9.9.9', packed: true }, sys: { release: '10.0.26200', arch: 'x64', nvidia: [], gpus: [{ n: 'AMD Radeon', d: '1.2' }], ocr: ['en-US'] },
  bodycam: { supported: true, installed: true, version: 1, manifestVersion: 2, cuda: false, models: ['gigaam-v3'], bytes: 1e9, free: 5e10 },
  ui: { 'Сервер': 'Orlando', 'пусто': '' }, errors: [{ t: Date.now(), src: 'x', text: 'y', n: 3 }],
});
ok(/Windows 11/.test(t2), 'Windows 11 по сборке');
ok(/русского нет/.test(t2), 'нет русского распознавания — сказано');
ok(/нужна v2/.test(t2), 'устаревшая среда Bodycam — сказано');
ok(/AMD Radeon/.test(t2) && /nvidia-smi: нет/.test(t2), 'видеокарта без NVIDIA');
ok(!/пусто:/.test(t2), 'пустые настройки не печатаются');
ok(/\(×3\)/.test(t2), 'число повторов');
ok(D.winName('10.0.19045') === 'Windows 10 (сборка 19045)', 'Windows 10');

// ── прошлые запуски (21.12.2026) ──
(async () => {
  let disk = null, writes = 0, clock = 1000;
  const mk = () => D.makeRuns({ read: () => disk, write: (t) => { disk = t; writes++; }, keep: 3, delay: 20, now: () => clock });
  const r1 = mk(); r1.begin('5.5.1');
  ok(r1.previous().length === 0 && JSON.parse(disk).length === 1, 'первый запуск: прошлых нет, файл с одним запуском');
  const lg = D.makeLog(5, () => r1.touch(lg.list()));
  lg.add('memo-open', 'окно памятки не показалось ' + home + '\\x');
  lg.add('memo-open', 'окно памятки не показалось ' + home + '\\x');
  const w0 = writes;
  await new Promise((res) => setTimeout(res, 60));
  ok(writes === w0 + 1, 'две записи подряд — одна запись на диск');
  // запуск оборвался: end() не звали
  clock = 2000; const r2 = mk(); r2.begin('5.5.1');
  const p2 = r2.previous();
  ok(p2.length === 1 && !p2[0].end && p2[0].items.length === 1 && p2[0].items[0].n === 2, 'прошлый запуск виден: без штатного выхода, ошибка с повтором');
  ok(disk.indexOf(home) < 0, 'в файле нет пути профиля');
  r2.end();
  clock = 3000; const r3 = mk(); r3.begin('5.6.0');
  ok(r3.previous()[0].end === 2000 && r3.previous()[0].items.length === 0, 'штатный выход отмечен, свежий запуск первым');
  clock = 4000; const r4 = mk(); r4.begin('5.6.0');
  ok(JSON.parse(disk).length === 3 && r4.previous().length === 2, 'хранится не больше keep запусков');
  disk = '{битый'; const r5 = mk(); r5.begin('5.6.0');
  ok(r5.previous().length === 0, 'испорченный файл — начать заново, не падать');
  const t3 = D.format({ previous: p2.concat([{ start: 500, ver: '5.5.0', end: 900, items: [] }]) });
  ok(/Прошлые запуски/.test(t3) && /не закрылся штатно/.test(t3) && /закрыт штатно · ошибок нет/.test(t3) && /окно памятки не показалось/.test(t3) && /\(×2\)/.test(t3), 'прошлые запуски в отчёте');
  ok(!/Прошлые запуски/.test(D.format({})), 'прошлых нет — раздела нет');
  console.log(fails ? 'ОШИБОК: ' + fails : 'все проверки пройдены');
  process.exit(fails ? 1 : 0);
})();

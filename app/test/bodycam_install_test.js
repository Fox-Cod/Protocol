/**
 * Проверка установщика Bodycam (bodycam_install.js).
 *
 *   npm run test:install            без сети: локальный сервер
 *   npm run test:install -- --net   плюс настоящая установка: Python с python.org
 *                                   и два маленьких пакета с PyPI (~13 МБ)
 *
 * Без сети проверяется то, на чём установка ломается у людей: обрыв посреди
 * файла и докачка с места, сервер без докачки, переадресация, подменённый
 * файл, 404 без бесконечных повторов. С сетью — что встраиваемый Python
 * распаковывается, видит свои пакеты, а pip ставит колёса без интернета.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
process.env.PROTOCOL_DL_IDLE = process.env.PROTOCOL_DL_IDLE || '700';   // сколько терпеть молчащий сервер
const BI = require('../bodycam/bodycam_install');

let fails = 0;
const ok = (c, w) => { if (!c) fails++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + w); };
const NET = process.argv.includes('--net');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'protocol_bi_'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

const DATA = crypto.randomBytes(3 * 1048576);
const OTHER = crypto.randomBytes(3 * 1048576);
let hits = [];     // { url, range }
let served = 0;    // байт отдано

const server = http.createServer((q, r) => {
  hits.push({ url: q.url, range: q.headers.range || '' });
  if (q.url === '/404') { r.writeHead(404); return r.end(); }
  if (q.url === '/redir/a.bin') { r.writeHead(302, { Location: '/a.bin' }); return r.end(); }
  const body = q.url === '/bad/a.bin' ? OTHER : DATA;
  const m = /bytes=(\d+)-/.exec(q.headers.range || '');
  const from = m && q.url !== '/norange/a.bin' ? Number(m[1]) : 0;
  if (from && from >= body.length) { r.writeHead(416); return r.end(); }
  const part = body.subarray(from);
  if (q.url === '/stall/a.bin' && hits.length === 1) {       // отдал треть и замолчал, соединение живо
    r.writeHead(200, { 'Content-Length': part.length }); return r.write(part.subarray(0, 1048576));
  }
  r.writeHead(from ? 206 : 200, { 'Content-Length': part.length });
  if (q.url !== '/slow/a.bin') { served += part.length; return r.end(part); }
  // медленно, кусками — чтобы успеть оборвать посреди файла
  let i = 0;
  const t = setInterval(() => {
    if (r.destroyed) return clearInterval(t);
    const c = part.subarray(i, i + 65536);
    if (!c.length) { clearInterval(t); return r.end(); }
    served += c.length; r.write(c); i += 65536;
  }, 15);
});

(async () => {
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const base = 'http://127.0.0.1:' + server.address().port;
  const item = (u, s) => ({ name: 'a.bin', url: base + u, size: DATA.length, sha256: s || sha(DATA) });
  const dest = path.join(tmp, 'dl', 'a.bin');
  let got = 0;
  const count = (n) => { got += n; };

  console.log('скачивание:');
  await BI.fetchFile(item('/a.bin'), dest, count);
  ok(fs.existsSync(dest) && !fs.existsSync(dest + '.part') && sha(fs.readFileSync(dest)) === sha(DATA) && got === DATA.length,
    'файл скачан, сумма сверена, прогресс сошёлся (' + got + ' байт)');

  hits = []; got = 0;
  await BI.fetchFile(item('/a.bin'), dest, count);
  ok(hits.length === 0 && got === DATA.length, 'уже скачанный и верный — повторно не качается, прогресс сразу полный');

  // обрыв посреди файла → докачка с места
  fs.rmSync(dest); hits = []; got = 0; served = 0;
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 350);
  let err = null;
  try { await BI.fetchFile(item('/slow/a.bin'), dest, count, ac.signal); } catch (e) { err = e; }
  const have = fs.existsSync(dest + '.part') ? fs.statSync(dest + '.part').size : 0;
  ok(err && err.cancelled && have > 0 && have < DATA.length, 'отмена посреди файла: недокачанное сохранено (' + (have / 1048576).toFixed(1) + ' из 3 МБ)');
  hits = []; served = 0; got = 0;
  await BI.fetchFile(item('/a.bin'), dest, count);
  ok(hits.length === 1 && hits[0].range === 'bytes=' + have + '-' && served === DATA.length - have && sha(fs.readFileSync(dest)) === sha(DATA),
    'докачка с места: запрошено ' + hits[0].range + ', дослано ' + served + ' байт, файл верный');
  ok(got === DATA.length, 'прогресс при докачке не завышен и не занижен: ' + got);

  // сервер без докачки: начинаем заново
  fs.rmSync(dest); fs.writeFileSync(dest + '.part', DATA.subarray(0, 1048576)); got = 0;
  await BI.fetchFile(item('/norange/a.bin'), dest, count);
  ok(sha(fs.readFileSync(dest)) === sha(DATA) && got === DATA.length, 'сервер без докачки — файл скачан с начала, верный');

  fs.rmSync(dest);
  await BI.fetchFile(item('/redir/a.bin'), dest, () => {});
  ok(sha(fs.readFileSync(dest)) === sha(DATA), 'переадресация (как у GitHub и huggingface) — проходит');

  fs.rmSync(dest); err = null; hits = [];
  try { await BI.fetchFile(item('/bad/a.bin'), dest, () => {}); } catch (e) { err = e; }
  ok(err && /контрольная сумма/.test(err.message) && !fs.existsSync(dest) && !fs.existsSync(dest + '.part') && hits.length === 1,
    'подменённый файл отвергнут и удалён, без повторов: «' + (err && err.message) + '»');

  // Файл перезалили по тому же адресу (модель голосов sherpa-onnx, 28.11.2026):
  // вариант из alt принимается, а чужой по-прежнему отвергается.
  const alt = path.join(tmp, 'dl', 'alt.bin');
  err = null;
  try { await BI.fetchFile(Object.assign(item('/bad/a.bin', sha(Buffer.from('старая упаковка'))), { alt: [{ size: OTHER.length, sha256: sha(OTHER) }] }), alt, () => {}); } catch (e) { err = e; }
  ok(!err && sha(fs.readFileSync(alt)) === sha(OTHER), 'перезалитый файл из списка вариантов (alt) — принят');
  hits = [];
  await BI.fetchFile(Object.assign(item('/a.bin'), { alt: [{ size: OTHER.length, sha256: sha(OTHER) }] }), alt, () => {});
  ok(hits.length === 0 && sha(fs.readFileSync(alt)) === sha(OTHER), 'уже скачанный вариант не качается заново');
  err = null;
  try { await BI.fetchFile(Object.assign(item('/bad/a.bin'), { alt: [{ size: 5, sha256: sha('x') }] }), path.join(tmp, 'dl', 'alt2.bin'), () => {}); } catch (e) { err = e; }
  ok(err && /контрольная сумма/.test(err.message), 'файл не из списка вариантов — по-прежнему отвергнут');

  err = null; hits = [];
  try { await BI.fetchFile(Object.assign(item('/404'), { name: 'x' }), path.join(tmp, 'x'), () => {}); } catch (e) { err = e; }
  ok(err && /404/.test(err.message) && hits.length === 1, '404 — сразу ошибка, без бесконечных повторов');

  // Копия Protocol (29.11.2026): исходный адрес не дал нужного файла — тот же файл с копии
  const notes = [];
  const note = (t) => notes.push(t);
  hits = [];
  const m1 = path.join(tmp, 'dl', 'm1.bin');
  await BI.fetchFile(Object.assign(item('/404'), { mirror: base + '/a.bin' }), m1, () => {}, null, note);
  ok(sha(fs.readFileSync(m1)) === sha(DATA) && hits.map((h) => h.url).join(' ') === '/404 /a.bin' && /копию Protocol/.test(notes[0] || ''),
    'исходник 404 — файл взят с копии, в журнале отмечено');
  hits = [];
  const m2 = path.join(tmp, 'dl', 'm2.bin');
  await BI.fetchFile(Object.assign(item('/bad/a.bin'), { mirror: base + '/a.bin' }), m2, () => {}, null, note);
  ok(sha(fs.readFileSync(m2)) === sha(DATA) && hits.length === 2, 'исходник перезалит (чужая сумма, как 28.11) — файл с копии, сумма та же');
  err = null;
  try { await BI.fetchFile(Object.assign(item('/404'), { mirror: base + '/bad/a.bin' }), path.join(tmp, 'dl', 'm3.bin'), () => {}, null, note); } catch (e) { err = e; }
  ok(err && /404/.test(err.message) && /копия Protocol/.test(err.message) && /контрольная сумма/.test(err.message),
    'копия с чужой суммой не принимается: ошибка называет оба адреса');
  hits = [];
  await BI.fetchFile(Object.assign(item('/a.bin'), { mirror: base + '/404' }), path.join(tmp, 'dl', 'm4.bin'), () => {}, null, note);
  ok(hits.length === 1 && hits[0].url === '/a.bin', 'исходник жив — копия не трогается');

  console.log('план и состояние:');
  const M = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'bodycam', 'bodycam-manifest.json'), 'utf8'));
  const p0 = BI.plan(M, { cuda: false, models: ['large-v3-turbo'] });
  const p1 = BI.plan(M, { cuda: true, models: ['large-v3-turbo'] });
  const gb = (b) => (b / 1073741824).toFixed(2) + ' ГБ';
  ok(p1.bytes > p0.bytes + 1e9 && p0.items.some((x) => x.kind === 'model') && !p0.items.some((x) => x.kind === 'cuda'),
    'без NVIDIA ' + gb(p0.bytes) + ', с NVIDIA ' + gb(p1.bytes) + ' (turbo) — библиотеки CUDA только для NVIDIA');
  let threw = false; try { BI.plan(M, { models: ['../../x'] }); } catch (e) { threw = true; }
  ok(threw, 'неизвестная модель — ошибка, а не путь куда попало');
  const empty = path.join(tmp, 'none');
  ok(!BI.status(empty, M).installed, 'пустая папка — не установлено');
  ok(BI.freeSpace(path.join(tmp, 'a', 'b')) > 0, 'свободное место на диске видно: ' + gb(BI.freeSpace(tmp)));
  // GigaAM: шесть файлов onnx и словарь, кодировщик — последним; готова — когда на месте все
  const pg = BI.plan(M, { cuda: false, models: ['gigaam-v3'] }).items.filter((x) => x.kind === 'model');
  ok(pg.length === 6 && /encoder/.test(pg[pg.length - 1].dest.join('/')) && pg.every((x) => /^[0-9a-f]{64}$/.test(x.sha256)),
    'GigaAM: ' + pg.length + ' файлов с суммами, ' + gb(pg.reduce((a, x) => a + x.size, 0)) + ', кодировщик последним');
  const groot = path.join(tmp, 'g');
  for (const f of M.models['gigaam-v3'].files.slice(0, -1)) { fs.mkdirSync(BI.modelDir(groot, 'gigaam-v3'), { recursive: true }); fs.writeFileSync(path.join(BI.modelDir(groot, 'gigaam-v3'), f.path), 'x'); }
  ok(!BI.modelReady(groot, M, 'gigaam-v3'), 'без кодировщика модель не готова — недокачанная не выдаётся за готовую');
  fs.writeFileSync(path.join(BI.modelDir(groot, 'gigaam-v3'), 'v3_e2e_rnnt_encoder.int8.onnx'), 'x');
  ok(BI.modelReady(groot, M, 'gigaam-v3') && !BI.modelReady(groot, M, 'small'), 'все файлы на месте — готова; у Whisper по-прежнему model.bin');

  // ── одна среда на Bodycam, субтитры и Alt+V (12.12.2026) ──
  console.log('одна среда на всех:');
  const GIGA = 'gigaam-v3', site = (r) => path.join(r, 'python', 'Lib', 'site-packages');
  // поддельная среда: папки пакетов с RECORD, как после pip
  const fake = (r, wheels, mark, models) => {
    fs.mkdirSync(site(r), { recursive: true });
    fs.writeFileSync(BI.pythonExe(r), 'x');
    for (const w of wheels) {
      const pk = w.name.toLowerCase().replace(/[-_.]+/g, '_'), di = pk + '-' + w.version + '.dist-info';
      fs.mkdirSync(path.join(site(r), pk), { recursive: true }); fs.mkdirSync(path.join(site(r), di), { recursive: true });
      fs.writeFileSync(path.join(site(r), pk, '__init__.py'), 'x'.repeat(1000));
      fs.writeFileSync(path.join(site(r), di, 'METADATA'), 'x');
      fs.writeFileSync(path.join(site(r), di, 'RECORD'), pk + '/__init__.py,sha256=x,1000\n' + di + '/METADATA,,1\n' + di + '/RECORD,,\n');
    }
    for (const id of models) for (const f of M.models[id].files) { const p = path.join(BI.modelDir(r, id), f.path); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'); }
    fs.writeFileSync(path.join(r, BI.MARK), JSON.stringify(Object.assign({ version: 3, cuda: false, python: M.python.version, models }, mark)));
  };
  const kinds = (p) => p.items.map((x) => x.kind).filter((k, i, a) => a.indexOf(k) === i).join(',');
  const light = BI.plan(M, { models: [GIGA] }), wh = BI.plan(M, { models: ['small'] });
  ok(!light.items.some((x) => /whisper|ctranslate|^av$/i.test(x.name)) && wh.items.some((x) => x.name === 'faster-whisper'),
    'GigaAM — без пакетов Whisper: ' + gb(light.bytes) + '; с моделью Whisper они есть');
  ok(BI.plan(M, { cuda: true, models: [GIGA] }).items.some((x) => x.name === 'ctranslate2'), 'ускорение NVIDIA тянет пакеты Whisper: без них оно ни к чему');
  const all = M.wheels.base.concat(M.wheels.whisper);
  const R1 = path.join(tmp, 'e1'), R2 = path.join(tmp, 'e2'), R3 = path.join(tmp, 'e3');
  fake(R1, M.wheels.base, {}, [GIGA]);                                          // поставили ради субтитров
  ok(BI.lacks(R1, M, GIGA) === '' && !BI.status(R1, M).needsUpdate && kinds(BI.planFor(R1, M, { models: [GIGA] })) === 'speaker,model',
    'субтитры → Bodycam: всё на месте, ставить нечего (проверяются только модели)');
  ok(BI.lacks(R1, M, 'small') === 'packages' && kinds(BI.planFor(R1, M, { models: ['small'] })) === 'pip,wheel,speaker,model'
    && BI.planFor(R1, M, { models: ['small'] }).items.filter((x) => x.kind === 'wheel').length === M.wheels.whisper.length,
    'субтитры → Bodycam с Whisper: докачиваются только его пакеты, Python и основа — нет');
  fake(R2, all.concat(M.wheels.cuda), { version: 2, cuda: true }, [GIGA, 'small']);   // Bodycam прежней версии со всем сразу
  ok(BI.lacks(R2, M, GIGA) === '' && !BI.status(R2, M).needsUpdate, 'среда прежней версии (номер 2) — обновления не просит, субтитрам всего хватает');
  const keep = BI.planFor(R2, M, { models: [GIGA] });
  ok(keep.cuda === true && !keep.items.some((x) => /wheel|cuda|python/.test(x.kind)), 'Bodycam → субтитры: ускорение и пакеты Whisper остаются как были');
  ok(BI.planFor(R2, M, { models: [GIGA], cuda: false }).cuda === false, 'снять ускорение — только когда об этом сказано прямо');
  let refused = ''; try { BI.dropWhisper(R2, M); } catch (e) { refused = e.message; }
  ok(/small/.test(refused) && BI.lacks(R2, M, 'small') === '', 'библиотеки Whisper при скачанной модели Whisper не убираются: ' + refused);
  for (const id of ['tts', 'live', 'speaker', '..']) { let no = ''; try { BI.removeModel(R2, id); } catch (e) { no = e.message; } ok(/не модель речи/.test(no), 'голоса Voice и модель голосов здесь не удаляются: ' + id); }
  BI.removeModel(R2, 'small');
  fs.mkdirSync(path.join(site(R2), 'ctranslate2', '__pycache__')); fs.writeFileSync(path.join(site(R2), 'ctranslate2', '__pycache__', 'a.pyc'), 'x');
  const before = BI.status(R2, M).whisper, fr = BI.dropWhisper(R2, M), s2 = BI.status(R2, M);
  ok(before > 0 && fr >= before && s2.whisper === 0 && !s2.cuda && !s2.needsUpdate && BI.lacks(R2, M, GIGA) === '' && !fs.existsSync(path.join(site(R2), 'ctranslate2')),
    'без моделей Whisper — убираются его пакеты и ускорение, GigaAM работает');
  ok(M.wheels.base.every((w) => fs.existsSync(path.join(site(R2), w.name.toLowerCase().replace(/[-_.]+/g, '_')))), 'чужие пакеты не задеты');
  fake(R3, M.wheels.base.filter((w) => w.name !== 'onnx-asr'), { version: 1 }, [GIGA]);
  ok(BI.status(R3, M).needsUpdate && BI.lacks(R3, M, GIGA) === 'packages', 'самая старая среда (без onnx-asr) — обновление по-прежнему предлагается');
  fs.rmSync(path.join(site(R1), 'numpy-' + M.wheels.base.find((w) => w.name === 'numpy').version + '.dist-info', 'RECORD'));
  ok(BI.lacks(R1, M, GIGA) === 'packages', 'пакет, чья установка оборвалась (нет RECORD), не считается стоящим');
  // отмена добавления не должна превращать рабочую среду в «не установлено»
  const M2 = JSON.parse(JSON.stringify(M)); M2.speaker = Object.assign({ file: 's.onnx' }, item('/slow/a.bin')); delete M2.speaker.mirror;
  const ac2 = new AbortController(); setTimeout(() => ac2.abort(), 300); let er2 = null;
  try { await BI.install(R2, M2, { models: [GIGA], signal: ac2.signal }); } catch (e) { er2 = e; }
  ok(er2 && er2.cancelled && BI.status(R2, M).installed, 'отмена посреди добавления: среда по-прежнему установлена и работает');

  // ── голос персонажа (22.12.2026): torch и модель Silero — отдельной частью ──
  console.log('голос персонажа:');
  const MT = JSON.parse(JSON.stringify(M));
  const shared = MT.wheels.whisper.find((w) => w.name === 'filelock');
  MT.wheels.tts = [{ name: 'torch', version: '9.9.9', file: 'torch-9.9.9-cp314-cp314-win_amd64.whl', url: base + '/a.bin', size: DATA.length, sha256: sha(DATA) },
    { name: 'sympy', version: '1.0', file: 'sympy-1.0-py3-none-any.whl', url: base + '/a.bin', size: 10, sha256: sha('s') }, shared];
  MT.tts = { file: 'v5_6_ru.pt', url: base + '/a.bin', size: DATA.length, sha256: sha(DATA) };
  const pt = BI.plan(MT, { models: [GIGA], tts: true, whisper: true });
  ok(pt.items.filter((x) => x.name === 'filelock').length === 1 && pt.items.some((x) => x.kind === 'tts') && pt.items.some((x) => x.name === 'torch'),
    'голос: torch и модель в плане, общий с Whisper пакет — один раз');
  ok(!BI.plan(MT, { models: [GIGA] }).items.some((x) => x.kind === 'tts' || x.name === 'torch'), 'без голоса — ни torch, ни модели');
  const M0 = JSON.parse(JSON.stringify(M)); delete M0.tts;
  let noTts = ''; try { BI.plan(M0, { tts: true }); } catch (e) { noTts = e.message; }
  ok(/нет голоса/.test(noTts), 'список без голоса — понятный отказ');
  const T1 = path.join(tmp, 't1');
  fake(T1, MT.wheels.base, {}, [GIGA]);
  ok(BI.lacksTts(T1, MT) === 'packages' && !BI.status(T1, MT).tts, 'среда без голоса — не хватает пакетов');
  const pT = BI.planFor(T1, MT, { models: [GIGA], tts: true });
  ok(pT.tts && kinds(pT) === 'pip,wheel,speaker,tts,model' && !pT.items.some((x) => x.kind === 'python'), 'добавить голос — на месте, Python не трогается: ' + kinds(pT));
  fake(T1, MT.wheels.base.concat(MT.wheels.tts), { tts: true }, [GIGA]);
  ok(BI.lacksTts(T1, MT) === 'model', 'пакеты есть, модели нет — «model»');
  fs.mkdirSync(path.dirname(BI.ttsFile(T1, MT)), { recursive: true }); fs.writeFileSync(BI.ttsFile(T1, MT), DATA);
  const sT = BI.status(T1, MT);
  ok(BI.lacksTts(T1, MT) === '' && sT.tts && sT.ttsBytes > DATA.length && sT.whisper === 0 && BI.lacks(T1, MT, GIGA) === '',
    'голос готов; общий пакет не выдаёт себя за «Библиотеки Whisper»');
  const kT = BI.planFor(T1, MT, { models: [GIGA] });
  ok(kT.tts && !kT.items.some((x) => /wheel|pip|python/.test(x.kind)) && kT.items.some((x) => x.kind === 'tts'),
    'установка ради субтитров голос не теряет, пакеты голоса не перекачивает');
  fake(T1, MT.wheels.base.concat(MT.wheels.tts, MT.wheels.whisper), { tts: true }, [GIGA]);
  BI.dropWhisper(T1, MT);
  ok(BI.lacksTts(T1, MT) === '' && fs.existsSync(path.join(site(T1), 'filelock')) && !fs.existsSync(path.join(site(T1), 'faster_whisper')),
    'убрали Whisper — общий с голосом пакет остался');
  const frT = BI.dropTts(T1, MT), sT2 = BI.status(T1, MT);
  ok(frT >= DATA.length && !sT2.tts && !fs.existsSync(BI.ttsFile(T1, MT)) && !fs.existsSync(path.join(site(T1), 'torch')) && BI.lacks(T1, MT, GIGA) === '',
    'убрали голос — torch и модель сняты (' + (frT / 1048576).toFixed(1) + ' МБ), GigaAM работает');
  ok(!JSON.parse(fs.readFileSync(path.join(T1, BI.MARK), 'utf8')).tts && BI.planFor(T1, MT, { models: [GIGA] }).tts === false, 'отметка снята — переустановка голос не вернёт');

  // ── «Живой» голос: с 24.12.2026 — программа qwentts.cpp и модели GGUF; прежний (PyTorch) снимается ──
  console.log('«Живой» голос:');
  const lf = M.live.files, lsum = lf.reduce((a, f) => a + f.size, 0);
  ok(lf.map((f) => f.path).join(' ') === 'engine.zip codec-q8.gguf base-q4.gguf design-q4.gguf' && lf.every((f) => /^[0-9a-f]{64}$/.test(f.sha256)) && lsum < 3e9,
    'в списке: программа и три модели, у каждого файла сумма, всего ' + gb(lsum));
  ok(M.live.license === 'Apache-2.0' && /^[0-9a-f]{40}$/.test(M.live.commit) && lf.slice(1).every((f) => f.url.includes(M.live.commit)) && lf[0].url.includes('/' + M.live.engine.tag + '/') && M.live.engine.license === 'MIT',
    'модели — по коммиту, программа — по метке выпуска');
  ok(M.wheels.live.map((w) => w.name).join() === 'soundfile,typing_extensions', 'из пакетов — soundfile и то, что нужно ему самому; torch с CUDA больше не едет');
  ok(M.liveOld.wheels.some((w) => w.name === 'torch' && /\+cu\d+$/.test(w.version)) && M.liveOld.wheels.some((w) => w.name === 'qwen-tts') && M.liveOld.wheels.length > 50, 'прежние пакеты помнятся, чтобы их снять: ' + M.liveOld.wheels.length);
  const ML = JSON.parse(JSON.stringify(MT));
  const hub = ML.wheels.whisper.find((w) => /^huggingface[-_]hub$/.test(w.name));
  const w9 = (name, version) => ({ name, version, file: name.replace(/-/g, '_') + '-' + version + '-py3-none-any.whl', url: base + '/a.bin', size: 10 + version.length, sha256: sha(name + version) });
  const sf9 = w9('soundfile', '0.14.0');
  ML.wheels.live = [sf9, shared];
  ML.liveOld = { wheels: [w9('torch', '9.9.9+cu132'), w9('huggingface-hub', '0.36.2'), w9('qwen-tts', '0.1.1'), w9('nvidia-cublas', '13.0'), ML.wheels.tts.find((w) => w.name === 'sympy'), shared, sf9] };
  ML.live = { repo: 'x/y', commit: 'c'.repeat(40), license: 'Apache-2.0', files: [
    { path: 'engine.zip', url: base + '/a.bin', size: 5, sha256: sha('cfg') },
    { path: 'base-q4.gguf', url: base + '/a.bin', size: 7, sha256: sha('st') }] };
  const pl = BI.plan(ML, { models: [GIGA], tts: true, live: true, whisper: true });
  ok(pl.items.filter((x) => x.kind === 'live').map((x) => x.dest.join('/')).join(' ') === 'models/live/engine.zip models/live/base-q4.gguf' && pl.items.some((x) => x.name === 'soundfile') &&
    pl.items.filter((x) => x.name === 'torch').map((x) => x.version).join() === '9.9.9', 'план: файлы — в models/live, torch — один, «Быстрого»');
  ok(!BI.plan(ML, { models: [GIGA], tts: true }).items.some((x) => x.kind === 'live' || x.name === 'soundfile'), 'без «Живого» — ни его пакетов, ни модели');
  const MN = JSON.parse(JSON.stringify(MT)); delete MN.live;
  let noLive = ''; try { BI.plan(MN, { live: true }); } catch (e) { noLive = e.message; }
  ok(/Живого/.test(noLive), 'список без «Живого» — понятный отказ');
  const lvFiles = (r, cut) => { for (const f of ML.live.files) { const p = path.join(BI.liveDir(r), f.path); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'.repeat(f.size - (cut || 0))); } };
  const L1 = path.join(tmp, 'l1');
  fake(L1, ML.wheels.base.concat(ML.wheels.tts, ML.wheels.whisper), { tts: true }, [GIGA, 'small']);
  fs.mkdirSync(path.dirname(BI.ttsFile(L1, ML)), { recursive: true }); fs.writeFileSync(BI.ttsFile(L1, ML), DATA);
  ok(BI.lacksLive(L1, ML) === 'packages' && !BI.status(L1, ML).live && !BI.status(L1, ML).liveOld, '«Живого» нет — не хватает пакетов, прежнего тоже нет');
  const pL = BI.planFor(L1, ML, { live: true });
  ok(pL.live && pL.tts && pL.items.filter((x) => x.kind === 'wheel').map((x) => x.name).join() === 'soundfile', 'добавить «Живой» — на месте, из пакетов только soundfile');
  fake(L1, [sf9], {}, []);
  fs.writeFileSync(path.join(L1, BI.MARK), JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(path.join(L1, BI.MARK), 'utf8')), { tts: true, live: true, models: [GIGA, 'small'] })));
  lvFiles(L1, 1);
  ok(BI.lacksLive(L1, ML) === 'model', 'файл модели не того размера — не готова');
  lvFiles(L1); fs.mkdirSync(path.join(BI.liveDir(L1), 'engine')); fs.writeFileSync(path.join(BI.liveDir(L1), 'engine', 'tts-server.exe'), 'x'); fs.writeFileSync(path.join(BI.liveDir(L1), 'base-q4.gguf.part'), 'x');
  const sL = BI.status(L1, ML);
  ok(BI.lacksLive(L1, ML) === '' && sL.live && sL.liveBytes > 0 && !sL.liveOld && BI.tidyLive(L1, ML) === 0 && fs.existsSync(path.join(BI.liveDir(L1), 'base-q4.gguf.part')), '«Живой» готов; распакованная программа и недокачанное за прежний не принимаются');
  const kL = BI.planFor(L1, ML, { models: [GIGA] });
  ok(kL.live && !kL.items.some((x) => /wheel|pip|python/.test(x.kind)), 'установка ради субтитров «Живой» не теряет');
  {
    // 24.12.2026: 6.0.0 в той же папке увидела live: true и с GigaAM молча качала свой «Живой» (~8 ГБ)
    const K = path.join(tmp, 'k1'), raw = () => JSON.parse(fs.readFileSync(path.join(K, BI.MARK), 'utf8'));
    fs.cpSync(L1, K, { recursive: true });
    for (const it of BI.plan(ML, { models: [GIGA] }).items.filter((x) => x.kind === 'speaker')) { const p = path.join(K, ...it.dest); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, ''); fs.truncateSync(p, it.size); }
    fs.writeFileSync(path.join(BI.liveDir(K), 'model.safetensors.part'), 'x'.repeat(5000));
    const noSha = JSON.parse(JSON.stringify(ML)), pK = BI.planFor(K, noSha, {});
    ok(pK.live && !pK.items.some((x) => x.kind === 'live'), 'установка не ради «Живого» — его модели нет в плане');
    fs.rmSync(path.join(BI.liveDir(K), 'base-q4.gguf'));
    ok(!BI.planFor(K, ML, { models: [GIGA] }).items.some((x) => x.kind === 'live') && BI.planFor(K, ML, { live: true }).items.some((x) => x.kind === 'live'),
      'модель «Живого» пропала — вместе с GigaAM молча не качается, по кнопке — да');
    fs.writeFileSync(path.join(BI.liveDir(K), 'base-q4.gguf'), fs.readFileSync(path.join(BI.liveDir(L1), 'base-q4.gguf')));
    // пустой список недостающего — установка без сети, пишет отметку
    noSha.speaker = Object.assign({}, ML.speaker, { size: DATA.length, sha256: require('crypto').createHash('sha256').update(DATA).digest('hex') });
    fs.writeFileSync(BI.speakerFile(K, noSha), DATA);
    await BI.install(K, noSha, {});
    ok(raw().live === false && raw().tts === true && BI.status(K, noSha).live && BI.planFor(K, noSha, {}).live, 'для 6.0.0 в installed.json «Живого» нет, новая версия его видит');
    ok(!fs.existsSync(path.join(BI.liveDir(K), 'model.safetensors.part')) && BI.lacksLive(K, noSha) === '', 'недокачанное 6.0.0 убрано, свои файлы целы');
    fs.writeFileSync(path.join(K, BI.MARK), JSON.stringify(Object.assign(raw(), { models: [GIGA] })));   // 6.0.0 переписала отметку
    BI.removeModel(K, 'small');
    ok(BI.status(K, noSha).live && raw().live === false, '6.0.0 переписала отметку, удалили модель речи — «Живой» на месте');
    BI.dropLive(K, noSha);
    ok(!BI.status(K, noSha).live && !BI.planFor(K, noSha, {}).live && raw().live === false, 'удалили «Живой» — отметки нет ни в одном файле');
  }
  const L2 = path.join(tmp, 'l2');
  fs.cpSync(L1, L2, { recursive: true });
  BI.dropTts(L2, ML);
  ok(!fs.existsSync(path.join(site(L2), 'torch')) && BI.lacksLive(L2, ML) === '' && !BI.status(L2, ML).tts, 'убрали «Быстрый» вместе с torch — «Живой» работает: он ему не нужен');
  const dl = BI.dropLive(L1, ML), sL2 = BI.status(L1, ML);
  ok(dl.freed > 0 && !dl.restore && !sL2.live && !fs.existsSync(BI.liveDir(L1)) && !fs.existsSync(path.join(site(L1), 'soundfile')) && BI.lacksTts(L1, ML) === '' && BI.lacks(L1, ML, 'small') === '',
    'убрали «Живой» — «Быстрый» и Whisper не задеты, возвращать нечего');

  console.log('прежний «Живой» (PyTorch, до 6.0.0 включительно):');
  // как после установки 6.0.0: torch и hub — его версии
  const oldEnv = (dir, tts, models) => {
    const over = new Set(ML.liveOld.wheels.map((w) => w.name.toLowerCase().replace(/[-_.]+/g, '_')));
    const groups = ML.wheels.base.concat(tts ? ML.wheels.tts : [], models.includes('small') ? ML.wheels.whisper : []);
    fake(dir, groups.filter((w) => !over.has(w.name.toLowerCase().replace(/[-_.]+/g, '_'))).concat(ML.liveOld.wheels), { tts, live: true }, models);
    if (tts) { fs.mkdirSync(path.dirname(BI.ttsFile(dir, ML)), { recursive: true }); fs.writeFileSync(BI.ttsFile(dir, ML), DATA); }
    for (const f of ['model.safetensors', 'base/model.safetensors', 'speech_tokenizer/config.json']) { const p = path.join(BI.liveDir(dir), f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'.repeat(5000)); }
  };
  const O1 = path.join(tmp, 'o1');
  oldEnv(O1, true, [GIGA, 'small']);
  { const O5 = path.join(tmp, 'o5'); oldEnv(O5, false, [GIGA, 'small']); BI.removeModel(O5, 'small');
    ok(JSON.parse(fs.readFileSync(path.join(O5, BI.MARK), 'utf8')).live === true, 'прежний «Живой» остаётся отмечен как был — 6.0.0 его не теряет'); }
  const sO = BI.status(O1, ML);
  ok(!sO.live && sO.liveOld && BI.lacksLive(O1, ML) === 'model' && sO.liveBytes > 15000, 'обновился Protocol — прежний «Живой» узнан, новый ещё не стоит');
  ok(sO.tts && !sO.needsUpdate && BI.lacks(O1, ML, 'small') === '' && BI.lacks(O1, ML, GIGA) === '', '«Быстрый», Whisper и GigaAM работают на его пакетах — обновления не просят');
  const pO = BI.planFor(O1, ML, { models: [GIGA] });
  ok(!pO.live && !pO.items.some((x) => x.kind === 'live' || x.kind === 'wheel'), 'установка ради субтитров новый «Живой» молча не качает');
  const pN = BI.planFor(O1, ML, { live: true });
  ok(pN.swap && pN.live && pN.items.some((x) => x.name === 'torch' && x.version === '9.9.9') && pN.items.some((x) => x.name === hub.name && x.version === hub.version) && !pN.items.some((x) => x.name === 'sympy' || x.name === 'soundfile'),
    'по кнопке «Обновить» — новый и обычные torch и hub взамен прежних, общее не перекачивается');
  {
    // как установка: план посчитан до снятия прежнего — всё, что новому нужно, либо остаётся, либо в плане
    const O4 = path.join(tmp, 'o4'); oldEnv(O4, false, [GIGA]);
    const p4 = BI.planFor(O4, ML, { live: true }), gone = BI.oldToDrop(O4, ML, true).drop;
    const lost = ML.wheels.live.filter((w) => gone.includes(w.name) && !p4.items.some((x) => x.name === w.name)).map((w) => w.name);
    ok(gone.includes('torch') && gone.includes('qwen-tts') && !lost.length, 'обновление не снимает того, чем новый «Живой» пользуется сам' + (lost.length ? ': пропали ' + lost.join() : ''));
  }
  ok(await BI.off('tidyLive', O1, ML) === 15000 && fs.readdirSync(BI.liveDir(O1)).length === 0, 'файлы прежней модели стёрты');
  const O2 = path.join(tmp, 'o2');
  oldEnv(O2, true, [GIGA, 'small']);
  const dO = BI.dropLive(O2, ML);
  ok(dO.restore && !BI.status(O2, ML).liveOld && !['torch', 'qwen_tts', 'nvidia_cublas', 'soundfile'].some((x) => fs.existsSync(path.join(site(O2), x))) && fs.existsSync(path.join(site(O2), 'sympy')) && fs.existsSync(path.join(site(O2), 'filelock')),
    'или «Удалить прежний» — всё его снято, общее осталось; restore — вернуть обычные torch и hub');
  const rO = BI.planFor(O2, ML, {});
  ok(!rO.live && rO.items.some((x) => x.name === 'torch' && x.version === '9.9.9') && BI.lacksTts(O2, ML) === 'packages', 'после — переустановка их возвращает, «Живой» — нет');
  const O3 = path.join(tmp, 'o3');
  oldEnv(O3, false, [GIGA]);
  ok(BI.status(O3, ML).whisper === 0, 'его пакеты не выдают себя за «Библиотеки Whisper»');
  fs.rmSync(path.join(site(O3), 'qwen_tts-0.1.1.dist-info'), { recursive: true });   // снятие прервалось на полпути
  const d3 = BI.dropLive(O3, ML);
  ok(!d3.restore && !['torch', 'huggingface_hub', 'nvidia_cublas'].some((x) => fs.existsSync(path.join(site(O3), x))) && BI.lacks(O3, ML, GIGA) === '',
    'прерванное снятие доводится до конца: torch и библиотеки NVIDIA не остаются, GigaAM работает');

  // 24.12.2026: прерванное и испорченное — не «начните сначала руками»
  console.log('обрывы и нестандартное:');
  {
    const f = path.join(tmp, 'odd', 'a.bin'), put = (b) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.rmSync(f, { force: true }); fs.writeFileSync(f + '.part', b); };
    const grab = async (it, sig) => { hits = []; got = 0; let e = null, max = 0; try { await BI.fetchFile(it, f, (n) => { got += n; max = Math.max(max, got); }, sig); } catch (x) { e = x; } return { e, max }; };
    const good = () => fs.existsSync(f) && sha(fs.readFileSync(f)) === sha(DATA);

    put(Buffer.concat([DATA.subarray(0, 1048576), Buffer.alloc(524288)]));   // ПК выключили: хвост — нули
    let r = await grab(item('/a.bin'));
    ok(!r.e && good() && hits.length === 2 && got === DATA.length, 'испорченный недокачанный файл — скачан заново сам, прогресс сошёлся: ' + (r.e ? r.e.message : got));
    r = null; put(DATA.subarray(0, 1000));
    r = await grab(item('/bad/a.bin'));
    ok(r.e && r.e.bad && hits.length === 2 && got === 0, 'чужой файл на сервере — отказ после одного повтора, не по кругу: ' + hits.length + ' запроса');
    put(crypto.randomBytes(DATA.length + 5));                                  // длиннее основного, но короче варианта
    r = await grab(Object.assign(item('/a.bin'), { alt: [{ size: DATA.length + 9, sha256: sha(OTHER) }] }));
    ok(!r.e && good() && got === DATA.length, 'начатое длиннее файла (сервер отвечает 416) — с начала, а не вечная ошибка: ' + (r.e ? r.e.message : 'ок'));

    fs.rmSync(f, { force: true });
    const t0 = Date.now();
    r = await grab(item('/stall/a.bin'));
    ok(!r.e && good() && hits.length === 2 && hits[1].range === 'bytes=1048576-' && got === DATA.length && r.max === DATA.length && Date.now() - t0 < 6000,
      'сервер замолчал посреди файла — докачано с места за ' + ((Date.now() - t0) / 1000).toFixed(1) + ' с, прогресс не больше целого');

    fs.rmSync(f, { force: true });
    const acW = new AbortController(), tw = Date.now();
    setTimeout(() => acW.abort(), 300);
    r = await grab(Object.assign(item('/a.bin'), { url: 'http://127.0.0.1:1/a.bin' }), acW.signal);
    ok(r.e && r.e.cancelled && Date.now() - tw < 900, '«Отменить» во время паузы между попытками — сразу: ' + (Date.now() - tw) + ' мс');

    const t = BI.plain;
    ok(/не хватило места/.test(t(Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }))) && /не хватило места/.test(t(new Error('ERROR: Could not install packages due to an OSError: [Errno 28] No space left on device'))) &&
      /антивирус/.test(t(Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' }))) && /интернет/.test(t(new Error('fetch failed'))) && /диск отключён/.test(t(Object.assign(new Error("ENOENT: no such file or directory, mkdir 'E:\\x'"), { code: 'ENOENT' }))),
      'ошибки диска и сети — по-русски и с тем, что делать');

    // место кончается во время записи: повторять нечего
    const WS = fs.createWriteStream; let tries = 0;
    fs.createWriteStream = () => { tries++; const { Writable } = require('stream'); return new Writable({ write(c, e, cb) { cb(Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' })); } }); };
    const td = Date.now();
    r = await grab(Object.assign(item('/a.bin'), { mirror: base + '/a.bin' }));
    fs.createWriteStream = WS;
    ok(r.e && /не хватило места/.test(r.e.message) && tries === 1 && Date.now() - td < 900, 'кончилось место — сразу и понятно, без полуминуты повторов: ' + (r.e && r.e.message));

    // отметка: запись не обнуляет файл (снятие процесса, выключение)
    const src = fs.readFileSync(path.join(__dirname, '..', 'bodycam', 'bodycam_install.js'), 'utf8');
    ok(!/fs\.writeFileSync\([^\n]*MARK/.test(src) && (src.match(/writeMark\(root/g) || []).length >= 5, 'installed.json пишется рядом и переименовывается — пустым не останется');

    // недокачанная модель: «скачать» показывает остаток
    const dq = path.join(tmp, 'dq'), m0 = M.models[GIGA].files[0];
    const full = BI.planFor(dq, M, { models: [GIGA] }).dl;
    fs.mkdirSync(path.join(dq, 'models', GIGA), { recursive: true });
    fs.writeFileSync(path.join(dq, 'models', GIGA, m0.path + '.part'), Buffer.alloc(100));
    ok(full - BI.planFor(dq, M, { models: [GIGA] }).dl === 100, 'сколько ещё скачать — за вычетом недокачанного');

    // удаление пакета оборвалось посреди: следующее доводит его до конца, а чужое не трогает
    const D = path.join(tmp, 'drop'), sd = site(D);
    const mk = (d, name, files, rec) => { for (const x of files) { fs.mkdirSync(path.dirname(path.join(sd, x)), { recursive: true }); fs.writeFileSync(path.join(sd, x), x); }
      fs.mkdirSync(path.join(sd, d), { recursive: true }); if (rec !== false) fs.writeFileSync(path.join(sd, d, 'RECORD'), files.concat(d + '/RECORD').map((x) => x + ',,').join('\n')); };
    mk('~protocol-aa-1.dist-info', 'aa', ['aa/left.py', 'common/x.py']);
    mk('bb-2.dist-info', 'bb', ['bb/b.py', 'common/x.py']);
    BI.dropWheels(D, ['zz']);
    ok(!fs.existsSync(path.join(sd, 'aa', 'left.py')) && fs.existsSync(path.join(sd, 'common', 'x.py')) && fs.existsSync(path.join(sd, 'bb', 'b.py')) && !fs.readdirSync(sd).some((x) => /^~/.test(x)),
      'прерванное удаление пакета доводится до конца, файлы другого пакета целы');
  }

  if (NET) {
    console.log('настоящая установка (python.org, PyPI):');
    const root = path.join(tmp, 'Bodycam');
    const mini = Object.assign({}, M, {
      wheels: { base: M.wheels.base.concat(M.wheels.whisper).filter((w) => /^(idna|colorama)$/i.test(w.name)), cuda: [] },
      speaker: Object.assign({}, M.speaker),
      models: {},
    });
    const phases = [];
    let last = null;
    const st = await BI.install(root, mini, { cuda: false, models: [], onProgress: (p) => { last = p; if (!phases.includes(p.phase)) phases.push(p.phase); } });
    ok(st.installed && phases.join(',') === 'download,unpack,install,done', 'установлено, этапы: ' + phases.join(' → '));
    ok(last.done === last.total, 'прогресс дошёл до конца');
    const out = execFileSync(BI.pythonExe(root), ['-c', 'import sys, idna, colorama; print(sys.version.split()[0], idna.__version__)'], { encoding: 'utf8' }).trim();
    ok(new RegExp('^' + M.python.version.replace(/\./g, '\\.') + ' ').test(out), 'встраиваемый Python видит поставленные пакеты: ' + out);
    ok(!fs.existsSync(path.join(root, 'downloads')), 'скачанные архивы после установки удалены');
    ok(fs.existsSync(BI.speakerFile(root, mini)), 'модель голосов на месте');
    // обновление на месте: в списке появился пакет — качается только он, Python не трогается
    const pyMark = path.join(root, 'python', 'protocol_keep.txt');
    fs.writeFileSync(pyMark, 'x');
    const mini2 = Object.assign({}, mini, { version: mini.version + 1,
      wheels: { base: M.wheels.base.concat(M.wheels.whisper).filter((w) => /^(idna|colorama|typing_extensions)$/i.test(w.name)), cuda: [] } });
    const ph2 = []; const names = [];
    const st2 = await BI.install(root, mini2, { cuda: false, models: [], onProgress: (p) => { if (!ph2.includes(p.phase)) ph2.push(p.phase); if (p.phase === 'download' && !names.includes(p.name)) names.push(p.name); } });
    const out2 = execFileSync(BI.pythonExe(root), ['-c', 'import idna, typing_extensions; print("ok")'], { encoding: 'utf8' }).trim();
    ok(st2.installed && st2.version === mini2.version && fs.existsSync(pyMark) && !ph2.includes('unpack') && out2 === 'ok',
      'обновление на месте: Python не распаковывался заново, новый пакет виден, этапы: ' + ph2.join(' → '));
    ok(!names.some((n) => /idna|colorama|Python/i.test(n)), 'скачано только новое: ' + names.join(', '));
    // ускорение NVIDIA — выбор пользователя: добавить и убрать на месте (роль CUDA играет colorama)
    const mini3 = Object.assign({}, mini2, { wheels: { base: M.wheels.base.concat(M.wheels.whisper).filter((w) => /^(idna|typing_extensions)$/i.test(w.name)),
      cuda: M.wheels.whisper.filter((w) => /^colorama$/i.test(w.name)) } });
    let st3 = await BI.install(root, mini3, { cuda: true, models: [] });
    ok(st3.cuda && fs.existsSync(pyMark), 'ускорение отмечено, Python не переставлялся');
    st3 = await BI.install(root, mini3, { cuda: false, models: [] });
    let gone = false;
    try { execFileSync(BI.pythonExe(root), ['-c', 'import colorama'], { stdio: 'ignore' }); } catch (e) { gone = true; }
    ok(!st3.cuda && gone && fs.existsSync(pyMark), 'ускорение убрано: библиотеки сняты pip-ом, остальное на месте');
    // субтитры → Whisper → обратно, настоящим pip (роль Whisper — colorama, CUDA — typing_extensions)
    const role = (re) => M.wheels.base.concat(M.wheels.whisper).filter((w) => re.test(w.name));
    const SM = { path: 'model.bin', url: base + '/a.bin', size: DATA.length, sha256: sha(DATA) };
    const mini4 = Object.assign({}, mini, { wheels: { base: role(/^idna$/i), whisper: role(/^colorama$/i), cuda: role(/^typing_extensions$/i) },
      models: { 'gigaam-v3': { files: [Object.assign({}, SM, { path: 'g.onnx' })] }, small: { files: [SM] } } });
    const root4 = path.join(tmp, 'Bodycam4');
    const can = (mod) => { try { execFileSync(BI.pythonExe(root4), ['-c', 'import ' + mod], { stdio: 'ignore' }); return true; } catch (e) { return false; } };
    await BI.install(root4, mini4, { models: ['gigaam-v3'] });
    ok(can('idna') && !can('colorama') && !can('typing_extensions'), 'ради субтитров поставлена только основа');
    fs.writeFileSync(path.join(root4, 'python', 'protocol_keep.txt'), 'x');
    await BI.addModel(root4, mini4, 'small', {});
    ok(can('colorama') && fs.existsSync(path.join(root4, 'python', 'protocol_keep.txt')) && BI.status(root4, mini4).models.join() === 'gigaam-v3,small', 'первая модель Whisper пришла вместе с пакетами, Python на месте');
    await BI.install(root4, mini4, { models: ['small'], cuda: true });
    await BI.install(root4, mini4, { models: ['gigaam-v3'] });
    ok(can('typing_extensions') && BI.status(root4, mini4).cuda, 'установка ради субтитров не сняла ускорение');
    BI.removeModel(root4, 'small'); BI.dropWhisper(root4, mini4);
    ok(can('idna') && !can('colorama') && !can('typing_extensions') && !BI.status(root4, mini4).needsUpdate, 'Whisper и ускорение убраны, основа работает');
    await BI.addModel(root4, mini4, 'small', {});
    ok(can('colorama') && BI.lacks(root4, mini4, 'small') === '', 'передумали — ставится снова');
    // 24.12.2026: Protocol закрыли, пока pip ставил пакеты. Пакет без RECORD pip сам не чинит
    {
      const s4 = path.join(root4, 'python', 'Lib', 'site-packages');
      const di = fs.readdirSync(s4).find((d) => /^idna-.*\.dist-info$/.test(d));
      fs.rmSync(path.join(s4, di, 'RECORD')); fs.rmSync(path.join(s4, 'idna', 'core.py'));
      ok(BI.status(root4, mini4).needsUpdate, 'прерванная установка пакета видна');
      await BI.install(root4, mini4, { models: ['gigaam-v3'] });
      ok(can('idna.core') && !BI.status(root4, mini4).needsUpdate && BI.status(root4, mini4).models.join() === 'gigaam-v3,small', 'и чинится повторной установкой, модели на месте');
      // замена версии прервана: отметка с моделями остаётся, повтор ставит недостающее
      const di2 = fs.readdirSync(s4).find((d) => /^idna-.*\.dist-info$/.test(d));
      fs.renameSync(path.join(s4, di2), path.join(s4, 'idna-0.0.1.dist-info'));       // «прежняя версия»
      const bad = JSON.parse(JSON.stringify(mini4)); const w0 = bad.wheels.base[0]; w0.size = DATA.length; w0.sha256 = sha(DATA); w0.url = base + '/a.bin';   // колесо, которое pip не поставит
      let e5 = null; try { await BI.install(root4, bad, { models: ['gigaam-v3'] }); } catch (e) { e5 = e; }
      fs.rmSync(path.join(root4, 'downloads'), { recursive: true, force: true });
      const s5 = BI.status(root4, mini4);
      ok(e5 && s5.installed && s5.needsUpdate && s5.models.join() === 'gigaam-v3,small', 'замена пакета сорвалась — «нужно доставить», а не «не установлено»');
      await BI.install(root4, mini4, { models: ['gigaam-v3'] });
      ok(can('idna.core') && !BI.status(root4, mini4).needsUpdate, 'повтор ставит недостающее');
    }
    BI.remove(root4);
    const freed = BI.remove(root);
    ok(!fs.existsSync(root) && freed > 0, 'удаление целиком: освобождено ' + (freed / 1048576).toFixed(0) + ' МБ');
  } else {
    console.log('(настоящая установка — npm run test:install -- --net)');
  }

  // удаление в отдельном потоке и остаток прерванного (24.12.2026)
  { const V = path.join(tmp, 'rm', 'Voice'), mk = (d) => { fs.mkdirSync(path.join(d, 'a'), { recursive: true }); fs.writeFileSync(path.join(d, 'a', 'f'), 'xyz'); };
    mk(V); mk(V + '.removing-abc1'); mk(V + '.removing-не наше'); mk(path.join(tmp, 'rm', 'Чужая'));
    ok(await BI.off('removeLeft', V) === 3 && fs.existsSync(V) && !fs.existsSync(V + '.removing-abc1') && fs.existsSync(V + '.removing-не наше'), 'остаток прерванного удаления убран, остальное не тронуто');
    ok(await BI.off('remove', V) === 3 && fs.readdirSync(path.dirname(V)).sort().join() === ['Voice.removing-не наше', 'Чужая'].sort().join(), 'удаление потоком: папки и временного имени нет');
    ok(await BI.off('remove', V) === 0, 'удалять нечего — не ошибка');
    {
      const src = ['main.js', 'bodycam/bodycam_install.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
      const used = [...new Set([...src.matchAll(/\boff\('(\w+)'/g)].map((x) => x[1]))], bad = [];
      for (const n of used) { try { await BI.off(n, path.join(tmp, 'нет такой папки')); } catch (e) { if (/не удаление/.test(e.message)) bad.push(n); } }
      ok(used.length > 7 && used.includes('tidyLive') && !bad.length, 'всё, что код удаляет потоком, потоку разрешено: ' + used.length + (bad.length ? ', нет ' + bad.join() : ''));
    }
    let e1 = null, e2 = null; try { await BI.off('remove', path.join(tmp, 'rm', 'Чужая')); } catch (e) { e1 = e; } try { await BI.off('install', V); } catch (e) { e2 = e; }
    ok(e1 && /не похожа/.test(e1.message) && fs.existsSync(path.join(tmp, 'rm', 'Чужая')) && e2, 'чужую папку поток не трогает: ' + (e1 && e1.message.slice(0, 40)));
  }

  // перенос на другой диск (24.12.2026): в проверке «другой диск» — отказ в простом переименовании
  { const A = path.join(tmp, 'mv', 'Voice'), B = path.join(tmp, 'mv2', 'Protocol Voice'), rn = fs.renameSync;
    const fill = () => { fs.mkdirSync(path.join(A, 'models', 'live'), { recursive: true }); fs.mkdirSync(path.join(A, 'пусто')); fs.writeFileSync(path.join(A, 'installed.json'), '{}'); fs.writeFileSync(path.join(A, 'models', 'live', 'big'), Buffer.alloc(40 * 1048576, 7)); fs.writeFileSync(path.join(A, 'models', 's'), 'мал'); };
    fs.renameSync = (x, y) => { if (path.resolve(x) === path.resolve(A)) throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' }); return rn(x, y); };
    fill();
    const list = (d) => fs.readdirSync(d, { recursive: true }).map(String).sort().join();
    const was = list(A), seen = []; let e = null;
    const ac = new AbortController();
    try { await BI.moveTo(A, B, { signal: ac.signal, onProgress: () => ac.abort() }); } catch (x) { e = x; }
    ok(e && e.cancelled && list(A) === was && !fs.existsSync(B) && !fs.existsSync(B + '.moving'), 'перенос отменён — прежнее цело, на новом месте чисто');
    await BI.moveTo(A, B, { onProgress: (p) => seen.push(p) });
    const lastP = seen[seen.length - 1];
    ok(list(B) === was && list(A) === was && !fs.existsSync(B + '.moving') && lastP.done === lastP.total && fs.readFileSync(path.join(B, 'models', 'live', 'big')).equals(fs.readFileSync(path.join(A, 'models', 'live', 'big'))), 'перенос: всё на новом месте, ход до 100 %');
    const no = async (x, y) => { try { await BI.moveTo(x, y); return ''; } catch (q) { return q.message; } };
    ok(/уже есть/.test(await no(A, B)) && /уже лежат/.test(await no(A, A)) && /внутри/.test(await no(A, path.join(A, 'x', 'Protocol Voice'))) && list(A) === was, 'занятое место, та же папка, внутрь себя — отказ');
    fs.renameSync = rn;
    fs.rmSync(B, { recursive: true });
    ok((await BI.moveTo(A, B)).renamed && !fs.existsSync(A) && list(B) === was, 'тот же диск — просто переименование');
    fs.mkdirSync(B + '.moving'); await BI.off('dropMoving', B);
    ok(!fs.existsSync(B + '.moving') && fs.existsSync(B), 'недокопированное убирается, настоящее — нет');
  }

  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\n' + (fails ? 'ПРОВАЛОВ: ' + fails : 'установщик: всё в порядке'));
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('ОШИБКА: ' + (e && e.stack || e)); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (er) {} process.exit(1); });

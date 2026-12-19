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
  const part = body.subarray(from);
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
    BI.remove(root4);
    const freed = BI.remove(root);
    ok(!fs.existsSync(root) && freed > 0, 'удаление целиком: освобождено ' + (freed / 1048576).toFixed(0) + ' МБ');
  } else {
    console.log('(настоящая установка — npm run test:install -- --net)');
  }

  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\n' + (fails ? 'ПРОВАЛОВ: ' + fails : 'установщик: всё в порядке'));
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('ОШИБКА: ' + (e && e.stack || e)); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (er) {} process.exit(1); });

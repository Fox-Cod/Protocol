/**
 * Тайм-коды Bodycam: длительность видео (mp4/mov, mkv/webm), время из имени
 * файла, начало видео и текст для обращения. Файлы собираются здесь же —
 * настоящих записей в репозитории нет (на них голоса других игроков).
 *
 * Запуск: node test/video_time_test.js
 */
const VT = require('../bodycam/video_time.js');

let fails = 0;
function ok(cond, what) {
	if (!cond) { fails++; console.log('  ПРОВАЛ  ' + what); }
	else console.log('  ок      ' + what);
}

// ── mp4 ──
function box(type, ...parts) {
	const body = Buffer.concat(parts);
	const h = Buffer.alloc(8);
	h.writeUInt32BE(8 + body.length, 0);
	h.write(type, 4, 'latin1');
	return Buffer.concat([h, body]);
}
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0, 0); return b; }
function u64(n) { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n), 0); return b; }
function mvhd0(scale, dur) { return box('mvhd', Buffer.from([0, 0, 0, 0]), u32(0), u32(0), u32(scale), u32(dur), Buffer.alloc(80)); }
function mvhd1(scale, dur) { return box('mvhd', Buffer.from([1, 0, 0, 0]), u64(0), u64(0), u32(scale), u64(dur), Buffer.alloc(80)); }
function reader(buf) { return (pos, len) => buf.subarray(pos, Math.min(buf.length, pos + len)); }
function mp4(...top) { const b = Buffer.concat(top); return VT.mp4Duration(reader(b), b.length); }

const ftyp = box('ftyp', Buffer.from('isom'), u32(512), Buffer.from('isomiso2avc1mp41'));
const mdat = box('mdat', Buffer.alloc(5000, 7));
ok(mp4(ftyp, box('moov', mvhd0(1000, 125500))) === 125.5, 'mp4: moov в начале, mvhd v0 — 125,5 с');
ok(mp4(ftyp, mdat, box('moov', box('trak', Buffer.alloc(40)), mvhd0(90000, 90000 * 61))) === 61, 'mp4: moov в конце файла (OBS, NVIDIA), mvhd после trak — 61 с');
ok(mp4(ftyp, mdat, box('moov', mvhd1(48000, 48000 * 3725))) === 3725, 'mp4: mvhd v1 (64 бита) — 1:02:05');
ok(mp4(ftyp, box('moov', mvhd0(1000, 0), box('mvex', box('mehd', Buffer.from([0, 0, 0, 0]), u32(42000)))), mdat) === 42, 'mp4 фрагментированный: длительность из mvex/mehd');
ok(mp4(ftyp, box('moov', mvhd0(1000, 0)), mdat) === null, 'mp4 без длительности — null, а не 0');
ok(mp4(Buffer.from('просто текст, не видео')) === null, 'не mp4 — null');
// большая коробка mdat с 64-битной длиной (запись длиннее 4 ГБ)
(function () {
	const head = Buffer.alloc(16); head.writeUInt32BE(1, 0); head.write('mdat', 4, 'latin1'); head.writeBigUInt64BE(BigInt(16 + 100), 8);
	ok(mp4(ftyp, head, Buffer.alloc(100), box('moov', mvhd0(600, 600 * 10))) === 10, 'mp4: mdat с 64-битной длиной');
})();
// moov в конце большого файла читается с места, а не целиком
(function () {
	const size = 6 * 1024 * 1024 * 1024; // 6 ГБ — как у длинной записи
	const moov = box('moov', mvhd0(1000, 1800000));
	const mdatHead = Buffer.alloc(16); mdatHead.writeUInt32BE(1, 0); mdatHead.write('mdat', 4, 'latin1');
	const mdatLen = size - ftyp.length - moov.length;
	mdatHead.writeBigUInt64BE(BigInt(mdatLen), 8);
	let read = 0;
	const r = (pos, len) => {
		read += len;
		if (pos < ftyp.length) return ftyp.subarray(pos, pos + len);
		if (pos === ftyp.length) return mdatHead.subarray(0, len);
		if (pos >= ftyp.length + mdatLen) { const o = pos - ftyp.length - mdatLen; return moov.subarray(o, o + len); }
		throw new Error('чтение середины файла: ' + pos);
	};
	ok(VT.mp4Duration(r, size) === 1800 && read < 4096, 'mp4 на 6 ГБ: прочитаны только заголовки (' + read + ' байт)');
})();

// ── mkv ──
function ebmlSize(n) { // 8-байтовый размер, как пишет OBS/ffmpeg
	const b = Buffer.alloc(8); b[0] = 0x01; let v = n;
	for (let i = 7; i >= 1; i--) { b[i] = v % 256; v = Math.floor(v / 256); }
	return b;
}
function el(idHex, body) { return Buffer.concat([Buffer.from(idHex, 'hex'), ebmlSize(body.length), body]); }
function f64(v) { const b = Buffer.alloc(8); b.writeDoubleBE(v, 0); return b; }
function f32(v) { const b = Buffer.alloc(4); b.writeFloatBE(v, 0); return b; }
const ebml = el('1a45dfa3', el('4282', Buffer.from('matroska')));
ok(VT.mkvDuration(Buffer.concat([ebml, el('18538067', Buffer.concat([el('114d9b74', Buffer.alloc(30)), el('ec', Buffer.alloc(10)),
	el('1549a966', Buffer.concat([el('2ad7b1', Buffer.from([0x0f, 0x42, 0x40])), el('4489', f64(95500))]))]))])) === 95.5,
	'mkv: SeekHead и Void перед Info, TimecodeScale 1 мс, Duration 8 байт — 95,5 с');
ok(VT.mkvDuration(Buffer.concat([ebml, el('18538067', el('1549a966', el('4489', f32(30000))))])) === 30,
	'mkv: Duration 4 байта, TimecodeScale по умолчанию');
(function () { // Segment неизвестной длины (запись в поток)
	const seg = Buffer.concat([Buffer.from('18538067', 'hex'), Buffer.from([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]),
		el('1549a966', el('4489', f64(12000)))]);
	ok(VT.mkvDuration(Buffer.concat([ebml, seg])) === 12, 'mkv: Segment неизвестной длины');
})();
ok(VT.mkvDuration(Buffer.concat([ebml, el('18538067', Buffer.concat([el('1549a966', el('2ad7b1', Buffer.from([0x0f, 0x42, 0x40]))), el('1f43b675', Buffer.alloc(20))]))])) === null,
	'mkv без Duration (запись оборвалась) — null');
ok(VT.mkvDuration(Buffer.from('nope')) === null, 'не mkv — null');

// ── имя файла ──
const at = (y, mo, d, h, mi, s) => new Date(y, mo - 1, d, h, mi, s).getTime();
let n = VT.nameTime('2026-12-04 18-30-12.mkv');
ok(n && n.ms === at(2026, 12, 4, 18, 30, 12) && n.kind === 'start', 'OBS: «2026-12-04 18-30-12» — начало записи');
n = VT.nameTime('Grand Theft Auto V 2026.12.04 - 18.30.12.03.DVR.mp4');
ok(n && n.ms === at(2026, 12, 4, 18, 30, 12) && n.kind === 'end', 'повтор NVIDIA: «… 2026.12.04 - 18.30.12.03.DVR» — время сохранения (конец)');
n = VT.nameTime('Grand Theft Auto V 2026.12.04 - 18.30.12.02.mp4');
ok(n && n.kind === 'start', 'запись NVIDIA вручную — начало');
ok(VT.nameTime('2026-13-40 18-30-12.mp4') === null, 'несуществующая дата — нет времени');
ok(VT.nameTime('задержание.mp4') === null, 'имя без времени — нет времени');

// ── начало видео ──
const wall0 = at(2026, 12, 4, 18, 31, 0);
const scene = { wall0, end: wall0 + 300000 };
let v = VT.videoStart({ name: '2026-12-04 18-30-12.mkv', mtimeMs: at(2026, 12, 4, 18, 37, 12), duration: 420 }, scene);
ok(v && v.start === at(2026, 12, 4, 18, 30, 12) && v.how === 'mtime' && v.overlap === true && !v.alt.length,
	'OBS: изменение − длительность = время из имени; совпадает со сценой');
v = VT.videoStart({ name: 'Grand Theft Auto V 2026.12.04 - 18.40.00.03.DVR.mp4', mtimeMs: at(2026, 12, 4, 18, 40, 1), duration: 600 }, scene);
ok(v && v.start === at(2026, 12, 4, 18, 30, 1) && v.overlap === true, 'повтор NVIDIA за 10 минут, сохранён после сцены: начало 18:30:01');
// файл скопирован с телефона/пересохранён: время изменения — вчера, имя верное
v = VT.videoStart({ name: '2026-12-04 18-30-12.mp4', mtimeMs: at(2026, 12, 5, 11, 0, 0), duration: 420 }, scene);
ok(v && v.how === 'name' && v.overlap === true && v.alt.length === 1, 'время изменения не сходится со сценой — берётся имя, второй вариант в запасе');
v = VT.videoStart({ name: 'clip.mp4', mtimeMs: at(2026, 12, 5, 11, 0, 0), duration: 420 }, scene);
ok(v && v.overlap === false, 'ничего не сходится со сценой — так и сказано (окно попросит поправить вручную)');
v = VT.videoStart({ name: 'clip.mp4', mtimeMs: at(2026, 12, 4, 18, 40, 0), duration: null }, scene);
ok(v === null, 'ни длительности, ни времени в имени — начала нет');
v = VT.videoStart({ name: '2026-12-04 18-30-12.mkv', mtimeMs: at(2026, 12, 4, 18, 40, 0), duration: null }, scene);
ok(v && v.how === 'name' && v.start === at(2026, 12, 4, 18, 30, 12), 'mkv без длительности — по имени');

// ── время строкой и обратно ──
ok(VT.fmt(56) === '0:56' && VT.fmt(724.9) === '12:04' && VT.fmt(3735) === '1:02:15' && VT.fmt(-5) === '−0:05', 'fmt: 0:56, 12:04, 1:02:15, −0:05');
ok(VT.parse('1:05') === 65 && VT.parse('01:02:03') === 3723 && VT.parse('65') === 65 && VT.parse('2.30') === 150, 'parse: 1:05, 01:02:03, 65, 2.30');
ok(VT.parse('1:75') === null && VT.parse('abc') === null && VT.parse('') === null, 'parse: чепуха — null');

// ── текст ──
const items = [{ t: 14, label: 'Объявлено основание задержания' }, { t: 22, end: 48, label: 'Зачитаны права' }, { t: 22, end: 22.4, label: 'Короткое' }];
ok(VT.text(items, { shift: 30 }) === '0:44 — Объявлено основание задержания\n0:52–1:18 — Зачитаны права\n0:52 — Короткое',
	'время видео со сдвигом, промежуток, одинаковые концы — без «–»');
ok(VT.text(items.slice(0, 1), { mode: 'clock', wall0 }) === '18:31:14 — Объявлено основание задержания', 'по часам');
// сдвиг от файла: видео началось в 18:30:12, сцена — в 18:31:00 → +48 с
const shift = (wall0 - at(2026, 12, 4, 18, 30, 12)) / 1000;
ok(VT.text([{ t: 8, label: 'Наручники' }], { shift }) === '0:56 — Наручники', 'видео с 18:30:12, наручники в 18:31:08 → 0:56');

// ── «Показать запись»: дорожки, кодек, видео этой сцены (28.12.2026) ──
(function () {
	const fs = require('fs'), b = fs.readFileSync(require('path').join(__dirname, 'fixtures', 'record_two_tracks.mp4'));
	const m = VT.mediaInfo(reader(b), b.length);
	ok(Math.abs(m.duration - 90) < 0.1 && m.audio === 2 && m.codec === 'H.264', 'mp4: 90 с, две звуковые дорожки, H.264');
	const w0 = new Date(2026, 11, 28, 18, 30, 0).getTime(), sc = { wall0: w0, end: w0 + 300000 };
	const f = (name, startS, durS) => ({ name, duration: durS, mtimeMs: w0 + (startS + durS) * 1000 });
	const r = VT.matchScene([f('до сцены', -500, 400), f('хвост', 250, 300), f('вся сцена', -60, 600), f('после', 400, 60)], sc);
	ok(r.map((x) => x.info.name).join() === 'вся сцена,хвост' && r[0].cover === 1, 'первым — видео со всей сценой, чужие отброшены');
	ok(VT.matchScene([f('длинное', -600, 1500), f('повтор', -5, 310)], sc)[0].info.name === 'длинное', 'оба со всей сценой — то, что закончено позже');
	ok(!VT.matchScene([{ name: 'ещё пишется', duration: null, mtimeMs: w0 + 1000 }], sc).length, 'файл без длительности не предлагается');
})();

console.log('\n' + (fails ? 'ПРОВАЛОВ: ' + fails : 'все проверки пройдены'));
process.exit(fails ? 1 : 0);

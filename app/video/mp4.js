/**
 * MP4 без перекодирования (28.12.2026): вырезать, соединить, убрать или заменить звук.
 *
 * Кадры не трогаются — копируются как есть, заново пишется только оглавление (moov). Поэтому качество то же, а время — как у
 * копирования файла. Плата: кусок может начаться только с ключевого кадра. У записей NVIDIA он каждые полсекунды.
 *
 *   var src = MP4.open(readAt, size)     readAt(pos, len) → Buffer; бросает Error с текстом для человека
 *     src.video, src.audio[]             дорожки: {scale, desc, w, h, n, pts, dts, size, pos, key, …}, время — секунды показа
 *   var p = MP4.plan([{ src, a, b }], { audio: 'all' | 'none' | номер | [дорожки взамен] })
 *     p.size, p.duration, p.parts, p.head (Buffer), p.runs [{src, pos, len} | {buf}] — что и откуда писать по порядку
 */
'use strict';

const BOX = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'mvex']);

function boxes(b, from, to, out) {
  out = out || [];
  let p = from;
  while (p + 8 <= to) {
    let n = b.readUInt32BE(p), h = 8;
    const t = b.toString('latin1', p + 4, p + 8);
    if (n === 1) { if (p + 16 > to) break; n = Number(b.readBigUInt64BE(p + 8)); h = 16; } else if (n === 0) n = to - p;
    if (n < h || p + n > to) break;
    out.push({ t, p, h: p + h, e: p + n });
    p += n;
  }
  return out;
}
function kid(b, box, path) {
  for (const t of path.split('/')) {
    if (!box) return null;
    box = boxes(b, box.h, box.e).find((x) => x.t === t) || null;
  }
  return box;
}

function top(readAt, size) {
  const out = [];
  let p = 0;
  while (p + 8 <= size && out.length < 4096) {
    const h = readAt(p, 16);
    if (h.length < 8) break;
    let n = h.readUInt32BE(0), hl = 8;
    const t = h.toString('latin1', 4, 8);
    if (n === 1) { if (h.length < 16) break; n = Number(h.readBigUInt64BE(8)); hl = 16; } else if (n === 0) n = size - p;
    if (n < hl) break;
    out.push({ t, p, n, h: hl });
    p += n;
  }
  return out;
}

const bad = (t) => { const e = new Error(t); e.human = true; return e; };

function open(readAt, size) {
  const list = top(readAt, size);
  if (!list.length || !/^(ftyp|moov|mdat|free|wide|skip)$/.test(list[0].t)) throw bad('Это не MP4. Такой файл Protocol пока не режет.');
  if (list.some((x) => x.t === 'moof')) throw bad('Файл записан кусками (fragmented MP4) — такой Protocol пока не режет. В OBS: «Файл → Ремультиплексировать записи».');
  const mv = list.find((x) => x.t === 'moov');
  if (!mv) throw bad('В файле нет оглавления: запись ещё идёт или оборвалась.');
  if (mv.p + mv.n > size || mv.n > 512 * 1048576) throw bad('Оглавление файла повреждено.');
  const b = readAt(mv.p, mv.n), M = { h: mv.h, e: b.length };
  if (b.length < mv.n) throw bad('Файл обрывается на оглавлении.');
  const mh = kid(b, M, 'mvhd');
  if (!mh) throw bad('Оглавление файла повреждено.');
  const mscale = b.readUInt32BE(mh.h + (b[mh.h] ? 20 : 12)) || 1000;
  const src = { size, video: null, audio: [] };
  for (const tr of boxes(b, M.h, M.e).filter((x) => x.t === 'trak')) {
    const hd = kid(b, tr, 'mdia/hdlr'), kind = hd && b.toString('latin1', hd.h + 8, hd.h + 12);
    if (kind !== 'vide' && kind !== 'soun') continue;
    const t = track(b, tr, mscale, kind);
    if (!t) continue;
    if (kind === 'soun') src.audio.push(t); else if (!src.video) src.video = t;
  }
  if (!src.video) throw bad('В файле нет видео.');
  const v = src.video;
  src.duration = v.end;
  src.start = v.first;
  for (const t of [v, ...src.audio]) for (let i = 0; i < t.n; i++) if (t.pos[i] + t.size[i] > size) throw bad('Файл обрывается: запись закончилась не до конца.');
  return src;
}

function track(b, tr, mscale, kind) {
  const md = kid(b, tr, 'mdia/mdhd'), st = kid(b, tr, 'mdia/minf/stbl'), tk = kid(b, tr, 'tkhd');
  if (!md || !st || !tk) return null;
  const scale = b.readUInt32BE(md.h + (b[md.h] ? 20 : 12));
  const S = {};
  boxes(b, st.h, st.e).forEach((x) => { if (!S[x.t]) S[x.t] = x; });
  if (!scale || !S.stsd || !S.stts || !S.stsc || !(S.stsz) || !(S.stco || S.co64)) return null;
  const u32 = (p) => b.readUInt32BE(p);
  const same = u32(S.stsz.h + 4), n = u32(S.stsz.h + 8);
  if (!n || (!same && S.stsz.h + 12 + n * 4 > S.stsz.e)) return null;
  const size = new Uint32Array(n);
  for (let i = 0; i < n; i++) size[i] = same || u32(S.stsz.h + 12 + i * 4);
  // где лежит каждый кадр
  const pos = new Float64Array(n), big = !!S.co64, co = S.co64 || S.stco, chunks = u32(co.h + 4), sc = u32(S.stsc.h + 4);
  let i = 0, k = 0;
  for (let c = 1; c <= chunks && i < n; c++) {
    while (k + 1 < sc && u32(S.stsc.h + 8 + (k + 1) * 12) <= c) k++;
    const per = u32(S.stsc.h + 8 + k * 12 + 4);
    let at = big ? Number(b.readBigUInt64BE(co.h + 8 + (c - 1) * 8)) : u32(co.h + 8 + (c - 1) * 4);
    for (let j = 0; j < per && i < n; j++, i++) { pos[i] = at; at += size[i]; }
  }
  if (i < n) return null;
  // время: dts и сдвиг показа (B-кадры), в единицах дорожки
  const dts = new Float64Array(n + 1), off = new Float64Array(n);
  let t = 0; i = 0;
  for (let q = 0, m = u32(S.stts.h + 4); q < m; q++) { const c = u32(S.stts.h + 8 + q * 8), d = u32(S.stts.h + 12 + q * 8); for (let j = 0; j < c && i < n; j++) { dts[i++] = t; t += d; } }
  while (i < n) dts[i++] = t;
  dts[n] = t;
  if (S.ctts) { i = 0; for (let q = 0, m = u32(S.ctts.h + 4); q < m; q++) { const c = u32(S.ctts.h + 8 + q * 8), d = b.readInt32BE(S.ctts.h + 12 + q * 8); for (let j = 0; j < c && i < n; j++) off[i++] = d; } }
  // список правок: пустое начало и пропуск разгона кодека
  let shift = 0, skip = 0;
  const el = kid(b, tr, 'edts/elst');
  if (el) {
    const v1 = b[el.h] === 1, w = v1 ? 20 : 12;
    for (let q = 0, m = u32(el.h + 4); q < m; q++) {
      const p = el.h + 8 + q * w, dur = v1 ? Number(b.readBigUInt64BE(p)) : u32(p), mt = v1 ? Number(b.readBigInt64BE(p + 8)) : b.readInt32BE(p + 4);
      if (mt === -1) { shift += dur / mscale; continue; }
      skip = mt; break;
    }
  }
  const pts = new Float64Array(n);
  let end = -Infinity, first = Infinity;
  for (i = 0; i < n; i++) { pts[i] = (dts[i] + off[i] - skip) / scale + shift; if (pts[i] < first) first = pts[i]; const e = pts[i] + (dts[i + 1] - dts[i]) / scale; if (e > end) end = e; }
  let key = null;
  if (kind === 'vide') { key = []; if (S.stss) { for (let q = 0, m = u32(S.stss.h + 4); q < m; q++) { const s = u32(S.stss.h + 8 + q * 4) - 1; if (s >= 0 && s < n) key.push(s); } } else for (i = 0; i < n; i++) key.push(i); }
  const e0 = S.stsd.h + 8, mm = kid(b, tr, 'mdia/minf');
  const mhd = boxes(b, mm.h, mm.e).find((x) => x.t === 'vmhd' || x.t === 'smhd'), hd = kid(b, tr, 'mdia/hdlr');
  const r = { kind, scale, n, size, pos, dts, off, pts, key, first: Math.max(0, first), end, reorder: off.some((x) => x !== off[0]),
    stsd: Buffer.from(b.subarray(S.stsd.p, S.stsd.e)), codec: b.toString('latin1', e0 + 4, e0 + 8), entries: u32(S.stsd.h + 4),
    tk: Buffer.from(b.subarray(tk.e - 44, tk.e)), hdlr: Buffer.from(b.subarray(hd.p, hd.e)), mhd: mhd ? Buffer.from(b.subarray(mhd.p, mhd.e)) : null };
  if (kind === 'vide') { r.w = b.readUInt16BE(e0 + 32); r.h = b.readUInt16BE(e0 + 34); r.conf = config(r.stsd, 16 + 86); }
  else {
    r.channels = b.readUInt16BE(e0 + 24); r.rate = b.readUInt32BE(e0 + 32) >>> 16 || scale;
    // обычный кадр звука — постоянной длины; время последнего кадра бывает другим
    r.conf = config(r.stsd, 16 + 36);
  }
  return r;
}
/** Настройки кодека из описания дорожки: {t: 'avcC' | 'hvcC' | 'esds' | …, data}. */
function config(stsd, from) {
  const l = boxes(stsd, from, stsd.length), x = l.find((y) => /^(avcC|hvcC|av1C|vpcC|esds|dOps)$/.test(y.t));
  return x ? { t: x.t, data: Buffer.from(stsd.subarray(x.h, x.e)) } : null;
}

/** Строка кодека для WebCodecs. */
function codecOf(t) {
  const c = t.conf;
  if (!c) return '';
  const h2 = (n) => ('0' + n.toString(16)).slice(-2);
  if (c.t === 'avcC') return 'avc1.' + h2(c.data[1]) + h2(c.data[2]) + h2(c.data[3]);
  if (c.t === 'av1C') { const p = c.data[1] >> 5, l = c.data[1] & 31, tier = c.data[2] >> 7, hb = (c.data[2] >> 6) & 1; return 'av01.' + p + '.' + ('0' + l).slice(-2) + (tier ? 'H' : 'M') + '.' + (hb ? '10' : '08'); }
  if (c.t === 'hvcC') {
    const d = c.data; let r = 0, f = d.readUInt32BE(2);
    for (let i = 0; i < 32; i++) { r = (r << 1 | (f & 1)) >>> 0; f >>>= 1; }
    let s = t.codec + '.' + ['', 'A', 'B', 'C'][d[1] >> 6] + (d[1] & 31) + '.' + r.toString(16) + '.' + ((d[1] >> 5) & 1 ? 'H' : 'L') + d[12], e = 11;
    while (e > 5 && !d[e]) e--;
    for (let i = 6; i <= e; i++) s += '.' + h2(d[i]);
    return s;
  }
  if (c.t === 'esds') { const a = asc(c.data); return a ? 'mp4a.40.' + (a[0] >> 3) : ''; }
  if (c.t === 'dOps') return 'opus';
  return '';
}
/** AudioSpecificConfig из esds. */
function asc(d) {
  let p = 4;
  const len = () => { let n = 0, x; do { x = d[p++]; n = n << 7 | (x & 127); } while (x & 128 && p < d.length); return n; };
  while (p < d.length) {
    const tag = d[p++], n = len();
    if (tag === 3) { const f = d[p + 2]; p += 3; if (f & 128) p += 2; if (f & 64) p += 1 + d[p]; if (f & 32) p += 2; }
    else if (tag === 4) p += 13;
    else if (tag === 5) return Buffer.from(d.subarray(p, p + n));
    else p += n;
  }
  return null;
}

/** Ключевой кадр, ближайший ко времени t: {i, t}. */
function keyNear(v, t) {
  let lo = 0, hi = v.key.length - 1;
  while (lo < hi) { const m = lo + hi + 1 >> 1; if (v.pts[v.key[m]] <= t + 1e-6) lo = m; else hi = m - 1; }
  const a = v.key[lo], b = v.key[lo + 1];
  return b != null && v.pts[b] - t < t - v.pts[a] ? { i: b, t: v.pts[b] } : { i: a, t: v.pts[a] };
}
/** Насколько грубо режется файл: самый длинный промежуток между ключевыми кадрами, секунды. */
function keyGap(v) {
  let g = 0;
  for (let i = 1; i <= v.key.length; i++) g = Math.max(g, (i < v.key.length ? v.pts[v.key[i]] : v.end) - v.pts[v.key[i - 1]]);
  return g;
}
/** Одинаково ли сняты два ролика: только такие соединяются без перекодирования. */
function sameVideo(a, b) { return a.entries === 1 && b.entries === 1 && a.stsd.equals(b.stsd) && a.tk.equals(b.tk); }
function sameAudio(a, b) { return a.stsd.equals(b.stsd) && a.scale === b.scale; }

/**
 * Что останется от куска [a, b): кадры с ближайшего ключевого до b. t0 — настоящее начало, len — длина.
 */
function cut(v, a, b) {
  const k = keyNear(v, Math.max(a, 0));
  let last = k.i, stop = Infinity;
  for (let i = k.i; i < v.n; i++) {
    if (v.pts[i] < b - 1e-6) last = i;
    else { stop = Math.min(stop, v.pts[i]); if (v.dts[i] / v.scale - v.dts[k.i] / v.scale > b - k.t + 2) break; }
  }
  // кадры между первым и последним по порядку записи: все нужны для показа последнего
  let end = -Infinity;
  for (let i = k.i; i <= last; i++) end = Math.max(end, v.pts[i] + (v.dts[i + 1] - v.dts[i]) / v.scale);
  return { from: k.i, to: last + 1, t0: k.t, len: Math.max(0, end - k.t) };
}

/** Описание дорожки H.264 и AAC, которые собрал WebCodecs. */
function videoEntry(avcC, w, h) {
  const e = Buffer.alloc(78);
  e.writeUInt16BE(1, 6); e.writeUInt16BE(w, 24); e.writeUInt16BE(h, 26); e.writeUInt32BE(0x480000, 28); e.writeUInt32BE(0x480000, 32); e.writeUInt16BE(1, 40); e.writeUInt16BE(24, 74); e.writeUInt16BE(0xffff, 76);
  // цвет — обычный для записей игр (BT.709): без него часть плееров показывает бледнее
  return box('stsd', u32(0, 1), box('avc1', e, box('avcC', avcC), box('colr', Buffer.from('nclx', 'latin1'), Buffer.from([0, 1, 0, 1, 0, 1, 0]))));
}
function audioEntry(conf, rate, channels, bps) {
  const e = Buffer.alloc(28), n = conf.length;
  e.writeUInt16BE(1, 6); e.writeUInt16BE(channels, 16); e.writeUInt16BE(16, 18); e.writeUInt32BE(rate * 65536, 24);
  const dec = Buffer.concat([Buffer.from([4, 15 + n, 0x40, 0x15, 0, 0, 0]), u32(bps, bps), Buffer.from([5, n]), conf]);
  return box('stsd', u32(0, 1), box('mp4a', e, box('esds', u32(0), Buffer.from([3, 3 + dec.length + 3, 0, 1, 0]), dec, Buffer.from([6, 1, 2]))));
}

/**
 * Точный рез без пережатия всего ролика: кусок [a, b) — копия целых групп кадров, а у самого разреза, где ключевого кадра нет,
 * доли секунды сжимаются заново. → [{enc: true, a, b} | {from, to, a}]
 */
function pieces(v, a, b, holes) {
  const l = edges(v, a, b);
  if (!holes || !holes.length) return l;
  // holes — [{a, b}] времена, где картинку меняем (замазано): группы кадров, которые их задевают, сжимаются заново целиком
  const half = 0.4 * (v.end - v.first) / v.n, out = [];
  const add = (x) => { const p = out[out.length - 1]; if (p && x.enc && p.enc) p.b = x.b; else if (p && !x.enc && !p.enc && p.to === x.from) p.to = x.to; else out.push(x); };
  l.forEach((x, i) => {
    if (x.enc) { add({ enc: true, a: x.a, b: x.b }); return; }
    const end = l[i + 1] ? l[i + 1].a : Math.min(b, v.end), K = v.key.filter((k) => k >= x.from && k < x.to);
    K.forEach((k, n) => {
      const s = n ? v.pts[k] : x.a, e = n + 1 < K.length ? v.pts[K[n + 1]] : end;
      add(holes.some((h) => h.a < e - half && h.b > s + half) ? { enc: true, a: s, b: e } : { from: k, to: n + 1 < K.length ? K[n + 1] : x.to, a: s });
    });
  });
  return out;
}
function edges(v, a, b) {
  const half = 0.4 * (v.end - v.first) / v.n, out = [];
  b = Math.min(b, v.end);
  const K = v.key.filter((i) => v.pts[i] >= a - half), k1 = K[0];
  if (k1 == null || v.pts[k1] >= b - half) return [{ enc: true, a, b }];
  if (v.pts[k1] - a > half) out.push({ enc: true, a, b: v.pts[k1] });
  const c = cut(v, v.pts[k1], b - half);
  let over = false;   // B-кадры: последний нужный кадр тянет за собой показанные позже
  for (let i = c.from; i < c.to; i++) if (v.pts[i] >= b - half) over = true;
  if (!over) { out.push({ from: c.from, to: c.to, a: v.pts[k1] }); return out; }
  let k2 = k1;
  for (const i of K) if (v.pts[i] < b - half) k2 = i;
  if (k2 > k1) out.push({ from: k1, to: k2, a: v.pts[k1] });
  out.push({ enc: true, a: v.pts[k2], b });
  return out;
}
/** SPS и PPS из avcC — в том виде, в каком лежат внутри кадра. null — так вклеивать нельзя. */
function paramSets(d) {
  if (!d || (d[4] & 3) !== 3) return null;
  const out = [];
  let p = 5;
  for (const mask of [31, 255]) for (let n = d[p++] & mask; n > 0; n--) { const l = d.readUInt16BE(p); out.push(u32(l), d.subarray(p + 2, p + 2 + l)); p += 2 + l; }
  return Buffer.concat(out);
}

function u32(...a) { const b = Buffer.alloc(a.length * 4); a.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b; }
function box(t, ...parts) { const n = parts.reduce((s, x) => s + x.length, 8), h = Buffer.alloc(8); h.writeUInt32BE(n, 0); h.write(t, 4, 'latin1'); return Buffer.concat([h, ...parts], n); }
function runs(vals, signed) {
  const out = [];
  for (const v of vals) { const l = out[out.length - 1]; if (l && l[1] === v) l[0]++; else out.push([1, v]); }
  const b = Buffer.alloc(8 + out.length * 8);
  b.writeUInt32BE(out.length, 4);
  out.forEach((x, i) => { b.writeUInt32BE(x[0], 8 + i * 8); if (signed) b.writeInt32BE(x[1], 12 + i * 8); else b.writeUInt32BE(x[1], 12 + i * 8); });
  return b;
}

const CHUNK = 0.5, MS = 1000;

/**
 * parts: [{src, a, b}]. o.audio: 'all' (по умолчанию), 'none', номер дорожки или готовые дорожки [{stsd, scale, frames:[{buf, dur}], …}].
 * o.video — готовое видео вместо исходного (сжатое): {stsd, scale, w, h, frames: [{len, dur, key}], src} — кадры в src подряд; куски тогда режутся точно.
 */
function plan(parts, o) {
  o = o || {};
  // кусок за концом ролика или короче кадра — не кусок
  parts = parts.filter((p) => p.b - p.a > 0.02 && p.a < p.src.duration - 0.02);
  if (!parts.length) throw bad('Нечего сохранять: все куски удалены.');
  const base = parts[0].src, V = base.video, cuts = parts.map((p) => o.video || o.pieces ? { t0: p.a, len: Math.min(p.b, p.src.duration) - p.a } : cut(p.src.video, p.a, p.b));
  if (!o.video) parts.forEach((p) => { if (!sameVideo(V, p.src.video)) throw bad('Ролики сняты по-разному — соединить их можно только со сжатием.'); });
  const tracks = [];

  // видео
  const vt = { kind: 'vide', scale: V.scale, stsd: V.stsd, tk: V.tk, hdlr: V.hdlr, mhd: V.mhd, from: [], pos: [], size: [], dur: [], off: [], key: [] };
  const starts = [];
  if (o.video) {
    Object.assign(vt, { scale: o.video.scale, stsd: o.video.stsd, tk: Buffer.concat([V.tk.subarray(0, 36), u32(o.video.w * 65536, o.video.h * 65536)]) });
    let at = 0;
    o.video.frames.forEach((f, i) => { vt.from.push(f.buf || o.video.src); vt.pos.push(at); vt.size.push(f.len); vt.dur.push(f.dur); vt.off.push(f.off || 0); if (f.key) vt.key.push(i); if (!f.buf) at += f.len; });
    let s = 0; cuts.forEach((c) => { starts.push(s); s += c.len; });
  } else if (o.pieces) {
    // o.pieces[q] — куски из pieces(); у сжатых — frames [{buf, t, key}] или [{src, pos, len, t, key}] и sets (SPS, PPS)
    // описание кодека (SPS, PPS) — у каждого ключевого кадра: перемотали внутрь пересобранного места или обратно — плеер начинает с любого из них
    let s = 0;
    const any = o.pieces.some((l) => l.some((x) => x.enc));
    vt.pre = [];
    cuts.forEach((c, q) => {
      const v = parts[q].src.video, list = [], k = V.scale / v.scale;
      starts.push(s);
      o.pieces[q].forEach((x) => {
        const at = x.a - c.t0;
        if (x.enc) { x.frames.forEach((f, i) => list.push({ f: f.buf || f.src, pos: f.pos || 0, n: f.buf ? f.buf.length : f.len, t: at + f.t, off: 0, key: f.key, pre: f.key ? x.sets : null })); return; }
        const ks = v.keySet || (v.keySet = new Set(v.key)), own = any ? paramSets(v.conf.data) : null, d0 = v.dts[x.from], zero = v.off[x.from];
        for (let i = x.from; i < x.to; i++) list.push({ f: parts[q].src, pos: v.pos[i], n: v.size[i], t: at + (v.dts[i] - d0) / v.scale, off: Math.round((v.off[i] - zero) * k), key: ks.has(i), pre: ks.has(i) || i === x.from ? own : null });
      });
      const T = list.map((x) => Math.round((s + x.t) * V.scale)), end = Math.round((s + c.len) * V.scale);
      T[0] = Math.round(s * V.scale);
      list.forEach((x, i) => {
        if (x.key) vt.key.push(vt.pos.length);
        vt.from.push(x.f); vt.pos.push(x.pos); vt.pre.push(x.pre); vt.size.push(x.n + (x.pre ? x.pre.length : 0)); vt.off.push(x.off);
        vt.dur.push(Math.max(1, (i + 1 < T.length ? T[i + 1] : end) - T[i]));
      });
      s += c.len;
    });
  } else {
    let out = 0;   // в единицах дорожки
    cuts.forEach((c, q) => {
      const v = parts[q].src.video, k = V.scale / v.scale, len = Math.round(c.len * V.scale);
      starts.push(out / V.scale);
      // сдвиг показа — от начала куска: порядок кадров внутри куска прежний
      const d0 = v.dts[c.from], zero = v.off[c.from];
      let sum = 0;
      for (let i = c.from; i < c.to; i++) {
        const last = i === c.to - 1, dur = last ? Math.max(1, len - sum) : Math.round((v.dts[i + 1] - d0) * k) - Math.round((v.dts[i] - d0) * k);
        sum += dur;
        vt.from.push(parts[q].src); vt.pos.push(v.pos[i]); vt.size.push(v.size[i]); vt.dur.push(dur); vt.off.push(Math.round((v.off[i] - zero) * k));
      }
      const ks = new Set(v.key);
      for (let i = c.from; i < c.to; i++) if (ks.has(i)) vt.key.push(vt.pos.length - (c.to - i));
      out += Math.max(sum, len);
    });
  }
  // отрицательный сдвиг старые программы не понимают: сдвигаем всё и возвращаем списком правок
  const low = vt.off.reduce((m, x) => Math.min(m, x), 0);
  if (low < 0) vt.off = vt.off.map((x) => x - low);
  vt.skip = -low;
  tracks.push(vt);
  const total = vt.dur.reduce((s, x) => s + x, 0) / vt.scale;

  // звук
  if (Array.isArray(o.audio)) {
    o.audio.forEach((a) => { const t = { kind: 'soun', scale: a.scale, stsd: a.stsd, tk: null, hdlr: a.hdlr, mhd: a.mhd, from: [], pos: [], size: [], dur: [], off: null, key: null, skip: a.skip || 0 }; a.frames.forEach((f) => { t.from.push(f.buf); t.pos.push(0); t.size.push(f.buf.length); t.dur.push(f.dur); }); tracks.push(t); });
  } else if (o.audio !== 'none') {
    const nums = base.audio.map((x, i) => i).filter((i) => typeof o.audio !== 'number' || i === o.audio);
    nums.forEach((n) => {
      const A = base.audio[n], t = { kind: 'soun', scale: A.scale, stsd: A.stsd, tk: A.tk, hdlr: A.hdlr, mhd: A.mhd, from: [], pos: [], size: [], dur: [], off: null, key: null, skip: 0 };
      let out = 0;
      parts.forEach((p, q) => {
        const a = p.src.audio[n];
        if (!a) { return; }
        if (!sameAudio(A, a)) throw bad('Звук у роликов записан по-разному — соединить их можно только со сжатием.');
        const c = cuts[q], from = c.t0 - starts[q], end = c.t0 + c.len;
        // первый кадр — тот, что ближе всего к уже записанному месту: швы не копят рассинхрон
        let i = 0, hi = a.n;
        while (i < hi) { const m = i + hi >> 1; if (a.pts[m] - from < out / A.scale - (a.dts[m + 1] - a.dts[m]) / A.scale / 2) i = m + 1; else hi = m; }
        // куску нужен звук позже (в начале ролика его нет) — предыдущий кадр держится дольше
        const lag = i < a.n ? Math.round((a.pts[i] - from) * A.scale - out) : 0;
        if (lag > 0 && t.dur.length) { t.dur[t.dur.length - 1] += lag; out += lag; } else if (lag > 0) { t.wait = lag / A.scale; out += lag; }
        for (; i < a.n && a.pts[i] < end - 1e-6; i++) { const d = a.dts[i + 1] - a.dts[i]; t.from.push(p.src); t.pos.push(a.pos[i]); t.size.push(a.size[i]); t.dur.push(d); out += d; }
      });
      if (t.size.length) tracks.push(t);
    });
  }

  // раскладка: по полсекунды каждой дорожки подряд
  const chunks = tracks.map(() => []), order = [];
  {
    const at = tracks.map(() => 0), time = tracks.map((t) => t.wait || 0);
    for (let lim = CHUNK; tracks.some((t, k) => at[k] < t.size.length); lim += CHUNK) tracks.forEach((t, k) => {
      const s = at[k];
      while (at[k] < t.size.length && time[k] < lim) { time[k] += t.dur[at[k]] / t.scale; at[k]++; }
      if (at[k] > s) order.push([k, s, at[k]]);
    });
  }
  const tbl = (first) => {
    let p = first;
    chunks.forEach((c) => { c.length = 0; });
    order.forEach(([k, s, e]) => { chunks[k].push([p, e - s]); for (let i = s; i < e; i++) p += tracks[k].size[i]; });
    return p;
  };
  const ftyp = box('ftyp', Buffer.from('isom\0\0\x02\0isomiso2avc1mp41', 'latin1'));
  const dur = Math.round(total * MS);
  const build = () => {
    const mvhd = box('mvhd', u32(0, 0, 0, MS, dur, 0x10000), Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000, 0, 0, 0, 0, 0, 0, tracks.length + 1));
    return box('moov', mvhd, ...tracks.map((t, k) => trak(t, k, chunks[k], dur)));
  };
  tbl(0);
  const media = tracks.reduce((s, t) => s + t.size.reduce((x, y) => x + y, 0), 0), wide = media > 0xffffff00;
  const mdh = () => { const b = Buffer.alloc(wide ? 16 : 8); b.writeUInt32BE(wide ? 1 : media + 8, 0); b.write('mdat', 4, 'latin1'); if (wide) b.writeBigUInt64BE(BigInt(media + 16), 8); return b; };
  const m0 = build().length, at0 = ftyp.length + m0 + mdh().length;
  tbl(at0);
  const head = Buffer.concat([ftyp, build(), mdh()]);
  if (head.length !== at0) throw new Error('раскладка не сошлась');

  // что писать после оглавления: соседние куски одного файла — одним чтением
  const out = [];
  order.forEach(([k, s, e]) => {
    const t = tracks[k];
    for (let i = s; i < e; i++) {
      const f = t.from[i], pre = t.pre && t.pre[i];
      if (pre) out.push({ buf: pre, len: pre.length });
      const l = out[out.length - 1], n = t.size[i] - (pre ? pre.length : 0);
      if (Buffer.isBuffer(f)) out.push({ buf: f, len: f.length });
      else if (l && l.src === f && l.pos + l.len === t.pos[i]) l.len += n;
      else out.push({ src: f, pos: t.pos[i], len: n });
    }
  });
  return { head, runs: out, size: at0 + media, duration: total, parts: cuts.map((c, i) => ({ t0: c.t0, len: c.len, at: starts[i] })) };
}

function trak(t, k, chunks, dur) {
  const n = t.size.length, len = t.dur.reduce((s, x) => s + x, 0), vid = t.kind === 'vide';
  // матрица (поворот) и размер — последние 44 байта, как в исходнике; звуковые дорожки — одна группа, играет первая
  const geo = t.tk || u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000, 0, 0);
  const tkhd = box('tkhd', u32(k > 1 ? 2 : 3, 0, 0, k + 1, 0, dur, 0, 0), vid ? u32(0, 0) : u32(1, 0x01000000), geo);
  const parts = [tkhd];
  if (t.skip || t.wait) {
    const w = Math.round((t.wait || 0) * MS), l = [];
    if (w) l.push(u32(w, 0xffffffff, 0x10000));
    l.push(u32(Math.max(0, dur - w), t.skip || 0, 0x10000));
    parts.push(box('edts', box('elst', u32(0, l.length), ...l)));
  }
  const mdhd = len > 0xffffffff ? (() => { const b = Buffer.alloc(36); b.writeUInt32BE(0x01000000, 0); b.writeUInt32BE(t.scale, 20); b.writeBigUInt64BE(BigInt(len), 24); b.writeUInt16BE(0x55c4, 32); return box('mdhd', b); })() : box('mdhd', u32(0, 0, 0, t.scale, len, 0x55c40000));
  const sizes = Buffer.alloc(12 + n * 4); sizes.writeUInt32BE(n, 8); for (let i = 0; i < n; i++) sizes.writeUInt32BE(t.size[i], 12 + i * 4);
  const sc = []; chunks.forEach((c, i) => { if (!sc.length || sc[sc.length - 1][1] !== c[1]) sc.push([i + 1, c[1]]); });
  const co = Buffer.alloc(8 + chunks.length * 8); co.writeUInt32BE(chunks.length, 4); chunks.forEach((c, i) => co.writeBigUInt64BE(BigInt(c[0]), 8 + i * 8));
  const st = [t.stsd, box('stts', runs(t.dur))];
  if (t.off && t.off.some((x) => x)) st.push(box('ctts', runs(t.off)));
  if (t.key && t.key.length < n) st.push(box('stss', u32(0, t.key.length, ...t.key.map((x) => x + 1))));
  st.push(box('stsc', u32(0, sc.length), ...sc.map((x) => u32(x[0], x[1], 1))), box('stsz', sizes), box('co64', co));
  const mhd = t.mhd || (vid ? box('vmhd', u32(1, 0, 0)) : box('smhd', u32(0, 0)));
  const hdlr = t.hdlr || box('hdlr', u32(0, 0), Buffer.from(vid ? 'vide' : 'soun'), u32(0, 0, 0), Buffer.from([0]));
  parts.push(box('mdia', mdhd, hdlr, box('minf', mhd, box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))), box('stbl', ...st))));
  return box('trak', ...parts);
}

module.exports = { open, plan, cut, pieces, paramSets, videoEntry, audioEntry, keyNear, keyGap, sameVideo, sameAudio, codecOf, asc, box, u32 };

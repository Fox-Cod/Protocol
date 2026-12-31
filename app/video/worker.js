/**
 * Скрытое окно раздела «Видео»: сжимает видео и сводит звуковые дорожки кодеками Chromium (WebCodecs, видеокарта — если умеет).
 * Кадры приходят из главного процесса и туда же уходят — файлов это окно не видит, в сеть не ходит.
 */
'use strict';
(async function () {
  const vw = window.vw, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const why = (e) => e && e.human ? e.message : 'кодек: ' + (e && e.message || e);
  const bad = (t) => { const e = new Error(t); e.human = true; return e; };
  try {
    const J = await vw.job(), res = {};
    if (J.frame) { await vw.done({ png: await frame(J) }); return; }
    if (J.moments) {   // звук и картинка — порознь: что-то одно не раскодируется — другое всё равно пригодится
      const q = await Promise.all([J.moments.audio && listen(J).then(() => '', why), J.moments.picture && look(J).then(() => '', why)]);
      await vw.done({ aErr: q[0] || '', vErr: q[1] || '' }); return;
    }
    const share = J.video && J.audio ? 0.94 : J.video ? 1 : 0;   // звук — малая часть работы
    if (J.video) res.avcC = await video(J, share);
    if (J.audio) Object.assign(res, await audio(J, share));
    await vw.done(res);
  } catch (e) { vw.done({ error: why(e) }).catch(() => {}); }

  async function encoderFor(v) {
    for (const hw of ['prefer-hardware', 'no-preference']) for (const codec of ['avc1.64002a', 'avc1.640034', 'avc1.4d402a', 'avc1.42e02a']) {
      const c = { codec, width: v.w, height: v.h, bitrate: v.bitrate, bitrateMode: v.strict ? 'constant' : 'variable', framerate: Math.round(v.fps), hardwareAcceleration: hw, latencyMode: 'quality', avc: { format: 'avc' } };
      try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch (e) {}
    }
    throw bad('на этом ПК нет кодека для сжатия видео. Сохраните без «Сжать».');
  }

  function decoderFor(S) { const cfg = { codec: S.codec, codedWidth: S.w, codedHeight: S.h, hardwareAcceleration: 'no-preference' }; if (S.conf) cfg.description = S.conf; return cfg; }
  /** Один кадр — картинкой: первый, который показывается не раньше P.a (с допуском меньше кадра). */
  async function frame(J) {
    const P = J.parts[0], S = P.video, eps = 0.4 / J.video.fps, W = Math.round(S.w * (P.crop ? P.crop.w : 1)), H = Math.round(S.h * (P.crop ? P.crop.h : 1)), cv = new OffscreenCanvas(W, H), g = cv.getContext('2d', { alpha: false });
    let err = null, got = false;
    const dec = new VideoDecoder({ error: (e) => { err = err || e; }, output: (f) => { try { if (!got && f.timestamp / 1e6 >= P.a - eps) { ProtocolPaint.frame(g, f, S.w, S.h, P.covers, P.a, eps, 0, 0, W, H, P.crop); got = true; } } finally { f.close(); } } });
    dec.configure(decoderFor(S));
    for (let from = null, end = false; !end && !got && !err;) {
      const r = await vw.read({ k: 'v', q: 0, from });
      let o = 0;
      for (let i = 0; i < r.size.length; i++) { dec.decode(new EncodedVideoChunk({ type: r.key[i] ? 'key' : 'delta', timestamp: Math.round(r.pts[i] * 1e6), data: r.data.subarray(o, o + r.size[i]) })); o += r.size[i]; }
      from = r.next; end = r.end || !r.size.length;
    }
    await dec.flush(); dec.close();
    if (err) throw err;
    if (!got) throw bad('кадр не прочитался');
    return new Uint8Array(await (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer());
  }

  /** Нужные кадры — картинками JPEG в том же размере: чат мелкий, уменьшать нельзя. */
  async function look(J) {
    const S = J.parts[0].video, cfg = decoderFor(S), pool = [], want = new Set();
    let sup = false; try { sup = (await VideoDecoder.isConfigSupported(cfg)).supported; } catch (e) {}
    if (!sup) throw bad('формат ' + (S.codec || 'неизвестный') + ' этот ПК не раскодирует');
    let err = null, busy = 0;
    const send = async (cv, t) => {
      try {
        const jpeg = new Uint8Array(await (await cv.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer());
        pool.push(cv);
        await vw.video({ list: [{ t, jpeg }] });   // ответ — когда есть кому читать следующий кадр
      } catch (e) { err = err || e; } finally { busy--; }
    };
    const dec = new VideoDecoder({ error: (e) => { err = err || e; }, output: (f) => {
      try {
        if (err || !want.delete(f.timestamp)) return;
        const cv = pool.pop() || new OffscreenCanvas(S.w, S.h);
        cv.getContext('2d', { alpha: false }).drawImage(f, 0, 0, S.w, S.h);
        busy++; send(cv, f.timestamp / 1e6);
      } catch (e) { err = err || e; } finally { f.close(); }
    } });
    dec.configure(cfg);
    for (let end = false; !end;) {
      const r = await vw.read({ k: 'm' });
      let o = 0;
      for (let i = 0; i < r.size.length; i++) {
        while (!err && (dec.decodeQueueSize > 12 || busy > 5)) await sleep(2);
        if (err) throw err;
        const t = Math.round(r.pts[i] * 1e6);
        if (r.want[i]) want.add(t);
        dec.decode(new EncodedVideoChunk({ type: r.key[i] ? 'key' : 'delta', timestamp: t, data: r.data.subarray(o, o + r.size[i]) }));
        o += r.size[i];
      }
      end = r.end;
    }
    await dec.flush(); dec.close();
    while (busy && !err) await sleep(5);
    if (err) throw err;
  }

  /** Весь звук ролика — одной дорожкой 16 кГц моно int16, как слышит распознавание. */
  async function listen(J) {
    const P = J.parts[0], RATE = 48000, WIN = 5, N = Math.floor(P.b * RATE / 3) * 3, H = 72, K = new Float32Array(2 * H + 1);
    // ФНЧ 7,7 кГц перед прореживанием втрое: иначе шорох выше 8 кГц лёг бы на речь
    let s = 0; for (let i = -H; i <= H; i++) { const x = i * 0.32, w = 0.54 + 0.46 * Math.cos(Math.PI * i / H); s += K[i + H] = (i ? Math.sin(Math.PI * x) / (Math.PI * x) : 1) * w; }
    for (let i = 0; i < K.length; i++) K[i] /= s;
    let tail = new Float32Array(2 * H);   // конец прошлого окна: фильтр не рвётся на стыке
    const out = (L, R, len) => {
      const m = new Float32Array(len + 2 * H); m.set(tail);
      for (let i = 0; i < len; i++) m[i + 2 * H] = (L[i] + R[i]) / 2;
      tail = m.slice(len);
      const pcm = new Int16Array(len / 3);
      for (let i = 0; i < pcm.length; i++) { let v = 0; for (let k = 0, x = i * 3; k < K.length; k++) v += K[k] * m[x + k]; pcm[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32768))); }
      return new Uint8Array(pcm.buffer);
    };
    for (let n = 0; n < N;) {
      const len = Math.min(WIN * RATE, N - n), L = new Float32Array(len), R = new Float32Array(len);
      for (let k = 0; k < P.audio.length; k++) await add(0, k, P.audio[k], n / RATE, len, L, R);
      n += len;
      await vw.audio({ pcm: out(L, R, len), p: n / N });
    }
    await vw.audio({ end: true });
  }

  async function video(J, share) {
    const V = J.video, conf = await encoderFor(V);
    const order = [];   // какой кадр из какого куска: кодек отдаёт их по порядку
    let err = null, avcC = null, out = [], sent = Promise.resolve(), at = 0, lastT = -1, lastKey = -9, lastN = -1, p = 0;
    const flush = () => { const list = out; out = []; if (list.length) sent = sent.then(() => vw.video({ list, p: p * share })); return sent; };
    const enc = new VideoEncoder({ error: (e) => { err = err || e; }, output: (c, m) => {
      if (m && m.decoderConfig && m.decoderConfig.description && !avcC) { const d = m.decoderConfig.description; avcC = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); }
      const data = new Uint8Array(c.byteLength); c.copyTo(data);
      out.push({ data, t: c.timestamp / 1e6, key: c.type === 'key', q: order.shift() });
    } });
    enc.configure(conf);
    const cv = new OffscreenCanvas(V.w, V.h), g = cv.getContext('2d', { alpha: false, desynchronized: true });
    g.imageSmoothingQuality = 'medium';
    for (let q = 0; q < J.parts.length; q++) {
      let first = V.exact;   // точный рез: каждый кусочек — со своего ключевого кадра
      const P = J.parts[q], S = P.video, cfg = decoderFor(S);
      let sup = false; try { sup = (await VideoDecoder.isConfigSupported(cfg)).supported; } catch (e) {}
      if (!sup) throw bad('это видео в формате, который ваш ПК не раскодирует (' + (S.codec || 'неизвестный') + '). Сохраните без «Сжать».');
      const eps = V.exact ? 0.4 / V.fps : 0.002;
      const k = Math.min(V.w / S.w, V.h / S.h), w = P.crop ? V.w : Math.round(S.w * k), h = P.crop ? V.h : Math.round(S.h * k), x = (V.w - w) >> 1, y = (V.h - h) >> 1, full = w === V.w && h === V.h;
      const dec = new VideoDecoder({ error: (e) => { err = err || e; }, output: (f) => {
        const t = f.timestamp / 1e6;
        try {
          if (err || t < P.a - eps || t >= P.b - eps) return;
          const o = Math.max(at + t - P.a, lastT + 0.0005);
          // кадров нужно меньше, чем в ролике: из каждого промежутка — первый
          if (V.cap) { const n = Math.floor((o + 1e-3) * V.fps); if (n === lastN) return; lastN = n; }
          if (!full) { g.fillStyle = '#000'; g.fillRect(0, 0, V.w, V.h); }
          ProtocolPaint.frame(g, f, S.w, S.h, P.covers, t, 0.4 / V.fps, x, y, w, h, P.crop);
          const nf = new VideoFrame(cv, { timestamp: Math.round(o * 1e6), alpha: 'discard' }), key = first || o - lastKey >= 2 || lastT < 0; first = false;
          if (key) lastKey = o;
          order.push(q); enc.encode(nf, { keyFrame: key }); nf.close();
          lastT = o; p = Math.min(1, o / J.total);
        } catch (e) { err = err || e; } finally { f.close(); }
      } });
      dec.configure(cfg);
      for (let from = null, end = false; !end;) {
        const r = await vw.read({ k: 'v', q, from });
        let o = 0;
        for (let i = 0; i < r.size.length; i++) {
          while (!err && (dec.decodeQueueSize > 12 || enc.encodeQueueSize > 12)) await sleep(1);
          if (err) throw err;
          dec.decode(new EncodedVideoChunk({ type: r.key[i] ? 'key' : 'delta', timestamp: Math.round(r.pts[i] * 1e6), data: r.data.subarray(o, o + r.size[i]) }));
          o += r.size[i];
        }
        from = r.next; end = r.end || !r.size.length;
        await flush();
      }
      await dec.flush(); dec.close();
      if (err) throw err;
      at += P.b - P.a;
      await flush();
    }
    await enc.flush(); enc.close(); await flush();
    if (err) throw err;
    return avcC;
  }

  // Звук: окнами по 5 с раскодировать все дорожки, сложить, закодировать одной
  async function audio(J, share) {
    const RATE = 48000, WIN = 5, part = 1 - share;
    const conf = { codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate: J.audio.bitrate };
    let sup = false; try { sup = (await AudioEncoder.isConfigSupported(conf)).supported; } catch (e) {}
    if (!sup) throw bad('на этом ПК не получается свести звук в одну дорожку. Сохраните «Без звука».');
    let err = null, asc = null, out = [], n = 0;
    const enc = new AudioEncoder({ error: (e) => { err = err || e; }, output: (c, m) => {
      if (m && m.decoderConfig && m.decoderConfig.description && !asc) { const d = m.decoderConfig.description; asc = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); }
      const b = new Uint8Array(c.byteLength); c.copyTo(b); out.push(b);
    } });
    enc.configure(conf);
    let begin = 0;
    for (let q = 0; q < J.parts.length; q++) {
      const P = J.parts[q], stop = Math.round((begin + P.b - P.a) * RATE);
      for (let t = 0; n < stop; t += WIN) {
        const len = Math.min(Math.round(WIN * RATE), stop - n), t0 = P.a + n / RATE - begin, L = new Float32Array(len), R = new Float32Array(len);
        for (let k = 0; k < P.audio.length; k++) await add(q, k, P.audio[k], t0, len, L, R, J.gain ? J.gain[k] : 1);
        if (J.gain) for (const B of [L, R]) for (let i = 0; i < len; i++) { const v = Math.abs(B[i]); if (v > 0.8) B[i] = Math.sign(B[i]) * (0.8 + 0.2 * Math.tanh((v - 0.8) / 0.2)); }   // сделали громче — без треска
        const both = new Float32Array(len * 2);
        for (let i = 0; i < len; i++) { both[i] = Math.max(-1, Math.min(1, L[i])); both[len + i] = Math.max(-1, Math.min(1, R[i])); }
        const ad = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: len, numberOfChannels: 2, timestamp: Math.round(n / RATE * 1e6), data: both });
        enc.encode(ad); ad.close(); n += len;
        while (!err && enc.encodeQueueSize > 4) await sleep(1);
        if (err) throw err;
        const list = out; out = []; await vw.audio({ list, p: share + part * Math.min(1, n / RATE / J.total) });
      }
      begin += P.b - P.a;
    }
    await enc.flush(); enc.close();
    if (err) throw err;
    await vw.audio({ list: out });
    return { asc, rate: RATE, skip: 0 };
  }

  /** Дорожку k куска q с t0 — раскодировать и прибавить к L и R (48 кГц). */
  async function add(q, k, T, t0, len, L, R, gain = 1) {
    if (!gain) return;
    const RATE = 48000;
    const r = await vw.read({ k: 'a', q, n: k, t0: t0 - 0.12, t1: t0 + len / 48000 + 0.03 });
    if (!r.size.length) return;
    const cfg = { codec: T.codec, sampleRate: T.rate, numberOfChannels: T.channels || 2 };
    if (T.conf) cfg.description = T.conf;
    let ok = false; try { ok = !!T.codec && (await AudioDecoder.isConfigSupported(cfg)).supported; } catch (e) {}
    if (!ok) throw bad('звук в этом видео в незнакомом формате — сохраните «Без звука».');
    let er = null; const got = [];
    const dec = new AudioDecoder({ error: (e) => { er = er || e; }, output: (d) => got.push(d) });
    dec.configure(cfg);
    let o = 0;
    for (let i = 0; i < r.size.length; i++) { dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(r.pts[i] * 1e6), data: r.data.subarray(o, o + r.size[i]) })); o += r.size[i]; }
    await dec.flush(); dec.close();
    if (er) throw er;
    got.forEach((d, i) => {
      const m = d.numberOfFrames, ch = d.numberOfChannels, sr = d.sampleRate, A = [];
      for (let c = 0; c < Math.min(ch, 3); c++) { const b = new Float32Array(m); d.copyTo(b, { planeIndex: c, format: 'f32-planar' }); A.push(b); }
      const s0 = (d.timestamp / 1e6 - t0) * RATE, st = sr / RATE; d.close();
      if (i === 0) return;   // первый кадр после пустого декодера неполный — он до начала окна
      const l = A[0], rr = A[1] || A[0], c3 = ch > 2 ? A[2] : null, from = Math.max(0, Math.round(s0)), to = Math.min(len, Math.round(s0 + m / st));
      for (let x = from; x < to; x++) {
        const u = Math.min(m - 1, Math.max(0, (x - s0) * st)), a = u | 0, z = Math.min(m - 1, a + 1), f = st === 1 ? 0 : u - a, j = st === 1 ? Math.min(m - 1, x - Math.round(s0)) : a;
        const v = (y) => st === 1 ? y[j] : y[a] + (y[z] - y[a]) * f, mid = c3 ? v(c3) * 0.7 : 0;
        L[x] += (v(l) + mid) * gain; R[x] += (v(rr) + mid) * gain;
      }
    });
  }
})();

/**
 * OBS вместе с Bodycam (28.12.2026, просьба автора): начали запись Bodycam — OBS пишет видео, «Стоп» — останавливается.
 *
 * Связь — сервер WebSocket самого OBS (obs-websocket 5, есть с OBS 28), только 127.0.0.1: за пределы ПК ничего не уходит.
 * Включает человек (Bodycam → Настройки → «Запись видео»), по умолчанию выключено.
 *
 * Главное правило (решение автора): человек уже пишет сам — ничего не трогаем: вторую запись не начинаем и его запись не
 * останавливаем. Останавливается только то, что начал сам Protocol (mine), и только если это всё ещё та же запись.
 *
 * NVIDIA не включаем (решение автора): её запись человек начинает и останавливает сам.
 * Проверка — npm run test:obs (поддельный сервер OBS на своём порту).
 */
'use strict';
const crypto = require('crypto'), fs = require('fs');

const PORT = 4455, HOST = '127.0.0.1';
const sha = (s) => crypto.createHash('sha256').update(s).digest('base64');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (code, text) => Object.assign(new Error(text), { code });

const TEXT = {
  refused: 'OBS не отвечает. Откройте OBS и проверьте, что в нём включён сервер WebSocket.',
  auth: 'OBS не принял пароль. Скопируйте его ещё раз из OBS.',
  nopass: 'OBS просит пароль — вставьте его из OBS.',
  timeout: 'OBS не ответил вовремя.',
  lost: 'Связь с OBS оборвалась.',
};
const human = (e) => TEXT[e && e.code] || (e && e.message) || 'OBS не ответил.';

/** Соединение с OBS: рукопожатие, пароль, запросы, события записи. */
function connect(o) {
  const WS = o.WebSocket || globalThis.WebSocket;
  return new Promise((resolve, reject) => {
    let ws, id = 0, live = false, over = false;
    const asks = new Map(), t = setTimeout(() => stop(fail('timeout')), o.ms || 3000);
    const stop = (e) => {
      if (over) return;
      over = true; clearTimeout(t);
      for (const a of asks.values()) { clearTimeout(a.t); a.no(e); }
      asks.clear();
      try { ws.close(); } catch (err) {}
      if (!live) reject(e); else if (link.onclose) link.onclose(e);
    };
    const link = {
      onevent: null, onclose: null, open: () => live && !over, close: () => { link.onclose = null; stop(fail('lost')); },
      req: (type, data) => new Promise((yes, no) => {
        if (over) return no(fail('lost'));
        const k = String(++id);
        asks.set(k, { yes, no, t: setTimeout(() => { asks.delete(k); no(fail('timeout')); }, 5000) });
        ws.send(JSON.stringify({ op: 6, d: { requestType: type, requestId: k, requestData: data || {} } }));
      }),
    };
    try { ws = new WS('ws://' + HOST + ':' + (o.port || PORT)); } catch (e) { clearTimeout(t); return reject(fail('refused')); }
    ws.onerror = () => stop(fail(live ? 'lost' : 'refused'));
    ws.onclose = (e) => stop(fail(e && e.code === 4009 ? 'auth' : live ? 'lost' : 'refused'));
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      const d = (m && m.d) || {};
      if (m.op === 0) {
        const a = d.authentication, me = { rpcVersion: 1, eventSubscriptions: 64 };   // 64 — только события вывода
        if (a) { if (!o.pass) return stop(fail('nopass')); me.authentication = sha(sha(o.pass + a.salt) + a.challenge); }
        ws.send(JSON.stringify({ op: 1, d: me }));
      } else if (m.op === 2) { live = true; clearTimeout(t); resolve(link); }
      else if (m.op === 5) { if (link.onevent) link.onevent(d.eventType, d.eventData || {}); }
      else if (m.op === 7) {
        const a = asks.get(d.requestId); if (!a) return;
        asks.delete(d.requestId); clearTimeout(a.t);
        const s = d.requestStatus || {};
        if (s.result) a.yes(d.responseData || {}); else a.no(Object.assign(fail('', s.comment || 'OBS отказал (' + s.code + ')'), { status: s.code }));
      }
    };
  });
}

/** opt: file — где лежат порт и пароль; crypt {on, enc, dec}; send(состояние) — окну; saved(путь); log(что, почему). */
function create(opt) {
  let link = null, mine = null, chain = Promise.resolve(), wantOff = false;
  const now = opt.now || Date.now, SLOW = opt.slow || 1;
  const say = (s, text, more) => opt.send(Object.assign({ s, text: text || '' }, more));

  function load() {
    let c = {}; try { c = JSON.parse(fs.readFileSync(opt.file(), 'utf8')) || {}; } catch (e) {}
    let pass = ''; try { if (typeof c.pass === 'string' && c.pass) pass = opt.crypt.dec(c.pass); } catch (e) {}
    const port = Number(c.port);
    return { port: port > 0 && port < 65536 ? port : PORT, pass };
  }
  /** Пароль — только шифром Windows этого пользователя; шифра нет — до закрытия Protocol. */
  let mem = '';
  function save(p) {
    const c = cfg(), can = opt.crypt.on();
    if (p.port !== undefined) { const n = Math.floor(Number(p.port)); c.port = n > 0 && n < 65536 ? n : PORT; }
    if (typeof p.pass === 'string') c.pass = p.pass.trim().slice(0, 200);
    mem = can ? '' : c.pass;
    try { fs.writeFileSync(opt.file(), JSON.stringify({ port: c.port, pass: c.pass && can ? opt.crypt.enc(c.pass) : '' })); } catch (e) { opt.log('OBS: настройки не сохранились', e.message); }
  }
  const cfg = () => { const c = load(); if (!c.pass) c.pass = mem; return c; };
  const dial = async () => { const c = cfg(); return connect({ port: c.port, pass: c.pass, WebSocket: opt.WebSocket }); };
  const drop = () => { if (link) link.close(); link = null; };
  const status = (l) => l.req('GetRecordStatus');

  function listen(l) {
    l.onevent = (type, d) => {
      // человек сам остановил нашу запись — дальше она не наша, и следующую его запись «Стоп» не тронет
      if (type === 'RecordStateChanged' && d.outputState === 'OBS_WEBSOCKET_OUTPUT_STOPPED' && mine && !mine.ending) {
        // ещё не писала: OBS отказался сразу — об этом скажет doBegin, связь ему ещё нужна
        if (!mine.live) { mine = null; return; }
        mine = null; if (d.outputPath) opt.saved(d.outputPath);
        say('ended', 'Запись в OBS остановлена.'); drop();
      }
    };
    l.onclose = () => { if (link === l) link = null; };
  }

  async function doBegin() {
    if (mine) return say('rec');
    drop(); say('wait');
    try {
      const l = link = await dial();
      // куда OBS пишет — там потом и найдётся видео сцены, даже если запись не наша
      if (opt.folder) await l.req('GetRecordDirectory').then((r) => opt.folder(r.recordDirectory), () => {});
      if ((await status(l)).outputActive) { drop(); return say('already', 'OBS уже писал — Protocol его не трогает.'); }
      if (wantOff) { drop(); return say('off'); }
      mine = { at: now(), ending: false, live: false };
      listen(l);
      await l.req('StartRecord');
      // «принято» — ещё не «пишет»: папки нет, диск полон, кодировщик не завёлся
      let st = {};
      for (let k = 0; k < 25 && !st.outputActive; k++) { if (k) await wait(250 * SLOW); if (!mine) throw fail('', 'OBS не начал запись. Посмотрите, что пишет сам OBS.'); st = await status(l); }
      if (!mine || !st.outputActive) throw fail('', 'OBS не начал запись. Посмотрите, что пишет сам OBS.');
      mine.live = true; mine.at = now() - (Number(st.outputDuration) || 0);
      say('rec');
    } catch (e) {
      mine = null; drop();
      opt.log('OBS: запись не началась', e.code || e.message);
      say('error', human(e), { code: e.code || '' });
    }
  }

  async function doEnd() {
    if (!mine) { drop(); return; }
    const me = mine; me.ending = true;
    try {
      const back = !link || !link.open();
      if (back) { link = await dial(); listen(link); }
      const l = link, st = await status(l);
      if (!st.outputActive) { mine = null; return say('ended', 'Запись в OBS остановлена.'); }
      // связь рвалась — убедиться, что это всё ещё наша запись, а не новая запись человека
      if (back && Math.abs(now() - me.at - (Number(st.outputDuration) || 0)) > 5000) { mine = null; return say('left', 'OBS пишет дальше: это уже другая запись. Остановите её в OBS сами.'); }
      const r = await l.req('StopRecord');
      // пока OBS дописывает файл, он ещё «пишет»: следующая запись приняла бы это за чужую
      for (let k = 0; k < 40; k++) { if (!(await status(l)).outputActive) break; await wait(200 * SLOW); }
      mine = null;
      if (r.outputPath) opt.saved(r.outputPath);
      say('saved');
    } catch (e) {
      mine = null;
      opt.log('OBS: запись не остановилась', e.code || e.message);
      say('left', e.code === 'refused' || e.code === 'lost' ? 'OBS закрыт — запись закончил он сам.' : 'Остановите запись в OBS сами: ' + human(e));
    } finally { drop(); }
  }
  const line = (f) => (chain = chain.then(f, f));

  const FORMAT = { mkv: 'MKV', mp4: 'MP4', hybrid_mp4: 'MP4', fragmented_mp4: 'фрагментированный MP4', fragmented_mov: 'фрагментированный MOV', hybrid_mov: 'MOV', mov: 'MOV', flv: 'FLV', ts: 'TS', mpegts: 'TS', hls: 'HLS' };
  /** «Проверить связь»: версия, пишет ли сейчас, в каком формате. Ничего не включает и не меняет. */
  async function check() {
    let l;
    try {
      l = await dial();
      const v = await l.req('GetVersion'), st = await status(l), get = (c, n) => l.req('GetProfileParameter', { parameterCategory: c, parameterName: n }).then((r) => r.parameterValue || r.defaultParameterValue || '', () => '');
      const adv = /^adv/i.test(await get('Output', 'Mode')), f = String(await get(adv ? 'AdvOut' : 'SimpleOutput', 'RecFormat2') || '').toLowerCase();
      return { ok: true, version: String(v.obsVersion || ''), active: !!st.outputActive, format: FORMAT[f] || f.toUpperCase(), cuts: !f || /^(mp4|hybrid_mp4)$/.test(f) };
    } catch (e) { return { ok: false, code: e.code || '', error: human(e) }; }
    finally { if (l) l.close(); }
  }

  return {
    begin: () => { wantOff = false; return line(doBegin); },
    end: () => { wantOff = true; return line(doEnd); },
    check, save, has: () => ({ port: cfg().port, pass: !!cfg().pass }),
    forget: () => { mem = ''; try { fs.unlinkSync(opt.file()); } catch (e) {} },
    // Protocol закрывается: ждать некогда — «стоп» по открытому соединению уходит сразу
    quit: () => { if (mine && link && link.open()) { mine.ending = true; link.req('StopRecord').catch(() => {}); } },
    mine: () => !!mine,
  };
}

module.exports = { create, connect, PORT };

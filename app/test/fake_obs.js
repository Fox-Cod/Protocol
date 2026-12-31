/** Поддельный OBS для проверок: сервер WebSocket с рукопожатием obs-websocket 5. Настоящий OBS человека проверки не трогают. */
'use strict';
const http = require('http'), crypto = require('crypto');
const sha = (s) => crypto.createHash('sha256').update(s).digest('base64');

module.exports = function fakeObs(o) {
  o = Object.assign({ pass: 'тайна', slow: 0, path: '', dir: '', format: 'mp4', refuse: '', never: false }, o);
  const S = { active: false, since: 0, log: [], socks: new Set(), o };
  const srv = http.createServer();
  const pack = (t) => { const b = Buffer.from(JSON.stringify(t)); const h = b.length < 126 ? Buffer.from([0x81, b.length]) : Buffer.from([0x81, 126, b.length >> 8, b.length & 255]); return Buffer.concat([h, b]); };
  const all = (t) => { for (const s of S.socks) if (s.ready) s.write(pack(t)); };
  const event = (st, p) => all({ op: 5, d: { eventType: 'RecordStateChanged', eventIntent: 64, eventData: { outputActive: S.active, outputState: 'OBS_WEBSOCKET_OUTPUT_' + st, outputPath: p || null } } });
  S.start = () => { if (o.never) { event('STOPPED'); return; } S.active = true; S.since = Date.now(); event('STARTED'); };
  S.stop = () => { S.active = false; if (o.onstop) o.onstop(); event('STOPPED', o.path); };
  S.cut = () => { for (const s of S.socks) s.destroy(); };
  srv.on('upgrade', (req, s) => {
    s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
    S.socks.add(s); s.on('close', () => S.socks.delete(s)); s.on('error', () => {});
    const salt = 'соль', challenge = 'вызов' + Math.random();
    s.write(pack({ op: 0, d: Object.assign({ obsWebSocketVersion: '5.6.0', rpcVersion: 1 }, o.pass ? { authentication: { salt, challenge } } : {}) }));
    let buf = Buffer.alloc(0);
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 6) return;
        let n = buf[1] & 127, p = 2; if (n === 126) { n = buf.readUInt16BE(2); p = 4; }
        if (buf.length < p + 4 + n) return;
        const m = buf.subarray(p, p + 4), b = Buffer.from(buf.subarray(p + 4, p + 4 + n)), op = buf[0] & 15; for (let i = 0; i < n; i++) b[i] ^= m[i & 3];
        buf = buf.subarray(p + 4 + n);
        if (op === 8) { s.end(); return; }
        if (op === 1) got(s, JSON.parse(b.toString()), salt, challenge);
      }
    });
  });
  function got(s, m, salt, challenge) {
    if (m.op === 1) {
      if (o.pass && m.d.authentication !== sha(sha(o.pass + salt) + challenge)) { S.log.push('чужой пароль'); s.write(Buffer.from([0x88, 2, 4009 >> 8, 4009 & 255])); s.end(); return; }
      s.ready = true; s.write(pack({ op: 2, d: { negotiatedRpcVersion: 1 } })); return;
    }
    if (m.op !== 6) return;
    const q = m.d.requestType, yes = (r) => s.write(pack({ op: 7, d: { requestType: q, requestId: m.d.requestId, requestStatus: { result: true, code: 100 }, responseData: r || {} } })), no = (c, t) => s.write(pack({ op: 7, d: { requestType: q, requestId: m.d.requestId, requestStatus: { result: false, code: c, comment: t } } }));
    if (q !== 'GetRecordStatus') S.log.push(q);
    if (q === 'GetVersion') yes({ obsVersion: '32.0.1' });
    else if (q === 'GetRecordDirectory') yes({ recordDirectory: o.dir });
    else if (q === 'GetProfileParameter') yes({ parameterValue: m.d.requestData.parameterName === 'Mode' ? 'Simple' : o.format, defaultParameterValue: null });
    else if (q === 'GetRecordStatus') yes({ outputActive: S.active, outputPaused: false, outputDuration: S.active ? Date.now() - S.since : 0 });
    else if (q === 'StartRecord') { if (S.active) return no(500, 'уже пишет'); if (o.refuse) return no(500, o.refuse); yes(); setTimeout(S.start, o.slow); }
    else if (q === 'StopRecord') { if (!S.active) return no(501, 'не пишет'); yes({ outputPath: o.path }); setTimeout(S.stop, o.slow); }
    else no(204, 'не знаю');
  }
  S.listen = (port) => new Promise((r) => srv.listen(port || 0, '127.0.0.1', () => { S.port = srv.address().port; r(S); }));
  S.close = () => new Promise((r) => { S.cut(); srv.close(r); });
  return S;
};

'use strict';
// Макросы Селектора (system/macro.js) на поддельном помощнике. Настоящий protocol_ptt.exe здесь только отвечает, чьё окно
// впереди (F) и держат ли клавиши (N): нажатий и текста (K, T, V) проверка ему не шлёт никогда — ушли бы на стол человека.
const path = require('path'), { spawn } = require('child_process');
const makeMacro = require('../system/macro.js'), clipKeep = require('../system/clip_keep.js');
let bad = 0, n = 0;
const ok = (c, t) => { n++; if (!c) bad++; console.log((c ? '  ✓ ' : '  ✗ ') + t); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function rig(o) {
  o = o || {};
  const st = Object.assign({ game: true, down: false, sent: [], hud: [], esc: 0, clip: 'моё' }, o), t0 = Date.now();
  const M = makeMacro({
    ask: async (s) => {
      if (st.dead) return null;
      const h = s.split('\t')[0];
      if (h === 'F') return 'F\t' + (st.game ? 'GTA5\tMajestic' : 'Discord\tчат');
      if (h === 'N') return 'N\t' + (st.down ? 1 : 0);
      st.sent.push({ at: Date.now() - t0, s: h === 'T' ? 'T:' + Buffer.from(s.split('\t')[1], 'base64').toString('utf8') : h === 'V' ? 'V:' + st.clip : s.replace('\t', '') });
      if (st.onSend) st.onSend(st.sent[st.sent.length - 1].s);
      return h === 'T' ? 'T\t' + (st.cut ? 0 : 1) : h;
    },
    overGame: (p) => p === 'GTA5',
    clipboard: st.keep || { save: async () => { await wait(5); return st.clip; }, text: async (t) => { if (st.held) throw new Error('занят'); await wait(5); st.clip = t; }, restore: async (b) => { st.clip = b; } },
    hud: { show: (x) => st.hud.push(x), hide: () => st.hud.push({ phase: 'hide' }) },
    esc: { on: (cb) => { st.esc++; st.cb = cb; }, off: () => { st.esc = 0; } },
  });
  return { M, st, cmds: () => st.sent.map((x) => x.s).join(' | ') };
}
const two = { list: [{ id: 'a1', name: 'Жетон', lines: [{ t: '/me достал жетон', wait: 0.5 }, { t: '/do На жетоне: LSPD', wait: 9 }] }] };

(async () => {
  console.log('чистка настроек');
  {
    const c = makeMacro.clean({ chat: { vk: 1, key: 'x' }, how: 'хак', list: [null, { id: '../x' }, { id: 'ok', name: ' a\n b ', icon: 'нет', color: 'red', lines: [{ t: ' /me a\nb\t\u0007c ', wait: -5 }, { t: '   ' }, { t: 'я'.repeat(900), wait: 999 }] }, { id: 'ok' }] });
    ok(c.chat.vk === 84 && c.chat.key === 'T' && c.how === 'type', 'по умолчанию чат — T, по буквам');
    ok(c.list.length === 1 && c.list[0].name === 'a b' && c.list[0].icon === 'chat' && c.list[0].color === '', 'чужой id, повтор и мусор отброшены');
    ok(c.list[0].lines.length === 2 && c.list[0].lines[0].t === '/me a b c' && c.list[0].lines[0].wait === 0.3, 'перевод строки внутри — пробел: одна строка не станет двумя');
    ok(c.list[0].lines[1].t.length === 250 && c.list[0].lines[1].wait === 60, 'длина и пауза ограничены');
    ok(makeMacro.clean('x').list.length === 0 && makeMacro.clean(null).list.length === 0, 'не объект — пусто');
  }
  console.log('по порядку');
  {
    const R = rig(); R.M.set(two);
    const r = await R.M.run('a1');
    ok(r.ok && R.cmds() === 'K84 | T:/me достал жетон | K13 | K84 | T:/do На жетоне: LSPD | K13', 'чат → текст → Enter, строка за строкой: ' + R.cmds());
    ok(R.st.sent[3].at - R.st.sent[2].at >= 490, 'пауза между строками выдержана (' + (R.st.sent[3].at - R.st.sent[2].at) + ' мс), после последней — нет');
    ok(R.st.hud.filter((x) => x.phase === 'macro').map((x) => x.i + '/' + x.n).join() === '1/2,2/2' && R.st.hud.some((x) => x.phase === 'macro-done'), 'окошко: 1/2, 2/2, «отправлено»');
    ok(R.st.esc === 0, 'Esc снова у игры');
  }
  console.log('вставкой');
  {
    const R = rig(); R.M.set(Object.assign({ how: 'paste', chat: { vk: 89, key: 'Y' } }, two));
    await R.M.run('a1');
    ok(R.cmds().startsWith('K89 | V:/me достал жетон | K13') && R.st.clip === 'моё', 'Ctrl+V с нужным текстом, своя клавиша чата, буфер вернулся');
    const paste = Object.assign({ how: 'paste' }, two);
    const A = rig(); A.M.set(paste); A.st.onSend = (s) => { if (s === 'K84') A.st.game = false; };
    ok(/не игра/.test((await A.M.run('a1')).error) && A.cmds() === 'K84' && A.st.clip === 'моё', 'ушли из игры после открытия чата — не вставляется, буфер вернулся');
    const H = rig({ held: true }); H.M.set(paste);
    ok(/буфер/.test((await H.M.run('a1')).error) && H.cmds() === 'K84', 'буфер занят — ошибка словами, Enter не нажимается');
    // буфер Electron 44: всё с ожиданием, readImage нет
    const clip = (items, o) => { const c = { items, readText: async () => { const x = c.items.find((i) => i.d['text/plain']); return x ? x.d['text/plain'] : ''; },
      read: async () => c.items.map((i) => ({ types: Object.keys(i.d), getType: async (t) => i.d[t] })), writeText: async (t) => { c.items = t ? [{ d: { 'text/plain': t } }] : []; },
      write: async (a) => { c.items = a.map((x) => ({ d: x.d })); }, clear: () => { c.items = []; } }; return Object.assign(c, o); };
    class Item { constructor(d) { this.d = d; } }
    for (const [name, was, o, left] of [
      ['текст', [{ d: { 'text/plain': 'моё' } }], {}, 'моё'],
      ['картинка', [{ d: { 'image/png': 'PNG' } }], {}, 'PNG'],
      ['скопированы файлы', [{ d: { 'x/files': 'f' } }], {}, undefined],
      ['буфер не читается', [], { readText: async () => { throw new Error('x'); } }, undefined],
      ['буфер завис', [], { readText: () => new Promise(() => {}) }, undefined]]) {
      const c = clip(was, o), got = [];
      const K = clipKeep({ clipboard: c, ClipboardItem: Item }), J = rig({ keep: K }); J.M.set(paste);
      J.st.onSend = (s) => { if (s[0] === 'V') got.push(c.items[0].d['text/plain']); };
      const r = await J.M.run('a1');
      ok(r.ok && got.join() === '/me достал жетон,/do На жетоне: LSPD' && (c.items[0] ? Object.values(c.items[0].d)[0] : undefined) === left, name + ': обе строки вставлены, в буфере потом — ' + (left || 'пусто'));
    }
  }
  console.log('не туда — не печатать');
  {
    const R = rig({ game: false }); R.M.set(two);
    const r = await R.M.run('a1');
    ok(!r.ok && /не игра/.test(r.error) && !R.st.sent.length, 'впереди не игра — ни одной клавиши');
    const Q = rig(); Q.M.set(two); Q.st.onSend = (s) => { if (s === 'K84') Q.st.game = false; };
    ok(!(await Q.M.run('a1')).ok && Q.cmds() === 'K84', 'ушли из игры после открытия чата — текст не печатается');
    const E = rig(); E.M.set(two); E.st.onSend = (s) => { if (s[0] === 'T') E.st.game = false; };
    ok(!(await E.M.run('a1')).ok && !E.cmds().includes('K13'), 'ушли после текста — Enter не нажимается');
    const C = rig({ cut: true }); C.M.set(two);
    ok(!(await C.M.run('a1')).ok && !C.cmds().includes('K13'), 'окно сменилось посреди текста — Enter не нажимается');
  }
  console.log('зажатые клавиши, отмена, помощник');
  {
    const R = rig({ down: true }); R.M.set(two);
    const p = R.M.run('a1'); await wait(700);
    ok(!R.st.sent.length && R.st.hud.some((x) => x.phase === 'macro-keys'), 'держат клавишу — ждёт и просит отпустить');
    R.st.down = false; ok((await p).ok, 'отпустили — отправлено');
    const Q = rig(); Q.M.set(two);
    const q = Q.M.run('a1'); await wait(500); ok(Q.st.esc === 1, 'пока идёт — Esc отменяет'); Q.st.cb();
    const r = await q; await wait(600);
    ok(r.stopped && Q.st.sent.length === 3 && Q.st.esc === 0 && !Q.M.busy(), 'Esc между строками — вторая не ушла');
    const D = rig(); D.M.set(two);
    const a = D.M.run('a1'); await wait(100); const b = D.M.run('a1');
    ok((await a).stopped && (await b).ok && D.cmds().split('T:').length === 3 && !D.M.busy(), 'второй макрос во время первого — первый останавливается, строки не смешаны');
    const X = rig({ dead: true }); X.M.set(two);
    ok(/не запустился/.test((await X.M.run('a1')).error), 'помощника нет — ошибка словами');
    ok(!(await rig().M.run('нет')).ok, 'неизвестный макрос — ничего');
  }
  console.log('настоящий помощник: только вопросы');
  {
    const exe = require('../tools/build-mouse.js').buildPtt();
    const p = spawn(exe, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let out = ''; p.stdout.setEncoding('utf8'); p.stdout.on('data', (c) => { out += c; });
    p.stdin.write('F\nN\n'); await wait(700); p.stdin.end(); await wait(400);
    ok(/^R\nF\t[^\t\n]*\t[^\t\n]*\nN\t[01]\n/.test(out) && p.exitCode === 0, 'F и N отвечают, вышел по закрытию ввода');
  }
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'макросы: всё в порядке (' + n + ')');
  process.exit(bad ? 1 : 0);
})();

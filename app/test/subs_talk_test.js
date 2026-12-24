// «Разговор ИИ» (23.12.2026): субтитры слушают игру без своего окна (SUBS.talk) и отдают готовые
// чужие реплики в d.heard. Без Electron: служба, окно и главный процесс — подделки.
// Запуск: node test/subs_talk_test.js (входит в npm run test:subs).
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const makeSubs = require('../subs/subs.js');

let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function rig(o) {
  o = o || {};
  const UD = fs.mkdtempSync(path.join(os.tmpdir(), 'subs_talk_'));
  const log = { req: [], heard: [], states: [], wins: 0, pump: 0, pumpStop: 0 };
  let scene = !!o.scene;
  class FakeWin {
    constructor() { log.wins++; this.dead = false; this.webContents = { send: () => {}, on: () => {}, once: () => {} }; }
    on() {} once() {} loadFile() {} setIgnoreMouseEvents() {} showInactive() {} show() {} setAlwaysOnTop() {} setBounds() {}
    getBounds() { return { x: 0, y: 0, width: 820, height: 190 }; }
    isDestroyed() { return this.dead; } destroy() { this.dead = true; } close() { this.dead = true; } hide() {} isVisible() { return !this.dead; }
  }
  const main = { isDestroyed: () => false, webContents: { send: (ch, s) => { if (ch === 'subs-state') log.states.push(s); } } };
  const d = {
    BrowserWindow: FakeWin, ipcMain: { on: () => {}, handle: () => {} },
    screen: { getAllDisplays: () => [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }],
      getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }),
      getDisplayMatching: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }), getDisplayNearestPoint: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }) },
    app: { getPath: () => UD }, path, fs, dir: path.join(__dirname, '..'),
    req: async (m, p, b) => { log.req.push(m + ' ' + p + (b && b.mode ? ' ' + b.mode : '')); return o.fail ? { ok: false, error: 'нет' } : { ok: true, since: 0 }; },
    ensure: async () => true, available: () => ({ supported: true }),
    need: () => (o.need ? { dl: 1, disk: 1, free: 1e12 } : null), job: () => null, install: async () => ({ ok: true }), cancel: () => {},
    starting: () => false, scene: () => scene, openRef: () => {}, live: async () => { log.req.push('live'); },
    pump: () => { log.pump++; }, pumpStop: () => { log.pumpStop++; },
    noFocus: () => false, main: () => main,
    heard: (u) => log.heard.push(u),
  };
  const S = makeSubs(d);
  return { S, log, setScene: (v) => { scene = v; }, done: () => { try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {} } };
}
const last = (log) => log.states[log.states.length - 1] || {};

(async () => {
  console.log('разговор без субтитров:');
  { const { S, log, done } = rig();
    await S.talk(true);
    ok(log.req.indexOf('POST /start subs') >= 0 && log.pump === 1, 'служба слушает игру (mode subs), насос запущен');
    ok(log.wins === 0, 'окна субтитров нет');
    ok(last(log).talk === true && last(log).on === false && last(log).phase === 'on', 'главное окно знает: talk, слушаем, субтитры выключены');
    ok(S.listening() && !S.on() && S.talking(), 'listening() — да (служба занята), on() — нет');
    S.feed([
      { kind: 'part', track: 'them', text: 'эй ты' },
      { kind: 'utt', track: 'them', text: 'Эй, ты кто такой?', spk: 2, t0: 1, t1: 2 },
      { kind: 'utt', track: 'you', text: 'мой микрофон' },
      { kind: 'utt', track: 'them', text: '   ' },
      { kind: 'note', text: '← только GTA5' },
    ]);
    ok(log.heard.length === 1 && log.heard[0].text === 'Эй, ты кто такой?' && log.heard[0].spk === '2', 'в разговор — только готовая чужая реплика (без part, своего микрофона, пустого), голос строкой');
    await S.talk(false);
    ok(log.req.indexOf('POST /stop') >= 0 && log.pumpStop === 1, 'выключили — служба отпущена');
    ok(!S.listening() && last(log).talk === false && last(log).phase === 'off', 'не слушаем, phase off');
    S.feed([{ kind: 'utt', track: 'them', text: 'ещё' }]);
    ok(log.heard.length === 1, 'после выключения услышанное не идёт');
    done(); }

  console.log('разговор и окно субтитров вместе:');
  { const { S, log, done } = rig();
    await S.talk(true);
    const starts = log.req.filter((x) => x === 'POST /start subs').length;
    await S.toggle(true);
    ok(log.wins === 1 && log.req.filter((x) => x === 'POST /start subs').length === starts, 'включили субтитры при разговоре — окно есть, второй /start не нужен');
    await S.toggle(false);
    ok(log.req.indexOf('POST /stop') < 0 && S.listening() && S.talking(), 'выключили субтитры — разговор слушает дальше');
    await S.toggle(true); await S.talk(false);
    ok(log.req.indexOf('POST /stop') < 0 && S.on(), 'выключили разговор — субтитры слушают дальше');
    await S.toggle(false);
    ok(log.req.indexOf('POST /stop') >= 0, 'выключили оба — служба отпущена');
    done(); }

  console.log('запись Bodycam:');
  { const { S, log, setScene, done } = rig({ scene: true });
    await S.talk(true);
    ok(log.req.indexOf('live') >= 0 && log.req.indexOf('POST /start subs') < 0 && last(log).phase === 'on', 'идёт запись — берём её реплики, своей службы не запускаем');
    S.feed([{ kind: 'utt', track: 'them', text: 'Руки за голову!' }, { kind: 'utt', track: 'you', text: 'офицер' }]);
    ok(log.heard.length === 1 && log.heard[0].text === 'Руки за голову!', 'из записи — только чужая дорожка');
    setScene(false); S.resume(); await wait(20);
    ok(log.req.indexOf('POST /start subs') >= 0, 'запись кончилась — разговор слушает сам');
    done(); }

  console.log('отказы:');
  { const { S, log, done } = rig({ need: true });
    await S.talk(true);
    ok(last(log).phase === 'need' && last(log).talk === true, 'нет распознавания — phase need (главное окно скажет, что скачать)');
    done(); }
  { const { S, log, done } = rig({ fail: true });
    await S.talk(true);
    ok(last(log).phase === 'error', 'служба отказала — phase error');
    done(); }
  { const { S, log, done } = rig();
    await S.talk(true); await S.off();
    ok(!S.talking() && last(log).talk === false && log.req.indexOf('POST /stop') >= 0, 'удалили модель (SUBS.off) — разговор тоже остановлен');
    await S.talk(true); S.ended();
    ok(last(log).phase === 'error' && /остановилось/.test(last(log).error), 'служба упала — ошибка разговору');
    S.shutdown();
    ok(!S.talking(), 'выход из Protocol — разговор снят');
    done(); }

  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nвсё прошло');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('ОШИБКА', e && e.stack || e); process.exit(1); });

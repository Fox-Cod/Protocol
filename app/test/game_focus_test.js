// Возврат фокуса в игру (game_focus.js) на поддельной стопке окон: ведём себя как Windows и Electron
// (setFocusable(false) и blur() активируют следующее видимое окно под этим; новое «поверх всех» —
// наверх своего слоя). Запуск: node test/game_focus_test.js
'use strict';
const make = require('../system/game_focus.js');
let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };

// стопка: сверху вниз; top — слой «поверх всех»
function desk(list) {
  const D = { z: list.map((x) => Object.assign({ vis: true }, x)), fg: null, moved: [] };
  const at = (n) => D.z.findIndex((x) => x.n === n);
  D.act = (n) => { if (D.fg !== n) D.moved.push(n); D.fg = n; const i = at(n), x = D.z[i]; D.z.splice(i, 1); const j = x.top ? 0 : D.z.findIndex((y) => !y.top); D.z.splice(j < 0 ? D.z.length : j, 0, x); };
  const below = (n) => { for (let i = at(n) + 1; i < D.z.length; i++) if (D.z[i].vis) return D.act(D.z[i].n); };
  D.win = (n) => {
    const x = D.z[at(n)]; let can = true;
    return {
      isDestroyed: () => false, getMediaSourceId: () => x.id || n, isAlwaysOnTop: () => !!x.top, isFocusable: () => can, isVisible: () => x.vis, isFocused: () => D.fg === n,
      setAlwaysOnTop(v) { D.z.splice(at(n), 1); x.top = !!v; const j = v ? 0 : D.z.findIndex((y) => !y.top); D.z.splice(j < 0 ? D.z.length : j, 0, x); },
      moveAbove(id) { const g = D.z.find((y) => (y.id || y.n) === id); if (!g) throw new Error('нет окна'); D.z.splice(at(n), 1); D.z.splice(D.z.indexOf(g), 0, x); },
      setFocusable(v) { can = v; if (!v && x.vis) below(n); }, blur() { if (x.vis) below(n); },
      hide() { x.vis = false; }, showInactive() { x.vis = true; }, focus() { D.act(n); }, destroy() { D.z.splice(at(n), 1); },
    };
  };
  return D;
}
const GAME = 'Majestic Multiplayer (v1.28.7)';
const stack = () => desk([{ n: 'панель задач', top: true, shell: true }, { n: 'виджет', top: true, shell: true }, { n: 'protocol', top: true }, { n: 'браузер' }, { n: GAME, id: 'window:7:0' }, { n: 'discord' }]);
const spare = (D) => () => { D.z.unshift({ n: 'пустое', vis: false }); return D.win('пустое'); };
const src = (D) => ({ getSources: async () => D.z.filter((x) => !x.shell).map((x) => ({ id: x.id || x.n, name: x.n })) });

(async () => {
  console.log('название окна игры:');
  for (const t of [GAME, 'Majestic Multiplayer', 'Grand Theft Auto V', 'Grand Theft Auto V Enhanced', 'RAGE Multiplayer']) ok(make.isGame(t), '«' + t + '» — игра');
  for (const t of ['Majestic Launcher', 'Grand Theft Auto V - YouTube - Brave', 'Majestic Multiplayer — форум', 'main.js - Hub', '', null]) ok(!make.isGame(t), '«' + t + '» — не игра');

  console.log('как было — для сравнения:');
  let D = stack(), w = D.win('protocol'); D.fg = GAME;
  w.setFocusable(false);
  ok(D.fg !== GAME, 'голый setFocusable(false) из игры выкидывает в «' + D.fg + '»');

  console.log('окно Protocol активно:');
  D = stack(); w = D.win('protocol'); D.fg = 'protocol';
  let G = make({ desktopCapturer: src(D), own: () => [w] });
  await G.look();
  ok(G.known(), 'игра найдена');
  ok(G.toGame(w) && D.fg === GAME, 'фокус — в игру: «' + D.fg + '»');
  ok(D.moved.join() === GAME, 'ни одно другое окно по дороге не активировано: ' + D.moved.join(', '));
  ok(!w.isFocusable() && w.isAlwaysOnTop() && w.isVisible(), 'окно на экране поверх игры, фокус больше не берёт');

  // настоящая Windows (16.12.2026): после moveAbove к чужому окну первая просьба «поверх всех» молча не выполняется,
  // повторная — тоже; помогает снять и поставить заново
  D = stack(); w = D.win('protocol'); D.fg = 'protocol';
  let deaf = false; const up = w.setAlwaysOnTop, above = w.moveAbove;
  w.moveAbove = (id) => { above(id); deaf = true; };
  w.setAlwaysOnTop = (v) => { if (!v) deaf = false; else if (deaf) return; up(v); };
  G = make({ desktopCapturer: src(D), own: () => [w] }); await G.look();
  ok(G.toGame(w) && w.isAlwaysOnTop() && D.fg === GAME, 'Windows не поставила окно «поверх всех» с первого раза — оно всё равно над игрой');

  D = stack(); w = D.win('protocol'); w.setAlwaysOnTop(false); D.fg = 'protocol';
  G = make({ desktopCapturer: src(D), own: () => [w] }); await G.look();
  G.toGame(w, true);
  ok(D.fg === GAME && w.isFocusable() && !w.isAlwaysOnTop() && D.z.findIndex((x) => x.n === GAME) < D.z.findIndex((x) => x.n === 'protocol'),
    '«Приоритетный вызов» второй раз: фокус в игре, Protocol — за ней и остаётся обычным окном');

  console.log('игры нет:');
  D = stack(); D.z = D.z.filter((x) => x.n !== GAME); w = D.win('protocol'); D.fg = 'protocol';
  G = make({ desktopCapturer: src(D), own: () => [w] }); await G.look();
  ok(!G.toGame(w) && D.fg === 'браузер', 'фокус — последнему обычному окну, не панели задач: «' + D.fg + '»');
  D = stack(); w = D.win('protocol'); D.fg = 'protocol';
  G = make({ desktopCapturer: src(D), own: () => [w] }); await G.look();
  D.z = D.z.filter((x) => x.n !== GAME);
  ok(!G.toGame(w) && D.fg === 'браузер' && w.isAlwaysOnTop() && !G.known(), 'игру закрыли, а номер помнился — то же самое, без ошибки');
  G = make({ desktopCapturer: { getSources: async () => { throw new Error('x'); } } });
  ok((await G.look()) === '', 'список окон не получен — не ошибка');
  // спросили Alt+Q, сидя в самом Protocol; рядом висит памятка
  D = desk([{ n: 'protocol', top: true }, { n: 'памятка', top: true }, { n: 'главное' }, { n: 'браузер' }]);
  w = D.win('protocol'); D.fg = 'protocol';
  const memo = D.win('памятка'), main = D.win('главное'); memo.isFocusable = () => false;
  G = make({ desktopCapturer: src(D), own: () => [w, memo, main] });
  G.focused(main); await G.look(); G.blurred(main); G.focused(w);
  G.toGame(w);
  ok(D.fg === 'главное', 'спрашивали из окна Protocol — фокус ему, а не памятке: «' + D.fg + '»');

  console.log('режим включили клавишей из игры:');
  D = stack(); w = D.win('protocol'); D.fg = GAME;
  G = make({ desktopCapturer: src(D), own: () => [w] });
  G.calm(w);
  ok(D.fg === GAME && !D.moved.length && !w.isFocusable() && w.isVisible(), 'фокус из игры не уходил ни на миг');
  let n = 0; const h = w.hide; w.hide = () => { n++; h(); };
  G.calm(w);
  ok(n === 0, 'уже нефокусируемое — не мигает');

  console.log('режим включили клавишей из другой программы (настройка включена):');
  D = stack(); D.fg = 'браузер';
  G = make({ desktopCapturer: src(D), own: () => [], spare: spare(D) });
  ok((await G.pull()) && D.fg === GAME && D.moved.join() === GAME, 'фокус — в игру, ничего другого по дороге: ' + D.moved.join(', '));
  ok(!D.z.some((x) => x.n === 'пустое'), 'вспомогательное окошко убрано');
  D.moved = []; await G.pull();
  ok(D.fg === GAME && !D.moved.length, 'уже в игре — фокус не моргнул');
  D.z.find((x) => x.n === GAME).id = 'window:8:0'; D.fg = 'discord';
  ok((await G.pull()) && D.fg === GAME, 'игру перезапустили, номер старый — нашлась заново');
  D.z = D.z.filter((x) => x.n !== GAME); D.fg = 'discord';
  ok(!(await G.pull()) && D.fg === 'discord' && !D.z.some((x) => x.n === 'пустое'), 'игры нет — фокус остаётся, где был');

  console.log('настройка выключена — туда, откуда пришли:');
  let clk = 1e6;
  D = desk([{ n: 'protocol', top: true }, { n: 'vscode' }, { n: GAME, id: 'window:7:0' }, { n: 'главное' }]);
  w = D.win('protocol'); const mw = D.win('главное');
  G = make({ desktopCapturer: src(D), own: () => [w, mw], now: () => clk });
  D.fg = 'protocol'; G.focused(w); await G.look();
  G.toBack(w);
  ok(D.fg === 'vscode' && D.moved.join() === 'vscode', 'вызвали из редактора, игра открыта — в редактор: ' + D.moved.join(', '));
  D.act(GAME); D.act('protocol'); D.moved = []; clk += 5000; w.setFocusable(true); D.fg = 'protocol'; G.focused(w); await G.look();
  G.toBack(w, true);
  ok(D.fg === GAME, 'вызвали из игры — в игру');
  D.act('главное'); D.fg = 'protocol'; clk += 5000; G.focused(mw); await G.look(); clk += 1000; G.blurred(mw); clk += 5; G.focused(w); await G.look();
  G.toBack(w, true);
  ok(D.fg === 'главное', 'вызвали из главного окна Protocol — в него');

  console.log('нагрузка:');
  let t = 1e6, calls = 0; D = stack();
  G = make({ desktopCapturer: { getSources: async () => { calls++; return []; } }, now: () => t });
  await Promise.all([G.look(), G.look()]); await G.look();
  ok(calls === 1, 'список окон — один раз на всех и не чаще раза в 3 с');
  t += 3001; await G.look(); ok(calls === 2, 'потом — снова');
  console.log(bad ? 'ПРОВАЛОВ: ' + bad : 'фокус в игру: всё в порядке');
  process.exit(bad ? 1 : 0);
})();

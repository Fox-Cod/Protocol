/**
 * Окно поверх игры появляется один раз, без лишнего кадра (system/soft_show.js):  npm run test:softshow
 * Окно подставное: сам кадр Windows рисует по-своему, здесь — что окно не остаётся невидимым ни при каком порядке действий.
 */
'use strict';
const { attach, HOLD } = require('../system/soft_show.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + m); if (!c) fails++; };
function make(o) {
  const w = { vis: false, op: o == null ? 1 : o, dead: false, min: false, log: [], h: {},
    show() { this.vis = true; this.log.push('show@' + this.op); }, showInactive() { this.vis = true; this.log.push('quiet@' + this.op); }, hide() { this.vis = false; },
    setOpacity(v) { if (this.dead) throw new Error('окна нет'); this.op = v; }, getOpacity() { return this.op; },
    isVisible() { return this.vis; }, isMinimized() { return this.min; }, isDestroyed() { return this.dead; }, on(n, f) { this.h[n] = f; } };
  attach(w); attach(w);
  return w;
}
(async () => {
  let w = make(); w.show();
  ok(w.log.join() === 'show@0' && w.getOpacity() === 1, 'показ — прозрачным, а спросили прозрачность — настоящая');
  w.show(); ok(w.log.join() === 'show@0,show@0', 'второй показ подряд ничего не ломает');
  await wait(HOLD + 40); ok(w.op === 1, 'через миг — видно');
  w.show(); ok(w.log[2] === 'show@1' && w.op === 1, 'уже на экране — не гаснет');
  w.hide(); w.showInactive(); w.hide(); ok(w.op === 1, 'спрятали сразу — прозрачность вернулась');
  w.showInactive(); await wait(HOLD + 40); ok(w.op === 1 && w.vis, 'показали снова — видно');
  w = make(0.95); w.showInactive(); w.setOpacity(0.6);
  ok(w.op === 0 && w.getOpacity() === 0.6, 'ползунок прозрачности в этот миг — запомнен');
  await wait(HOLD + 40); ok(w.op === 0.6, '…и применён');
  w.hide(); w._calm = true; w.showInactive(); ok(w.op === 0.6, 'служебный «спрятать и показать» («Фокус игры») окно не гасит');
  w = make(); w.show(); w.dead = true; w.h.closed(); await wait(HOLD + 40); ok(true, 'закрыли посреди показа — без ошибки');
  w = make(); w.min = true; w.show(); ok(w.op === 1, 'свёрнутое — как обычно');
  console.log(fails ? '\nпоказ окон: ПРОВАЛОВ ' + fails : '\nпоказ окон: всё в порядке'); process.exit(fails ? 1 : 0);
})();

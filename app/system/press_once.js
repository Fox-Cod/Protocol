'use strict';
// Одно нажатие глобальной клавиши — одно действие, сколько бы её ни держали (27.12.2026).
//
// Зажатое сочетание Windows присылает снова и снова: первый повтор через 0,25–1 с, дальше ~30 раз в секунду. Отпускания
// клавиши Electron не сообщает. Подержали клавишу этапа дольше полсекунды — отмечались несколько этапов подряд, памятка
// мигала, «Статья с экрана» открывала окно за окном. Селектор разбирается с этим сам (selectorHotkey), остальные — здесь.
//
// Повтор узнаётся по времени. Пришло вплотную к прошлому — это держат. Пришло через 0,1–1,1 с — может быть и повтором, и
// вторым нажатием: ждём GRACE. Следом ещё одно — держат; тишина — нажали сами, действие выполняется.
const NEAR = 110, HOLD = 250, FIRST = 1100, GRACE = 130;
const known = new WeakMap();
module.exports = function pressOnce(fn, clock) {
  if (known.has(fn)) return known.get(fn);
  const now = (clock && clock.now) || Date.now, set = (clock && clock.set) || setTimeout, clear = (clock && clock.clear) || clearTimeout;
  let last = -1e9, held = false, wait = null;
  const press = () => {
    const t = now(), gap = t - last;
    last = t;
    if (wait) { clear(wait); wait = null; held = true; return; }
    if (gap < (held ? HOLD : NEAR)) { held = true; return; }
    held = false;
    if (gap >= FIRST) { fn(); return; }
    wait = set(() => { wait = null; fn(); }, GRACE);
  };
  known.set(fn, press); known.set(press, press);
  return press;
};

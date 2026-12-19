/** «Субтитры игры» — сетка (subs_grid.js): куда встаёт окно, пока его тянут.   node test/subs_grid_test.js */
'use strict';
const G = require('../subs/subs_grid.js');
let n = 0, bad = 0;
const ok = (c, w) => { n++; if (!c) { bad++; console.log('  ПРОВАЛ  ' + w); } };
const on = (v, step) => Math.abs(v / step - Math.round(v / step)) * step <= 0.51;

// обычные экраны, 1366×768, масштаб 150 %, сверхширокий, второй монитор слева и выше
const SCREENS = [[0, 0, 1920, 1080], [0, 0, 1366, 768], [0, 0, 1707, 960], [0, 0, 3440, 1440], [0, 0, 2560, 1440], [-1920, -200, 1920, 1080]]
  .map((a) => ({ x: a[0], y: a[1], width: a[2], height: a[3] }));
for (const s of SCREENS) {
  const g = G.grid(s), N = s.width + '×' + s.height + (s.x ? ' слева' : '');
  ok(g.cols % 2 === 0 && g.rows % 2 === 0 && g.cw > 33 && g.cw < 47 && g.ch > 33 && g.ch < 47, N + ': середина экрана на линии, клетка около 40');
  const h = G.home(s);
  ok(on(h.x - s.x, g.cw) && on(h.x - s.x + h.width, g.cw) && Math.abs(h.x - s.x + h.width / 2 - s.width / 2) <= 1 && on(h.y - s.y + h.height, g.ch), N + ': место по умолчанию — по центру и на линиях');
  // окно не по клеткам: куда ни тяни — край или середина на линии, целиком на экране
  const W = 815, H = 187;
  let fine = true, inside = true, far = 0, centers = 0;
  for (let x = -200; x < s.width + 100; x += 13) for (let y = -150; y < s.height + 100; y += 29) {
    const m = G.move({ x: s.x + x, y: s.y + y, width: W, height: H }, s), l = m.x - s.x, b = m.y - s.y + H;
    if (m.hit.cx) { centers++; if (Math.abs(l + W / 2 - s.width / 2) > 1) fine = false; } else if (l > 0 && l + W < s.width && !on(m.hit.l ? l : l + W, g.cw)) fine = false;
    if (m.y > s.y && !on(b, g.ch)) fine = false;
    if (l < 0 || l + W > s.width || m.y < s.y || b > s.height) inside = false;
    if (x > 0 && x + W < s.width && y > 0 && y + H < s.height) far = Math.max(far, Math.abs(l - x), Math.abs(m.y - s.y - y));
  }
  ok(fine, N + ': край или середина — на линии'); ok(inside, N + ': окно не уходит за экран');
  ok(far <= 25, N + ': прилипание не уводит дальше полклетки (' + far + ')'); ok(centers > 0, N + ': середина экрана ловится');
  // размер: окно по центру остаётся по центру
  let mid = true, edges = true, min = true;
  for (let d = -900; d < 1500; d += 37) {
    const c = G.size(h, d, d / 3, s), r = G.size({ x: s.x + Math.round(2 * g.cw), y: h.y, width: 600, height: 180 }, d, d / 3, s);
    if (Math.abs(c.x - s.x + c.width / 2 - s.width / 2) > 1) mid = false;
    if (r.width < s.width && !on(r.x - s.x + r.width, g.cw)) edges = false;
    if (r.x !== s.x + Math.round(2 * g.cw)) edges = false;
    for (const q of [c, r]) if (q.width < G.MIN_W - 1 || q.height < G.MIN_H - 1 || q.width > s.width) min = false;
  }
  ok(mid, N + ': размер — окно по центру остаётся по центру'); ok(edges, N + ': размер — правый край на линии, левый на месте'); ok(min, N + ': размер — в пределах');
}
const s = SCREENS[0], f = G.size({ x: 80, y: 700, width: 600, height: 180 }, 33, 7, s, true);
ok(f.width === 633 && f.height === 187, 'Shift: размер без прилипания');

console.log(bad ? 'Провалов: ' + bad + ' из ' + n : 'Субтитры, сетка: все проверки пройдены (' + n + ')');
process.exit(bad ? 1 : 0);

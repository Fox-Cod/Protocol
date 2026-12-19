/**
 * subs_grid.js — сетка для окна субтитров (12.12.2026, просьба автора): куда встаёт окно, пока
 * его тянут. Без Electron; проверка — npm run test:subs.
 *
 * Клетка — около 40 px, столбцов и рядов чётное число: середина экрана всегда лежит на линии.
 * По горизонтали — середина экрана (если близко) или ближайшая линия левым либо правым краем;
 * по вертикали — нижним краем: на нём стоит текст.
 */
'use strict';
const CELL = 40, CENTER = 16;
const MIN_W = 320, MIN_H = 110;

// s — экран {x, y, width, height}
function grid(s) {
  const cols = Math.max(4, 2 * Math.round(s.width / CELL / 2)), rows = Math.max(4, 2 * Math.round(s.height / CELL / 2));
  return { cols, rows, cw: s.width / cols, ch: s.height / rows };
}
const near = (v, step) => Math.round(v / step) * step;

// r — место, куда тянут {x, y, width, height}. Возвращает {x, y} и что совпало (hit)
function move(r, s) {
  const g = grid(s), l = r.x - s.x, b = r.y - s.y + r.height;
  const hit = {};
  let x;
  if (Math.abs(l + r.width / 2 - s.width / 2) <= CENTER) { x = (s.width - r.width) / 2; hit.cx = true; } else {
    const dl = near(l, g.cw) - l, dr = near(l + r.width, g.cw) - (l + r.width);
    if (Math.abs(dl) <= Math.abs(dr)) { x = l + dl; hit.l = true; } else { x = l + dr; hit.r = true; }
    x = Math.max(0, Math.min(x, s.width - r.width));
  }
  const y = Math.max(0, Math.min(near(b, g.ch), s.height) - r.height);
  hit.b = true;
  return { x: Math.round(s.x + x), y: Math.round(s.y + y), hit };
}

// g0 — окно в начале жеста, dw/dh — сдвиг мыши. Окно по центру экрана остаётся по центру.
function size(g0, dw, dh, s, free) {
  const g = grid(s), centered = Math.abs(g0.x - s.x + g0.width / 2 - s.width / 2) <= 1.5;
  let w = g0.width + dw * (centered ? 2 : 1), h = g0.height + dh, x = g0.x;
  const hit = { b: true };
  if (!free) {
    const right = near((centered ? s.width / 2 + w / 2 : g0.x - s.x + w), g.cw);
    w = centered ? 2 * right - s.width : right - (g0.x - s.x);
    h = near(g0.y - s.y + h, g.ch) - (g0.y - s.y);
    while (w < MIN_W) w += centered ? 2 * g.cw : g.cw;
    while (h < MIN_H) h += g.ch;
  }
  w = Math.max(MIN_W, Math.min(w, s.width)); h = Math.max(MIN_H, Math.min(h, s.height));
  if (centered) { x = s.x + (s.width - w) / 2; hit.cx = true; hit.l = true; } hit.r = true;
  return { x: Math.round(x), y: g0.y, width: Math.round(w), height: Math.round(h), hit };
}

// место по умолчанию: внизу по центру, края — на линиях, две клетки от низа
function home(s) {
  const g = grid(s);
  let n = Math.round(820 / g.cw); if (n % 2) n++;
  n = Math.min(n, g.cols);
  const w = n * g.cw, h = 5 * g.ch;
  return { x: Math.round(s.x + (s.width - w) / 2), y: Math.round(s.y + s.height - 2 * g.ch - h), width: Math.round(w), height: Math.round(h) };
}

module.exports = { grid, move, size, home, MIN_W, MIN_H };

// Полоска «Фокус игры» у верхнего края экрана (16.12.2026, просьба автора). С 21.12.2026 — только у памятки: у заметок,
// Bodycam и Protocol свой знак в окне (чёрточка, focus_mark.js), у памятки на весь экран его нет. Кто зовёт — tabNow в main.js.
//
// Отдельное окошко 56×5 без страницы (BaseWindow + View): ни памяти на ещё одну вкладку Chromium, ни мыши, ни фокуса
// не берёт. Появляется точкой по центру и раздвигается в стороны, уходит — сдвигается обратно.
'use strict';
const W = 52, H = 4, EDGE = 1, IN = 480, OUT = 220, STEP = 15;
const BLUE = '#3d8bff', RIM = '#660A0A14';   // тонкий тёмный край (#AARRGGBB) — чтобы видеть и на светлой улице

/** created(w) — окно создано (например, скрыть его от записи). */
module.exports = function ({ BaseWindow, View, screen, created }) {
  let win = null, parts = [], want = false, level = 0, at = 0, timer = null;
  const live = () => !!win && !win.isDestroyed();

  function make() {
    const w = W + EDGE * 2, h = H + EDGE;
    win = new BaseWindow({ width: w, height: h, show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, thickFrame: false,
      resizable: false, movable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Protocol — фокус игры' });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true);
    const part = (color) => { const v = new View(); v.setBackgroundColor(color); win.contentView.addChildView(v); return v; };
    parts = [part(RIM), part(RIM), part(BLUE), part(BLUE)];
    level = 0; draw();
    if (created) created(win);
  }
  /** Ширина сейчас: level 0…1, плавно в начале и в конце (резкое начало съел бы показ окна). Обе стороны растут поровну, поэтому ширина чётная. */
  function draw() {
    const k = level * level * (3 - 2 * level), w = Math.round(W / 2 * k) * 2, x = EDGE + (W - w) / 2;
    // нижние углы срезаны на точку (setBorderRadius у View не рисует): каждый слой — широкая часть и ряд ниже, чуть уже
    const put = (v, dx, dy) => { const pw = Math.max(0, w + dx * 2); v.setBounds({ x: pw ? x - dx : x, y: 0, width: pw, height: pw ? dy : 0 }); };
    put(parts[0], w ? EDGE : 0, w ? H : 0); put(parts[1], 0, w ? H + EDGE : 0);
    put(parts[2], 0, w ? H - 1 : 0); put(parts[3], -1, w ? H : 0);
  }
  function place(near) {
    const b = screen.getDisplayMatching(near).bounds, w = W + EDGE * 2;
    win.setBounds({ x: Math.round(b.x + (b.width - w) / 2), y: b.y, width: w, height: H + EDGE });
  }
  function run() {
    clearTimeout(timer); timer = null;
    if (!live()) return;
    const now = Date.now(), dt = Math.min(50, now - at); at = now;      // по часам: таймер в Windows неровный
    level = want ? Math.min(1, level + dt / IN) : Math.max(0, level - dt / OUT);
    draw();
    if (want ? level < 1 : level > 0) timer = setTimeout(run, STEP);
    else if (!want) win.hide();
  }
  const go = () => { at = Date.now(); run(); };
  return {
    /** Насколько раздвинута, 0…1 (для проверок). */
    level: () => level,
    /** near — где окна Protocol (на том экране и полоска); null — убрать. */
    set(near) {
      want = !!near;
      if (!want) { if (live() && win.isVisible() && !timer) go(); return; }
      if (!live()) make();
      place(near);
      if (!win.isVisible()) win.showInactive();
      win.moveTop();
      if (level < 1 && !timer) go();
    },
    win: () => (live() ? win : null),
    destroy() { clearTimeout(timer); timer = null; if (live()) win.destroy(); win = null; },
  };
};

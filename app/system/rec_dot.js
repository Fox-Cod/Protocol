// Точка записи в правом верхнем углу экрана (24.12.2026): окна Bodycam нет, а микрофон включён — об этом что-то должно говорить.
// Красная — пишет, жёлтая — запускается или не слышит. Окошко без страницы (BaseWindow + View), мышь и фокус не берёт.
'use strict';
const D = 12, GAP = 14;
const COLORS = { rec: '#ff4d4d', warn: '#ffc264', boot: '#ffc264' }, RIM = '#8C0A0A14';
// круг — из прямоугольников: скругление у View на таком размере не рисуется
const rows = (d) => { const out = []; for (let y = 0; y < d / 2; y++) { const r = d / 2, w = 2 * Math.round(Math.sqrt(Math.max(0, r * r - (r - y - 0.5) * (r - y - 0.5)))); out.push({ y, w, h: d - 2 * y }); } return out; };

module.exports = function ({ BaseWindow, View, screen, created }) {
  let win = null, core = [], now = '';
  const live = () => !!win && !win.isDestroyed();
  function make() {
    win = new BaseWindow({ width: D, height: D, show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, thickFrame: false,
      resizable: false, movable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Protocol — идёт запись Bodycam' });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true);
    const put = (d, off, color) => rows(d).map((r) => { const v = new View(); v.setBackgroundColor(color); v.setBounds({ x: off + (d - r.w) / 2, y: off + r.y, width: r.w, height: r.h }); win.contentView.addChildView(v); return v; });
    put(D, 0, RIM);
    core = put(D - 2, 1, COLORS.rec);
    if (created) created(win);
  }
  return {
    /** kind — 'rec' | 'warn' | 'boot'; пусто — убрать. */
    set(kind) {
      if (!COLORS[kind]) { now = ''; if (live()) win.destroy(); win = null; return; }
      const first = !live();
      if (first) make();
      if (kind !== now) core.forEach((v) => v.setBackgroundColor(COLORS[kind]));
      now = kind;
      if (!first && win.isVisible()) return;
      const b = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds;
      win.setBounds({ x: b.x + b.width - D - GAP, y: b.y + GAP, width: D, height: D });
      win.showInactive();
      win.moveTop();
    },
    kind: () => now,
    win: () => (live() ? win : null),
  };
};

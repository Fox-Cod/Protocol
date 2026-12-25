/**
 * Окно поверх игры появляется один раз (24.12.2026, жалоба автора: «как будто 2–3 раза открывается на миг»).
 *
 * Windows сама проявляет показанное окно (~0,2 с), но начинает на кадр позже показа: у окна, которое уже рисовалось, на экран
 * успевал попасть готовый кадр, потом пустота, потом плавное появление (замер по кадрам, блокнот: целиком на 10-й мс, пусто на 16-й,
 * проявилось к 216-й). Выключить эту анимацию из Electron нечем, поэтому первые мгновения окно прозрачно целиком — лишний кадр не виден.
 *
 * attach(w) — на окно, один раз. Прозрачность, заданная тем временем, не теряется; спрятали раньше — возвращается сразу.
 */
'use strict';
const HOLD = 70;

function attach(w) {
  if (w._soft || w.isDestroyed()) return;
  w._soft = true;
  const show = w.show, quiet = w.showInactive, hide = w.hide, set = w.setOpacity, get = w.getOpacity;
  let t = null, want = 1;
  const end = () => { if (!t) return; clearTimeout(t); t = null; if (!w.isDestroyed()) set.call(w, want); };
  const soft = (f) => function () {
    // уже на экране, свёрнуто или это не показ человеку (game_focus.js, calm) — как обычно
    if (t || w._calm || w.isVisible() || w.isMinimized()) return f.call(w);
    want = get.call(w);
    set.call(w, 0);
    t = setTimeout(end, HOLD);
    return f.call(w);
  };
  w.show = soft(show);
  w.showInactive = soft(quiet);
  w.hide = function () { const r = hide.call(w); end(); return r; };
  w.setOpacity = function (v) { if (t) want = v; else set.call(w, v); };
  w.getOpacity = function () { return t ? want : get.call(w); };
  w.on('closed', () => { clearTimeout(t); t = null; });
}
module.exports = { attach, HOLD };

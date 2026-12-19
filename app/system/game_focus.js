// Фокус — обратно в игру, а не в случайное окно (12.12.2026, жалоба автора).
//
// У Electron на Windows setFocusable(false) и blur() кончаются одинаково: «активируй следующее видимое
// окно под этим» (NativeWindowViews::SetFocusable → HWNDMessageHandler::Deactivate) — даже когда окно
// Protocol и не было активным. Клавиша «Фокус игры», нажатая в игре, выкидывала из неё в браузер,
// Discord или панель задач — что лежало под Protocol, и ещё по разу за каждую заметку. Поэтому:
//  - toGame — окно активно: встать в стопке ровно над окном игры и только потом отдать активность —
//    «следующее под этим» и есть игра;
//  - toBack — то же, но туда, откуда человек пришёл (настройка «Возвращать фокус в игру» выключена);
//  - pull — активно чужое окно (редактор, Discord), а «Фокус игры» включили клавишей: фокус в игру;
//  - calm — окно не активно: прятать, менять и показывать без активации (у спрятанного окна Electron
//    соседа не зовёт) — фокус остаётся, где был.
// Окно игры ищется по названию, как в панели задач; сам процесс игры Protocol не трогает.
'use strict';

// Majestic называет окно игры «Majestic Multiplayer (v1.28.7)»; лаунчер — «Majestic Launcher».
// Название целиком: вкладка браузера «Grand Theft Auto V — YouTube» — не игра.
const TITLES = [/^Majestic Multiplayer( \(v?[\d.]+\))?$/i, /^Grand Theft Auto V( Enhanced| Legacy)?$/i, /^RAGE Multiplayer$/i];
const isGame = (name) => TITLES.some((r) => r.test(String(name || '').trim()));

/**
 * Вернуть окно «поверх всех». После moveAbove к чужому окну Windows иногда молча не выполняет первую просьбу,
 * и окно остаётся под игрой: заметка «пропадала», если в ней что-то сделали и включили «Фокус игры» (16.12.2026).
 * Повтор той же просьбы не помогает, снять и поставить заново — помогает.
 */
function raise(w) {
  w.setAlwaysOnTop(true, 'screen-saver');
  if (!w.isAlwaysOnTop()) { w.setAlwaysOnTop(false); w.setAlwaysOnTop(true, 'screen-saver'); }
}

/** own — () => окна Protocol (BrowserWindow[]); spare — () => пустое окошко 1×1 за экраном (для pull). */
module.exports = function ({ desktopCapturer, own, spare, now }) {
  const clock = now || Date.now;
  let id = '', order = [], at = 0, busy = null;
  let last = null, lastAt = 0, from = null;   // кто из своих потерял фокус последним; от кого из своих пришли

  /** Найти окно игры и порядок окон (в фоне, ~0,5 с): к возврату фокуса всё уже готово. */
  function look(force) {
    if (busy) return busy;
    if (!force && at && clock() - at < 3000) return Promise.resolve(id);
    busy = desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })
      .then((list) => { const g = (list || []).find((s) => isGame(s.name)); id = g ? g.id : ''; order = (list || []).map((s) => s.id); at = clock(); return id; },
        () => id)
      .finally(() => { busy = null; });
    return busy;
  }

  /** Окно Protocol потеряло / получило фокус (app: browser-window-blur / -focus). */
  function blurred(w) { last = w; lastAt = clock(); }
  function focused(w) {
    if (last && last !== w && clock() - lastAt < 150) { from = last; look(); return; }   // из своего же окна
    if (last === w && clock() - lastAt < 150) return;                                    // моргнуло
    from = null; order = []; look(true);
  }

  /**
   * Отдать активность окна w игре. Игры нет — туда, откуда пришли.
   * keep — окно остаётся фокусируемым (его просто убирают за игру).
   */
  function toGame(w, keep) { return give(w, keep, true); }
  /** …туда, откуда пришли: в своё окно или в верхнее чужое на тот миг. */
  function toBack(w, keep) { return give(w, keep, false); }
  function give(w, keep, game) {
    const mine = from && from !== w && !from.isDestroyed() && from.isVisible() && from.isFocusable() ? from : null;
    const top = w.isAlwaysOnTop();
    try {
      // из слоя «поверх всех» следующим оказалась бы панель задач или чужой виджет
      if (top) w.setAlwaysOnTop(false);
      if (game && id) { try { w.moveAbove(id); } catch (e) { order = order.filter((x) => x !== id); id = ''; at = 0; } }   // игру закрыли
      if (!game || !id) {
        const skip = (own ? own() : []).filter((o) => !o.isDestroyed()).map((o) => o.getMediaSourceId());
        for (const x of order) if (skip.indexOf(x) < 0) { try { w.moveAbove(x); break; } catch (e) {} }
      }
      if (keep) w.blur(); else w.setFocusable(false);
      if (mine && !(game && id)) mine.focus();
    } finally {
      if (top) raise(w);
    }
    return !!(game && id);
  }

  /** Активно чужое окно — фокус в игру. Уже в игре — ничего не меняется. Своих окон не трогаем. */
  async function pull() {
    for (let go = 0; go < 2; go++) {
      if (!id) await look(true);
      if (!id) return false;
      const w = spare();
      try { w.showInactive(); w.moveAbove(id); w.blur(); return true; }
      catch (e) { id = ''; }             // номер старый: игру перезапустили
      finally { w.destroy(); }
    }
    return false;
  }

  /** Окно не активно: больше не берёт фокус, а чужой фокус остаётся, где был. */
  function calm(w) {
    if (!w.isFocusable()) return;
    const seen = w.isVisible();
    if (seen) w.hide();
    w.setFocusable(false);
    if (seen) { w._calm = true; w.showInactive(); w._calm = false; }   // _calm — это не показ окна человеку
  }

  return { look, focused, blurred, toGame, toBack, pull, calm, known: () => !!id };
};
module.exports.isGame = isGame;
module.exports.raise = raise;

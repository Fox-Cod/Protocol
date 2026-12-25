'use strict';
// Селектор поверх игры (21.12.2026, идея автора): клавиша → круг действий посреди экрана, как колесо выбора в играх,
// но со своим видом. Два способа открыть (настройка, 24.12.2026): «Зажать» — на экране, пока держат клавишу или колёсико;
// «Нажать» — нажали, открылся, нажали ещё раз, закрылся. Действие — только щелчком (или цифрой): закрытие, как бы оно ни
// случилось, ничего не выполняет, где бы ни стояла мышь. В круге — Protocol, памятка, Bodycam и макросы человека.
//
// Отпускание клавиши сообщает и помощник рации (selectorHotkey в main.js) — на случай, если окно его не застало.
// «Отпустить» без перехвата клавиатуры: окно селектора забирает фокус, и отпускание клавиши приходит ему самому
// (before-input-event ниже). Перехват в обход игры не делаем (античит, см. app/CLAUDE.md, «Возврат фокуса»).
//
// Окно открывается БЕЗ фокуса (24.12.2026, жалоба автора «персонаж останавливается»): игра остаётся впереди, и бег не прерывается —
// цифры и Esc заняты глобально, отпускание клавиши сообщает помощник. Вперёд окно выходит (front), только когда мышь пошла к
// действию: щелчок игра прочла бы напрямую, и он был бы ударом. «Отпусканием» (cfg.pick) — щелчка нет, фокус не берётся вовсе.
//
// Окно на весь экран под курсором без 1 px снизу (полный экран Windows сочла бы полноэкранной программой, как у
// памятки): направление мыши считается от середины экрана, и мышь не должна выходить за окно.
//
// Главная опасность такого окна — оно прозрачное и ловит все щелчки. Упади или зависни страница, на экране
// осталось бы невидимое окно во весь экран, и игра перестала бы слушаться мыши. Поэтому (21.12.2026):
//  • окно показывается прозрачным (opacity 0) и становится видимым, только когда страница сообщила, что нарисовала
//    круг (selector-painted); не сообщила за ACK_MS — селектор прячется, окно уничтожается, следующее нажатие создаст новое;
//  • упала страница, не загрузилась, зависла — окно уничтожается; не загрузилась за LOAD_MS — тоже;
//  • заодно нет мигания прошлого круга: старый кадр спрятанного окна виден не бывает (opacity 0 до нового кадра);
//  • спрятанный селектор без дела IDLE_MS — окно уничтожается (~30 МБ памяти), следующее нажатие создаст его заново.

const ACK_MS = 900, LOAD_MS = 5000, IDLE_MS = Number(process.env.PROTOCOL_SELECTOR_IDLE) || 30 * 60 * 1000;   // переменная — для проверки. Было 5 минут: первое короткое нажатие после простоя пропадало, пока окно грузится

module.exports = function makeSelector(d) {
  const { BrowserWindow, ipcMain, screen, path, dir } = d;
  const note = (what, why) => { try { if (d.log) d.log(what, why); } catch (e) {} };
  let win = null;
  let ready = false;          // страница загружена — можно слать
  let pending = null;         // открыли до загрузки страницы
  let ackT = null, loadT = null, idleT = null, painted = false;
  let openedAt = 0;
  let writing = false, typed = false;   // вводят текст в Селекторе (windows/selector_pad.js): клавиши идут в поле
  let asked = false, isFront = false, onFront = null;   // просили выйти вперёд; вышли; кто этого ждёт

  const alive = () => !!win && !win.isDestroyed();
  const shown = () => alive() && win.isVisible();

  // Селектор на экране: помощник мыши забирает щелчки (иначе в игре это удар) и ставит курсор в середину круга
  let told = false;
  const tellShown = (mid) => { told = true; try { if (d.onShown) d.onShown(mid); } catch (e) { note('селектор: мышь', String(e && e.message || e)); } };
  const tellHidden = () => { if (!told) return; told = false; try { if (d.onHidden) d.onHidden(); } catch (e) {} };

  function drop(why) {
    tellHidden();
    clearTimeout(ackT); clearTimeout(loadT); clearTimeout(idleT);
    pending = null; ready = false; painted = false; writing = false;
    const w = win; win = null;
    if (why) note('селектор: окно пересоздаётся', why);
    if (w && !w.isDestroyed()) {
      try { if (w.isVisible() && w.isFocused()) d.leave(w); } catch (e) {}
      try { w.destroy(); } catch (e) {}
    }
  }

  function create() {
    win = new BrowserWindow({
      show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, opacity: 0,
      webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(dir, 'preload.js'), backgroundThrottling: false },
    });
    const w = win;
    w._ownFade = true;             // прозрачностью при показе управляет сам (system/soft_show.js не нужен)
    w.setAlwaysOnTop(true, 'screen-saver');
    ready = false;
    w.loadFile(path.join(dir, 'windows', 'selector.html')).catch(() => {});
    loadT = setTimeout(() => { if (win === w && !ready) drop('страница не загрузилась за ' + LOAD_MS / 1000 + ' с'); }, LOAD_MS);
    w.webContents.once('did-finish-load', () => {
      if (win !== w) return;
      clearTimeout(loadT);
      ready = true;
      if (pending) { const p = pending; pending = null; reveal(p); }
    });
    w.webContents.on('did-fail-load', (ev, code, desc, url, isMain) => { if (isMain !== false && win === w) drop('страница не загрузилась: ' + desc); });
    w.webContents.on('render-process-gone', (ev, det) => { if (win === w) drop('страница упала: ' + ((det && det.reason) || '?')); });
    w.on('unresponsive', () => { if (win === w) drop('страница зависла'); });
    // Все клавиши — через главный процесс: Alt+буква и Alt+цифра в окне без рамки Windows отдаёт системному меню
    // (оно «замораживает» окно), поэтому нажатия гасятся и уходят странице сообщением — и отпускание тоже:
    // зажатый селектор закрывается.
    w.webContents.on('before-input-event', (ev, input) => {
      if (input.key === 'F24') return;   // своё же пустое нажатие (reveal)
      if (writing && !input.alt && !/^(Alt|Escape)$/.test(input.key)) {
        // клавишу, которой ввод открыли, ещё держат: её автоповтор — не текст
        if (input.type === 'keyDown' && !input.isAutoRepeat) typed = true;
        if (typed || input.type !== 'keyDown') return;
      }
      ev.preventDefault();
      if (win !== w) return;
      w.webContents.send('selector-key', { type: input.type === 'keyUp' ? 'up' : 'down', key: input.key, code: input.code, repeat: !!input.isAutoRepeat, ctrl: !!input.control });
    });
    // Ушли в другое окно (Alt+Tab, щелчок по другому монитору) — селектор прячется сам
    // (первые мгновения — не в счёт: это потеря фокуса прошлого раза, если закрыли и тут же открыли)
    w.on('blur', () => { if (win === w && w.isVisible() && Date.now() - openedAt > 150) hide(false); });
    // Спрятали как угодно (действие прячет окно само, без hide()) — мышь, цифры и Esc сразу отдаются обратно. Без этого помощник
    // забирал щелчки во всей системе, пока Protocol не закроют (24.12.2026, «экран блокируется»)
    w.on('hide', () => { if (win === w && !w.isVisible()) tellHidden(); });   // событие приходит с опозданием: закрыли и тут же открыли — клавиши и мышь остаются у открытого
    w.on('closed', () => { if (win === w) { tellHidden(); win = null; ready = false; clearTimeout(ackT); clearTimeout(loadT); clearTimeout(idleT); } });
  }

  const cfgNow = () => { try { return d.cfg() || {}; } catch (e) { return {}; } };

  function place() {
    const cur = screen.getCursorScreenPoint(), disp = screen.getDisplayNearestPoint(cur);
    const b = disp.bounds;
    const t = { x: b.x, y: b.y, width: b.width, height: Math.max(200, b.height - 1) };
    const c = win.getBounds();
    if (c.x !== t.x || c.y !== t.y || c.width !== t.width || c.height !== t.height) win.setBounds(t);
    return { x: cur.x - t.x, y: cur.y - t.y };
  }

  function reveal(p) {
    if (!alive()) return;
    const w = win;
    clearTimeout(idleT);
    painted = false; writing = false;
    try { w.setOpacity(0); } catch (e) {}
    // после действия фокус отдан игре через setFocusable(false) (game_focus.js) — вернуть, иначе со второго раза окно не слышит клавиш
    try { if (!w.isFocusable()) { w.setFocusable(true); w.setSkipTaskbar(true); } } catch (e) {}
    const at = place();
    w.webContents.send('selector-open', Object.assign({ cur: at }, p));
    asked = false; isFront = false; onFront = null;
    openedAt = Date.now();
    w.showInactive();
    try { w.moveTop(); } catch (e) {}   // над памяткой и заметками: без активации окно остаётся, где было в стопке
    let mid = null;
    if (cfgNow().at !== 'cursor' || /^(bar|edge)$/.test(cfgNow().view)) {   // полоса и край — на своём месте, мышь тоже с середины
      const b = w.getBounds();
      mid = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
      try { if (screen.dipToScreenPoint) mid = screen.dipToScreenPoint(mid); } catch (e) {}
    }
    tellShown(mid);
    clearTimeout(ackT);
    ackT = setTimeout(() => { if (win === w && !painted) drop('страница не нарисовала круг за ' + ACK_MS + ' мс'); }, ACK_MS);
  }

  // Выйти вперёд игры — один раз за открытие
  function front() {
    if (!shown() || asked) return;
    asked = true;
    // После погашенного нажатия (цифра, Esc прошлого раза) Chromium молчит об отпусканиях до следующего нажатия — и «отпустили клавишу»
    // не дошло бы. Пустое нажатие, только этому окну, снимает молчание
    try { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F24' }); } catch (e) {}
    try { win.focus(); win.webContents.focus(); } catch (e) {}
    try { if (d.toFront) d.toFront(win); } catch (e) { note('селектор: вперёд', String(e && e.message || e)); }
  }
  // помощник мыши: вышло или нет — ждать больше нечего
  function fronted(ok) { isFront = !!ok; const f = onFront; onFront = null; if (f) f(); }

  function itemsNow() {
    try { const a = d.items(); return Array.isArray(a) ? a : []; } catch (e) { note('селектор: список действий', String(e && e.message || e)); return []; }
  }

  // Нажатие клавиши селектора. Закрыт — открыть. Открыт — странице: она знает, держат ли клавишу (отпускание ей
  // приходит), и решает сама: держат — это автоповтор Windows, ничего; отпускали — закрыть.
  // sure — точно новое нажатие, не автоповтор (колёсико: о каждом нажатии сообщает помощник).
  function press(sure) {
    if (!shown()) {
      const items = itemsNow();
      if (!items.length) return;
      let key = '';
      try { key = d.key() || ''; } catch (e) {}
      let scene = null;
      try { scene = d.sceneNow ? d.sceneNow() : null; } catch (e) {}
      const p = { items, key, cfg: cfgNow(), scene };
      if (!alive()) { try { create(); } catch (e) { note('селектор: окно не создалось', String(e && e.message || e)); drop(); return; } }
      if (ready) reveal(p); else pending = p;
      return;
    }
    // Окно без фокуса (Windows не дала его взять) не слышит ни отпускания, ни Esc: тогда второе нажатие — всегда
    // закрыть, иначе селектор мог бы остаться на экране, а мышь у игры — до него не добраться
    win.webContents.send('selector-press', { force: !!sure || !win.isFocused() });
  }

  // Колёсико мыши (system/mouse_hold.js) отпустили. «Зажать» — закрыть (окно ещё грузится — не открывать), «Нажать» — ничего.
  function release() {
    if (cfgNow().mode === 'press') return;
    if (pending) { pending = null; return; }
    if (shown()) win.webContents.send('selector-release');
  }
  // Где курсор, пока колёсико зажато (физические точки экрана — от помощника). Окну, взявшему фокус посреди
  // зажатой кнопки, Windows может не слать движения: кнопку «держит» игра. Тогда выбор идёт по этим точкам.
  function moveTo(x, y) { point('selector-move', x, y); }
  // щелчок левой при зажатом колёсике — оттуда же; окно могло увидеть его и само, второй раз страница не выполнит
  function clickAt(x, y) { point('selector-click', x, y); }
  function point(ch, x, y) {
    if (!shown()) return;
    let p = { x, y };
    try { if (screen.screenToDipPoint) p = screen.screenToDipPoint(p); } catch (e) {}
    const b = win.getBounds();
    win.webContents.send(ch, { x: Math.round(p.x - b.x), y: Math.round(p.y - b.y) });
  }

  function hide(toGame) {
    writing = false;
    clearTimeout(ackT);
    pending = null;
    tellHidden();
    if (!alive()) return;
    const w = win;
    if (w.isVisible()) {
      try { if (toGame && w.isFocused()) d.leave(w); } catch (e) {}
      try { w.setOpacity(0); } catch (e) {}
      w.hide();
    }
    clearTimeout(idleT);
    idleT = setTimeout(() => { if (win === w && !w.isVisible()) drop(); }, IDLE_MS);
  }

  const mine = (e) => alive() && e.sender === win.webContents;
  ipcMain.on('selector-painted', (e) => {
    if (!mine(e) || !win.isVisible()) return;
    painted = true; clearTimeout(ackT);
    try { win.setOpacity(1); } catch (err) {}
  });
  ipcMain.on('selector-close', (e) => { if (mine(e)) hide(true); });
  ipcMain.on('selector-write', (e) => {
    if (!mine(e) || !win.isVisible()) return;
    if (!writing) { writing = true; typed = false; try { if (d.onWrite) d.onWrite(); } catch (err) { note('селектор: ввод', String(err && err.message || err)); } }
    if (!win.isFocused()) { asked = false; front(); }
  });
  ipcMain.on('selector-note', (e, n) => {
    if (!mine(e) || !shown()) return;
    tellHidden();
    try { d.note(n && typeof n === 'object' ? n : {}, win); } catch (err) { note('селектор: заметка', String(err && err.message || err)); }
    if (shown()) hide(true);
  });
  ipcMain.on('selector-copy', (e, t) => { if (mine(e) && typeof t === 'string' && t) d.copy(t.slice(0, 200)); });
  ipcMain.on('selector-aim', (e) => { if (mine(e)) front(); });
  ipcMain.on('selector-run', (e, id) => {
    if (!mine(e) || typeof id !== 'string') return;
    // Protocol, Быстрый ИИ, заметка — в них печатают: Windows отдаст им фокус, только если Protocol уже впереди
    if (d.takes && d.takes(id) && !isFront && shown()) {
      const w = win;
      let done = false;
      const go = () => { if (done) return; done = true; clearTimeout(t); onFront = null; if (win === w) exec(id); };
      const t = setTimeout(go, 250);
      onFront = go; front();
      return;
    }
    exec(id);
  });
  function exec(id) {
    if (!shown()) return;
    const it = itemsNow().find((x) => x.id === id);
    if (!it || it.off) { hide(true); return; }
    tellHidden();   // до действия: макрос занимает Esc для отмены, и освобождать его потом нельзя
    try { d.run(id, win); } catch (err) { note('селектор: действие «' + id + '»', String(err && err.message || err)); }
    if (shown()) hide(true);   // действие упало, не убрав селектор, — убрать: невидимым и мешающим он не остаётся
  }

  // клавиша, пришедшая мимо окна (глобальные цифры и Esc в main.js)
  function key(k) { if (shown()) win.webContents.send('selector-key', { type: 'down', key: k.key, code: k.code, repeat: false, ctrl: !!k.ctrl }); }

  // запись Bodycam идёт, пока Селектор открыт: этап и сроки в середине — свежие
  function scene(s) { if (shown()) win.webContents.send('selector-scene', s); }

  return {
    press,
    front,
    fronted,
    scene,
    key,
    release,
    moveTo,
    clickAt,
    hide: () => hide(false),
    close: () => hide(true),
    shown,
    busy: () => !!pending || shown(),   // открыт или вот-вот откроется
    win: () => (alive() ? win : null),
    destroy: () => drop(),
    _drop: drop,
  };
};

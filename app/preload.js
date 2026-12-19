const { contextBridge, ipcRenderer } = require('electron');

// Каждая запись в localStorage любого нашего окна — сигнал главному процессу сбросить её на диск (system/safe_write.js).
// Здесь, а не в страницах: preload один на все окна, и новое окно не забудется. Записи одного шага — один сигнал.
try {
  let told = false;
  const tell = () => { if (!told) { told = true; Promise.resolve().then(() => { told = false; ipcRenderer.send('storage-written'); }); } };
  contextBridge.executeInMainWorld({
    func: (tell) => {
      ['setItem', 'removeItem', 'clear'].forEach((k) => {
        const own = Storage.prototype[k];
        Storage.prototype[k] = function () { const r = own.apply(this, arguments); if (this === window.localStorage) tell(); return r; };
      });
    },
    args: [tell],
  });
} catch (e) {}

// API главного окна
contextBridge.exposeInMainWorld('winAPI', {
  minimize: () => ipcRenderer.send('win-minimize'),
  close:    () => ipcRenderer.send('win-close'),
  setTop:   (v) => ipcRenderer.send('win-top', v),
  setNoFocus: (v) => ipcRenderer.send('win-nofocus', v),
  getNoFocus: () => ipcRenderer.invoke('get-nofocus'),
  summon: () => ipcRenderer.send('win-summon'),
  openAiOverlay: () => ipcRenderer.send('ai-overlay-open'),
  setMouseThrough: (v) => ipcRenderer.send('win-mouse-through', v),
  setOverlayHotkey: (accel) => ipcRenderer.send('set-overlay-hotkey', accel),
  openDevTools: () => ipcRenderer.send('open-devtools'),
  resetWindow: () => ipcRenderer.send('reset-app-state'),
  setPrivacy: (obj) => ipcRenderer.send('set-privacy', obj),
  statsPreview: () => ipcRenderer.invoke('stats-preview'),
  setHotkeys: (map) => ipcRenderer.send('set-hotkeys', map),
  // Обновление базы законов
  dataCheckUpdate: () => ipcRenderer.invoke('data-check-update'),
  dataDownload: (opts) => ipcRenderer.invoke('data-download', opts),
  dataReadLocal: (file) => ipcRenderer.invoke('data-read-local', file),
  dataReadBundled: (file) => ipcRenderer.invoke('data-read-bundled', file),
  onDataProgress: (cb) => ipcRenderer.on('data-download-progress', (e, p) => cb(p || {})),
  // Bodycam (разбор сцены): служба распознавания речи (локальная, не входит в сборку)
  voiceMeaning: () => ipcRenderer.invoke('voice-meaning'),
  searchMeaning: () => ipcRenderer.invoke('search-meaning'),
  voiceAvailable: () => ipcRenderer.invoke('voice-available'),
  voiceStart: (opts) => ipcRenderer.invoke('voice-start', opts || {}),
  voiceStop: () => ipcRenderer.invoke('voice-stop'),
  voiceSplit: (v) => ipcRenderer.invoke('voice-split', v),
  // знакомые голоса напарников: запомнить после сцены, список, забыть
  voiceLearn: (list) => ipcRenderer.invoke('voice-learn', list || []),
  voiceKnownList: () => ipcRenderer.invoke('voice-known-list'),
  voiceKnownForget: (id) => ipcRenderer.invoke('voice-known-forget', id),
  onVoiceEvent: (cb) => ipcRenderer.on('voice-event', (e, p) => cb(p || {})),
  setStageHotkeys: (map) => ipcRenderer.invoke('set-stage-hotkeys', map || {}),
  // голосовой вопрос в Быстром ИИ: клавиша или null — выключить (микрофон закрыт всем окнам)
  setVoiceAskHotkey: (accel) => ipcRenderer.invoke('set-voiceask-hotkey', accel || null),
  // «Статья с экрана»: клавиша; распознанный текст приходит сюда за поиском статей
  setScreenPickHotkey: (accel) => ipcRenderer.invoke('set-screenpick-hotkey', accel || null),
  // Памятка офицера: окно поверх игры (open(false) — спрятать), готовая сводка, действия из окна
  subsToggle: (on) => ipcRenderer.send('subs-toggle', on == null ? null : !!on),
  setSubsLaws: (d) => ipcRenderer.send('subs-laws', d || null),
  onBodycamInstalled: (cb) => ipcRenderer.on('bodycam-installed', (e, d) => cb(d || {})),
  onSubsState: (cb) => ipcRenderer.on('subs-state', (e, d) => cb(d || {})),
  openMemo: (on) => ipcRenderer.send('memo-open', on !== false),
  setMemoData: (d) => ipcRenderer.send('memo-data', d || null),
  onMemoAction: (cb) => ipcRenderer.on('memo-action', (e, a) => cb(a || {})),
  onMemoShown: (cb) => ipcRenderer.on('memo-shown', (e, v) => cb(!!v)),
  // назначение горячей клавиши: Alt+буква и занятые Protocol сочетания приходят отсюда
  hotkeyCapture: (on) => ipcRenderer.send('hotkey-capture', !!on),
  // Сцена на двоих: комната по коду; через неё — только факты сцены (этапы, сроки, режим)
  duoJoin: (o) => ipcRenderer.invoke('duo-join', o || {}),
  duoLeave: () => ipcRenderer.send('duo-leave'),
  duoSend: (msg) => ipcRenderer.send('duo-send', msg),
  onDuoEvent: (cb) => ipcRenderer.on('duo-event', (e, x) => cb(x || {})),
  onHotkeyCaptured: (cb) => ipcRenderer.on('hotkey-captured', (e, d) => cb(d || {})),
  onScreenText: (cb) => ipcRenderer.on('screen-text', (e, q) => cb(q || {})),
  screenTextResult: (r) => ipcRenderer.send('screen-text-result', r),
  voiceInfo: () => ipcRenderer.invoke('voice-info'),
  voiceModels: () => ipcRenderer.invoke('voice-models'),
  onVoiceDownload: (cb) => ipcRenderer.on('voice-download', (e, p) => cb(p || null)),
  // установка Bodycam из вкладки
  bodycamStatus: () => ipcRenderer.invoke('bodycam-status'),
  bodycamInstall: (opts) => ipcRenderer.invoke('bodycam-install', opts || {}),
  bodycamDrop: (what) => ipcRenderer.invoke('bodycam-drop', what),
  bodycamCancel: () => ipcRenderer.invoke('bodycam-cancel'),
  bodycamAddModel: (id) => ipcRenderer.invoke('bodycam-add-model', id),
  bodycamRemove: () => ipcRenderer.invoke('bodycam-remove'),
  bodycamChooseDir: (reset) => ipcRenderer.invoke('bodycam-choose-dir', !!reset),
  bodycamVideoPick: () => ipcRenderer.invoke('bodycam-video-pick'),
  onBodycamProgress: (cb) => ipcRenderer.on('bodycam-progress', (e, p) => cb(p || null)),
  voiceModelDelete: (what) => ipcRenderer.invoke('voice-model-delete', what),
  onSceneStage: (cb) => ipcRenderer.on('scene-stage', (e, dir) => cb(dir)),
  onSceneStop: (cb) => ipcRenderer.on('scene-stop', () => cb()),
  // Окно разбора поверх игры: сводку шлём туда, решения офицера получаем обратно
  sceneOpen: () => ipcRenderer.send('scene-open'),
  sceneClose: () => ipcRenderer.send('scene-close'),
  scenePush: (data) => ipcRenderer.send('scene-push', data),
  onSceneAction: (cb) => ipcRenderer.on('scene-action', (e, a) => cb(a || {})),
  createSticker: (text) => ipcRenderer.send('create-sticker', text),
  openExternal: (url) => ipcRenderer.send('open-external', url),
  openUserData: () => ipcRenderer.send('open-user-data'),
  // «Быстрый запуск» (кэш распаковки Protocol.exe): {active, enabled, pending, size, current}
  fastStartInfo: () => ipcRenderer.invoke('fast-start-info'),
  fastStartSet: (on) => ipcRenderer.invoke('fast-start-set', !!on),
  fastStartClear: () => ipcRenderer.invoke('fast-start-clear'),
  // «Отчёт о проблеме»: текст собирает main.js, окно только показывает
  diagReport: (ui) => ipcRenderer.invoke('diag-report', ui || {}),
  diagSave: (text) => ipcRenderer.invoke('diag-save', String(text || '')),
  openDataDir: () => ipcRenderer.send('open-data-dir'),
  setFocusBack: (on) => ipcRenderer.send('set-focus-back', !!on),
  createStickerWith: (text, opts) => ipcRenderer.send('create-sticker-with', { text, ...(opts || {}) }),
  onAddFavoriteNote: (cb) => ipcRenderer.on('add-favorite-note', (e, data) => cb(data || {})),
  onNoFocusRestored: (cb) => ipcRenderer.on('nofocus-restored', (e, v) => cb(!!v)),
  onUpdateAvailable: (cb) => ipcRenderer.on('update-available', (e, info) => cb(info || {})),
  openReleasePage: (url) => ipcRenderer.send('open-release-page', url),
  // Автообновление приложения
  updateDownload: () => ipcRenderer.invoke('update-download'),
  updateInstall: (arg) => ipcRenderer.invoke('update-install', arg),
  onUpdateProgress: (cb) => ipcRenderer.on('update-download-progress', (e, p) => cb(p || {})),
  // Ручная проверка обновлений: шлём запрос и слушаем результат
  checkUpdate: () => ipcRenderer.send('check-update'),
  onUpdateCheckResult: (cb) => ipcRenderer.on('update-check-result', (e, res) => cb(res || {})),
  // Глобальные горячие клавиши (из main): передаём колбэку имя действия.
  // hk-proc, hk-calc и hk-nofocus main давно не шлёт — фокус переключает
  // сам main (toggleFocusMode), калькулятора и «процедуры» больше нет.
  onHotkey: (cb) => {
    ipcRenderer.on('hk-fav', () => cb('fav'));
    ipcRenderer.on('hk-class', () => cb('class'));
  },
});

// API быстрого ИИ-оверлея
contextBridge.exposeInMainWorld('overlayAPI', {
  onFocus: (cb) => ipcRenderer.on('ai-overlay-focus', (e, key) => cb(key || '')),
  hide:  () => ipcRenderer.send('ai-overlay-hide'),
  close: () => ipcRenderer.send('ai-overlay-close'),
  setOpacity: (v) => ipcRenderer.send('ai-overlay-opacity', v),
  ask: (question) => ipcRenderer.send('overlay-ask', question),
  // мгновенный поиск по базе — без ИИ
  search: (q) => ipcRenderer.send('overlay-search', q),
  onSearchResult: (cb) => ipcRenderer.on('overlay-search-result', (e, r) => cb(r || {})),
  onAskResult: (cb) => ipcRenderer.on('overlay-ask-result', (e, r) => cb(r || {})),
  fit: (h) => ipcRenderer.send('ai-overlay-fit', h),
  openRef: (ref) => ipcRenderer.send('ai-overlay-ref', ref),
  returnFocus: () => ipcRenderer.send('ai-overlay-return-focus'),
  wantFocus: () => ipcRenderer.send('ai-overlay-want-focus'),
  onAway: (cb) => ipcRenderer.on('ai-overlay-away', (e, key) => cb(key || '')),
  // голосовой вопрос: клавиша из игры → слушать одну фразу; распознаёт служба Bodycam
  onListen: (cb) => ipcRenderer.on('ai-overlay-listen', (e, key) => cb(key || '')),
  onListenStop: (cb) => ipcRenderer.on('ai-overlay-listen-stop', () => cb()),
  onVoiceKey: (cb) => ipcRenderer.on('ai-overlay-voicekey', (e, key) => cb(key || '')),
  listening: (on) => ipcRenderer.send('ai-overlay-listening', !!on),
  dictateWarm: () => ipcRenderer.invoke('voice-dictate-warm'),
  dictate: (pcm) => ipcRenderer.invoke('voice-dictate', pcm),
  // «Плохой ответ» (01.12.2026): отправить автору последний вопрос и ответ — отправляет
  // главное окно (оно помнит вопрос, ответ и тип), сюда приходит итог
  feedback: () => ipcRenderer.send('overlay-feedback'),
  onFeedbackDone: (cb) => ipcRenderer.on('overlay-feedback-done', (e, r) => cb(r || {})),
});
// Мост в главном окне: принять запрос от оверлея и вернуть ответ ИИ
contextBridge.exposeInMainWorld('overlayBridge', {
  onQuery: (cb) => ipcRenderer.on('ai-overlay-query', (e, q) => cb(q)),
  answer: (result) => ipcRenderer.send('overlay-ask-answer', result),
  onSearch: (cb) => ipcRenderer.on('ai-overlay-search', (e, q) => cb(q || {})),
  searchAnswer: (r) => ipcRenderer.send('overlay-search-answer', r),
  onFeedback: (cb) => ipcRenderer.on('ai-overlay-feedback', () => cb()),
  feedbackDone: (r) => ipcRenderer.send('overlay-feedback-done', r),
});

// API окна «Статья с экрана» (screen-pick.html)
contextBridge.exposeInMainWorld('pickAPI', {
  onImage: (cb) => ipcRenderer.on('pick-image', (e, d) => cb(d || {})),
  ocr: (rect) => ipcRenderer.invoke('pick-ocr', rect || null),
  open: (ref) => ipcRenderer.send('pick-open', String(ref || '')),
  close: () => ipcRenderer.send('pick-close'),
});

// API окна «Субтитры игры» (subs.html)
contextBridge.exposeInMainWorld('subsAPI', {
  ready: () => ipcRenderer.send('subs-ready'),
  onItems: (cb) => ipcRenderer.on('subs-items', (e, d) => cb(d || [])),
  onState: (cb) => ipcRenderer.on('subs-state', (e, d) => cb(d || {})),
  onNoFocus: (cb) => ipcRenderer.on('subs-nofocus', (e, v) => cb(!!v)),
  close: () => ipcRenderer.send('subs-toggle', false),
  onLaws: (cb) => ipcRenderer.on('subs-laws', (e, d) => cb(d || null)),
  ref: (t) => ipcRenderer.send('subs-ref', String(t || '')),
  install: () => ipcRenderer.send('subs-install'),
  cancelInstall: () => ipcRenderer.send('subs-cancel'),
  source: (v) => ipcRenderer.send('subs-source', v === 'pc' ? 'pc' : 'game'),
  mouseThrough: (on) => ipcRenderer.send('subs-through', !!on),
  // free — с Shift: мимо сетки; end — жест кончился, сетку убрать
  move: (dx, dy, begin, free) => ipcRenderer.send('subs-move', { dx, dy, begin: !!begin, free: !!free }),
  resize: (dw, dh, begin, free) => ipcRenderer.send('subs-resize', { dw, dh, begin: !!begin, free: !!free }),
  end: () => ipcRenderer.send('subs-end'),
  home: () => ipcRenderer.send('subs-home'),
  grid: (on) => ipcRenderer.send('subs-grid', !!on),
  // окно самой сетки (subs-grid.html)
  onGrid: (cb) => ipcRenderer.on('subs-grid-data', (e, d) => cb(d || null)),
  gridReady: () => ipcRenderer.send('subs-grid-ready'),
});

// API окна разбора сцены (scene-overlay.html)
contextBridge.exposeInMainWorld('sceneAPI', {
  onScene: (cb) => ipcRenderer.on('scene-data', (e, d) => cb(d || null)),
  // «Текст по словам»: фразы, которые ещё звучат, — прямо от службы, мимо разбора сцены
  onItems: (cb) => ipcRenderer.on('scene-items', (e, items) => cb(Array.isArray(items) ? items : [])),
  live: (on) => ipcRenderer.send('scene-live', !!on),
  ready: () => ipcRenderer.send('scene-ready'),
  act: (a) => ipcRenderer.send('scene-action', a),
  close: () => ipcRenderer.send('scene-close'),
  setOpacity: (v) => ipcRenderer.send('scene-opacity', v),
  mouseThrough: (on) => ipcRenderer.send('scene-mouse-through', on),
  // «Фокус игры»: окно целиком сквозное, кнопки прячутся
  onNoFocus: (cb) => ipcRenderer.on('scene-nofocus', (e, v) => cb(!!v)),
  // смещение мыши от начала жеста; begin — первое событие жеста
  move: (dx, dy, begin) => ipcRenderer.send('scene-move', { dx, dy, begin: !!begin }),
  resize: (dw, dh, begin) => ipcRenderer.send('scene-resize', { dw, dh, begin: !!begin }),
});

// API окна «Памятка офицера» (memo.html)
contextBridge.exposeInMainWorld('memoAPI', {
  onData: (cb) => ipcRenderer.on('memo-data', (e, d) => cb(d || null)),
  onNoFocus: (cb) => ipcRenderer.on('memo-nofocus', (e, v) => cb(!!v)),
  ready: () => ipcRenderer.send('memo-ready'),
  painted: () => ipcRenderer.send('memo-painted'),       // карточки на местах — окно можно показывать
  hide: () => ipcRenderer.send('memo-hide'),
  act: (a) => ipcRenderer.send('memo-act', a || {}),
  wantFocus: () => ipcRenderer.send('memo-want-focus'),
  releaseFocus: () => ipcRenderer.send('memo-release-focus'),
  openRef: (ref) => ipcRenderer.send('memo-ref', String(ref || '')),
  move: (dx, dy, begin) => ipcRenderer.send('memo-move', { dx, dy, begin: !!begin }),
  resize: (dw, dh, begin) => ipcRenderer.send('memo-resize', { dw, dh, begin: !!begin }),
  copy: (t) => ipcRenderer.send('memo-copy', String(t || '')),
  // «На весь экран»: окно во весь экран, карточки лежат где угодно, пустое место пропускает мышь в игру
  hud: (on) => ipcRenderer.send('memo-hud', !!on),
  onHud: (cb) => ipcRenderer.on('memo-hud', (e, v) => cb(!!v)),
  through: (on) => ipcRenderer.send('memo-through', !!on),
});

// API окна-стикера
contextBridge.exposeInMainWorld('stickerAPI', {
  onInit: (cb) => ipcRenderer.on('sticker-init', (e, data) => cb(data || {})),
  // Режим «Фокус игры»: заметка стала сквозной для мыши — красим рамку
  onNoFocus: (cb) => ipcRenderer.on('sticker-nofocus', (e, v) => cb(!!v)),
  onText: (cb) => ipcRenderer.on('sticker-init', (e, data) => cb((data && data.text) || '')),
  update: (patch) => ipcRenderer.send('sticker-update', patch),
  favorite: (payload) => ipcRenderer.send('sticker-favorite', payload),
  // перенос за полоску между заголовком и текстом: сдвиг мыши от начала жеста
  move: (dx, dy, begin) => ipcRenderer.send('sticker-move', { dx, dy, begin: !!begin }),
  close:  () => ipcRenderer.send('sticker-close'),
});

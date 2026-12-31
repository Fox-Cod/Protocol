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
  winWide: (on) => ipcRenderer.invoke('win-wide', !!on),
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
  statsOffNow: () => { try { return ipcRenderer.sendSync('stats-off') === true; } catch (e) { return false; } },
  netOffNow: () => { try { return ipcRenderer.sendSync('net-off') === true; } catch (e) { return false; } },   // нужен до первого запроса окна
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
  // чат и уведомления игры с экрана — для этапов Bodycam (system/game_eyes.js)
  gameEyes: (o) => ipcRenderer.send('game-eyes-set', o || false),   // { every, what, big } — читать, false — нет
  onGameEyes: (cb) => ipcRenderer.on('game-eyes', (e, m) => cb(m || {})),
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
  // вид и поведение Селектора (24.12.2026): ui/selector_look.js
  setSelectorCfg: (c) => ipcRenderer.send('set-selector-cfg', c || null),
  setSelectorItems: (ids) => ipcRenderer.send('set-selector-items', Array.isArray(ids) ? ids : null),
  // Памятка офицера: окно поверх игры (open(false) — спрятать), готовая сводка, действия из окна
  subsToggle: (on) => ipcRenderer.send('subs-toggle', on == null ? null : !!on),
  setSubsLaws: (d) => ipcRenderer.send('subs-laws', d || null),
  onBodycamInstalled: (cb) => ipcRenderer.on('bodycam-installed', (e, d) => cb(d || {})),
  onSubsState: (cb) => ipcRenderer.on('subs-state', (e, d) => cb(d || {})),
  // «Разговор ИИ»: слушать игру без окна субтитров; услышанное; состояние — окну Alt+Q
  talkListen: (on) => ipcRenderer.invoke('talk-listen', !!on),
  onTalkHeard: (cb) => ipcRenderer.on('talk-heard', (e, u) => cb(u || {})),
  talkStatus: (s) => ipcRenderer.send('talk-status', s || {}),
  openMemo: (on) => ipcRenderer.send('memo-open', on !== false),
  setMemoData: (d) => ipcRenderer.send('memo-data', d || null),
  onMemoAction: (cb) => ipcRenderer.on('memo-action', (e, a) => cb(a || {})),
  onMemoShown: (cb) => ipcRenderer.on('memo-shown', (e, v) => cb(!!v)),
  // назначение горячей клавиши: Alt+буква и занятые Protocol сочетания приходят отсюда
  hotkeyCapture: (on) => ipcRenderer.send('hotkey-capture', !!on),
  // клавиши, которые не дала занять другая программа: { действие: { want, got? } } — после каждой смены клавиш
  onHotkeysBusy: (cb) => ipcRenderer.on('hotkeys-busy', (e, m) => cb(m || {})),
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
  bodycamRemove: (o) => ipcRenderer.invoke('bodycam-remove', o && o.forget ? { forget: true } : undefined),
  bodycamChooseDir: (reset) => ipcRenderer.invoke('bodycam-choose-dir', !!reset),
  bodycamVideoPick: () => ipcRenderer.invoke('bodycam-video-pick'),
  recordShow: (o) => ipcRenderer.invoke('record-show', o || {}),
  // OBS вместе с Bodycam (system/obs_link.js)
  obsRun: (on) => ipcRenderer.send('obs-run', !!on),
  obsCheck: (o) => ipcRenderer.invoke('obs-check', o || {}),
  obsInfo: () => ipcRenderer.invoke('obs-info'),
  onObsState: (cb) => ipcRenderer.on('obs-state', (e, p) => cb(p || {})),
  recordFind: (o) => ipcRenderer.invoke('record-find', o || {}),
  // раздел «Видео» (video/video_main.js)
  videoOpen: (o) => ipcRenderer.invoke('video-open', o || {}),
  videoDrop: (file) => { let p = ''; try { p = require('electron').webUtils.getPathForFile(file); } catch (e) {} return ipcRenderer.invoke('video-open', { path: p || ' ' }); },
  videoAudio: (o) => ipcRenderer.invoke('video-audio', o || {}),
  videoFrame: (o) => ipcRenderer.invoke('video-frame', o || {}),
  videoRecent: (n) => ipcRenderer.invoke('video-recent', { n }),
  videoSave: (o) => ipcRenderer.invoke('video-save', o || {}),
  videoMoments: (o) => ipcRenderer.invoke('video-moments', o || {}),
  videoCancel: () => ipcRenderer.send('video-cancel'),
  videoReveal: () => ipcRenderer.send('video-reveal'),
  videoClose: (id) => ipcRenderer.send('video-close', id),
  onVideoProgress: (cb) => ipcRenderer.on('video-progress', (e, p) => cb(p || {})),
  onRecordEdit: (cb) => ipcRenderer.on('record-edited', (e, p) => cb(p || {})),
  onBodycamProgress: (cb) => ipcRenderer.on('bodycam-progress', (e, p) => cb(p || null)),
  // голос персонажа: озвучка фраз (Silero, без сети)
  personaStatus: () => ipcRenderer.invoke('persona-status'),
  personaInstall: (o) => ipcRenderer.invoke('persona-install', o && o.engine === 'live' ? { engine: 'live' } : {}),
  personaDrop: (o) => ipcRenderer.invoke('persona-drop', o && o.engine === 'live' ? { engine: 'live' } : {}),
  personaWarm: (o) => ipcRenderer.invoke('persona-warm', o && o.engine === 'live' ? { engine: 'live', kind: o.kind === 'design' ? 'design' : 'base' } : {}),
  personaDesign: (o) => ipcRenderer.invoke('persona-design', o || {}),
  personaVoiceSave: (o) => ipcRenderer.invoke('persona-voice-save', o || {}),
  personaVoiceDel: (id) => ipcRenderer.invoke('persona-voice-del', String(id || '')),
  personaVoiceRef: (id) => ipcRenderer.invoke('persona-voice-ref', String(id || '')),
  personaSay: (o) => ipcRenderer.invoke('persona-say', o || {}),
  // виртуальный микрофон: настройки, состояние, уровень своего микрофона, «замолчать»
  personaMicSet: (c) => ipcRenderer.send('persona-mic-set', c || {}),
  personaMicState: () => ipcRenderer.invoke('persona-mic-state'),
  personaMicMeter: (on) => ipcRenderer.send('persona-mic-meter', !!on),
  personaMicRescan: () => ipcRenderer.send('persona-mic-rescan'),
  personaMicStop: () => ipcRenderer.send('persona-mic-stop'),
  onPersonaMic: (cb) => ipcRenderer.on('persona-mic-state', (e, s) => cb(s || {})),
  onPersonaMicLevel: (cb) => ipcRenderer.on('persona-mic-level', (e, v) => cb(Number(v) || 0)),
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
    ipcRenderer.on('hk-panic', () => cb('panic'));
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
  // «Реплика» (голос персонажа, 22.12.2026): придумывает главное окно (биография и ИИ — там), озвучка — служба
  personaAsk: (q) => ipcRenderer.send('overlay-persona', q || {}),
  // «Разговор ИИ» (Ctrl+Enter): включает и думает главное окно, сюда — состояние и ход разговора
  talkToggle: (q) => ipcRenderer.send('overlay-talk', q || {}),
  talkGet: () => ipcRenderer.invoke('overlay-talk-get'),
  onTalkStatus: (cb) => ipcRenderer.on('overlay-talk-status', (e, s) => cb(s || {})),
  personaSay: (o) => ipcRenderer.invoke('persona-say', o || {}),
  personaMicState: () => ipcRenderer.invoke('persona-mic-state'),
  personaMicStop: () => ipcRenderer.send('persona-mic-stop'),
});
// Мост в главном окне: принять запрос от оверлея и вернуть ответ ИИ
contextBridge.exposeInMainWorld('overlayBridge', {
  onQuery: (cb) => ipcRenderer.on('ai-overlay-query', (e, q) => cb(q)),
  answer: (result) => ipcRenderer.send('overlay-ask-answer', result),
  onSearch: (cb) => ipcRenderer.on('ai-overlay-search', (e, q) => cb(q || {})),
  searchAnswer: (r) => ipcRenderer.send('overlay-search-answer', r),
  onFeedback: (cb) => ipcRenderer.on('ai-overlay-feedback', () => cb()),
  feedbackDone: (r) => ipcRenderer.send('overlay-feedback-done', r),
  onPersona: (cb) => ipcRenderer.on('ai-overlay-persona', (e, q) => cb(q || {})),
  onTalk: (cb) => ipcRenderer.on('ai-overlay-talk', (e, q) => cb(q || {})),
});

// API окна «Статья с экрана» (screen-pick.html)
contextBridge.exposeInMainWorld('pickAPI', {
  onImage: (cb) => ipcRenderer.on('pick-image', (e, d) => cb(d || {})),
  ocr: (rect) => ipcRenderer.invoke('pick-ocr', rect || null),
  open: (ref) => ipcRenderer.send('pick-open', String(ref || '')),
  close: () => ipcRenderer.send('pick-close'),
});

// API селектора поверх игры (selector.html, 21.12.2026): что в круге — от main.js, выбор — обратно
contextBridge.exposeInMainWorld('selectorAPI', {
  onOpen: (cb) => ipcRenderer.on('selector-open', (e, d) => cb(d || {})),
  // все клавиши окна селектора — через главный процесс (Alt+цифра иначе открыла бы системное меню окна)
  onKey: (cb) => ipcRenderer.on('selector-key', (e, d) => cb(d || {})),
  painted: () => ipcRenderer.send('selector-painted'),
  note: (n) => ipcRenderer.send('selector-note', n || {}),   // «Мои заметки»: повесить поверх игры или убрать
  write: () => ipcRenderer.send('selector-write'),   // ввод текста в Селекторе: дальше печатают
  copy: (t) => ipcRenderer.send('selector-copy', String(t || '')),
  aim: () => ipcRenderer.send('selector-aim'),   // мышь пошла к действию — сейчас щёлкнут
  onPress: (cb) => ipcRenderer.on('selector-press', (e, d) => cb(d || {})),
  run: (id) => ipcRenderer.send('selector-run', String(id || '')),
  // колёсико мыши: отпустили и где курсор, пока зажато (system/mouse_hold.js)
  onRelease: (cb) => ipcRenderer.on('selector-release', () => cb()),
  onScene: (cb) => ipcRenderer.on('selector-scene', (e, d) => cb(d || null)),   // Bodycam в середине круга
  onClick: (cb) => ipcRenderer.on('selector-click', (e, d) => cb(d || {})),
  onMove: (cb) => ipcRenderer.on('selector-move', (e, d) => cb(d || {})),
  close: () => ipcRenderer.send('selector-close'),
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
  // подсказка Bodycam (scene-cue.html): есть ли что показать и какой она высоты; размер текста — от main.js
  cue: (p) => ipcRenderer.send('scene-cue', p),
  onCueLook: (cb) => ipcRenderer.on('scene-cue-look', (e, p) => cb(p || {})),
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
  onPing: (cb) => ipcRenderer.on('memo-ping', () => cb()),   // окно показали: жива ли страница и рисует ли
  pong: () => ipcRenderer.send('memo-pong'),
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

// API скрытого окна виртуального микрофона (mic-bridge.html, голос персонажа)
contextBridge.exposeInMainWorld('micAPI', {
  ready: () => ipcRenderer.send('mic-ready'),
  state: (s) => ipcRenderer.send('mic-state', s || {}),
  level: (v) => ipcRenderer.send('mic-level', Number(v) || 0),
  played: (id, r) => ipcRenderer.send('mic-played', id, r || {}),
  onConfig: (cb) => ipcRenderer.on('mic-config', (e, c) => cb(c || {})),
  onPlay: (cb) => ipcRenderer.on('mic-play', (e, d) => cb(d || {})),
  onStop: (cb) => ipcRenderer.on('mic-stop', () => cb()),
  onMeter: (cb) => ipcRenderer.on('mic-meter', (e, v) => cb(!!v)),
  onRescan: (cb) => ipcRenderer.on('mic-rescan', () => cb()),
  onBeep: (cb) => ipcRenderer.on('mic-beep', (e, k) => cb(String(k || ''))),
});

// Окошко рации вверху экрана (windows/ptt.html, Voice — «Рация в игре», 23.12.2026)
contextBridge.exposeInMainWorld('pttAPI', {
  onShow: (cb) => ipcRenderer.on('ptt-show', (e, d) => cb(d || {})),
});

// API окна-стикера
contextBridge.exposeInMainWorld('stickerAPI', {
  onInit: (cb) => ipcRenderer.on('sticker-init', (e, data) => cb(data || {})),
  // Режим «Фокус игры»: заметка стала сквозной для мыши — красим рамку
  onNoFocus: (cb) => ipcRenderer.on('sticker-nofocus', (e, v) => cb(!!v)),
  update: (patch) => ipcRenderer.send('sticker-update', patch),
  favorite: (payload) => ipcRenderer.send('sticker-favorite', payload),
  // перенос за полоску между заголовком и текстом: сдвиг мыши от начала жеста
  move: (dx, dy, begin) => ipcRenderer.send('sticker-move', { dx, dy, begin: !!begin }),
  close:  () => ipcRenderer.send('sticker-close'),
});

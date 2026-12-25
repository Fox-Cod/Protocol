// Вид и поведение Селектора (24.12.2026): значки, цвета и проверка настроек — одни у окна Селектора (windows/selector.html),
// настроек (lumen.html) и главного процесса (main.js). Настройки — lumenSelectorCfg.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(); else root.SelectorLook = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var HUES = ['#9b8bff', '#ff8fc4', '#ffb27a'];   // цвета макета: переход по кругу
  var ICONS = {
    memo: ['M9 3.5h6v3H9z', 'M15 5h2.4A1.6 1.6 0 0 1 19 6.6v12.8a1.6 1.6 0 0 1-1.6 1.6H6.6A1.6 1.6 0 0 1 5 19.4V6.6A1.6 1.6 0 0 1 6.6 5H9', 'M8.5 11h7', 'M8.5 14.5h7', 'M8.5 18h4'],
    cam: ['M8 3.6h8a2.2 2.2 0 0 1 2.2 2.2v12.4a2.2 2.2 0 0 1-2.2 2.2H8a2.2 2.2 0 0 1-2.2-2.2V5.8A2.2 2.2 0 0 1 8 3.6z', 'M12 13.6a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6z', 'M9.3 17.2h.01', 'M12.3 17.2h2.6'],
    main: ['M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z', 'M4 9h16', 'M7 6.5h.01', 'M9.5 6.5h.01'],
    // остальные действия Protocol — по желанию
    ai: ['M11.5 3.4l1.8 4.8 4.8 1.8-4.8 1.8-1.8 4.8-1.8-4.8L4.9 10l4.8-1.8z', 'M18.4 15.2l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z'],
    ask: ['M12 3.5a2.8 2.8 0 0 1 2.8 2.8v5a2.8 2.8 0 0 1-5.6 0v-5A2.8 2.8 0 0 1 12 3.500z', 'M5.800 11a6.200 6.200 0 0 0 12.400 0', 'M12 17.200v3.300', 'M9 20.500h6'],
    pick: ['M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8', 'M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8', 'M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16', 'M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16', 'M8 10h8', 'M8 14h5'],
    pad: ['M6 5h12v15.5H6z', 'M9 3v4', 'M12 3v4', 'M15 3v4', 'M9 11.5h6', 'M9 15.5h4'],
    notes: ['M8.5 8.5H20V20H8.5z', 'M15.5 8.5V4H4v11.5h4.5', 'M11.8 12.5h5', 'M11.8 16h3.2'],
    note: ['M14 3.5H6.6a1.6 1.6 0 0 0-1.6 1.6v13.8a1.6 1.6 0 0 0 1.6 1.6h10.8a1.6 1.6 0 0 0 1.6-1.6V8.5z', 'M14 3.5v5h5', 'M12 11.5v6', 'M9 14.5h6'],
    subs: ['M5.5 5h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M7 12h3', 'M13 12h4', 'M7 15.5h6', 'M16 15.5h1'],
    focus: ['M7 9h10a4.5 4.5 0 0 1 0 9c-1.9 0-2.5-1-3.8-1h-2.4C9.5 17 8.9 18 7 18a4.5 4.5 0 0 1 0-9z', 'M9.3 12v2.6', 'M8 13.3h2.6', 'M15.6 12.4h.01', 'M17.2 14.2h.01'],
    hide: ['M3.500 12s3-5.500 8.500-5.500 8.500 5.500 8.500 5.500-3 5.500-8.500 5.500S3.500 12 3.500 12z', 'M12 14.300a2.300 2.300 0 1 0 0-4.600 2.300 2.300 0 0 0 0 4.600z', 'M5 4.500l14 15'],
    min: ['M5.500 4.500h13A1.500 1.500 0 0 1 20 6v12a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18V6a1.500 1.500 0 0 1 1.500-1.500z', 'M8 15.500h8'],
    stage: ['M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17z', 'M8.300 12.200l2.600 2.600 4.900-5.300'],
    back: ['M8.500 5L4 9.500 8.500 14', 'M4 9.500h10a5.500 5.500 0 0 1 0 11h-3.500'],
    gov: ['M4 9.500L12 4l8 5.500z', 'M6.500 12v5.500', 'M12 12v5.500', 'M17.500 12v5.500', 'M4 20.500h16'],
    warrant: ['M14 3.500H6.600A1.600 1.600 0 0 0 5 5.100v13.800a1.600 1.600 0 0 0 1.600 1.600h10.800a1.600 1.600 0 0 0 1.600-1.600V8.500z', 'M14 3.500v5h5', 'M8.500 12h7', 'M12 18a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3z'],
    report: ['M6.500 3.500h11A1.500 1.500 0 0 1 19 5v14a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 5 19V5a1.500 1.500 0 0 1 1.500-1.500z', 'M8.500 8h7', 'M8.500 12h7', 'M8.500 16h4'],
    voice: ['M4 10.500v3', 'M8 7.500v9', 'M12 4.500v15', 'M16 7.500v9', 'M20 10.500v3'],
    law: ['M5 4.500h5.500A1.500 1.500 0 0 1 12 6v14a2 2 0 0 0-2-1.500H5z', 'M19 4.500h-5.500A1.500 1.500 0 0 0 12 6v14a2 2 0 0 1 2-1.500h5z'],
    // значки макросов
    chat: ['M5 4.5h14A1.5 1.5 0 0 1 20.5 6v9a1.5 1.5 0 0 1-1.5 1.5h-7L7.5 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5z', 'M8 9h8', 'M8 12.3h5'],
    badge: ['M12 3l7 2.6v5.2c0 4.6-2.9 8.2-7 10.2-4.1-2-7-5.6-7-10.2V5.6z', 'M9 11.8l2.1 2.1 4-4.2'],
    doc: ['M4.5 5.5h15A1.5 1.5 0 0 1 21 7v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17V7a1.5 1.5 0 0 1 1.5-1.5z', 'M8.3 12a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.8z', 'M5.7 15.5c.4-1.4 1.4-2 2.6-2s2.2.6 2.6 2', 'M14 10h4', 'M14 13.5h4'],
    radio: ['M8 8h8a1.5 1.5 0 0 1 1.5 1.5V19a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 19V9.5A1.5 1.5 0 0 1 8 8z', 'M9 8V3.5', 'M9.5 11.5h5', 'M9.5 14h5', 'M12 17.5h.01'],
    cuffs: ['M7.5 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M16.5 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M7.5 11V7.5A2.5 2.5 0 0 1 10 5h4a2.5 2.5 0 0 1 2.5 2.5V11'],
    car: ['M4 16.5v-4l2-5A1.8 1.8 0 0 1 7.700 6.300h8.6A1.800 1.800 0 0 1 18 7.500l2 5v4z', 'M4.500 12h15', 'M6.500 16.500v2', 'M17.500 16.500v2', 'M7.500 14.300h.01', 'M16.500 14.300h.01'],
    med: ['M9.500 4h5v5.500H20v5h-5.500V20h-5v-5.500H4v-5h5.500z'],
    star: ['M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900L12 16.900l-5.200 2.800 1-5.900-4.300-4.100 5.900-.8z'],
    hand: ['M8 12V6.300a1.400 1.400 0 0 1 2.800 0V11', 'M10.800 11V4.800a1.400 1.400 0 0 1 2.800 0V11', 'M13.600 11V6.300a1.400 1.400 0 0 1 2.800 0V14c0 4-2.200 6.500-5.500 6.500-2.700 0-4-1.200-5.300-3.700l-1.800-3.400a1.400 1.400 0 0 1 2.400-1.400L8 14'],
    bolt: ['M13 3L5 13.500h6L10 21l8-10.500h-6z']
  };
  var MACRO_ICONS = ['chat', 'badge', 'doc', 'radio', 'cuffs', 'car', 'med', 'hand', 'star', 'bolt'];
  // Команды чата Majestic RP — список автора (24.12.2026): [команда, что вписать после неё, зачем]. Только подсказка в редакторе
  // макросов: отправляется то, что написано в строке, и любая другая команда тоже подойдёт
  var CMDS = [
    ['Отыгровка', [['/me', 'действие', 'что делает ваш персонаж: /me надел наручники'], ['/do', 'описание', 'что происходит вокруг: /do Наручники на поясе.'], ['/try', 'действие', 'попытка, которая может сорваться']]],
    ['Чаты', [['/b', 'текст', 'нонРП чат'], ['/s', 'текст', 'крик, слышно дальше обычного'], ['/w', 'ID текст', 'шёпот одному игроку'], ['/f', 'текст', 'фракция'], ['/fb', 'текст', 'фракция, нонРП'],
      ['/c', 'текст', 'семья'], ['/cb', 'текст', 'семья, нонРП'], ['/g', 'текст', 'группа'], ['/gb', 'текст', 'группа, нонРП']]],
    ['Госструктуры', [['/m', 'текст', 'мегафон'], ['/dep', 'текст', 'общая волна всех госорганизаций'], ['/gnews', 'текст', 'гос. волна на весь сервер'], ['/su', 'ID количество причина', 'розыск, без него не арестовать'],
      ['/put', 'ID', 'посадить в машину, только силовики'], ['/pull', 'ID', 'вытащить из машины, только силовики'], ['/mark', '', 'подкрепление от своих'], ['/mark2', '', 'код всем силовым структурам'],
      ['/spawncars', '', 'вернуть фракционные машины на место'], ['/wnews', 'текст', 'волна Weazel News'], ['/adv', 'текст', 'объявление Weazel News на телефоны игроков']]],
    ['Общие', [['/report', 'текст', 'жалоба админам'], ['/vmute', 'static', 'заглушить игрока только у себя'], ['/promo', 'промокод', 'промокод']]]
  ];
  function cmdOf(t) {   // известная команда в начале строки: [команда, что вписать, зачем] или null
    var m = /^\s*(\/\S+)/.exec(String(t || '')), got = null;
    if (m) CMDS.forEach(function (g) { g[1].forEach(function (c) { if (c[0] === m[1].toLowerCase()) got = c; }); });
    return got;
  }
  // Все действия Protocol, какие можно поставить в круг: [id, название, группа, значок, где работает]. Первые три — по умолчанию,
  // остальные добавляет человек (решение автора 24.12.2026). voice — нужна служба речи. Выполняет selectorRun в main.js
  var ACTIONS = [
    ['main', 'Protocol', 'base', 'main'], ['memo', 'Памятка', 'base', 'memo'], ['cam', 'Запись Bodycam', 'base', 'cam'],
    ['ai', 'Быстрый ИИ', 'Поверх игры', 'ai'], ['ask', 'Спросить голосом', 'Поверх игры', 'ask', 'voice'], ['pick', 'Статья с экрана', 'Поверх игры', 'pick'],
    ['notes', 'Мои заметки', 'Поверх игры', 'notes'], ['note', 'Новая заметка', 'Поверх игры', 'note'], ['subs', 'Субтитры', 'Поверх игры', 'subs', 'voice'], ['focus', 'Фокус игры', 'Поверх игры', 'focus'],
    ['hide', 'Спрятать всё', 'Поверх игры', 'hide'], ['min', 'Свернуть Protocol', 'Поверх игры', 'min'],
    ['stage', 'Этап сделан', 'Bodycam во время записи', 'stage', 'voice'], ['back', 'Отменить этап', 'Bodycam во время записи', 'back', 'voice'],
    ['gov', 'Госслужащий', 'Bodycam во время записи', 'gov', 'voice'], ['warrant', 'По ордеру', 'Bodycam во время записи', 'warrant', 'voice'],
    ['p:uk', 'Уголовный кодекс', 'Открыть в Protocol', 'law'], ['p:pk', 'Процессуальный кодекс', 'Открыть в Protocol', 'law'],
    ['p:ak', 'Административный кодекс', 'Открыть в Protocol', 'law'], ['p:dk', 'Дорожный кодекс', 'Открыть в Protocol', 'law'],
    ['p:fav', 'Избранное', 'Открыть в Protocol', 'star'], ['p:report', 'Рапорт', 'Открыть в Protocol', 'report'], ['p:ai', 'ИИ-ассистент', 'Открыть в Protocol', 'chat'],
    ['p:audit', 'Аудит законов', 'Открыть в Protocol', 'badge'], ['p:scene', 'Вкладка Bodycam', 'Открыть в Protocol', 'cam', 'voice'],
    ['p:persona', 'Voice', 'Открыть в Protocol', 'voice', 'voice']
  ];
  /* Виды Селектора (24.12.2026, просьба автора: «все — на выбор пользователя»; «У края» — по его картинке). Мера — точки сцены окна.
     place(вид, n) — где действия относительно точки опоры: круг, сектора, дуга, список — середина (или курсор), полоса — низ экрана
     посередине, «У края» — правый край посередине. hit — на какое действие указывает точка v: целиться в сам кружок не нужно
     (у полосы — ближайшее по ширине, у списка и края — по высоте). Одно для окна и для образца в настройках. */
  var VIEWS = [['ring', 'Круг', 'кружки вокруг середины'], ['sectors', 'Сектора', 'колесо из долей, как выбор оружия'], ['arc', 'Дуга', 'полукруг снизу, середина и верх свободны'],
    ['bar', 'Полоса', 'в ряд внизу экрана, с названиями'], ['list', 'Список', 'столбиком: цифра, значок, название'], ['edge', 'У края', 'полукруг у правого края, обзор свободен']];
  var EDGE = { off: 40, mid: 238, out: 280, inn: 196 };   // «У края»: середина кольца — за краем экрана
  function round(v) { return v === 'ring' || v === 'sectors'; }
  function fixed(v) { return v === 'bar' || v === 'edge'; }   // место своё, «У курсора» к ним не относится
  function place(v, n) {
    var a = [], i, k, t;
    for (i = 0; i < n; i++) {
      k = i - (n - 1) / 2;
      if (v === 'arc') { t = Math.PI / 2 - k * Math.min(34, (n > 8 ? 168 : 150) / Math.max(1, n - 1)) * Math.PI / 180; a.push({ x: 230 * Math.cos(t), y: 230 * Math.sin(t), a: t }); }
      else if (v === 'bar') a.push({ x: k * 110, y: -76 });
      else if (v === 'list') a.push({ x: 194, y: k * 50 });
      else if (v === 'edge') { t = k * Math.min(32, (n > 8 ? 140 : 130) / Math.max(1, n - 1)) * Math.PI / 180; a.push({ x: EDGE.off - EDGE.mid * Math.cos(t), y: EDGE.mid * Math.sin(t), a: t }); }
      else { t = -Math.PI / 2 + i * 2 * Math.PI / n; a.push({ x: 200 * Math.cos(t), y: 200 * Math.sin(t), a: t }); }
    }
    return a;
  }
  function hit(v, n, p) {
    var pts = place(v, n), best = null, min = Infinity;
    if (round(v)) { var q = Math.atan2(p.y, p.x) + Math.PI / 2; if (q < 0) q += 2 * Math.PI; return Math.round(q / (2 * Math.PI / n)) % n; }
    if (v === 'arc') p = { a: Math.atan2(p.y, p.x) };
    pts.forEach(function (o, i) {
      var d = v === 'arc' ? Math.abs(Math.atan2(Math.sin(p.a - o.a), Math.cos(p.a - o.a))) : v === 'bar' ? Math.abs(p.x - o.x) : Math.abs(p.y - o.y);
      if (d < min) { min = d; best = i; }
    });
    return v === 'arc' && min > Math.PI / 3 ? null : best;   // вверх от дуги — «мимо»: щелчок там закрывает
  }
  // сколько вид занимает от точки опоры; cam — высота карточки Bodycam (0 — записи нет)
  function extent(v, n, cam) {
    if (v === 'arc') return { up: 40, dn: cam ? 410 : 322, side: cam ? 384 : 300 };
    if (v === 'bar') return { up: cam ? 270 : 170, dn: 0, side: Math.max(cam ? 384 : 250, n * 55 + 8) };
    if (v === 'list') return { up: n * 25 + (cam ? cam + 10 : 6), dn: n * 25 + 96, side: 352 };
    return { up: 290, dn: 390, side: 0 };   // edge
  }
  var DEF = { view: 'ring', mode: 'hold', pick: 'click', wheel: 'game', at: 'center', idle: 15, size: 'auto', alpha: 100, bg: '', color: '', nums: true, name: true, hint: true, anim: true, cam: 'in', cue: 'bottom', cueSize: 'm', pad: true, padKey: 'tab' };
  // размеры круга (XL — сколько пускает экран) и текста подсказки Bodycam, точек при экране 1080
  var SCALE = { xs: 0.36, s: 0.5, m: 0.85, l: 1.2, xl: 1.9 }, CUE = { xs: 11, s: 13, m: 17, l: 21, xl: 26 };
  var VSCALE = { xs: 0.68, s: 0.8, m: 0.95, l: 1.2, xl: 1.9 };   // дуга, полоса, список, край: надписи внутри — мельче 0,68 не прочесть
  var NOTES = 8;                     // заметок в «Моих заметках» (windows/selector_notes.js)
  var MAX = 10;                      // кружков в Селекторе вместе с макросами (25.12.2026, просьба автора; было 8)
  // клавиша i-го действия: 1–9, у десятого — 0, как на клавиатуре; keys — «1–5» или «1–9, 0» для подсказки
  function digit(i) { return i < 9 ? String(i + 1) : i === 9 ? '0' : ''; }
  function keys(n) { return n < 2 ? '1' : n < 10 ? '1–' + n : '1–9, 0'; }
  var IDLES = [5, 10, 15, 30, 60];
  // код клавиши Windows по сочетанию Electron («Alt+G» → G): за ней следят, чтобы закрыть Селектор, когда её отпустят. 0 — не знаем
  var VK = { SPACE: 32, TAB: 9, BACKSPACE: 8, ENTER: 13, RETURN: 13, INSERT: 45, DELETE: 46, HOME: 36, END: 35, PAGEUP: 33, PAGEDOWN: 34, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
    PLUS: 187, NUMADD: 107, NUMSUB: 109, NUMMULT: 106, NUMDIV: 111, NUMDEC: 110, ';': 186, '=': 187, ',': 188, '-': 189, '.': 190, '/': 191, '`': 192, '[': 219, '\\': 220, ']': 221, "'": 222 };
  function vkOf(accel) {
    var k = String(accel || '').split('+').pop().trim().toUpperCase(), m;
    if (/^[A-Z0-9]$/.test(k)) return k.charCodeAt(0);
    if ((m = /^F(\d{1,2})$/.exec(k)) && +m[1] >= 1 && +m[1] <= 24) return 111 + +m[1];
    if ((m = /^NUM(\d)$/.exec(k))) return 96 + +m[1];
    return VK[k] || 0;
  }
  function isHex(c) { return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c); }
  function clean(c) {
    c = c && typeof c === 'object' ? c : {};
    var one = function (v, list, d) { return list.indexOf(v) >= 0 ? v : d; };
    var a = Math.round(Number(c.alpha));
    return {
      view: one(c.view, VIEWS.map(function (x) { return x[0]; }), DEF.view),
      mode: one(c.mode, ['hold', 'press'], DEF.mode),      // hold — открыт, пока держат; press — нажать, чтобы открыть и закрыть
      pick: one(c.pick, ['click', 'release'], DEF.pick),    // чем выполнять при «Зажать»: щелчком или отпусканием на действии
      wheel: one(c.wheel, ['game', 'any'], DEF.wheel),      // колёсико: только в игре (и в самом Protocol) или в любой программе
      at: one(c.at, ['center', 'cursor'], DEF.at),
      idle: one(c.idle, IDLES, DEF.idle),
      size: one(c.size, ['auto'].concat(Object.keys(SCALE)), DEF.size),
      alpha: c.alpha != null && a >= 30 && a <= 100 ? a : DEF.alpha,
      cam: one(c.cam, ['in', 'win'], DEF.cam),              // Bodycam: в середине Селектора и подсказкой или прежним окном
      cue: one(c.cue, ['bottom', 'top'], DEF.cue), cueSize: one(c.cueSize, Object.keys(CUE), DEF.cueSize),
      bg: isHex(c.bg) ? c.bg.toLowerCase() : '',            // фон позади значков; пусто — BG
      color: isHex(c.color) ? c.color.toLowerCase() : '',   // значки; пусто — перелив макета, а где он не читается — белые или тёмные
      nums: c.nums !== false, name: c.name !== false, hint: c.hint !== false, anim: c.anim !== false,
      padKey: one(c.padKey, ['tab', 'space', 'ctrl'], DEF.padKey),   // чем открыть ввод в открытом Селекторе
      pad: c.pad !== false                                  // ввод текста: Tab в открытом Селекторе, записанное — вверху экрана
    };
  }
  // Клавиша ввода текста. Tab — под мизинцем левой руки, рядом с WASD, и в игре его не держат; если Селектор держат клавишей с Alt, Tab
  // переключал бы окна Windows — тогда Пробел
  function writeKey(cfg, selKey) {
    var k = cfg.padKey === 'tab' && cfg.mode === 'hold' && /alt/i.test(selKey || '') ? 'space' : cfg.padKey;
    return { id: k, label: { tab: 'Tab', space: 'Пробел', ctrl: 'Ctrl+Enter' }[k], accel: { tab: 'Tab', space: 'Space', ctrl: 'Ctrl+Enter' }[k] };
  }
  function rgb(h) { return [1, 3, 5].map(function (k) { return parseInt(h.slice(k, k + 2), 16); }); }
  function light(c) { if (!isHex(c)) return false; var v = rgb(c); return v[0] * 0.3 + v[1] * 0.59 + v[2] * 0.11 > 150; }   // на светлом цвете значок — тёмный
  // Фон позади значков (24.12.2026, просьба автора: свой цвет, по умолчанию — почти чёрный). Остальное — под него, чтобы читалось на любом:
  // ink — цифры и названия, sel / selInk — выбранное, off / offInk — недоступное (offOn — его значок прямо на фоне, «У края»), rainbow — виден ли на фоне перелив значков
  var BG = '#17121f';
  function lum(c) { return rgb(c).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce(function (s, v, i) { return s + v * [0.2126, 0.7152, 0.0722][i]; }, 0); }
  function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function mix(a, b, k) { var x = rgb(a), y = rgb(b); return '#' + x.map(function (v, i) { return ('0' + Math.round(v + (y[i] - v) * k).toString(16)).slice(-2); }).join(''); }
  function skin(cfg) {
    var bg = cfg && isHex(cfg.bg) ? cfg.bg : BG, l = light(bg), ink = l ? '#17121f' : '#ffffff', off = mix(bg, l ? '#8a8794' : '#17121f', 0.55);
    return { bg: bg, ink: ink, sel: l ? '#5b3fd6' : '#ffffff', selInk: l ? '#ffffff' : '#17121f', off: off, offInk: mix(off, ink, 0.5), offOn: contrast(off, bg) > contrast(mix(off, ink, 0.5), bg) ? off : mix(off, ink, 0.5), rainbow: HUES.every(function (h) { return contrast(h, bg) >= 2.2; }) };
  }
  // цвет значка на фоне: свой у макроса, общий или перелив — если на этом фоне его видно
  function ink(i, n, cfg, own) {
    var s = skin(cfg), c = isHex(own) ? own : cfg && isHex(cfg.color) ? cfg.color : '';
    return c ? (contrast(c, s.bg) >= 1.5 ? c : s.ink) : s.rainbow ? hue(i, n, cfg) : s.ink;
  }
  // цвет i-го из n: свой у макроса, общий из настроек или плавный переход макета
  function hue(i, n, cfg, own) {
    if (isHex(own)) return own;
    if (cfg && isHex(cfg.color)) return cfg.color;
    var p = n > 1 ? i / (n - 1) * (HUES.length - 1) : 0, k = Math.min(HUES.length - 2, Math.floor(p)), f = p - k, x = rgb(HUES[k]), y = rgb(HUES[k + 1]);
    return 'rgb(' + x.map(function (v, j) { return Math.round(v + (y[j] - v) * f); }).join(',') + ')';
  }
  return { ICONS: ICONS, MACRO_ICONS: MACRO_ICONS, HUES: HUES, CMDS: CMDS, ACTIONS: ACTIONS, cmdOf: cmdOf, vkOf: vkOf, DEF: DEF, MAX: MAX, NOTES: NOTES, digit: digit, keys: keys, writeKey: writeKey, SCALE: SCALE, VSCALE: VSCALE, CUE: CUE, VIEWS: VIEWS, EDGE: EDGE, round: round, fixed: fixed, place: place, hit: hit, extent: extent, IDLES: IDLES, clean: clean, hue: hue, ink: ink, skin: skin, contrast: contrast, BG: BG, light: light, isHex: isHex };
});

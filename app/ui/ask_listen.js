// Когда голосовой вопрос (Alt+V) закончен. Без микрофона и окна: на вход —
// громкость кусочков звука, на выход — слушать дальше или закрывать.
// В окне — window.AskListen, в проверках — модуль Node.
//
// 12.12.2026, жалоба пользователя «маленькая пауза — и он сразу ищет». Раньше
// концом считалась 1 с тишины, а тишиной — всё тише утроенного фона первых 0,3 с.
// Начал говорить сразу — в «фон» попадал голос, и тишиной становилась обычная речь.
(function (root) {
  var PAUSES = { short: 1.2, normal: 2.2, long: 3.5 };
  var MAX = 20;        // с; столько же принимают main.js (длина) и служба (Dictation.MAX_SEC)
  var NO_SPEECH = 6;   // с без речи — «не услышал»
  var SHOW = 0.6;      // с тишины, после которых окно показывает отсчёт

  function make(pause) {
    var lim = PAUSES[pause] || PAUSES.normal;
    var hist = [], voiced = 0, last = 0, speech = false;
    return {
      pause: lim,
      speech: function () { return speech; },
      last: function () { return last; },
      // t — сколько записано, с; → { stop: ''|'done'|'silence', left: 1..0 }
      step: function (rms, t) {
        // фон — тихая десятая часть всего услышанного: между словами голос замолкает,
        // поэтому он находится и тогда, когда говорить начали в первый же миг
        var i = hist.length;
        while (i > 0 && hist[i - 1] > rms) i--;
        hist.splice(i, 0, rms);
        var left = 1;
        if (t >= 0.3) {
          var floor = hist[Math.floor(hist.length * 0.1)];
          // начать — заметно громче фона, продолжать — хватит и тихого конца фразы
          var on = Math.max(0.012, floor * 3), keep = Math.max(0.007, floor * 2);
          if (rms > on) { voiced++; last = t; if (voiced >= 2) speech = true; }
          else if (voiced && rms > keep) last = t;
        }
        var quiet = t - last, stop = '';
        if (!speech) { if (t > NO_SPEECH) stop = 'silence'; }
        else if (quiet > lim || t > MAX) stop = 'done';
        else if (quiet > SHOW) left = Math.max(0, 1 - (quiet - SHOW) / (lim - SHOW));
        return { stop: stop, left: left };
      },
      // сколько звука отдать: без тишины, которую ждали в конце
      keepSec: function (t) { return Math.min(t, last + 0.5); }
    };
  }
  var api = { make: make, PAUSES: PAUSES, MAX: MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AskListen = api;
})(typeof window !== 'undefined' ? window : this);

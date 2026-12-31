/*
 * Bodycam без окна (24.12.2026, просьба автора: «чтобы не было лишних окон, а работал он с помощью Селектора»).
 * Что показать и когда — для двух мест:
 *
 *   forSelector(d) → сводка для середины Селектора (этап, сроки, не прозвучавшее) или null, если запись не идёт
 *   cue().view(d, now) → строки подсказки внизу экрана (windows/scene-cue.html): только то, что нужно прямо сейчас
 *   timers(d, now) → сроки на этот миг: [{ id, name, left, text, cls, ref, paused }]
 *   dot(d) → цвет точки записи: 'rec' | 'warn' | 'boot' | ''
 *
 * d — та же сводка, что получает окно Bodycam (brain.overlay() + pushScene в lumen.html). Подсказка молчит, пока
 * сказать нечего: экран пуст. В окне — window.SceneCue, в Node — модуль (проверка — test/scene_cue_test.js).
 */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(); else root.SceneCue = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var NAMES = { detention: 'задержание', call: 'звонок', lawyerAnswer: 'ответ адвоката', lawyerWait: 'прибытие адвоката', lawyerMeet: 'встреча с адвокатом',
    prosAnswer: 'ответ прокурора', prosWait: 'прибытие прокурора', bossWait: 'начальство' };

  function clock(sec) {
    var s = Math.abs(Math.round(sec));
    return (sec < 0 ? '−' : '') + Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2);
  }
  // когда срок «подходит к концу»: последняя пятая часть, но не раньше чем за 5 минут — как в окне Bodycam
  function warnAt(t) { return Math.min(300, t.minutes * 60 * 0.2); }
  function timers(d, now) {
    var drift = d && d.wall ? (now - d.wall) / 1000 : 0;
    return ((d && d.timers) || []).map(function (t) {
      var left = (t.left == null ? 0 : t.left) - (t.paused ? 0 : drift);
      return { id: t.id, name: NAMES[t.id] || String(t.title || '').toLowerCase(), left: left, text: left < 0 ? 'истёк' : clock(left), ref: t.ref || '',
        paused: !!t.paused, cls: left < 0 ? 'over' : left < warnAt(t) ? 'warn' : '', warn: warnAt(t) };
    });
  }
  function active(d) { return !!(d && (d.running || d.starting)); }
  function done(d) { return (d.stages || []).filter(function (s) { return s.status === 'done' || s.status === 'manual'; }).length; }

  function forSelector(d) {
    if (!active(d)) return null;
    if (d.starting) return { boot: d.download ? 'Скачивается модель · ' + d.download.pct + '%' : 'Запускаю запись…' };
    var n = d.next || {};
    return {
      wall: d.wall, timers: d.timers || [],
      title: n.title || '', ref: n.ref || '', done: n.id === 'done', stage: n.stage || 0, stages: n.stages || 0,
      dots: (d.stages || []).map(function (s) { return s.status === 'done' || s.status === 'manual' ? 'on' : s.status === 'missed' ? 'miss' : s.id === n.id ? 'cur' : ''; }),
      missed: (d.missed || []).map(function (m) { return m.title; }),
      bad: d.fault || (d.warns || [])[0] || ''
    };
  }
  function dot(d) {
    if (!active(d)) return '';
    return d.starting ? 'boot' : d.fault || (d.warns || []).length ? 'warn' : 'rec';
  }

  // чужая реплика — только чтобы узнать, на что ответ: одной строкой, без точки на конце
  function quote(s) {
    s = String(s || '').replace(/\s+/g, ' ').trim().replace(/[.…]+$/, '');
    return s.length > 70 ? s.slice(0, 69).replace(/[\s,.;:—-]+\S*$/, '') + '…' : s;
  }

  // сколько держать ответ на экране: дочитать вслух, но не дольше 45 с
  function readMs(s) { return Math.max(14, Math.min(45, 10 + String(s || '').length / 12)) * 1000; }

  /** Память подсказки: что и когда показали впервые. Одна на окно. */
  function cue() {
    var seen = {}, q = null, was = null, stopT = 0, stopD = null;
    // true, пока с первого появления этого текста не прошло ms
    function fresh(key, now, ms) { if (seen[key] == null) seen[key] = now; return now - seen[key] < ms; }
    function sentences(a) { return a.map(function (x) { x = String(x).trim(); return !x || /[.?!…]$/.test(x) ? x : x + '.'; }).filter(Boolean).join(' '); }

    function view(d, now) {
      var out = [];
      if (!d) return out;
      if (active(d)) {
        if (was === false || was == null) { seen = {}; q = null; }   // новая запись — всё заново
        was = true; stopT = 0;
      } else {
        if (was) { stopT = now; stopD = d; }
        was = false;
        if (stopT && now - stopT < 6000 && !stopD.quiet) {
          out.push({ k: 'info', t: 'Запись остановлена', s: (stopD.detainedAt ? 'задержан в ' + stopD.detainedAt + ' · ' : '')
            + 'этапов ' + done(stopD) + ' из ' + (stopD.stages || []).length + ' · всё записанное — во вкладке Bodycam' });
        }
        return out;
      }
      if (d.starting) {
        if (d.quiet) return out;
        out.push(d.download ? { k: 'info', t: 'Скачивается модель ' + (d.download.label || '') + ' · ' + d.download.pct + '%', s: (d.download.got || '') + ' из ' + (d.download.total || '') + ' · один раз, микрофон ещё не включён' }
          : { k: 'info', t: 'Bodycam запускается', s: 'микрофон ещё не включён' });
        return out;
      }
      if (d.fault && fresh('f:' + d.fault, now, 15000)) out.push({ k: 'bad', t: 'Bodycam не слышит', s: d.fault });
      if (d.video && fresh('v:' + d.video, now, 15000)) out.push({ k: 'bad', t: 'Видео не пишется', s: d.video });
      (d.warns || []).slice(0, 1).forEach(function (w) { var key = 'w:' + w.replace(/\d+/g, '#'); if (fresh(key, now, 15000)) out.push({ k: 'bad', t: 'Не слышу', s: w }); });
      if (d.quiet) return out;   // «Подсказки поверх игры» выключены: остаются точка записи и «не слышу»
      var dn = d.duo && d.duo.note;
      if (dn && now - dn.id < 6000) out.push({ k: 'info', t: dn.text, s: '' });

      // «Очевидец» отметил этап сам — коротко, чтобы ошибку было видно сразу
      if (d.eyes && now - d.eyes.id < 5000) out.push({ k: 'info', t: 'Отмечено: ' + d.eyes.text, s: d.eyes.back ? 'ошибка — ' + d.eyes.back : '' });

      // сроки: предупредили один раз, и последняя минута — на виду до конца
      timers(d, now).forEach(function (t) {
        if (t.paused || t.left > t.warn || t.left < -12) return;
        if (t.left > Math.min(60, t.warn) && t.left < t.warn - 10) return;
        out.push({ k: t.left < 0 ? 'over' : 'time', t: t.name.charAt(0).toUpperCase() + t.name.slice(1), v: t.left < 0 ? 'срок истёк' : t.text, s: t.ref });
      });

      // вопрос адвоката: свежий, пока хватает времени прочесть ответ; пришёл ответ ИИ — время заново
      var x = (d.questions || [])[0];
      if (x) {
        var a = x.aiState === 'ready' && x.ai ? x.ai : x.answer || '';
        if (!q || q.id !== x.id) q = { id: x.id, a: a, at: now };
        else if (q.a !== a && x.aiState === 'ready' && !q.ai) q.at = now;
        q.a = a; if (x.aiState === 'ready') q.ai = true;
        if (now - q.at < readMs(a)) {
          // who — кто сказал (пусто — неизвестно), a — ответить вслух, s — совет себе, src — 'ai' | 'wait' | ''
          out.push({ k: 'ask', who: x.who || '', t: '«' + quote(x.text) + '»', a: a, s: x.tip || '', src: q.ai ? 'ai' : x.aiState === 'wait' ? 'wait' : '' });
        }
      }
      // права — вслух, до отметки этапа; прочитанные пункты разбор убирает сам
      var n = d.next || {}, text = sentences(n.lines || []);
      if (text) out.push({ k: 'read', t: n.title || 'Зачитайте права', a: text, s: n.ref || '' });
      return out;
    }
    return { view: view };
  }
  return { forSelector: forSelector, cue: cue, timers: timers, dot: dot, clock: clock, active: active };
});

/**
 * subs_lines.js — какие строки субтитров на экране (без окна и звука; проверка — npm run test:subs).
 *
 * Служба шлёт фразу, пока она звучит (part: уже подтверждённые слова), потом готовые реплики (utt —
 * по одной на голос) и partend. Правила (15.12.2026, отзыв автора из игры):
 *  - показанное не прыгает: у фразы своя строка с первого слова до конца, к соседним не приклеивается;
 *  - слова проявляются по одному, ровно, даже когда служба прислала их пачкой;
 *  - готовый текст дописывает показанный, а не заменяет его: слово, которое человек прочёл, остаётся.
 * make({ keep: true }) — для окна Bodycam: строки не гаснут по времени (сколько показать, решает окно),
 * у строки — дорожка, голос службы, время и номера готовых реплик.
 * ES5: окно Protocol — классический <script>.
 */
(function (root) {
  'use strict';
  var MAX = 4;               // строк на экране
  var STUCK = 6000;          // незаконченная без вестей — считать законченной
  var PACE = 420;            // мс: за столько проявляется всё, что пришло
  var STEP_MIN = 45, STEP_MAX = 170;   // мс на слово
  // сколько держать строку после последнего слова: 3 с + по 55 мс на знак, до 9 с
  function life(t) { return Math.min(9000, 3000 + t.length * 55); }
  function words(t) { return String(t || '').trim().split(/\s+/).filter(Boolean); }
  function norm(w) { return w.toLowerCase().replace(/ё/g, 'е').replace(/[^0-9a-zа-я]/g, ''); }

  /** Общие слова двух списков по порядку: пары [i, j]. */
  function pairs(a, b) {
    var n = a.length, m = b.length, L = [], i, j, out = [];
    for (i = 0; i <= n; i++) { L.push([]); for (j = 0; j <= m; j++) L[i].push(0); }
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) L[i][j] = a[i] && a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    for (i = 0, j = 0; i < n && j < m;) {
      if (a[i] && a[i] === b[j]) { out.push([i++, j++]); }
      else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
    }
    return out;
  }
  /** Готовый текст поверх показанного: показанные слова на местах (знаки — из готового), дальше — готовый. */
  function settle(shown, full) {
    if (!shown.length) return full;
    var p = pairs(shown.map(norm), full.map(norm));
    if (!p.length) return shown.concat(full.slice(shown.length));
    var out = shown.slice(), last = p[p.length - 1];
    p.forEach(function (q) { out[q[0]] = full[q[1]]; });
    // после последнего общего слова показано столько-то — в готовом они прочитаны иначе
    return out.concat(full.slice(last[1] + 1 + (shown.length - 1 - last[0])));
  }

  function make(opt) {
    var keep = !!(opt && opt.keep);
    var rows = [], fin = {}, ids = 0, colors = {}, nColor = 0, into = {}, epoch = 0;
    function rootOf(s) { var n = 0; while (into[s] && n++ < 50) s = into[s]; return s; }
    function voice(s) { return s ? epoch + ':' + rootOf(s) : null; }
    function color(v) { if (!v) return null; if (colors[v] == null) colors[v] = nColor++; return colors[v]; }
    function add(seg, now, after) {
      var r = { id: 'r' + (++ids), seg: seg, w: [], n: 0, next: now, v: null, at: now, sure: true, live: false };
      var i = after ? rows.indexOf(after) : -1;
      if (i < 0) rows.push(r); else rows.splice(i + 1, 0, r);
      return r;
    }
    function set(r, w, now) {
      if (r.n >= r.w.length) r.next = Math.max(r.next, now);
      r.w = w; r.n = Math.min(r.n, w.length);
    }
    // сколько показанных слов — до первого, которое по готовому разбору сказал уже следующий
    function mine(shown, list, k) {
      var all = [], end = shown.length;
      for (var j = k; j < list.length; j++) all = all.concat(list[j].w);
      pairs(shown.map(norm), all.map(norm)).forEach(function (q) { if (q[1] >= list[k].w.length) end = Math.min(end, q[0]); });
      return shown.slice(0, end);
    }
    function liveRows(seg) { return rows.filter(function (r) { return r.live && r.seg === seg; }); }

    // фраза закончена: готовые реплики — на места показанных строк
    function finish(seg, now) {
      var us = fin[seg] || [], ls = liveRows(seg), last = null, list = [], from = 0;
      delete fin[seg];
      us.forEach(function (u) {
        var p = list[list.length - 1];
        if (p && p.v && p.v === u.v && !p.weak && !u.weak) { p.w = p.w.concat(u.w); p.sure = p.sure && u.sure; p.ns = p.ns.concat(u.ns); } else list.push(u);
      });
      // показанная строка достаётся реплике, с которой у неё больше всего общих слов
      ls.forEach(function (r) {
        r.live = false;
        var best = -1, sc = 0, k, n;
        for (k = from; k < list.length; k++) { n = pairs(r.w.map(norm), list[k].w.map(norm)).length; if (n > sc) { sc = n; best = k; } }
        if (best < 0 && ls.length === 1 && list.length) best = 0;
        if (best < 0) return;
        list[best].row = r; from = best + 1;
      });
      list.forEach(function (u, k) {
        var r = u.row;
        if (r) set(r, settle(mine(r.w, list, k), u.w), now);
        else { r = add(seg, now, last); set(r, u.w, now); }
        r.v = u.v || r.v; r.sure = u.sure; r.at = now; last = r;
        r.spk = u.spk || r.spk; r.track = u.track; r.ns = u.ns; if (u.t0 != null) r.t0 = u.t0;
      });
      if (rows.length > 12) rows.splice(0, rows.length - 12);
    }

    function feed(x, now) {
      if (x.kind === 'spkmerge') {
        if (x.from && x.to && rootOf(x.from) !== rootOf(x.to)) {
          var f = voice(x.from), t = voice(x.to);
          into[rootOf(x.from)] = rootOf(x.to);
          if (colors[t] == null && colors[f] != null) colors[t] = colors[f];
          rows.forEach(function (r) { if (r.v === f) r.v = t; });
        }
        return;
      }
      if (x.kind === 'part') {
        var ls = (x.lines || []).filter(Boolean), have = liveRows(x.seg);
        ls.forEach(function (s, i) {
          var r = have[i] || (have[i] = add(x.seg, now, have[i - 1]));
          r.live = true; r.seen = now; r.track = x.track; if (r.t0 == null) r.t0 = x.t0 != null ? x.t0 : x.seg;
          set(r, words(s), now);
        });
        if (x.spk && ls.length === 1) { have[0].v = voice(x.spk); have[0].spk = x.spk; }
        return;
      }
      if (x.kind === 'utt') {
        var w = words(x.text);
        if (!w.length) return;
        var seg = x.seg == null ? 'x' + (++ids) : x.seg;
        (fin[seg] = fin[seg] || []).push({ seg: seg, w: w, v: voice(x.spk), weak: !!x.weak, sure: x.sure !== false, at: now,
          spk: x.spk || null, track: x.track, t0: x.t0, ns: x.n == null ? [] : [x.n] });
        if (x.seg == null) finish(seg, now);       // служба без меток фраз (Whisper) — сразу
        return;
      }
      if (x.kind === 'partend') finish(x.seg, now);
    }

    function reveal(r, now) {
      while (r.n < r.w.length && now >= r.next) {
        r.n++; r.at = now;
        r.next = Math.max(r.next, now - 100) + Math.max(STEP_MIN, Math.min(STEP_MAX, PACE / Math.max(1, r.w.length - r.n)));
      }
    }
    // строки на сейчас; rest — слова, которые вот-вот проявятся: место под них уже занято
    function view(now) {
      Object.keys(fin).forEach(function (s) { if (now - fin[s][0].at > 1500) finish(fin[s][0].seg, now); });
      rows.forEach(function (r) { if (r.live && now - r.seen > STUCK) r.live = false; reveal(r, now); });
      rows = rows.filter(function (r) { return keep || r.live || now - r.at < life(r.w.join(' ')) + 600; });
      var out = rows.filter(function (r) { return r.n; }).map(function (r) {
        var t = r.w.slice(0, r.n).join(' '), all = life(r.w.join(' '));
        if (r.live && r.n === r.w.length) t = t.replace(/(?:\.{1,3}|…)$/, '');       // точка посреди фразы — догадка модели
        return { id: r.id, text: t, rest: r.w.slice(r.n).join(' '), live: r.live, c: color(r.v), gone: !r.live && now - r.at >= all, shaky: !r.sure,
          spk: r.spk ? rootOf(r.spk) : null, track: r.track, t0: r.t0, ns: r.ns || [] };
      });
      if (keep) return out;
      out = out.slice(-MAX);
      out.forEach(function (o, i) { o.old = !o.gone && i < out.length - 2; });
      return out;
    }
    /** Через сколько мс перерисовать: ближайшее слово или обычный шаг. */
    function wait(now) {
      var t = 400;
      rows.forEach(function (r) { if (r.n < r.w.length) t = Math.min(t, Math.max(16, r.next - now)); });
      return t;
    }
    return { feed: feed, view: view, wait: wait, busy: function () { return !!((keep ? rows.some(function (r) { return r.live || r.n < r.w.length; }) : rows.length) || Object.keys(fin).length); },
      reset: function () { rows = []; fin = {}; into = {}; },
      newVoices: function () { epoch++; into = {}; fin = {}; rows.forEach(function (r) { r.live = false; }); } };
  }
  var api = { make: make, MAX: MAX, life: life, settle: settle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SubsLines = api;
})(typeof window !== 'undefined' ? window : this);

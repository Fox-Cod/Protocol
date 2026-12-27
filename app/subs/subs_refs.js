/**
 * subs_refs.js — статьи, названные вслух, в строке субтитров (без окна; проверка — npm run test:subs).
 *
 * GigaAM пишет одно и то же по-разному: «12.8», «12.08 УК», «16—12», «шесть два», «семнадцатая.6».
 * Правило одно — не выдумывать: нужен признак («статья», «УК», «Уголовного кодекса») рядом с номером
 * И такой номер в законах выбранного сервера. Чего нет в базе — просто текст, без подсветки.
 *
 * make(arts) — arts: [{ s: 'УК', k: 'uk' | 'ak' | 'dk' | 'pk' | '', n: '12.8', t: 'название', d: 1 — номер повторяется }]
 * find(text) → [{ i, len, s, n, t, or? }] — место в строке и статья. Кодекс не назван, а номер есть в двух
 *   главных кодексах — второй в or; больше чем в двух — не угадать, подсветки нет.
 * ES5: окно Protocol — классический <script>.
 */
(function (root) {
  'use strict';
  // слово → число; порядковые — по началу слова («двенадцатой», «семнадцатая»)
  var WORDS = [[/^одиннадцат/, 11], [/^двенадцат/, 12], [/^тринадцат/, 13], [/^четырнадцат/, 14], [/^пятнадцат/, 15], [/^шестнадцат/, 16],
    [/^семнадцат/, 17], [/^восемнадцат/, 18], [/^девятнадцат/, 19], [/^двадцат/, 20], [/^тридцат/, 30], [/^сорок/, 40], [/^пятьдесят/, 50], [/^шестьдесят/, 60],
    [/^семьдесят/, 70], [/^восемьдесят/, 80], [/^девяносто/, 90], [/^сто$/, 100],
    [/^(?:один|одна|перв(?:ая|ой|ую|ый|ое))$/, 1], [/^(?:два|две|втор(?:ая|ой|ую|ое))$/, 2], [/^(?:три|треть(?:я|ей|ю|е)|третий)$/, 3],
    [/^(?:четыре|четв[её]рт(?:ая|ой|ую|ый|ое))$/, 4], [/^(?:пять|пят(?:ая|ой|ую|ый|ое))$/, 5], [/^(?:шесть|шест(?:ая|ой|ую|ое))$/, 6],
    [/^(?:семь|седьм(?:ая|ой|ую|ое))$/, 7], [/^(?:восемь|восьм(?:ая|ой|ую|ое))$/, 8], [/^(?:девять|девят(?:ая|ой|ую|ый|ое))$/, 9], [/^(?:десять|десят(?:ая|ой|ую|ый|ое))$/, 10]];
  function word(w) { for (var i = 0; i < WORDS.length; i++) if (WORDS[i][0].test(w)) return WORDS[i][1]; return null; }
  // «статья 12, 8 лет»: восемь — не номер
  var UNIT = /^[\s,]*(?:лет|год|месяц|мес|минут|час|суток|дн|ден|тысяч|тыс|миллион|доллар|бакс|\$|%|процент|зв[её]зд|раз[а]?(?![а-яё])|штук|пачек|пачк|патрон|человек|метр|километр|км)/i;
  var KIND = [['pk', /^процессуальн/], ['pk', /^уголовно[\s-]*процессуальн/], ['uk', /^уголовн/], ['ak', /^административн/], ['dk', /^дорожн/]];

  // одна строка → лексемы: mark «статья», code кодекс, num число, sep разделитель, text прочее
  var RE = /(\d+(?:\.\d+)*)|((?:уголовно[\s-]*)?[а-яё]+\s+кодекс[а-яё]*)|([а-яё]+)|([.,:—–-]+)|(\s+)|([^\sа-яё\d])/gi;
  function lex(text) {
    var out = [], m;
    RE.lastIndex = 0;
    while ((m = RE.exec(text))) {
      var t = { i: m.index, end: m.index + m[0].length, k: 'text', v: m[0] };
      if (m[1]) { t.k = 'num'; t.p = m[1].split('.').map(Number); }
      else if (m[2]) {
        var low2 = m[2].toLowerCase(), kind = KIND.filter(function (x) { return x[1].test(low2); })[0];
        if (kind) { t.k = 'code'; t.kind = kind[0]; }
        else { RE.lastIndex = m.index + /^[а-яё]+/i.exec(m[2])[0].length; t.end = RE.lastIndex; t.v = text.slice(t.i, t.end); one(t); }
      } else if (m[3]) one(t);
      else if (m[4]) t.k = 'sep';
      else if (m[5]) t.k = 'sp';
      out.push(t);
    }
    return out;
  }
  function one(t) {
    var w = t.v.toLowerCase(), n;
    if (/^(?:стать[а-яё]+|статей|ст)$/.test(w)) t.k = 'mark';
    else if (w === 'точка') t.k = 'sep';
    else if (w === 'пук') { t.k = 'code'; t.short = 'УК'; t.i += 1; }        // «по УК» слышится одним словом
    else if ((n = word(w)) != null) { t.k = 'num'; t.p = [n]; t.w = true; }
    else if (/^[А-ЯЁ]{2,6}$/.test(t.v)) { t.k = 'code'; t.short = t.v; }
  }

  function make(arts) {
    var by = {}, kinds = {}, shorts = {};
    (arts || []).forEach(function (a) {
      var key = a.s + '|' + a.n;
      if (!by[key]) by[key] = a;
      shorts[a.s] = 1;
      if (a.k && !kinds[a.k]) kinds[a.k] = a.s;
    });
    var MAIN = ['uk', 'ak', 'dk', 'pk'];
    // кодекс лексемы: сокращение сервера или его вид («УК» на сервере может зваться иначе)
    function codeOf(t) {
      if (t.kind) return kinds[t.kind] || null;
      if (shorts[t.short]) return t.short;
      return { 'УК': kinds.uk, 'АК': kinds.ak, 'ДК': kinds.dk, 'ПК': kinds.pk, 'УПК': kinds.pk }[t.short] || null;
    }
    // номер с места j: до трёх частей; берётся самая длинная, которая есть в базе
    function number(T, j, code, text, strict, sure) {
      var parts = [], ends = [], k = j, last = null;
      while (k < T.length && parts.length < 4) {
        var t = T[k];
        if (t.k === 'num') {
          // «двадцать два» словами — 22, а не 20.2
          if (t.w && last && last.w && last.p[0] >= 20 && last.p[0] % 10 === 0 && t.p[0] < 10 && parts.length) parts[parts.length - 1] += t.p[0];
          else { t.p.forEach(function (x) { parts.push(x); ends.push(t.end); }); }
          ends[parts.length - 1] = t.end; last = t; k++;
        } else if ((t.k === 'sp' || t.k === 'sep') && parts.length) k++;
        else break;
      }
      for (var n = Math.min(3, parts.length); n >= 1; n--) {
        var end = ends[n - 1], num = parts.slice(0, n).join('.');
        if ((n > 1 || !sure) && UNIT.test(text.slice(end))) continue;
        if (n === 1 && strict) continue;                 // одно число без «статьи» рядом с кодексом — мало
        var list = code ? [code] : MAIN.map(function (x) { return kinds[x]; }).filter(Boolean);
        var hit = list.map(function (s) { return by[s + '|' + num]; }).filter(Boolean);
        if (hit.length > 2) return null;
        if (hit.length) return { a: hit[0], or: hit[1], i: T[j].i, end: end };
      }
      return null;
    }
    function find(text) {
      text = String(text || '');
      if (!/стат|ст\.|кодекс|[А-ЯЁ]{2}|пук/i.test(text)) return [];
      var T = lex(text), out = [], near = null, nearAt = -99, list = false;
      for (var j = 0; j < T.length; j++) {
        var t = T[j];
        if (t.k === 'code') { var c = codeOf(t); if (c) { near = c; nearAt = t.end; t.c = c; } list = false; }
        if (t.k === 'mark') { list = true; }
        if (t.k === 'text' && !/^(?:и|по|номер|часть)$/i.test(t.v)) list = false;
        if (t.k !== 'num') continue;
        // что стоит сразу перед номером и сразу после него
        var b = j - 1; while (b >= 0 && (T[b].k === 'sp' || T[b].k === 'sep')) b--;
        var prev = b >= 0 ? T[b] : null, e = j;
        while (e < T.length && (T[e].k === 'num' || T[e].k === 'sp' || T[e].k === 'sep')) e++;
        var next = e < T.length ? T[e] : null, after = next && next.k === 'code' ? codeOf(next) : null;
        var marked = (prev && prev.k === 'mark') || list;
        var code = after || (prev && prev.k === 'code' ? prev.c : null) || (marked && t.i - nearAt < 40 ? near : null);
        // названный кодекс, которого у сервера нет, — не повод взять другой
        if ((prev && prev.k === 'code' && !prev.c) || (next && next.k === 'code' && !after && next.kind)) { j = e - 1; continue; }
        if (!marked && !code) { j = e - 1; continue; }
        var r = number(T, j, code, text, !marked && !(prev && prev.k === 'code'), !!(prev && prev.k === 'mark'));
        if (r) {
          var x = { i: r.i, len: r.end - r.i, s: r.a.s, n: r.a.n, t: r.a.d ? '' : r.a.t };
          if (r.or) x.or = { s: r.or.s, n: r.or.n, t: r.or.d ? '' : r.or.t };
          out.push(x);
          while (j + 1 < T.length && T[j + 1].i < r.end) j++;
          list = marked;
        } else j = e - 1;
      }
      return out;
    }
    return { find: find };
  }
  // вид кодекса по названию документа
  function kindOf(title) {
    var t = String(title || '').toLowerCase();
    if (!/кодекс/.test(t) || /^приложени/.test(t)) return '';
    return /процессуальн/.test(t) ? 'pk' : /уголовн/.test(t) ? 'uk' : /административн/.test(t) ? 'ak' : /дорожн/.test(t) ? 'dk' : '';
  }
  var api = { make: make, kindOf: kindOf, word: word };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SubsRefs = api;
})(typeof window !== 'undefined' ? window : this);

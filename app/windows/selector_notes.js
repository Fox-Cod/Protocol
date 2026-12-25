/* «Мои заметки» в Селекторе (25.12.2026, просьба автора): навели на действие — рядом окошко с заметками, которые человек отметил в Избранном
   (значок Селектора, до восьми); щелчок вешает заметку поверх игры, ещё раз — убирает. Вид — без табличек (просьба автора в тот же день): точка и
   название на дуге, продолжающей кольцо Селектора; у списка и полосы — на прямой. Светлая — только выбранная, под названием — начало её текста.
   Заметки — записи lumenFavs (note, custom) с пометкой sel (когда отмечена): хранилище у страниц Protocol общее.
   Открыто наведением — цифры по-прежнему выбирают действия; выбрали само действие (щелчок, цифра) — окошко остаётся, и цифры выбирают заметку.
   «Отпусканием» курсора на экране нет, и целиться в строку нечем: выделение едет по заметкам вслед за движением мыши (glide). */
window.SelectorNotes = function (d) {
  'use strict';
  var LOOK = window.SelectorLook, box = d.el('notes'), list = [], rows = [], area = null, on = false, stick = false, cur = null, last = Infinity, closing = 0, againT = 0, openT = 0, pt = null;
  var seen = null, still = null, gl = null, shownAt = 0, side = 1, way = 1;   // «Отпусканием»: где мышь, с какого места не двигалась, ход по заметкам

  function load(open) {
    var f = null, opened = open || [];
    try { f = JSON.parse(localStorage.getItem('lumenFavs') || '{}'); } catch (e) {}
    list = Object.keys(f && typeof f === 'object' ? f : {}).map(function (k) { return f[k]; })
      .filter(function (o) { return o && (o.type === 'note' || o.type === 'custom') && o.sel; })
      .sort(function (a, b) { return Number(a.sel) - Number(b.sel); }).slice(0, LOOK.NOTES).map(function (o) {
        var s = function (v) { return typeof v === 'string' ? v : ''; }, t = s(o.title).trim(), x = s(o.text).trim(), line = x.split(/\s*\n\s*/).filter(Boolean);
        var bare = !t || t === 'Заметка';   // у заметки без заголовка название — первая строка
        return { name: bare ? line[0] || 'Заметка' : t, sub: (bare ? line.slice(1) : line).join(' · '), on: opened.indexOf((t || 'Заметка') + '\u0001' + x) >= 0,
          note: { title: t || 'Заметка', text: s(o.text), html: s(o.html), titleHtml: s(o.titleHtml), titleAlign: s(o.titleAlign) } };
      });
  }
  function draw() {
    box.innerHTML = list.map(function (n, i) {
      var sub = n.on ? 'на экране — убрать' : n.sub;
      return '<div class="nr' + (n.on ? ' on' : '') + '" data-n="' + i + '" style="--i:' + i + '"><u></u><em>' + (i + 1) + '</em><p><b>' + d.esc(n.name.slice(0, 90)) + '</b>' + (sub ? '<i>' + d.esc(sub.slice(0, 120)) + '</i>' : '') + '</p></div>';
    }).join('') + '<svg><path></path></svg>';
    rows = [].slice.call(box.querySelectorAll('.nr'));
  }
  // Рядом со своим действием, целиком на экране; надписи не мельче читаемого, каким бы маленьким ни был Селектор.
  // Строки — через равные промежутки по высоте, начало каждой — на окружности вокруг середины кольца, снаружи значков
  var STEP = 38, WIDE = 300;
  function place() {
    var g = d.geo(), v = g.view, q = LOOK.place(v, g.n)[g.i], s = g.scale, W = innerWidth, H = innerHeight, n = list.length;
    if (!q) return;
    var k = { xs: 0.85, s: 0.92, l: 1.15, xl: 1.35 }[g.size] || 1, z = Math.min(Math.max(0.75, Math.min(1.5, H / 1080) * 1.12 * k), (H - 20) / (n * STEP + 10));
    var X = g.x + q.x * s, Y = g.y + q.y * s, step = STEP * z, h = n * step, bar = v === 'bar', line = bar || v === 'list';
    var cx = v === 'edge' ? g.x + LOOK.EDGE.off * s : g.x, R = (v === 'edge' ? 306 : v === 'arc' ? 300 : 286) * s, lim = R * 0.88, top = Y - h / 2, right = v !== 'edge' && (v === 'list' || q.x >= -1);
    if (bar) top = g.y - 142 * s - h;
    else if (!line && h < 2 * lim) top = Math.max(g.y - lim, Math.min(g.y + lim - h, top));
    top = Math.max(10, Math.min(H - 10 - h, top));
    var tall = Math.max(R, Math.max(Math.abs(top - g.y), Math.abs(top + h - g.y)) / 0.87);   // строк больше, чем высоты у кольца, — дуга положе
    var at = function (y) { return bar ? 0 : v === 'list' ? (right ? 360 * s : -34 * s) : R * Math.sqrt(Math.max(0.25, 1 - Math.pow((y - g.y) / tall, 2))); };
    var room = function (r) { var w = Infinity; for (var i = 0; i < n; i++) { var a = at(top + (i + 0.5) * step); w = Math.min(w, r ? W - 8 - cx - a : cx - a - 8); } return w; };
    if (!bar && v !== 'edge' && room(right) < 190 * z) { right = !right; if (room(right) < room(!right)) right = !right; }
    area = [];
    rows.forEach(function (e, i) {
      var y = top + (i + 0.5) * step, a = at(y), w = bar ? Math.min(WIDE * z, W - 16) : Math.min(WIDE * z, right ? W - 8 - cx - a : cx - a - 8), x = bar ? Math.max(8, Math.min(W - 8 - w, X - w / 2)) : right ? cx + a : cx - a - w;
      e.style.left = x.toFixed(1) + 'px'; e.style.top = (y - step / 2).toFixed(1) + 'px'; e.style.width = (w / z).toFixed(1) + 'px'; e.style.transform = 'scale(' + z.toFixed(3) + ')';
      area.push([x, y - step / 2, x + w, y + step / 2]);
    });
    box.className = bar ? 'mid' : right ? '' : 'left';
    side = bar || v === 'edge' ? 0 : right ? 1 : -1; way = v === 'edge' ? -1 : right ? 1 : -1;
    var path = '';
    if (!bar) for (var j = 0; j <= 24; j++) { var yy = top + step * 0.1 + (h - step * 0.2) * j / 24; path += (j ? 'L' : 'M') + (cx + (right ? 1 : -1) * (at(yy) + 8 * z)).toFixed(1) + ' ' + yy.toFixed(1); }
    path = path || 'M0 0'; box.querySelector('path').setAttribute('d', path); box.style.setProperty('--z', z.toFixed(3));
  }
  function mark(i) {
    if (i === cur) return;
    cur = i;
    rows.forEach(function (e, k) { e.classList.toggle('sel', k === i); });
  }
  function show() {
    clearTimeout(openT); openT = 0;
    if (on || !list.length) return;
    on = true; cur = null; last = Infinity; closing = 0;
    gl = null; shownAt = Date.now();
    draw(); document.body.classList.add('menu'); place();
  }
  function hide() {
    clearTimeout(openT); clearTimeout(againT); openT = 0;
    if (on) document.body.classList.remove('menu', 'stick');
    on = stick = false; cur = null; pt = null; gl = null;
  }
  function rowAt(x, y) { var e = document.elementFromPoint(x, y), r = e && e.closest ? e.closest('#notes [data-n]') : null; return r ? +r.getAttribute('data-n') : null; }
  function far(x, y) { return Math.min.apply(null, (area || []).map(function (r) { return Math.hypot(Math.max(r[0] - x, 0, x - r[2]), Math.max(r[1] - y, 0, y - r[3])); })); }

  // «Отпусканием»: 30 px мыши — одна заметка, где бы ни был невидимый курсор (хоть у края экрана). Мышь у действия остановилась или пошла к окошку —
  // выбирают заметку; прошла мимо не задерживаясь — следующее действие. Обратно к середине — отпустить окошко
  function glide(x, y) {
    var now = Date.now(), p = seen || { x: x, y: y }, dx = x - p.x, dy = y - p.y, rest = still ? now - still.t : 0;
    seen = { x: x, y: y };
    if (!still || Math.hypot(x - still.x, y - still.y) > 6) still = { x: x, y: y, t: now };
    if (!on) return false;
    var g = d.geo(), bar = g.view === 'bar', q = LOOK.place(g.view, g.n)[g.i];
    if (!gl) gl = { on: false, x: p.x, y: p.y, away: 0 };
    if (!gl.on) {
      var tx = x - gl.x, ty = y - gl.y;
      var to = bar ? Math.abs(ty) > 18 && Math.abs(ty) > 1.5 * Math.abs(tx) : Math.abs(q.x) > Math.abs(q.y) && tx * way > 18 && Math.abs(tx) > 1.5 * Math.abs(ty);
      if (rest < 160 && !(to && now - shownAt > 220)) return false;
      start(rest < 160 ? { x: x, y: y } : p, g.y + q.y * g.scale);
    }
    var last = list.length - 1, r = gl.r + (y - gl.y) / gl.step;
    if (r < 0 || r > last) { gl.r = r < 0 ? 0 : last; gl.y = y; r = gl.r; }   // дальше последней не едет, и обратный ход слышен сразу
    // уходят — вбок: от окошка к середине, у полосы и «У края» — в любую сторону
    if (Math.abs(dx) > 1.2 * Math.abs(dy)) gl.away = side ? Math.max(0, gl.away - dx * side) : gl.away + dx;
    if (Math.abs(gl.away) > 60 && d.at(x, y) !== g.i) { hide(); return false; }
    if (!gl.go && Math.hypot(x - gl.x0, y - gl.y0) < 10) return true;   // рука дрогнула — ещё не выбор: отпустят — окошко останется
    gl.go = true;
    if (gl.row == null || Math.abs(r - gl.row) > 0.62) gl.row = Math.round(r);
    mark(gl.row);
    return true;
  }
  // откуда едет: ближайшая к действию заметка — но так, чтобы до любой хватило экрана
  function start(p, Y) {
    var last = list.length - 1, step = 30 * Math.max(0.8, innerHeight / 1080), a = 0, min = Infinity;
    area.forEach(function (r, i) { var m = Math.abs((r[1] + r[3]) / 2 - Y); if (m < min) { min = m; a = i; } });
    a = Math.max(last - Math.max(0, innerHeight - 3 - p.y) / step, Math.min(Math.max(0, p.y - 2) / step, a));
    gl = { on: true, step: step, away: 0, x: p.x, y: p.y, x0: p.x, y0: p.y, row: null, go: false, r: Math.max(0, Math.min(last, a)) };
  }

  // Мышь. true — она у окошка или идёт к нему: действие не меняется. Дорога от значка бывает через соседние действия, поэтому, пока расстояние
  // до окошка уменьшается, выбор держится; остановились на полпути — через четверть секунды решает место курсора
  function move(x, y) {
    if (d.blind() && !stick) return glide(x, y);
    if (!on) return false;
    pt = { x: x, y: y };
    var i = rowAt(x, y), r = far(x, y);
    mark(i);
    clearTimeout(againT);
    if (i != null || r < 14 || stick) { last = r; return true; }
    if (last === Infinity) { last = r; return false; }
    if (r < last - 0.7) { last = r; closing = Date.now(); }
    else if (r > last + 3) { last = r; closing = 0; }
    if (Date.now() - closing > 250) return false;
    againT = setTimeout(function () { if (on && pt) { closing = 0; d.again(pt.x, pt.y); } }, 260);
    return true;
  }
  function pick(i) { if (!list[i]) return false; d.pick(list[i].note); return true; }

  return {
    load: load, hide: hide, reset: function () { hide(); seen = still = null; }, move: move, count: function () { return list.length; }, on: function () { return on; },
    // действие выбрано (true) или уже другое; мимо проносят мышь — окошко не мигает
    sel: function (yes) { if (!yes) { hide(); return; } if (!on && !openT && list.length) openT = setTimeout(show, 90); },
    // выбрали само действие: окошко остаётся, цифры — у заметок
    stay: function () { show(); if (on) { stick = true; document.body.classList.add('stick'); } return on; },
    click: function (x, y) { if (!on) return false; if (d.blind() && !stick && cur != null) return pick(cur); var i = rowAt(x, y); if (i != null) return pick(i); if (far(x, y) < 14) return true; return false; },
    release: function () { return on && cur != null && pick(cur); },
    key: function (key, num) {
      if (!stick) return false;
      if (num != null) { pick(num); return true; }
      if (key === 'ArrowRight' || key === 'ArrowDown') { mark(cur == null ? 0 : (cur + 1) % list.length); return true; }
      if (key === 'ArrowLeft' || key === 'ArrowUp') { mark(cur == null ? list.length - 1 : (cur + list.length - 1) % list.length); return true; }
      if (key === 'Enter' || key === ' ') { if (cur != null) pick(cur); return true; }
      return true;
    }
  };
};

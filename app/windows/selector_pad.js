/* Ввод текста прямо в Селекторе (25.12.2026, просьба игрока через автора): гражданин показал документы один раз — офицер, не уходя в другое
   окно, записал имя и статик, а у планшета открыл Селектор снова и взял записанное щелчком.
   Открыли Селектор — записанное уже видно полоской вверху экрана (strip): щелчок по имени или статику — скопировать именно его и в игру.
   Tab (LOOK.writeKey) — круг уходит, там же строка ввода и список: середина экрана свободна, документ виден, пока
   пишут. Enter — записать и в игру. Вверху занято (большой размер, карточка Bodycam) — полоска встаёт в свободный угол.
   Статик — номер персонажа, всегда с «#»: голое число в записи — он («14920 Иван Петров» → «#14920»), «№» с русской раскладки — тоже.
   Строки — localStorage.lumenPad [{t, at}]: едут в «Копию Protocol», стираются сбросом, наружу не уходят. */
window.SelectorPad = function (d) {
  'use strict';
  var tidy = window.SelectorPad.tidy, split = window.SelectorPad.split;
  var KEY = 'lumenPad', MAX = 100, api = d.api, rows = [], on = false, since = 0, busy = false, armT = 0, saved = true;
  var BIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
  var box = d.el('pad'), q = d.el('pq'), list = d.el('pl'), hint = d.el('ph');

  // хранилище общее с Protocol: там бывает и чужое (копия, правленная руками) — берём только похожее на запись
  function load() {
    var a = null;
    try { a = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) {}
    rows = (Array.isArray(a) ? a : []).filter(function (r) { return r && typeof r.t === 'string' && r.t; })
      .slice(0, MAX).map(function (r) { return { t: r.t.slice(0, 200), at: Number(r.at) || 0 }; });
  }
  function store() {
    try { if (rows.length) localStorage.setItem(KEY, JSON.stringify(rows)); else localStorage.removeItem(KEY); saved = true; } catch (e) { saved = false; }
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function when(at) {
    var x = new Date(at), n = new Date();
    if (!at || isNaN(x)) return '';
    return x.toDateString() === n.toDateString() ? two(x.getHours()) + ':' + two(x.getMinutes()) : two(x.getDate()) + '.' + two(x.getMonth() + 1);
  }
  function say(t) {
    hint.textContent = t || (!saved ? 'Не сохранилось: нет места в хранилище' : rows.length ? 'Enter — записать · щелчок — скопировать' : 'Enter — записать · ПКМ — закрыть');
  }
  var drawn = [], byeT = 0;   // что в списке на экране: пока удалённая строка уезжает, номера в нём прежние
  function draw() {
    disarm(); clearTimeout(byeT); drawn = rows.slice();
    list.innerHTML = rows.map(function (r, i) {
      var s = split(r.t), e = d.esc;
      return '<li>' + (s.name ? '<b data-copy="' + e(s.name) + '" title="Скопировать">' + e(s.name) + '</b>' : '') + (s.id ? '<u data-copy="' + e(s.id) + '" title="Скопировать">' + e(s.id) + '</u>' : '')
        + '<i>' + when(r.at) + '</i><s data-del="' + i + '" title="Удалить"><q>✕</q></s></li>';
    }).join('');
    d.el('pc').style.display = rows.length > 1 ? '' : 'none';
    say();
  }
  function bye(gone) {
    rows = rows.filter(function (r) { return gone.indexOf(r) < 0; }); store(); disarm();
    [].forEach.call(list.children, function (e, i) { if (gone.indexOf(drawn[i]) >= 0) e.className = 'bye'; });
    clearTimeout(byeT); byeT = setTimeout(draw, d.cfg().anim ? 210 : 0);
  }
  function disarm() { clearTimeout(armT); armT = 0; d.el('pc').innerHTML = BIN; d.el('pc').className = ''; }
  function fit() {
    var k = { xs: 0.85, s: 0.92, l: 1.15, xl: 1.35 }[d.cfg().size] || 1, z = Math.max(0.85, Math.min(1.6, innerHeight / 1080) * k);
    box.style.transform = 'translateX(-50%) scale(' + Math.min(z, (innerWidth - 16) / 270, (innerHeight * 0.93 - 8) / 140).toFixed(3) + ')';
  }

  var bar = d.el('ps'), shown = false;
  function inside(x, y) { if (!shown || on) return null; var r = bar.getBoundingClientRect(); return x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8 ? document.elementFromPoint(x, y) || bar : null; }
  function chip(x, y) { var e = inside(x, y); return e && e.closest ? e.closest('#ps [data-copy]') : null; }
  function off() { shown = false; document.body.classList.remove('strip'); }
  // Полоска: сколько последних записей помещается (до трёх) и где она ничего не закрывает
  function strip() {
    off(); load();
    if (!d.cfg().pad) return;
    shown = true; document.body.classList.add('strip');
    var z = Math.max(0.85, Math.min(1.6, innerHeight / 1080)), n = Math.min(3, rows.length), W = innerWidth, H = innerHeight, e = d.esc;
    bar.style.transform = 'scale(' + z.toFixed(3) + ')'; bar.style.left = bar.style.top = '0px';
    for (; n >= 0; n--) {
      bar.innerHTML = rows.slice(0, n).map(function (r) {
        var s = split(r.t);
        return '<span>' + (s.name ? '<b data-copy="' + e(s.name) + '">' + e(s.name) + '</b>' : '') + (s.id ? '<u data-copy="' + e(s.id) + '">' + e(s.id) + '</u>' : '') + '</span>';
      }).join('') + '<i>' + (n ? '' : 'Записать имя или #статик ') + '<kbd>' + d.key() + '</kbd></i>';
      if (bar.offsetWidth * z <= Math.min(W - 24, n > 1 ? 640 * z : W)) break;
    }
    var w = bar.offsetWidth * z, h = bar.offsetHeight * z, busy = d.busy(), m = Math.round(H * 0.03), at = null;
    [[(W - w) / 2, m], [12, m], [W - w - 12, m], [12, H - h - m], [W - w - 12, H - h - m], [(W - w) / 2, 4]].some(function (p) {
      var ok = busy.every(function (r) { return p[0] + w + 6 <= r.left || p[0] - 6 >= r.right || p[1] + h + 4 <= r.top || p[1] - 4 >= r.bottom; });
      if (ok) at = p;
      return ok;
    });
    if (!at) { off(); return; }   // места нет вовсе (маленький экран, самый крупный размер): записи видны при вводе
    bar.style.left = at[0].toFixed(1) + 'px'; bar.style.top = at[1].toFixed(1) + 'px';
  }

  function open() {
    if (on) return;
    off();
    on = true; busy = false; since = Date.now();
    load(); draw(); fit(); list.scrollTop = 0;
    document.body.classList.add('writing');
    q.focus();
    if (api.write) api.write();   // главный процесс: окно вперёд, цифры снова печатаются, а не выбирают действие
  }
  function hide() { on = false; off(); clearTimeout(armT); document.body.classList.remove('writing'); q.blur(); }   // недописанное остаётся в поле
  function copy(t) {
    if (busy) return;
    busy = true;
    if (api.copy) api.copy(t);
    if (on) say('Скопировано: ' + t); else bar.innerHTML = '<i>Скопировано: ' + d.esc(t) + ' <kbd>Ctrl+V</kbd></i>';
    setTimeout(function () { if (busy) { busy = false; d.close(); } }, 550);
  }
  // Щелчки приходят точкой: пока Селектор на экране, мышь забирает помощник (system/mouse_hold.js), и своих событий у страницы может не быть
  function click(x, y) {
    if (busy || Date.now() - since < 250) return;   // щелчок, которым ввод открыли
    var e = document.elementFromPoint(x, y), at = function (s) { return e && e.closest ? e.closest(s) : null; }, c = at('[data-copy]'), k = at('[data-del]');
    if (!at('#pad')) { d.close(); return; }
    if (c) { copy(c.getAttribute('data-copy')); return; }
    if (k) { var r = drawn[+k.getAttribute('data-del')]; if (r) bye([r]); }
    else if (at('#pc')) {
      if (armT) bye(drawn.slice());
      else { d.el('pc').textContent = 'Стереть все?'; d.el('pc').className = 'arm'; armT = setTimeout(disarm, 4000); }
    }
    q.focus(); if (!document.hasFocus() && api.write) api.write();
  }
  q.addEventListener('keydown', function (e) {
    if (e.key === 'Tab') { e.preventDefault(); return; }   // им ввод открывают: фокус из строки не уводит
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    if (e.repeat || busy) return;
    var t = tidy(q.value);
    if (t) {
      load(); rows = rows.filter(function (r) { return r.t !== t; }); rows.unshift({ t: t, at: Date.now() }); rows = rows.slice(0, MAX);
      q.value = ''; store(); list.scrollTop = 0; draw();
      if (!saved) return;
    }
    if (!e.shiftKey) d.close();
  });
  window.addEventListener('resize', fit);
  window.addEventListener('storage', function (e) { if (on && (e.key === KEY || e.key === null)) { load(); draw(); } });

  return {
    open: open, hide: hide, click: click, on: function () { return on; }, strip: strip, busy: function () { return busy; },
    // мышь на полоске: действие под ней не выбирается; щелчок (или «Отпусканием») по имени или статику — скопировать, по остальному — писать
    over: function (x, y) {
      var c = chip(x, y);
      [].forEach.call(bar.querySelectorAll('[data-copy]'), function (e) { e.classList.toggle('hot', e === c); });
      return !!inside(x, y);
    },
    hit: function (x, y) { if (!inside(x, y)) return false; var c = chip(x, y); if (c) copy(c.getAttribute('data-copy')); else d.write(); return true; },
  };
};
window.SelectorPad.NOT = /^(паспорт\S*|номер|тел\S*|жетон\S*|удостоверени\S*|авто\S*|машин\S*|серия|лицензи\S*|лет|id)$/i;   // число рядом с этим — не статик
window.SelectorPad.tidy = function (t) {
  t = String(t || '').replace(/[№#]\s*(?=\d)/g, '#').replace(/\s+/g, ' ').trim();
  var w = t.split(' '), num = w.filter(function (x) { return /^\d{1,7}$/.test(x); });
  if (num.length !== 1 || /#\d/.test(t)) return t;
  var i = w.indexOf(num[0]);
  if ((i && window.SelectorPad.NOT.test(w[i - 1])) || (w[i + 1] && window.SelectorPad.NOT.test(w[i + 1]))) return t;
  w[i] = '#' + w[i];
  return w.join(' ');
};
// запись — имя и статик порознь: в планшет вставляют что-то одно
window.SelectorPad.split = function (t) {
  var m = /(^|\s)(#\d{1,7})(?=\s|[,.;]|$)/.exec(t);
  if (!m) return { name: t, id: '' };
  return { name: (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/\s+/g, ' ').replace(/^[\s,.;—-]+|[\s,;—-]+$/g, ''), id: m[2] };
};

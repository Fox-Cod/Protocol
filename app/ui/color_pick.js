/* Свой цвет (25.12.2026, просьба автора: системное окно Chromium белое и чужое, оформить его нельзя).
   ColorPick.open(у чего открыть, '#rrggbb', цвет => …) — поле оттенка, полоса тонов, пипетка, «было — стало» и код.
   Цвет меняется сразу, пока ведут мышь (не чаще кадра). Щелчок мимо или Enter — оставить, Esc — вернуть прежний.
   Проверка — npm run test:color. */
window.ColorPick = (function () {
  'use strict';
  var box = null, st = null;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function hex(r, g, b) { return '#' + [r, g, b].map(function (x) { x = clamp(Math.round(x), 0, 255).toString(16); return x.length < 2 ? '0' + x : x; }).join(''); }
  function rgb(h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); }
  // h 0…360, s и v 0…1
  function toHsv(c) {
    var p = rgb(c).map(function (x) { return x / 255; }), M = Math.max.apply(null, p), m = Math.min.apply(null, p), d = M - m, h = 0;
    if (d) h = M === p[0] ? ((p[1] - p[2]) / d + 6) % 6 : M === p[1] ? (p[2] - p[0]) / d + 2 : (p[0] - p[1]) / d + 4;
    return { h: h * 60, s: M ? d / M : 0, v: M };
  }
  function toHex(q) {
    var f = function (n) { var k = (n + q.h / 60) % 6; return 255 * (q.v - q.v * q.s * Math.max(0, Math.min(k, 4 - k, 1))); };
    return hex(f(5), f(3), f(1));
  }
  // что вписали: #7c74ff, 7c74ff, #abc, «124, 116, 255», rgb(124 116 255)
  function parse(t) {
    t = String(t || '').trim().toLowerCase();
    var m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/.exec(t), n;
    if (m) return '#' + (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]);
    n = /^(?:rgb)?\(?\s*(\d{1,3})[\s,;]+(\d{1,3})[\s,;]+(\d{1,3})\s*\)?$/.exec(t);
    return n && +n[1] < 256 && +n[2] < 256 && +n[3] < 256 ? hex(+n[1], +n[2], +n[3]) : '';
  }

  var HTML = '<div class="cp-sv" tabindex="0" role="slider" aria-label="Насыщенность и яркость"><i></i></div>'
    + '<input class="cp-h" type="range" min="0" max="360" step="1" aria-label="Тон">'
    + '<div class="cp-row"><div class="cp-two"><button class="cp-was" title="Вернуть прежний"></button><span class="cp-now" title="Новый цвет"></span></div>'
    + '<input class="cp-hex" spellcheck="false" maxlength="20" aria-label="Код цвета" title="Код: #7c74ff или 124, 116, 255">'
    + '<button class="cp-pip" title="Пипетка — взять цвет с экрана"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13.500 6.500l4 4"/><path d="M15 8l2.600-2.600a2 2 0 0 1 2.900 0 2 2 0 0 1 0 2.900L18 11"/><path d="M14.500 9.500L6 18l-2.500 2.500"/><path d="M11.500 6.500l6 6"/><path d="M12.500 8.500L5 16v3h3l7.500-7.500"/></svg></button></div>';

  function paint(from) {
    var c = st.c, sv = st.sv, q = st.q;
    sv.style.backgroundColor = toHex({ h: q.h, s: 1, v: 1 });
    sv.firstChild.style.left = q.s * 100 + '%'; sv.firstChild.style.top = (1 - q.v) * 100 + '%'; sv.firstChild.style.backgroundColor = c;
    sv.setAttribute('aria-valuetext', c);
    st.hue.value = q.h; st.hue.style.setProperty('--h', toHex({ h: q.h, s: 1, v: 1 }));
    st.now.style.backgroundColor = c;
    if (from !== 'hex') { st.hex.value = c.toUpperCase(); st.hex.classList.remove('bad'); }
  }
  function tell() {
    if (st.raf) return;
    var s = st;
    s.raf = requestAnimationFrame(function () { s.raf = 0; send(s); });
  }
  function send(s) { if (s.sent !== s.c) { s.sent = s.c; s.on(s.c); } }
  // тон у серого и чёрного из кода не узнать — остаётся тот, что выбран, и полоса не прыгает
  function put(c, from) { var q = toHsv(c); if (!q.s || !q.v) q.h = st.q.h; if (!q.v) q.s = st.q.s; st.q = q; st.c = c; paint(from); tell(); }
  function mix(from) { st.c = toHex(st.q); paint(from); tell(); }

  function place() {
    var z = parseFloat(document.body.style.zoom) || 1, a = st.at.getBoundingClientRect(), w = box.offsetWidth * z, h = box.offsetHeight * z;
    // offsetWidth у окна с масштабом бывает и с ним, и без него — мерить по экрану
    var r = box.getBoundingClientRect(); if (r.width) { w = r.width / st.k; h = r.height / st.k; }
    var under = a.bottom + 8 + h <= innerHeight - 8, x = clamp(a.left + a.width / 2 - w / 2, 8, Math.max(8, innerWidth - 8 - w)), y = under ? a.bottom + 8 : Math.max(8, a.top - 8 - h);
    // ни снизу, ни сверху не помещается (крупный текст в маленьком окне) — сбоку от кнопки
    if (!under && a.top - 8 - h < 8) { y = clamp(a.top + a.height / 2 - h / 2, 8, Math.max(8, innerHeight - 8 - h)); x = a.left - 8 - w >= 8 ? a.left - 8 - w : clamp(a.right + 8, 8, Math.max(8, innerWidth - 8 - w)); }
    box.style.left = x / z + 'px'; box.style.top = y / z + 'px';
    box.style.transformOrigin = (a.left + a.width / 2 - x) / z + 'px ' + (under ? '0' : '100%');
  }

  function open(at, value, on) {
    var same = st && st.at === at;
    close();
    if (same) return;   // второй щелчок по той же кнопке — закрыть
    var c = parse(value) || '#7c74ff';
    box = document.createElement('div'); box.className = 'cpick'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Свой цвет');
    box.innerHTML = HTML;
    var el = function (s) { return box.querySelector(s); };
    st = { at: at, on: on, was: c, c: c, sent: c, q: toHsv(c), raf: 0, k: 1, sv: el('.cp-sv'), hue: el('.cp-h'), hex: el('.cp-hex'), now: el('.cp-now') };
    el('.cp-was').style.backgroundColor = c;
    el('.cp-was').onclick = function () { if (st) put(st.was); };

    var drag = false, sv = st.sv;
    var go = function (e) { if (!st) return; var r = sv.getBoundingClientRect(); st.q.s = clamp((e.clientX - r.left) / r.width, 0, 1); st.q.v = 1 - clamp((e.clientY - r.top) / r.height, 0, 1); mix(); };
    sv.addEventListener('pointerdown', function (e) { if (e.button) return; drag = true; try { sv.setPointerCapture(e.pointerId); } catch (x) {} go(e); });
    sv.addEventListener('pointermove', function (e) { if (drag) go(e); });
    ['pointerup', 'pointercancel'].forEach(function (n) { sv.addEventListener(n, function () { drag = false; }); });
    sv.addEventListener('keydown', function (e) {
      var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], k = e.shiftKey ? 0.1 : 0.01;
      if (!d || !st) return;
      e.preventDefault(); st.q.s = clamp(st.q.s + d[0] * k, 0, 1); st.q.v = clamp(st.q.v + d[1] * k, 0, 1); mix();
    });
    st.hue.addEventListener('input', function () { if (!st) return; st.q.h = Number(st.hue.value) % 360; var keep = Number(st.hue.value); mix(); st.hue.value = keep; });
    st.hex.addEventListener('focus', function () { if (st) st.hex.select(); });
    st.hex.addEventListener('input', function () { if (!st) return; var v = parse(st.hex.value); st.hex.classList.toggle('bad', !v); if (v) put(v, 'hex'); });
    st.hex.addEventListener('blur', function () { if (st) paint(); });
    var pip = el('.cp-pip');
    if (!window.EyeDropper) pip.style.display = 'none';
    pip.onclick = function () {
      var s = st;
      if (!s) return;
      s.pip = true;   // пока берут цвет с экрана, щелчок мимо окошко не закрывает
      try { new window.EyeDropper().open().then(function (r) { if (st === s) put(parse(r.sRGBHex) || s.c); }).catch(function () {}).then(function () { setTimeout(function () { s.pip = false; }, 50); }); } catch (e) { s.pip = false; }
    };

    document.body.appendChild(box);
    // появление начинается с уменьшенного размера — место считать по полному
    var m = /matrix\(([\d.]+)/.exec(getComputedStyle(box).transform); st.k = m ? parseFloat(m[1]) || 1 : 1;
    paint(); place();
    window.addEventListener('pointerdown', outside, true); window.addEventListener('keydown', key, true);
    window.addEventListener('resize', close); window.addEventListener('wheel', roll, { capture: true, passive: true });
    st.watch = new MutationObserver(function () { if (st && !st.at.isConnected) close(); });
    st.watch.observe(document.body, { childList: true, subtree: true });
    sv.focus({ preventScroll: true });
  }
  function outside(e) {
    if (!st || st.pip || box.contains(e.target)) return;
    if (st.at.contains(e.target)) return;   // своя кнопка закроет сама (open)
    close();
  }
  function roll(e) { if (st && !box.contains(e.target)) close(); }
  function key(e) {
    if (!st) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (st.pip) return; put(st.was); close(true); }   // раньше «паники»: Protocol не сворачивается
    else if (e.key === 'Enter' && !(e.target && e.target.tagName === 'BUTTON')) { e.preventDefault(); e.stopImmediatePropagation(); close(true); }
  }
  function close(back) {
    if (!st) return;
    var s = st, b = box;
    st = box = null;
    if (s.raf) { cancelAnimationFrame(s.raf); s.raf = 0; }
    send(s);   // последний цвет — и если кадра не дождались
    s.watch.disconnect();
    window.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', key, true);
    window.removeEventListener('resize', close); window.removeEventListener('wheel', roll, { capture: true });
    b.inert = true;   // пока окошко гаснет (0,13 с), щелчки и клавиши — уже не ему
    b.classList.add('out'); setTimeout(function () { b.remove(); }, 130);
    if (back === true) try { s.at.focus({ preventScroll: true }); } catch (e) {}
  }
  return { open: open, close: close, parse: parse, toHsv: toHsv, toHex: toHex, shown: function () { return !!st; } };
})();

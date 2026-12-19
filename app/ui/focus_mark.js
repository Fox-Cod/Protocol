/* Знак «Фокус игры» — один на все окна (16.12.2026, выбор автора: «6г, по рамке»).
 *
 * В фокусе мышь у игры. Окно при этом не тускнеет: у него исчезает рамка, а внизу по центру остаётся тонкая синяя
 * чёрточка. Появляется она так: сверху в обе стороны бежит синяя линия, обходит окно по рамке и внизу сжимается
 * в чёрточку. Движение — один раз, 1,1 с, дальше ничего не рисуется (бесконечная анимация поверх игры дорога).
 *
 * Полоска у верхнего края экрана, общая для всех окон, — отдельно: focus_tab.js.
 *
 * Подключают окна поверх игры и главное:
 *   FocusMark.setup(function () { return { radius, big, logo, side } })
 *     logo — откуда бежит линия (логотип Protocol), нет — с середины края;
 *     side — 'l' / 'r': чёрточка у края, где стоит текст субтитров
 *   FocusMark.set(true | false)
 *   FocusMark.see(true | false)   // видно ли сейчас в окне хоть что-то (субтитры): нет — нет и чёрточки
 * Рамку убирает само окно (класс nofocus / focusmode).
 */
(function () {
  'use strict';
  var MS = 1100, OFF_MS = 200, SIDE = 14, BLUE = '#3d8bff';
  var on = false, seen = true, host = null, line = null, show = [], timer = 0, opts = function () { return {}; };

  function build() {
    if (host) return;
    host = document.createElement('div');
    host.id = 'focusmark';
    host.setAttribute('data-noappear', '');
    host.style.cssText = 'position:fixed;inset:0;z-index:99999;pointer-events:none;overflow:hidden;transition:opacity .3s ease;opacity:' + (seen ? 1 : 0);
    line = document.createElement('i');
    line.style.cssText = 'position:absolute;bottom:0;border-radius:2px;background:' + BLUE + ';box-shadow:0 0 0 1px rgba(8,10,20,.4);display:none';
    host.appendChild(line);
    document.body.appendChild(host);
  }
  function size(o) {
    var w = o.big ? 64 : 26, h = o.big ? 3 : 2;
    line.style.width = w + 'px'; line.style.height = h + 'px'; line.style.left = o.side === 'l' ? '0' : o.side === 'r' ? '100%' : '50%'; line.style.marginLeft = (o.side === 'l' ? SIDE : o.side === 'r' ? -w - SIDE : -w / 2) + 'px';
    return w;
  }
  function clear() {
    clearTimeout(timer);
    show.forEach(function (n) { n.remove(); });
    show = [];
    line.getAnimations().forEach(function (a) { a.cancel(); });
  }
  // две половины рамки: сверху вправо и влево, обе кончаются на месте чёрточки (c)
  function halves(w, h, r, x, c) {
    var y = h - 1, a = 'A' + r + ' ' + r + ' 0 0 ';
    return [
      'M' + x + ' 1H' + (w - 1 - r) + (r ? a + '1 ' + (w - 1) + ' ' + (1 + r) : '') + 'V' + (y - r) + (r ? a + '1 ' + (w - 1 - r) + ' ' + y : '') + 'H' + c,
      'M' + x + ' 1H' + (1 + r) + (r ? a + '0 1 ' + (1 + r) : '') + 'V' + (y - r) + (r ? a + '0 ' + (1 + r) + ' ' + y : '') + 'H' + c,
    ];
  }
  function play(o, len) {
    var w = innerWidth, h = innerHeight, NS = 'http://www.w3.org/2000/svg';
    var r = Math.max(0, Math.min(o.radius || 0, w / 2 - 2, h / 2 - 2)), lr = o.logo && o.logo.getBoundingClientRect(), from = !!(lr && lr.width);
    var x = Math.max(1 + r, Math.min(w - 1 - r, from ? lr.left + lr.width / 2 : w / 2));
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', w); svg.setAttribute('height', h);
    svg.style.cssText = 'position:absolute;left:0;top:0';
    host.appendChild(svg); show.push(svg);
    halves(w, h, r, x, o.side === 'l' ? SIDE + len / 2 : o.side === 'r' ? w - SIDE - len / 2 : w / 2).forEach(function (d) {
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', BLUE); p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linecap', 'round');
      svg.appendChild(p);
      var n = p.getTotalLength(), seg = n * 0.3;
      p.style.strokeDasharray = seg + ' ' + n * 2;
      p.style.strokeDashoffset = seg + 4;
      // кончается кусочком в половину чёрточки — на её месте и остаётся сама чёрточка
      p.animate([{ strokeDashoffset: seg + 4 }, { strokeDashoffset: -(n - len / 2) }],
        { duration: MS * 0.92, easing: 'cubic-bezier(.5,0,.25,1)', fill: 'both' });
    });
    line.animate([{ opacity: 0 }, { opacity: 0 }], { duration: MS * 0.92 });
    timer = setTimeout(clear, MS);
  }
  function set(v, quiet) {
    v = !!v;
    if (v === on) return;
    on = v;
    build(); clear();
    var o = opts() || {}, len = size(o);
    var still = quiet || !seen || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches;
    line.style.display = 'block';
    if (on) { if (!still) play(o, len); return; }
    if (still) { line.style.display = 'none'; return; }
    line.animate([{ transform: 'none' }, { transform: 'scaleX(0)' }], { duration: OFF_MS, easing: 'ease-in', fill: 'both' });
    timer = setTimeout(function () { clear(); line.style.display = 'none'; }, OFF_MS);
  }
  // окно показали, когда режим уже включён (зовёт main.js): линия бежит заново — до показа её никто не видел
  function again() {
    if (!on || !seen || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var o = opts() || {};
    clear(); play(o, size(o));
  }
  function see(v) { seen = !!v; if (host) host.style.opacity = seen ? 1 : 0; }
  window.FocusMark = { set: set, again: again, see: see, setup: function (f) { opts = f; }, MS: MS };
})();

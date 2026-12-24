/*
 * Рисунок видов Селектора, которым мало кружков (24.12.2026): доли колеса у «Секторов», кольцо, ход этапов и карточка
 * выбранного у «У края». Где стоят действия и куда указывает мышь — ui/selector_look.js (place, hit), стили — selector.html.
 */
window.SelectorViews = function (d) {
  'use strict';
  var LOOK = window.SelectorLook, E = d.el;
  function xy(r, a) { return (r * Math.cos(a)).toFixed(1) + ' ' + (r * Math.sin(a)).toFixed(1); }
  // доля кольца от угла a до b, радиусы r1 < r2
  function slice(r1, r2, a, b) {
    var big = b - a > Math.PI ? 1 : 0;
    return 'M' + xy(r2, a) + 'A' + r2 + ' ' + r2 + ' 0 ' + big + ' 1 ' + xy(r2, b) + 'L' + xy(r1, b) + 'A' + r1 + ' ' + r1 + ' 0 ' + big + ' 0 ' + xy(r1, a) + 'Z';
  }
  var G = LOOK.EDGE;

  function build() {
    var cfg = d.cfg(), items = d.items(), n = items.length, s = '';
    if (cfg.view === 'sectors') {
      items.forEach(function (it, i) {
        var w = Math.PI / n, a = -Math.PI / 2 + i * 2 * Math.PI / n, gap = n > 1 ? 0.014 : 0.0005;
        s += '<path data-i="' + i + '" d="' + slice(150, 246, a - w + gap, a + w - gap) + '"/>';
      });
    } else if (cfg.view === 'edge') {
      s = '<circle cx="' + G.off + '" cy="0" r="' + G.mid + '" fill="none" stroke="#0b0916" stroke-opacity=".5" stroke-width="' + (G.out - G.inn + 5) + '"/>'
        + '<circle cx="' + G.off + '" cy="0" r="' + G.mid + '" fill="none" stroke="' + LOOK.skin(cfg).bg + '" stroke-opacity="' + cfg.alpha / 100 + '" stroke-width="' + (G.out - G.inn) + '"/><g id="dots"></g>';
    }
    E('deco').innerHTML = s;
  }

  // «У края»: ход этапов — дугой внутри кольца, снизу вверх, как на картинке автора
  function dots(cam) {
    var g = E('dots');
    if (!g) return;
    var a = (cam && cam.dots) || [], n = a.length, col = { on: '#8f7bff', cur: '#fff', miss: '#ff8a82' }, from = 116, step = n ? 128 / n : 0;
    if (!cam) { g.innerHTML = ''; return; }
    var rad = function (x) { return x * Math.PI / 180; };
    g.innerHTML = '<circle cx="' + G.off + '" cy="0" r="188" fill="#0b0916" fill-opacity=".55"/>' + a.map(function (c, i) {
      return '<path transform="translate(' + G.off + ' 0)" d="' + slice(176, 184, rad(from + i * step + 1.2), rad(from + (i + 1) * step - 1.2)) + '" fill="' + (col[c] || '#fff') + '"' + (col[c] ? '' : ' fill-opacity=".28"') + '/>';
    }).join('');
  }

  function paint(p) {
    var cfg = d.cfg(), items = d.items();
    if (cfg.view === 'sectors') {
      var sk = LOOK.skin(cfg);
      [].forEach.call(E('deco').querySelectorAll('path'), function (e) {
        var i = +e.getAttribute('data-i'), on = i === p.sel, off = items[i].off;
        e.setAttribute('fill', on ? (off ? '#8d89a8' : sk.sel) : off ? sk.off : sk.bg);
        e.setAttribute('fill-opacity', on ? 1 : cfg.alpha / 100 * 0.94);
        e.style.transform = on ? 'scale(1.03)' : '';
      });
    }
    var t = E('text'), ms = E('ms');
    t.className = ''; t.style.removeProperty('--tx'); t.style.removeProperty('--ty');
    if (cfg.view !== 'edge') return;
    if (p.item) {
      var q = LOOK.place('edge', items.length)[p.sel];
      t.style.setProperty('--tx', (360 + q.x - 68 * Math.cos(q.a)).toFixed(1) + 'px'); t.style.setProperty('--ty', (270 + q.y + 60 * Math.sin(q.a)).toFixed(1) + 'px');
      // на Bodycam — какой сейчас этап
      if (p.item.id === 'cam' && p.cam && !p.cam.boot && !p.own && p.cam.title) { ms.className = ''; ms.textContent = (p.cam.stages && !p.cam.done ? p.cam.stage + ' / ' + p.cam.stages + '  ' : '') + p.cam.title; }
      else if (/^(warn|miss)$/.test(ms.className) && !p.own) { ms.className = ''; ms.textContent = ''; }
    } else if (p.cam) t.className = 'note';   // не выбрано ничего: этап и что не прозвучало — карточкой под кольцом
    else t.className = 'none';
    if (!p.item && p.cam && !/^(warn|miss)$/.test(ms.className)) ms.textContent = p.cam.title || p.cam.boot || 'Запись идёт';
  }
  return { build: build, paint: paint, dots: dots };
};

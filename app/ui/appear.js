/*
 * Плавное появление — одно правило на все окна Protocol (29.11.2026).
 *
 * Просьба автора: всё, что открывается, — окно, блок, текст, панель по кнопке —
 * должно появляться мягко, а не рывком. Классов, которые появляются по условию,
 * в окне больше сотни, и у 115 своей анимации не было; расставлять её каждому —
 * хрупко (следующий новый блок опять возникнет рывком). Поэтому здесь общее:
 *
 *  • новый элемент проявляется (прозрачность + сдвиг на 4 px); блок в обычном
 *    потоке ещё и плавно раздвигает то, что под ним, — без прыжка вёрстки;
 *  • элемент со своей анимацией (меню, модальные окна, сообщения чата, карточки
 *    оверлеев) не трогается — их движение уже задумано;
 *  • значки (svg) не трогаются: они меняются при каждом нажатии и мелькали бы;
 *  • элемент, который окно просто перерисовало на том же месте (снят и тут же
 *    вставлен такой же), не анимируется — иначе при наборе текста всё дрожало бы;
 *  • системная настройка «уменьшить движение» выключает всё;
 *  • само окно при открытии проявляется за 0,18 с;
 *  • исчезновение — зеркально (vanish): на место удалённого элемента встаёт его копия,
 *    гаснет и сворачивает высоту (боковая панель — ширину), потом убирается. Без копии:
 *    замена в том же месте (новое появится само), смена страницы, перерисовка.
 *
 * Сдвиг — свойством translate, а не transform: у всплывающих подсказок transform
 * уже занят центрированием, и анимация сбила бы их положение.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || !window.MutationObserver || !window.Element || !Element.prototype.animate) return;

  var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reduced() { return !!(mq && mq.matches); }

  var EASE = 'cubic-bezier(.4,0,.2,1)';
  var DUR = 200;            // мс — как --mid в lumen.html
  var MAX = 60;             // элементов за один раз; больше — это перерисовка, не «открылось»
  var REMOUNT_MS = 400;     // снят и вставлен такой же за это время — перерисовка
  var SKIP = { SCRIPT: 1, STYLE: 1, LINK: 1, META: 1, BR: 1, TEMPLATE: 1, OPTION: 1, NOSCRIPT: 1, IFRAME: 1, CANVAS: 1, VIDEO: 1, AUDIO: 1 };

  // родитель → { «тег.классы»: когда снят }
  var removed = new WeakMap();
  function sig(el) { return el.tagName + '.' + (el.getAttribute('class') || ''); }

  function noteRemoved(parent, node) {
    if (!(node instanceof Element)) return;
    var m = removed.get(parent);
    if (!m) { m = {}; removed.set(parent, m); }
    m[sig(node)] = Date.now();
  }
  function wasRemount(parent, node) {
    var m = removed.get(parent);
    var t = m && m[sig(node)];
    return !!(t && Date.now() - t < REMOUNT_MS);
  }

  function scrolls(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    var o = getComputedStyle(el).overflowY;
    return o === 'auto' || o === 'scroll';
  }

  function appear(el, i) {
    if (!(el instanceof HTMLElement) || SKIP[el.tagName]) return;
    if (el.closest('[data-noappear]')) return;
    var cs = getComputedStyle(el);
    if (cs.animationName && cs.animationName !== 'none') return;     // своя анимация
    if (cs.display === 'none' || cs.display === 'contents' || cs.visibility === 'hidden') return;
    var delay = Math.min(i, 8) * 18;                                    // короткая волна у списков
    var parent = el.parentElement;
    var pcs = parent ? getComputedStyle(parent) : null;
    // Раздвигать содержимое — только блоку в обычном потоке внутри обычного блока:
    // у ряда флексов высота задаётся соседями, у прокручиваемых списков (живая
    // запись Bodycam) прокрутка к низу читала бы ещё нулевую высоту.
    var grow = i < 4 && parent && parent !== document.body
      && /^(block|flex|grid|flow-root|list-item|table)$/.test(cs.display)
      && (cs.position === 'static' || cs.position === 'relative')
      && pcs && (pcs.display === 'block' || (pcs.display === 'flex' && /column/.test(pcs.flexDirection)) || pcs.display === 'grid')
      && !scrolls(parent);
    if (grow) {
      var h = el.offsetHeight;
      if (h > 0 && h <= 640) {
        var pt = cs.paddingTop, pb = cs.paddingBottom, bt = cs.borderTopWidth, bb = cs.borderBottomWidth;
        var ov = el.style.overflow;
        el.style.overflow = 'hidden';
        var a = el.animate([
          { height: '0px', paddingTop: '0px', paddingBottom: '0px', borderTopWidth: '0px', borderBottomWidth: '0px', opacity: 0, translate: '0 -3px' },
          { height: h + 'px', paddingTop: pt, paddingBottom: pb, borderTopWidth: bt, borderBottomWidth: bb, opacity: 1, translate: '0 0' }
        ], { duration: DUR + 30, easing: EASE, delay: delay, fill: 'backwards' });
        var done = function () { el.style.overflow = ov; };
        a.onfinish = done; a.oncancel = done;
        return;
      }
    }
    el.animate([{ opacity: 0, translate: '0 4px' }, { opacity: 1, translate: '0 0' }],
      { duration: DUR, easing: EASE, delay: delay, fill: 'backwards' });
  }

  // ── Исчезновение (29.11.2026) ──────────────────────────────────────────────
  // Окно удаляет элемент сразу, подождать нельзя. Поэтому на его место ставится
  // копия («призрак»): гаснет и сворачивает высоту (в ряду — ширину), содержимое
  // под ней мягко подтягивается; потом копия убирается. Копия без своих CSS-анимаций
  // (иначе модальное окно «въехало» бы ещё раз) и не ловит мышь.
  var EXIT = 180;
  var GHOST = 'data-appear-ghost';
  var ghosts = new WeakMap();        // родитель → { «тег.классы»: [копии] }
  function isGhost(n) { return n instanceof Element && n.hasAttribute(GHOST); }
  function pageLevel(parent) {
    return !parent || parent === document.body || parent === document.documentElement
      || parent.id === 'root' || (parent.classList && parent.classList.contains('main'));
  }
  // Вставили такой же, пока гасли копии, — перерисовка: убрать все копии этого вида
  // (быстрое «скрыть — показать» иначе давало двойников: 15 пунктов вместо 8)
  function dropGhost(parent, node) {
    var m = ghosts.get(parent), list = m && m[sig(node)];
    if (!list) return;
    delete m[sig(node)];
    list.forEach(function (g) { try { g.remove(); } catch (e) {} });
  }
  // Граница «страницы»: внутри .main — текущий раздел, иначе сам родитель
  function scopeOf(parent) {
    var root = parent.closest && parent.closest('.main > *');
    return root || parent;
  }
  function vanish(node, parent, before) {
    var g = node.cloneNode(true);
    g.setAttribute(GHOST, '');
    g.setAttribute('aria-hidden', 'true');
    if (before && before.parentNode === parent) parent.insertBefore(g, before); else parent.appendChild(g);
    var cs = getComputedStyle(g);
    if (cs.display === 'none' || cs.display === 'contents') { g.remove(); return null; }
    var pcs = getComputedStyle(parent);
    var flow = (cs.position === 'static' || cs.position === 'relative') && cs.float === 'none';
    var row = flow && /flex/.test(pcs.display) && !/column/.test(pcs.flexDirection);
    var col = flow && !row && /^(block|flex|grid|flow-root|list-item|table)$/.test(cs.display) && !scrolls(parent);
    var frames;
    if (col && g.offsetHeight > 0 && g.offsetHeight <= 1200) {
      g.style.overflow = 'hidden';
      frames = [
        { height: g.offsetHeight + 'px', paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, borderTopWidth: cs.borderTopWidth, borderBottomWidth: cs.borderBottomWidth, marginTop: cs.marginTop, marginBottom: cs.marginBottom, opacity: 1 },
        { height: '0px', paddingTop: '0px', paddingBottom: '0px', borderTopWidth: '0px', borderBottomWidth: '0px', marginTop: '0px', marginBottom: '0px', opacity: 0 }
      ];
    } else if (row && /^(block|flex|grid|flow-root)$/.test(cs.display) && g.offsetWidth > 0 && g.offsetWidth <= 700) {
      // боковая панель в ряду (список чатов): сужается, а не исчезает
      g.style.overflow = 'hidden';
      frames = [
        { width: g.offsetWidth + 'px', minWidth: '0px', flexBasis: g.offsetWidth + 'px', paddingLeft: cs.paddingLeft, paddingRight: cs.paddingRight, marginLeft: cs.marginLeft, marginRight: cs.marginRight, opacity: 1 },
        { width: '0px', minWidth: '0px', flexBasis: '0px', paddingLeft: '0px', paddingRight: '0px', marginLeft: '0px', marginRight: '0px', opacity: 0 }
      ];
    } else {
      frames = [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 3px' }];
    }
    var a = g.animate(frames, { duration: EXIT, easing: EASE, fill: 'forwards' });
    var key = sig(node);
    var bye = function () {
      try { g.remove(); } catch (e) {}
      var m = ghosts.get(parent), l = m && m[key];
      if (l) { var at = l.indexOf(g); if (at !== -1) l.splice(at, 1); if (!l.length) delete m[key]; }
    };
    a.onfinish = bye; a.oncancel = bye;
    // окно, закрытое другими, не получает событий анимации — копия всё равно уйдёт
    setTimeout(bye, EXIT + 120);
    var m2 = ghosts.get(parent); if (!m2) { m2 = {}; ghosts.set(parent, m2); }
    (m2[key] = m2[key] || []).push(g);
    return g;
  }

  function onMutations(list) {
    if (reduced()) return;
    var adds = [], i, r, k;
    // родители, в которые в этой же перерисовке что-то вставили, — там замена, а не скрытие
    var gotAdds = new Set(), addTargets = [];
    for (i = 0; i < list.length; i++) {
      r = list[i];
      if (r.type !== 'childList') continue;
      for (k = 0; k < r.addedNodes.length; k++) if (r.addedNodes[k] instanceof HTMLElement && !isGhost(r.addedNodes[k])) { gotAdds.add(r.target); addTargets.push(r.target); }
    }
    // в пределах той же страницы что-то появилось — это замена содержимого (смена
    // раздела, другое состояние), а не скрытие: копий старого не нужно
    function swappedIn(p) {
      var sc = scopeOf(p);
      for (var q = 0; q < addTargets.length; q++) if (sc.contains(addTargets[q])) return true;
      return false;
    }
    // исчезновения
    var gone = [], moved = new Map();
    for (i = 0; i < list.length; i++) {
      r = list[i];
      if (r.type !== 'childList') continue;
      for (k = 0; k < r.removedNodes.length; k++) {
        var rn = r.removedNodes[k];
        if (isGhost(rn)) continue;
        noteRemoved(r.target, rn);
        if (rn instanceof HTMLElement && !SKIP[rn.tagName] && !rn.isConnected) gone.push({ node: rn, parent: r.target, next: r.nextSibling });
      }
    }
    if (gone.length && gone.length <= MAX) {
      // с конца: каждая копия встаёт перед уже поставленной копией соседа
      gone.reverse().forEach(function (x) {
        var p = x.parent;
        var why = !p.isConnected ? 'родитель снят' : gotAdds.has(p) ? 'замена в том же месте' : pageLevel(p) ? 'уровень страницы'
          : swappedIn(p) ? 'замена на странице' : (p.closest && p.closest('[data-noappear]')) ? 'data-noappear' : '';
        if (window.__appearDebug) (window.__appearLog = window.__appearLog || []).push('скрыт ' + sig(x.node) + ': ' + (why || 'гаснет'));
        if (why) return;
        // соседа тоже убрали — встаём перед его копией, чтобы порядок сохранился
        var before = x.next && moved.has(x.next) ? moved.get(x.next) : x.next;
        try { var g = vanish(x.node, p, before); if (g) moved.set(x.node, g); } catch (e) { if (window.__appearDebug) window.__appearLog.push('ошибка: ' + e.message); }
      });
    }
    // появления
    for (var j = 0; j < list.length; j++) {
      var rec = list[j];
      if (rec.type !== 'childList') continue;
      for (var n = 0; n < rec.addedNodes.length; n++) {
        var node = rec.addedNodes[n];
        if (!(node instanceof HTMLElement) || !node.isConnected || isGhost(node)) continue;
        // вставили такой же, пока гасла копия, — это перерисовка: копию долой, без двойника
        dropGhost(rec.target, node);
        if (wasRemount(rec.target, node)) continue;
        adds.push(node);
      }
    }
    if (!adds.length || adds.length > MAX) return;
    // из вставленных разом — только корни: дети появятся вместе с родителем
    var roots = adds.filter(function (el) {
      for (var p = el.parentElement; p; p = p.parentElement) if (adds.indexOf(p) !== -1) return false;
      return true;
    });
    roots.forEach(function (el, idx) { try { appear(el, idx); } catch (e) {} });
  }

  function start() {
    var st = document.createElement('style');
    st.textContent = '[' + GHOST + '],[' + GHOST + '] *{animation:none!important;transition:none!important;pointer-events:none!important;user-select:none!important}';
    (document.head || document.documentElement).appendChild(st);
    if (!reduced() && document.body) {
      try { document.body.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' }); } catch (e) {}
    }
    new MutationObserver(onMutations).observe(document.body, { childList: true, subtree: true });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();

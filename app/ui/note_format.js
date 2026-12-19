/**
 * note_format.js — оформление текста заметок (30.11.2026).
 *
 * Заметка поверх игры умеет жирный, курсив, подчёркнутый, списки (• и 1.),
 * заголовок и выравнивание по центру. Хранится двумя полями: `text` — обычный
 * текст (копирование, поиск, превью в избранном, старые версии Protocol) и
 * `html` — оформленный. Этот файл — единственное место, где они переводятся
 * друг в друга; подключён и в sticker.html, и в lumen.html.
 *
 * canon() — очистка и единая форма. Пропускает только разрешённое (b, i, u,
 * ul, ol, li, h3, div, br, text-align:center у блока и цвет текста); всё прочее —
 * текстом. Из чужого HTML не проходит ни скрипт, ни картинка, ни ссылка, ни стиль.
 *
 * Цвет текста (09.12.2026): только `<span style="color:#rrggbb">` вокруг текста —
 * цвет переписывается шестнадцатеричным числом, поэтому через него ничего, кроме
 * цвета, не пройдёт. Вложенные цвета сводятся к действующему (внутренний главнее),
 * NO_COLOR («без цвета») снимает цвет и внутри цветного. Соседние куски одного цвета
 * склеиваются — у одной и той же заметки одна запись.
 * Единая форма нужна звёздочке: одна и та же заметка, открытая из избранного,
 * даёт ту же строку — значит «уже в избранном».
 *
 * ES5, без зависимостей: окна Protocol — классические <script>.
 */
(function (root) {
	'use strict';

	var INLINE = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u' };
	var BLOCK = { DIV: 'div', P: 'div', H1: 'h3', H2: 'h3', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3', LI: 'li' };
	var LIST = { UL: 'ul', OL: 'ol' };

	function esc(s) {
		return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
	}
	function parse(html) {
		var t = document.createElement('template');
		t.innerHTML = String(html || '');
		return t.content;
	}
	function centered(el) {
		var a = (el.style && el.style.textAlign) || el.getAttribute('align') || '';
		return /^center$/i.test(a);
	}
	// span со стилем (Chromium вставляет такие при удалении через границу
	// оформления) — в обычные теги, иначе жирный пропадал бы при сохранении
	function spanTags(el) {
		var s = el.style || {}, out = [];
		if (/^(bold|[6-9]00)$/.test(String(s.fontWeight || ''))) out.push('b');
		if (/italic/.test(String(s.fontStyle || ''))) out.push('i');
		if (/underline/.test(String(s.textDecoration || s.textDecorationLine || ''))) out.push('u');
		return out;
	}

	// ── цвет текста ──
	// «без цвета»: окно красит им выделенное, очистка его выбрасывает — так цвет
	// снимается и внутри цветного куска (inherit Chromium записал бы как есть)
	var NO_COLOR = '#010203';
	function hex2(n) { n = Math.max(0, Math.min(255, Math.round(+n))); return (n < 16 ? '0' : '') + n.toString(16); }
	// «#abc», «#aabbcc», «rgb(1, 2, 3)», «rgba(1,2,3,.5)» → «#rrggbb»; прочее — ''
	function hexColor(v) {
		var s = String(v || '').trim().toLowerCase(), m;
		if ((m = /^#([0-9a-f]{6})$/.exec(s))) return '#' + m[1];
		if ((m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s))) return '#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3];
		if ((m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$/.exec(s))) return '#' + hex2(m[1]) + hex2(m[2]) + hex2(m[3]);
		return '';
	}
	// цвет, который ставит сам узел (null — не ставит: «inherit», мусор, нет стиля)
	function colorOf(el) {
		var c = el.tagName === 'FONT' ? el.getAttribute('color') : (el.style && el.style.color);
		return hexColor(c) || null;
	}
	function paint(t, color) { return color && color !== NO_COLOR ? '<span style="color:' + color + '">' + t + '</span>' : t; }
	// соседние куски одного цвета — один
	function mergeColors(s) {
		var re = /<span style="color:(#[0-9a-f]{6})">([^<]*)<\/span><span style="color:\1">/g, prev;
		do { prev = s; s = s.replace(re, '<span style="color:$1">$2'); } while (s !== prev);
		return s;
	}

	// строка из детей узла; color — действующий цвет текста (от предков)
	function inline(nodes, color) {
		var out = '';
		for (var i = 0; i < nodes.length; i++) {
			var n = nodes[i];
			if (n.nodeType === 3) { if (n.nodeValue) out += paint(esc(n.nodeValue), color); continue; }
			if (n.nodeType !== 1) continue;
			var tag = n.tagName;
			if (tag === 'BR') { out += '<br>'; continue; }
			if (INLINE[tag]) { var x = inline(n.childNodes, color); if (x) out += '<' + INLINE[tag] + '>' + x + '</' + INLINE[tag] + '>'; continue; }
			if (tag === 'SPAN' || tag === 'FONT') {
				var own = colorOf(n), tags = tag === 'SPAN' ? spanTags(n) : [], y = inline(n.childNodes, own || color);
				for (var k = tags.length - 1; k >= 0; k--) y = '<' + tags[k] + '>' + y + '</' + tags[k] + '>';
				out += y; continue;
			}
			if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEMPLATE' || tag === 'IMG' || tag === 'IFRAME' || tag === 'OBJECT') continue;
			// блок внутри строки (div в li и т. п.) — его текст той же строкой
			out += inline(n.childNodes, color);
		}
		return mergeColors(out);
	}

	function list(el) {
		var tag = LIST[el.tagName], out = '';
		for (var i = 0; i < el.childNodes.length; i++) {
			var c = el.childNodes[i];
			if (c.nodeType === 1 && c.tagName === 'LI') {
				var inner = '', rest = [];
				for (var j = 0; j < c.childNodes.length; j++) {
					var cc = c.childNodes[j];
					if (cc.nodeType === 1 && LIST[cc.tagName]) { inner += inline(rest); rest = []; inner += list(cc); }
					else rest.push(cc);
				}
				inner += inline(rest);
				out += '<li' + (centered(c) ? ' style="text-align:center"' : '') + '>' + (inner || '<br>') + '</li>';
			} else if (c.nodeType === 1 && LIST[c.tagName]) {
				out += '<li>' + list(c) + '</li>';
			} else {
				var t = inline([c]);
				if (t.replace(/<br>/g, '').trim()) out += '<li>' + t + '</li>';
			}
		}
		return out ? '<' + tag + '>' + out + '</' + tag + '>' : '';
	}

	// блоки верхнего уровня: подряд идущие строчные узлы — один div
	function blocks(nodes) {
		var out = '', run = [];
		function flush() {
			if (!run.length) return;
			var x = inline(run); run = [];
			if (x.replace(/<br>/g, '').length || x === '<br>') out += '<div>' + (x || '<br>') + '</div>';
		}
		for (var i = 0; i < nodes.length; i++) {
			var n = nodes[i];
			if (n.nodeType === 1 && (BLOCK[n.tagName] || LIST[n.tagName])) {
				flush();
				if (LIST[n.tagName]) { out += list(n); continue; }
				var tag = BLOCK[n.tagName] === 'li' ? 'div' : BLOCK[n.tagName];
				// div с блоками внутри (так бывает после вставки) — раскрыть
				var hasBlock = false;
				for (var j = 0; j < n.childNodes.length; j++) { var c = n.childNodes[j]; if (c.nodeType === 1 && (BLOCK[c.tagName] || LIST[c.tagName])) { hasBlock = true; break; } }
				if (hasBlock && tag === 'div') { out += blocks(n.childNodes); continue; }
				var x = inline(n.childNodes);
				out += '<' + tag + (centered(n) ? ' style="text-align:center"' : '') + '>' + (x || '<br>') + '</' + tag + '>';
			} else run.push(n);
		}
		flush();
		// пустые строки в конце — не содержание
		return out.replace(/(<div><br><\/div>)+$/, '');
	}

	function canon(html) {
		if (!html) return '';
		return blocks(parse(html).childNodes);
	}

	// старая заметка (обычный текст) → оформленная: строка — div
	function fromText(text) {
		var t = String(text || '').replace(/\r\n?/g, '\n');
		if (!t.trim()) return '';
		return canon(t.split('\n').map(function (l) { return '<div>' + (l ? esc(l) : '<br>') + '</div>'; }).join(''));
	}

	// оформленная → обычный текст: строки, «• » и «1. » у пунктов
	function toText(html) {
		var lines = [];
		function walk(nodes, prefixFn) {
			for (var i = 0; i < nodes.length; i++) {
				var n = nodes[i];
				if (n.nodeType !== 1) continue;
				if (LIST[n.tagName]) {
					var k = 0, ord = n.tagName === 'OL';
					for (var j = 0; j < n.childNodes.length; j++) {
						var li = n.childNodes[j];
						if (li.nodeType !== 1) continue;
						k++;
						var nested = [], own = [];
						for (var m = 0; m < li.childNodes.length; m++) { var c = li.childNodes[m]; if (c.nodeType === 1 && LIST[c.tagName]) nested.push(c); else own.push(c); }
						lines.push((ord ? k + '. ' : '• ') + textOf(own));
						if (nested.length) walk(nested);
					}
				} else lines.push(textOf(n.childNodes));
			}
		}
		function textOf(nodes) {
			var s = '';
			for (var i = 0; i < nodes.length; i++) {
				var n = nodes[i];
				if (n.nodeType === 3) s += n.nodeValue;
				else if (n.nodeType === 1) s += n.tagName === 'BR' ? (i === nodes.length - 1 ? '' : '\n') : textOf(n.childNodes);
			}
			return s;
		}
		walk(parse(canon(html)).childNodes);
		return lines.join('\n').replace(/\s+$/, '');
	}

	// заголовок — одна строка: только i и u (жирный он сам по себе); блоки и
	// переносы — пробелом. Положение по центру хранится отдельно (titleAlign).
	function canonInline(html) {
		if (!html) return '';
		var nodes = parse(html).childNodes, out = '';
		for (var i = 0; i < nodes.length; i++) {
			var n = nodes[i];
			if (out && n.nodeType === 1 && (BLOCK[n.tagName] || LIST[n.tagName])) out += ' ';
			out += inline([n]);
		}
		return out.replace(/<\/?b>/g, '').replace(/<br>/g, ' ').replace(/ /g, ' ').replace(/^\s+|\s+$/g, '');
	}
	function inlineText(html) {
		var d = parse(canonInline(html)), s = '';
		for (var i = 0; i < d.childNodes.length; i++) s += d.childNodes[i].textContent;
		return s;
	}

	// одна ли это заметка: заголовок (пустой = «Заметка», с оформлением, если есть) +
	// оформленный текст. Старый заголовок без оформления и тот же без оформления в
	// новой заметке дают одно и то же.
	function key(title, text, html, titleHtml, titleAlign) {
		var plain = titleHtml ? inlineText(titleHtml) : String(title || '');
		var t = plain.trim() ? (titleHtml ? canonInline(titleHtml) : esc(String(title).trim())) : 'Заметка';
		if (titleAlign === 'center') t += '\u0002c';
		return t + '\u0001' + canon(html || fromText(text));
	}

	root.NoteFmt = { canon: canon, canonInline: canonInline, inlineText: inlineText, fromText: fromText, toText: toText, key: key, esc: esc,
		hexColor: hexColor, NO_COLOR: NO_COLOR };
})(typeof window !== 'undefined' ? window : this);

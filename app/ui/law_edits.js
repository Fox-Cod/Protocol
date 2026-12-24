/*
 * «Мои правки» (24.12.2026, просьба автора): раздел с редакциями законов и редактор закона целиком.
 * Текст ↔ закон — laws/law_text.js; хранение и то, где редакции действуют, — в lumen.html («Мои правки: слой»).
 *
 *   var UI = window.LawEditsUI(React, html, { ic, I, inkOf });   UI.Editor, UI.Page, UI.Diff
 *
 * Свои компоненты, а не часть App: набор текста в поле на 200 тыс. знаков не должен перерисовывать всё окно.
 */
(function () {
	'use strict';
	window.LawEditsUI = function (React, html, kit) {
		var useState = React.useState, useEffect = React.useEffect, useMemo = React.useMemo, useRef = React.useRef;
		var ic = kit.ic, I = kit.I, inkOf = kit.inkOf, LT = window.LawText;
		function pl(n, one, few, many) { var a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many; }
		function arts(n) { return n + ' ' + pl(n, 'статья', 'статьи', 'статей'); }
		function when(ms) { var d = new Date(ms || 0), z = function (x) { return ('0' + x).slice(-2); }; return z(d.getDate()) + '.' + z(d.getMonth() + 1) + '.' + d.getFullYear() + ', ' + z(d.getHours()) + ':' + z(d.getMinutes()); }
		// кнопка «вторым нажатием»: первое меняет подпись на 4 секунды
		function Arm(p) {
			var s = useState(false), on = s[0], set = s[1];
			useEffect(function () { if (!on) return; var t = setTimeout(function () { set(false); }, 4000); return function () { clearTimeout(t); }; }, [on]);
			return html`<button className=${(p.cls || 'mbtn sm') + (on ? ' armed' : '')} title=${p.title || ''} disabled=${p.disabled} onClick=${function () { if (on) { set(false); p.go(); } else set(true); }}>${on ? p.sure || 'Точно?' : p.children}</button>`;
		}

		// ── Что отличается от форума: статьи добавленные, убранные, изменённые (только разошедшиеся части) ──
		function Diff(p) {
			var d = useMemo(function () { return LT.diff(p.base, p.mine); }, [p.base, p.mine]);
			var s = useState(40), lim = s[0], more = s[1];
			var rows = d.changed.map(function (x) { return ['chg', x]; }).concat(d.added.map(function (x) { return ['add', x]; }), d.removed.map(function (x) { return ['del', x]; }));
			if (!rows.length) return html`<div className="leempty">Отличий нет — текст такой же, как на форуме.</div>`;
			function body(a) { return (a.parts || []).map(function (q) { return (q.n ? q.n + ': ' : '') + (q.t || ''); }).join('\n'); }
			function chg(x) {
				var out = [], A = x.was.parts || [], B = x.now.parts || [];
				if (String(x.was.title || '') !== String(x.now.title || '')) out.push([x.was.title, x.now.title]);
				var line = function (q) { return q ? (q.n ? q.n + ': ' : '') + (q.t || '') : ''; };
				var used = {}, left = [];
				A.forEach(function (q) { var i = B.findIndex(function (r, j) { return !used[j] && line(r) === line(q); }); if (i >= 0) used[i] = 1; else left.push(q); });
				var add = B.filter(function (q, j) { return !used[j]; });
				left.forEach(function (q) { var i = add.findIndex(function (r) { return r.n === q.n; }), r = i >= 0 ? add.splice(i, 1)[0] : null; out.push([line(q), r ? line(r) : '']); });
				add.forEach(function (r) { out.push(['', line(r)]); });
				return out;
			}
			return html`<div className="lediff">
				<div className="ledsum">${[[d.changed.length, 'изменено'], [d.added.length, 'добавлено'], [d.removed.length, 'убрано'], [d.same, 'без изменений']].map(function (x) { return html`<span key=${x[1]}><b>${x[0]}</b> ${x[1]}</span>`; })}</div>
				${rows.slice(0, lim).map(function (r, i) {
					var x = r[1], a = x.now || x.was;
					return html`<div className="diff" key=${i}>
						<div className="dh">Ст. ${x.num}${x.chapter ? html`<span className="lech"> · ${x.chapter}</span>` : null}<span className=${'letag ' + r[0]}>${r[0] === 'add' ? 'новая' : r[0] === 'del' ? 'убрана' : 'изменена'}</span></div>
						${r[0] === 'chg' ? chg(x).map(function (c, j) { return html`<div key=${j} className="lepair">${c[0] ? html`<div className="col before">${c[0]}</div>` : null}${c[1] ? html`<div className="col after">${c[1]}</div>` : null}</div>`; })
							: html`<div className=${'col ' + (r[0] === 'add' ? 'after' : 'before')}>${(a.title || '') + (body(a) ? '\n' + body(a) : '')}</div>`}
					</div>`;
				})}
				${rows.length > lim ? html`<button className="mbtn sm" onClick=${function () { more(lim + 100); }}>Показать ещё ${Math.min(100, rows.length - lim)} из ${rows.length - lim}</button>` : null}
			</div>`;
		}

		// ── Закон целиком одним текстом ──
		// p: law (как на форуме), text (с чего начать), name, isNew, draft {text, name, at} | null, onSave(name, parts) → '' или ошибка, onDraft(text|null, name), onClose, onCopy(text)
		function Editor(p) {
			var ta = useRef(null), ghost = useRef(null), timer = useRef(0), dtimer = useRef(0), before = useRef(null);
			var nS = useState(p.name || ''), name = nS[0], setName = nS[1], nameRef = useRef(name); nameRef.current = name;
			var rS = useState(function () { return LT.parse(p.text); }), res = rS[0], setRes = rS[1];
			var fS = useState(''), find = fS[0], setFind = fS[1];
			var eS = useState(''), err = eS[0], setErr = eS[1];
			var aS = useState(false), few = aS[0], setFew = aS[1];
			var dS = useState(p.draft), draft = dS[0], setDraft = dS[1];
			var hS = useState(false), help = hS[0], setHelp = hS[1];
			var bS = useState(false), back = bS[0], setBack = bS[1];
			var baseN = useMemo(function () { var n = 0; (p.law.parts || []).forEach(function (x) { (x.chapters || []).forEach(function (c) { n += (c.articles || []).length; }); }); return n; }, [p.law]);
			var dirty = useRef(false);
			function val() { return ta.current ? ta.current.value : ''; }
			function read() { clearTimeout(timer.current); var r = LT.parse(val()); setRes(r); return r; }
			function keep() { clearTimeout(dtimer.current); if (dirty.current) p.onDraft(val(), nameRef.current); }
			var keepRef = useRef(keep); keepRef.current = keep;
			function touched() {
				dirty.current = true; last.current = val(); setErr(''); setFew(false);
				clearTimeout(timer.current); timer.current = setTimeout(read, 350);
				clearTimeout(dtimer.current); dtimer.current = setTimeout(function () { keepRef.current(); }, 1200);
			}
			// ушли со страницы, не сохранив, — текст остаётся черновиком
			var last = useRef(''), onDraft = useRef(null); onDraft.current = p.onDraft;   // last — текст на случай ухода: к снятию страницы поле уже отцеплено
			useEffect(function () { return function () { clearTimeout(timer.current); clearTimeout(dtimer.current); if (dirty.current) onDraft.current(last.current, nameRef.current); }; }, []);
			function put(text) { before.current = val(); ta.current.value = text; ta.current.scrollTop = 0; setBack(true); touched(); read(); }
			// строка текста — на экран: высоту до неё считает невидимое поле той же ширины
			function go(line) {
				var t = ta.current, g = ghost.current; if (!t || !g) return;
				var v = t.value, pos = 0; for (var i = 0; i < line; i++) { var k = v.indexOf('\n', pos); if (k < 0) break; pos = k + 1; }
				var end = v.indexOf('\n', pos); if (end < 0) end = v.length;
				at(pos, end);
			}
			function at(pos, end) {
				var t = ta.current, g = ghost.current, v = t.value;
				g.style.width = t.clientWidth + 'px'; g.value = v.slice(0, pos) + 'x';
				var h = g.scrollHeight; g.value = '';
				t.focus({ preventScroll: true }); t.setSelectionRange(pos, end); t.scrollTop = Math.max(0, h - 90);
			}
			function next() {
				var q = find.trim().toLowerCase(); if (!q) return;
				var v = val().toLowerCase(), i = v.indexOf(q, ta.current.selectionEnd); if (i < 0) i = v.indexOf(q);
				if (i >= 0) at(i, i + q.length); else setErr('В тексте нет «' + find.trim() + '»');
			}
			function save() {
				var r = read();
				if (!r.stats.articles) { setErr('Не нашёл ни одной статьи. Каждая начинается со строки «Статья 1.1. Название».'); return; }
				if (r.stats.articles < baseN * 0.6 && !few) { setFew(true); setErr('В тексте ' + arts(r.stats.articles) + ', на форуме — ' + baseN + '. Если так и задумано, нажмите «Сохранить» ещё раз.'); return; }
				clearTimeout(dtimer.current); dirty.current = false;
				var e = p.onSave(name.trim(), r.parts);
				if (e) { dirty.current = true; setErr(e); }
			}
			function key(e) { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); save(); } }
			var q = find.trim().toLowerCase();
			var list = res.index.filter(function (x) { return !q || (!x.ch && (x.num + ' ' + x.title).toLowerCase().indexOf(q) >= 0); });
			var st = res.stats;
			return html`<div className="lee" onKeyDown=${key}>
				<div className="lehead">
					<div className="lettl"><span className="cat" style=${{ color: inkOf(p.law.color || '#7c74ff'), background: (p.law.color || '#7c74ff') + '22' }}>${p.law.short}</span><h1>${p.law.title}</h1></div>
					<div className="lebtns"><button className="mbtn sm" onClick=${function () { keep(); p.onClose(); }}>Закрыть</button><button className="mbtn sm pri" id="leSave" onClick=${save}>${ic(I.check, 11)} Сохранить</button></div>
				</div>
				${draft ? html`<div className="chgbar" id="leDraft"><span>Есть несохранённый текст от ${when(draft.at)}</span><button onClick=${function () { put(draft.text); if (draft.name) setName(draft.name); setDraft(null); }}>Вернуть</button><button onClick=${function () { p.onDraft(null); setDraft(null); }}>Не нужен</button></div>` : null}
				<div className="lebar">
					<input className="edin lename" id="leName" maxLength="60" placeholder="Название редакции" title="Название редакции" value=${name} onInput=${function (e) { setName(e.target.value); }} />
					<button className="mbtn sm" onClick=${function () { p.onCopy(val()); }}>${ic(I.copy, 11)} Скопировать всё</button>
					<${Arm} sure="Заменить текст форумным?" title="Вставить в поле текст с форума" go=${function () { put(LT.format(p.law)); }}>${ic(I.refresh, 11)} Текст форума<//>
					${back ? html`<button className="mbtn sm" onClick=${function () { ta.current.value = before.current; setBack(false); touched(); read(); }}>Вернуть мой текст</button>` : null}
					<button className="mbtn sm" onClick=${function () { setHelp(!help); }}>${ic(I.info, 11)} Как писать</button>
				</div>
				${help ? html`<div className="lehelp">
					<div>Можно выделить всё (Ctrl+A) и вставить закон с форума — Protocol сам найдёт главы и статьи. Заголовки начинаются с новой строки:</div>
					<pre>${'Раздел I. Общие положения\nГлава 1. Преступления против жизни\nСтатья 6.1. Умышленное убийство\nч. 1. Текст первой части.\nНаказание: от 4 до 6 лет.\nПримечание: …'}</pre>
					<div>Название главы без слова «Глава» — после «## », раздела — после «# ». Строка с «\\» в начале — просто текст, даже если похожа на заголовок. Метка [[ч. 1]] — часть с точным названием: так записаны статьи с необычной нумерацией.</div>
				</div>` : null}
				${err ? html`<div className="leerr" role="alert">${err}</div>` : null}
				<div className="lecols">
					<div className="letext"><textarea ref=${ta} id="leText" className="edta" spellCheck="false" defaultValue=${p.text} onInput=${function () { touched(); }} onBlur=${keep}></textarea><textarea ref=${ghost} className="edta leghost" tabIndex="-1" aria-hidden="true" readOnly></textarea></div>
					<div className="leside">
						<div className="lestat"><b id="leCount">${st.articles}</b> ${pl(st.articles, 'статья', 'статьи', 'статей')} · ${st.chapters} ${pl(st.chapters, 'глава', 'главы', 'глав')}${st.articles !== baseN ? html`<i>на форуме — ${baseN}</i>` : null}</div>
						<input className="edin" id="leFind" placeholder="Найти: номер или слова" value=${find} onInput=${function (e) { setFind(e.target.value); setErr(''); }} onKeyDown=${function (e) { if (e.key === 'Enter') { e.preventDefault(); next(); } }} />
						${q ? html`<button className="mbtn sm" onClick=${next}>Следующее в тексте (Enter)</button>` : null}
						${res.warn.length ? html`<div className="lewarn">${res.warn.slice(0, 6).map(function (w, i) { return html`<button key=${i} onClick=${function () { go(w.line); }}>${w.text}</button>`; })}${res.warn.length > 6 ? html`<i>и ещё ${res.warn.length - 6}</i>` : null}</div>` : null}
						<div className="lelist">${list.slice(0, 600).map(function (x, i) { return x.ch ? html`<button key=${i} className="lech" onClick=${function () { go(x.line); }}>${x.title}</button>` : html`<button key=${i} onClick=${function () { go(x.line); }}><b>${x.num}</b>${x.title}</button>`; })}${!list.length ? html`<i>${q ? 'Среди названий нет — Enter ищет по всему тексту' : 'Статьи не найдены'}</i>` : null}</div>
					</div>
				</div>
			</div>`;
		}

		// ── Раздел ──
		function Page(p) {
			var oS = useState(''), open = oS[0], setOpen = oS[1];             // что раскрыто: 'cmp:<id>' | 'ren:<id>'
			var pS = useState(false), pick = pS[0], setPick = pS[1];
			var qS = useState(''), pq = qS[0], setPq = qS[1];
			var nS = useState(''), nm = nS[0], setNm = nS[1];
			var O = p.opts;
			function sw(k, t, h) { return html`<div className="swrow"><div><b>${t}</b><i>${h}</i></div><button data-le=${k} className=${'sw' + (O[k] ? ' on' : '')} onClick=${function () { p.setOpt(k, O[k] ? 0 : 1); }}><span></span></button></div>`; }
			var mine = p.laws, none = !mine.length && !p.edits.length;
			var picks = p.all.filter(function (x) { var q = pq.trim().toLowerCase(); return !q || (x.law.short + ' ' + x.law.title).toLowerCase().indexOf(q) >= 0; });
			function lawBox(x) {
				var act = x.rec.on, L = x.law;
				return html`<div className=${'lebox' + (O.on ? '' : ' off')} key=${x.owner + x.id} data-law=${x.id}>
					<div className="lebhd"><span className="cat" style=${{ color: inkOf(x.color), background: x.color + '22' }}>${x.short}</span><b>${x.title}</b>${x.here ? null : html`<span className="lesrv">${x.server}</span>`}${L ? html`<button className="mbtn sm" onClick=${function () { p.openLaw(x); }}>Открыть</button>` : null}</div>
					${!L && x.here ? html`<div className="lenote">Этого закона в базе больше нет — редакция не действует, но её текст можно скопировать.</div>` : null}
					<label className="lerow"><input type="radio" checked=${!act} disabled=${!L} onChange=${function () { p.choose(x, ''); }} /><span className="lenm"><b>Как на форуме</b><i>${L ? arts(x.baseN) : 'нет в базе'}</i></span></label>
					${x.rec.eds.map(function (e) {
						var on = act === e.id, stale = L && x.mark && e.src && e.src !== x.mark, id = e.id;
						return html`<div key=${id} className=${'leed' + (on ? ' on' : '')} data-ed=${id}>
							<label className="lerow"><input type="radio" checked=${on} disabled=${!L} onChange=${function () { p.choose(x, id); }} /><span className="lenm">
								${open === 'ren:' + id ? html`<input className="edin" maxLength="60" autoFocus value=${nm} onInput=${function (ev) { setNm(ev.target.value); }} onKeyDown=${function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); p.rename(x, id, nm); setOpen(''); } if (ev.key === 'Escape') { ev.stopPropagation(); setOpen(''); } }} onBlur=${function () { p.rename(x, id, nm); setOpen(''); }} />` : html`<b>${e.name}</b>`}
								<i>${arts(e.n)} · ${when(e.at)}</i></span></label>
							${stale ? html`<div className="lestale"><span>${O.onchange === 'forum' ? 'Закон на форуме изменился — действует текст форума.' : 'Закон на форуме изменился после вашей редакции.'}</span><button className="mbtn sm" title="Считать редакцию подходящей к новому тексту форума" onClick=${function () { p.accept(x, id); }}>${O.onchange === 'forum' ? 'Всё равно брать мою' : 'Оставить мою'}</button></div>` : null}
							<div className="leacts">
								${L ? html`<button className="mbtn sm" onClick=${function () { p.edit(x, id); }}>${ic(I.edit, 11)} Изменить</button>` : null}
								${L ? html`<button className="mbtn sm" onClick=${function () { setOpen(open === 'cmp:' + id ? '' : 'cmp:' + id); }}>${ic(I.compare, 11)} ${open === 'cmp:' + id ? 'Скрыть отличия' : 'Отличия от форума'}</button>` : null}
								<button className="mbtn sm" onClick=${function () { p.copy(x, id); }}>${ic(I.copy, 11)} Скопировать</button>
								<button className="mbtn sm" onClick=${function () { p.dup(x, id); }}>${ic(I.plus, 11)} Дубль</button>
								<button className="mbtn sm" onClick=${function () { setNm(e.name); setOpen('ren:' + id); }}>Название</button>
								<button className="mbtn sm" onClick=${function () { p.file(x, id); }}>${ic(I.download, 11)} В файл</button>
								<${Arm} sure="Точно удалить?" go=${function () { p.del(x, id); }}>${ic(I.trash, 11)} Удалить<//>
							</div>
							${open === 'cmp:' + id && L ? html`<${Diff} base=${L} mine=${{ parts: p.partsOf(id) || [] }} />` : null}
						</div>`;
					})}
				</div>`;
			}
			return html`<div className="lep">
				<div className="pagehead"><div><h1 className="ttl">Мои правки</h1><div className="accrule"></div><p className="sub">Свои редакции законов: их читают поиск, ИИ, памятка, рапорт и Bodycam. База и форум не меняются.</p></div></div>
				<div className="lebar">
					<button className="mbtn pri" id="lePick" onClick=${function () { setPick(!pick); }}>${ic(I.edit, 12)} Редактировать закон целиком</button>
					<button className="mbtn" onClick=${p.importFile}>${ic(I.folder, 12)} Открыть файл редакции</button>
				</div>
				${pick ? html`<div className="lepick"><input className="edin" autoFocus placeholder="Название или сокращение" value=${pq} onInput=${function (e) { setPq(e.target.value); }} />
					<div>${picks.map(function (x) { return html`<button key=${x.src + x.law.id} data-pick=${x.law.id} title=${x.law.title} onClick=${function () { p.edit(x, x.on || ''); }}><b style=${{ color: inkOf(x.law.color || '#7c74ff') }}>${x.law.short}</b><span>${x.law.title}</span></button>`; })}${!picks.length ? html`<i>Такого закона нет</i>` : null}</div></div>` : null}
				${none ? html`<div className="leempty"><b>Правок пока нет.</b> Выберите закон и вставьте свой текст целиком. Отдельную статью удобнее править на её странице — для этого включите режим разработчика ниже.</div>` : null}
				${!O.on && !none ? html`<div className="chgbar"><span>Правки выключены — везде действует текст форума</span><button onClick=${function () { p.setOpt('on', 1); }}>Включить</button></div>` : null}
				${mine.length ? html`<div className="sechd">${ic(I.folder, 11)} Законы целиком<span className="ln"></span></div>` : null}
				${mine.map(lawBox)}
				${p.edits.length ? html`<div className="sechd">${ic(I.edit, 11)} Отдельные статьи · ${p.edits.length}<span className="ln"></span></div>
					<div className="leeds">${p.edits.map(function (e) { return html`<div className="diff" key=${e.k}>
						<div className="dh">${e.short} · Ст. ${e.num}${e.ch ? html`<span className="lech"> · ${e.ch}</span>` : null}${e.here ? null : html`<span className="lesrv">${e.server}</span>`}<span className=${'letag ' + (e.deleted ? 'del' : 'chg')}>${e.deleted ? 'удалена' : 'изменена'}</span></div>
						${e.deleted ? html`<div className="col before">${e.was}</div>` : e.was !== e.now ? html`<div className="col before">${e.was}</div><div className="col after">${e.now}</div>` : html`<div className="col">${e.now}</div><div className="col lech">изменён текст статьи</div>`}
						<div className="leacts">${e.open ? html`<button className="mbtn sm" onClick=${e.open}>Открыть</button>` : null}<${Arm} sure="Вернуть текст форума?" go=${e.revert}>Как на форуме<//></div>
					</div>`; })}</div>
					<div className="lebar"><button className="mbtn sm" onClick=${p.copyEdits}>${ic(I.copy, 11)} Скопировать для автора</button><${Arm} sure="Точно убрать все?" go=${p.clearEdits}>${ic(I.trash, 11)} Убрать правки статей<//></div>` : null}
				<div className="sechd">${ic(I.sliders, 11)} Как действуют редакции<span className="ln"></span></div>
				${sw('on', 'Мои правки действуют', 'выключено — везде текст форума, ваши тексты остаются здесь')}
				<div className="swrow"><div><b>Закон на форуме изменился</b><i>${O.onchange === 'forum' ? 'возвращается текст форума, ваша редакция ждёт вас здесь' : 'действует ваша редакция, на странице закона — предупреждение'}</i></div><div className="scseg swctl">${[['warn', 'Оставить мою'], ['forum', 'Взять форумный']].map(function (o) { return html`<button key=${o[0]} data-le=${'onchange:' + o[0]} className=${O.onchange === o[0] ? 'on' : ''} onClick=${function () { p.setOpt('onchange', o[0]); }}>${o[1]}</button>`; })}</div></div>
				${sw('ai', 'ИИ отвечает по моим правкам', O.ai ? 'чат и Alt+Q читают ваш текст' : 'чат и Alt+Q отвечают по тексту форума; поиск показывает ваш')}
				${sw('scene', 'Памятка, Bodycam и субтитры — по моим правкам', O.scene ? 'порядок задержания, сроки, права и статьи — из вашего текста' : 'они берут текст форума')}
				${sw('mark', 'Отмечать мои статьи в списке', 'плашки «правка» и «новая» у статей закона')}
				<div className="swrow"><div><b>Режим разработчика</b><i>правка отдельной статьи на её странице; у закона — кнопка «Редактировать целиком»</i></div><button className=${'sw' + (p.dev ? ' on' : '')} onClick=${p.setDev}><span></span></button></div>
			</div>`;
		}
		return { Editor: Editor, Page: Page, Diff: Diff };
	};
})();

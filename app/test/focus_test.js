/**
 * Проверка режима «Фокус игры» на настоящем main.js.
 *
 *   npm run test:focus        (= electron test/focus_test.js)
 *
 * Режим трогает четыре вида окон из пяти мест (кнопка, клавиша, вызов окна
 * для ввода, сворачивание и разворачивание, аварийный вызов) — и именно на
 * стыках он ломался: кнопка горела при выключенном режиме, развёрнутое окно
 * само становилось сквозным. Глазами это ловится только в игре.
 *
 * Запускается с отдельной папкой данных: без проверки обновлений, без
 * счётчика запусков, без чужих заметок. Окна видны на экране пару секунд.
 * Вывод дублируется в %TEMP%\protocol_focus_test.txt.
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut } = require('electron');
// настоящую игру на этом ПК не ищем и фокус ей не отдаём
let looks = 0;
require('electron').desktopCapturer.getSources = async () => { looks++; return []; };
// обычные клавиши не занимаем: настоящее Ctrl+D человека за этим ПК переключало режим посреди проверки
const realReg = globalShortcut.register.bind(globalShortcut);
globalShortcut.register = (a, f) => (/Ctrl\+Alt\+Shift/.test(a) ? realReg(a, f) : true);
const APP = path.join(__dirname, '..');
const OUT = path.join(os.tmpdir(), 'protocol_focus_test.txt');
const UD = path.join(os.tmpdir(), 'protocol_focus_userdata');
fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
app.setPath('userData', UD);
process.chdir(APP); app.setAppPath(APP);   // заметка грузится от папки приложения
const M = require(path.join(APP, 'main.js'));

const log = []; let fails = 0;
const ok = (c, w) => { if (!c) fails++; log.push((c ? '  ок      ' : '  ПРОВАЛ  ') + w); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fake = { sender: { send() {} } };
// итог — и в файл, и в консоль: раньше он шёл только в файл, и запуск
// выглядел как молчаливый сбой (в консоли — лишь безвредное предупреждение
// про lumen.html, который main.js ищет от папки теста)
const finish = () => { log.push(fails ? 'ПРОВАЛОВ: ' + fails : 'фокус работает'); fs.writeFileSync(OUT, log.join('\n')); console.log(log.join('\n')); app.exit(fails ? 1 : 0); };

app.whenReady().then(async () => {
	try {
		await wait(1800);
		const main = BrowserWindow.getAllWindows().find((w) => /lumen\.html/.test(w.webContents.getURL()));
		ok(!!main, 'главное окно поднялось');
		// main.js грузит 'lumen.html' относительно папки приложения, а у
		// тестового запуска она — папка этого скрипта
		await main.loadFile(path.join(APP, 'lumen.html'));
		await wait(2000);
		// кто и когда переключал режим — в вывод, если проверка упала: режим изредка выключался сам посреди прогона
		const flips = [], realSend = main.webContents.send.bind(main.webContents);
		main.webContents.send = (ch, v) => { if (ch === 'nofocus-restored') flips.push((v ? 'вкл ' : 'выкл ') + (new Error().stack.split('\n').slice(2, 6).map((x) => (/(\w+\.js:\d+)/.exec(x) || ['', '?'])[1]).join(' < '))); return realSend(ch, v); };
		process.on('exit', () => { if (fails) console.log('режим переключали:\n  ' + flips.join('\n  ')); });
		const ui = (js) => main.webContents.executeJavaScript(js);
		const uiFocus = () => ui("!!document.querySelector('.app.focusmode')");

		// 1. включение с кнопки
		ipcMain.emit('win-nofocus', fake, true);
		await wait(300);
		ok(!main.isFocusable(), 'кнопка: главное окно больше не берёт фокус');
		ok(await uiFocus(), 'кнопка: интерфейс показывает режим включённым');

		// 2. окно Bodycam открывается уже в фокусе (с 24.12.2026 оно — по настройке, по умолчанию Bodycam — в Селекторе)
		await ui("localStorage.setItem('lumenSelectorCfg', JSON.stringify({ cam: 'win' })); window.winAPI.setSelectorCfg({ cam: 'win' }); 1"); await wait(150);
		ipcMain.emit('scene-open', fake);
		await wait(1500);
		const scene = BrowserWindow.getAllWindows().find((w) => /scene-overlay/.test(w.webContents.getURL()));
		ok(!!scene, 'окно Bodycam открылось');
		const calls = [];
		const orig = scene.setIgnoreMouseEvents.bind(scene);
		scene.setIgnoreMouseEvents = (v, o) => { calls.push(v); return orig(v, o); };
		ok(await scene.webContents.executeJavaScript("document.body.classList.contains('nofocus')"), 'Bodycam: окно знает про фокус');
		// в фокусе рамка уходит, внизу — синяя чёрточка (focus_mark.js); окно в остальном то же
		ok(await scene.webContents.executeJavaScript("/, 0\\)$/.test(getComputedStyle(document.getElementById('panel')).borderTopColor) && getComputedStyle(document.querySelector('#focusmark > i')).display === 'block' && !document.getElementById('fchip') && getComputedStyle(document.getElementById('closeBtn')).display !== 'none'"),
			'Bodycam: в фокусе рамки нет, внизу синяя чёрточка, без лишней плашки, окно как было');
		ipcMain.emit('scene-mouse-through', fake, false);
		ok(calls.indexOf(false) === -1, 'Bodycam: в фокусе окно не забирает мышь, даже если просит');

		// Protocol, ставший «поверх всех», не закрывает заметки и окна поверх игры (жалоба 16.12.2026)
		ipcMain.emit('win-nofocus', fake, false); await wait(200);
		await ui("window.winAPI.createStickerWith({ title: 'проба', text: 'текст' }); 1"); await wait(600);
		const note = BrowserWindow.getAllWindows().find((w) => w.getSize()[0] === 280 && w !== main && w !== scene);
		const seq = []; let level = '';
		[[main, 'P', 'setAlwaysOnTop'], [scene, 'B', 'moveTop'], [note, 'Z', 'moveTop']].forEach(([w, n, f]) => { const was = w[f].bind(w); w[f] = (...a) => { if (n === 'P') level = a[0] ? a[1] : ''; if (f === 'moveTop' || a[0]) seq.push(n); return was(...a); }; });
		ipcMain.emit('win-nofocus', fake, true); await wait(300);
		ok(seq.lastIndexOf('P') >= 0 && seq.lastIndexOf('Z') > seq.lastIndexOf('P') && seq.lastIndexOf('B') > seq.lastIndexOf('P'), 'заметка и Bodycam остаются над Protocol: ' + seq.join(' '));
		// то же — кнопка-булавка «поверх всех»
		ipcMain.emit('win-nofocus', fake, false); await wait(200); seq.length = 0;
		ipcMain.emit('win-top', fake, true); await wait(150);
		ok(seq.lastIndexOf('P') >= 0 && seq.lastIndexOf('Z') > seq.lastIndexOf('P') && seq.lastIndexOf('B') > seq.lastIndexOf('P'), 'закрепили Protocol — заметка и Bodycam над ним: ' + seq.join(' '));
		// уровень обязателен: без него Windows ставит окно ЗА панель задач, а под полноэкранной игрой та сама не «поверх всех».
		// На невидимом рабочем столе (tools/quiet.js) панели нет, поэтому одного isAlwaysOnTop() мало
		ok(main.isAlwaysOnTop() && level === 'screen-saver', 'булавка держит окно «поверх всех» и над полноэкранной программой: ' + level);
		ipcMain.emit('win-top', fake, false); await wait(100);
		ipcMain.emit('win-nofocus', fake, true); await wait(300);
		note.destroy();

		// Полоска у верхнего края экрана — только у памятки (21.12.2026, решение автора): у заметок, Bodycam и
		// Protocol свой знак в окне (чёрточка), у памятки на весь экран его нет
		const tab = () => { const t = M.focusTab(); return !!t && t.isVisible() && M.focusTabLevel(); };
		await wait(600);
		ok(tab() === false, 'на экране Bodycam и Protocol поверх игры, памятки нет — полоски нет', tab());
		await ui("window.winAPI.openMemo(true); 1");
		let memo = null;
		for (let i = 0; i < 30 && !(memo && memo.isVisible()); i++) { await wait(200); memo = BrowserWindow.getAllWindows().find((x) => /memo\.html/.test(x.webContents.getURL())); }
		await wait(700);
		const scr = require('electron').screen.getDisplayMatching(memo.getBounds()).bounds;
		const t = M.focusTab(), tb = t && t.getBounds();
		ok(tab() === 1 && Math.abs(tb.x + tb.width / 2 - scr.x - scr.width / 2) <= 1 && tb.y === scr.y, 'открыли памятку — полоска у верхнего края экрана по центру: ' + JSON.stringify(tb));
		ok(t && !t.isFocusable() && t.isAlwaysOnTop(), 'полоска фокус не берёт и стоит поверх игры');
		M.hideAllToggle(); await wait(500); const t1 = tab();
		M.hideAllToggle(); await wait(700); const t2 = tab();
		ok(t1 === false && t2 === 1, 'Alt+H — полоска прячется и возвращается вместе с памяткой');
		ipcMain.emit('win-nofocus', fake, false); await wait(500); const t3 = tab();
		M.toggleFocusMode(); await wait(600); const t4 = tab();
		await ui("window.winAPI.openMemo(false); 1"); await wait(600); const t5 = tab();
		ok(t3 === false && t4 === 1 && t5 === false, 'режим выключен — полоски нет; включили — есть; спрятали памятку — нет', [t3, t4, t5]);
		ipcMain.emit('win-nofocus', fake, false); await wait(300);
		main.restore(); await wait(700); ipcMain.emit('win-nofocus', fake, true); await wait(300);

		// Окно открыли или вернули, когда режим уже включён, — линия знака бежит на глазах (жалоба 16.12.2026 «иногда анимации нет»)
		const ran = async (re, act, not) => {      // сколько мс линия была видна в показанном окне
			await act(); let ms = 0, was = 0;
			for (const t0 = Date.now(); Date.now() - t0 < 4500;) {
				const w = BrowserWindow.getAllWindows().find((x) => re.test(x.webContents.getURL()) && x !== not);
				const run = w && w.isVisible() && !w.webContents.isLoading() && await w.webContents.executeJavaScript("!!document.querySelector('#focusmark > svg')").catch(() => false);
				if (run && was) ms += Date.now() - was;
				was = run ? Date.now() : 0; await wait(25);
				if (!run && ms > 600) break;
			}
			return ms;
		};
		const S1 = /sticker\.html/, MM = /memo\.html/, SC = /scene-overlay/;
		const seen = {
			'заметка': await ran(S1, () => ui("window.winAPI.createStickerWith({ title: 'вторая', text: 'текст' }); 1")),
			'памятка': await ran(MM, () => ui("window.winAPI.openMemo(true); 1")),
			'памятка снова': await ran(MM, async () => { await ui("window.winAPI.openMemo(false); 1"); await wait(300); await ui("window.winAPI.openMemo(true); 1"); }),
			'Bodycam снова': await ran(SC, async () => { scene.hide(); await wait(200); scene.showInactive(); }),
			'заметка после Alt+H': await ran(S1, async () => { M.hideAllToggle(); await wait(300); M.hideAllToggle(); }),
		};
		for (const k in seen) ok(seen[k] > 600, 'открыто в «Фокусе» — линия бежит: ' + k + ', ' + seen[k] + ' мс');
		BrowserWindow.getAllWindows().filter((w) => S1.test(w.webContents.getURL()) || MM.test(w.webContents.getURL())).forEach((w) => w.destroy());

		// 3. перезагрузка интерфейса не теряет режим
		main.webContents.reload();
		await wait(1500); for (let i = 0; i < 40 && !(await uiFocus().catch(() => false)); i++) await wait(100);
		ok(await uiFocus(), 'после перезагрузки окна режим по-прежнему виден включённым');

		// 4. выключение
		ipcMain.emit('win-nofocus', fake, false);
		await wait(300);
		ok(main.isFocusable() && !(await uiFocus()), 'выключение: окно снова фокусируемое, кнопка погасла');
		ok(!(await scene.webContents.executeJavaScript("document.body.classList.contains('nofocus')")), 'Bodycam: режим снят');
		calls.length = 0;
		ipcMain.emit('scene-mouse-through', fake, false);
		ok(calls[0] === false, 'Bodycam: без фокуса окно снова берёт мышь под кнопками');

		// 5. свернули в фокусе, выключили, развернули — окно не должно вернуть фокус-режим
		ipcMain.emit('win-nofocus', fake, true);
		await wait(200);
		ipcMain.emit('win-minimize', fake);
		await wait(400);
		ipcMain.emit('win-nofocus', fake, false);
		main.restore();
		await wait(700);
		ok(main.isFocusable() && !(await uiFocus()), 'свёрнутое окно, режим снят — после разворачивания он не возвращается сам');

		// 6. свернули в фокусе и развернули — режим возвращается
		ipcMain.emit('win-nofocus', fake, true);
		await wait(200);
		ipcMain.emit('win-minimize', fake);
		await wait(400);
		main.restore();
		await wait(800);
		ok(!main.isFocusable() && (await uiFocus()), 'свернули в фокусе и развернули — режим вернулся, кнопка горит');
		ipcMain.emit('win-nofocus', fake, false);

		// 7. перенос и размер окна Bodycam — ровно на смещение мыши, без рывка.
		// С Electron 44 страница видит своё окно на 8 px левее и на 16×8 больше,
		// поэтому исходное положение берёт main.js, а окно шлёт только смещение.
		scene.setBounds({ x: 300, y: 200, width: 360, height: 400 });
		await wait(200);
		ipcMain.emit('scene-move', fake, { dx: 0, dy: 0, begin: true });
		ipcMain.emit('scene-move', fake, { dx: 25, dy: 10 });
		await wait(150);
		let b = scene.getBounds();
		ok(b.x === 325 && b.y === 210, 'перенос окна Bodycam — ровно на смещение мыши: ' + b.x + ',' + b.y);
		ipcMain.emit('scene-resize', fake, { dw: 0, dh: 0, begin: true });
		ipcMain.emit('scene-resize', fake, { dw: 40, dh: 30 });
		await wait(150);
		b = scene.getBounds();
		ok(b.width === 400 && b.height === 430 && b.x === 325, 'размер окна Bodycam — ровно на смещение, угол на месте: ' + b.width + '×' + b.height + ' в ' + b.x + ',' + b.y);

		// 8. клавиши Bodycam регистрируются в Windows, «стоп» — тоже: в фокусе
		// до кнопки окна не дотянуться. Редкие сочетания — чтобы не задеть чужие.
		const reg = await ui("window.winAPI.setStageHotkeys({ stage: 'Ctrl+Alt+Shift+F7', back: 'Ctrl+Alt+Shift+F8', stop: 'Ctrl+Alt+Shift+F11' })");
		ok(reg && reg.stage && reg.back && reg.stop && globalShortcut.isRegistered('Ctrl+Alt+Shift+F11'),
			'клавиши Bodycam, включая «стоп», зарегистрированы: ' + JSON.stringify(reg));
		await ui("window.winAPI.setStageHotkeys({})");
		ok(!globalShortcut.isRegistered('Ctrl+Alt+Shift+F11'), 'и снимаются, когда не нужны');

		// 9. Клавиша «Фокус игры» из игры не вытаскивает поверх GTA окно, убранное
		// за игру (жалоба 31.10). Кнопка в самом окне — окно на виду — держит его сверху.
		ipcMain.emit('win-top', fake, false);
		main.setAlwaysOnTop(false);
		const isF = main.isFocused; main.isFocused = () => false;   // фокус — в игре
		await wait(150);
		M.toggleFocusMode();
		await wait(250);
		ok(!main.isFocusable() && !main.isAlwaysOnTop(), 'клавиша фокуса: режим включён, но окно за игрой осталось за игрой');
		M.toggleFocusMode();
		await wait(250);
		ok(main.isFocusable() && !main.isAlwaysOnTop(), 'клавиша фокуса ещё раз: режим снят, окно не поднималось');
		main.isFocused = isF;
		ipcMain.emit('win-nofocus', fake, true);
		await wait(250);
		ok(main.isAlwaysOnTop(), 'кнопка «Фокус» в самом окне: окно на виду — держится поверх игры');
		ipcMain.emit('win-nofocus', fake, false);
		await wait(200);
		ok(!main.isAlwaysOnTop(), 'и отпускается, когда режим сняли');
		require('../system/game_focus.js').raise(main);
		M.toggleFocusMode();
		await wait(250);
		ok(main.isAlwaysOnTop(), 'окно закреплено «поверх всех» — клавиша фокуса его там и держит');
		M.toggleFocusMode();
	} catch (e) { fails++; log.push('  ПРОВАЛ  ' + (e && e.stack || e)); }
	finish();
});

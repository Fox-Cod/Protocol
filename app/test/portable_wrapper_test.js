// Обёртка Protocol.exe с кэшем распаковки (tools/portable.nsi) — на поддельном приложении.
//   node test/portable_wrapper_test.js
// Поддельный Protocol.exe собирается тем же makensis: пишет в журнал свою папку, переменную
// PORTABLE_EXECUTABLE_FILE и аргументы; /sleep=мс, /code=N (код выхода), /drop (кладёт «.drop»,
// как приложение при выключенном «Быстром запуске»). TEMP подменён — настоящий %TEMP%\Protocol
// не трогается.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { build, cacheKey } = require('../tools/build-portable.js');

let fails = 0;
const ok = (c, m) => { console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const FAKE_NSI = [
	'Unicode true', 'SilentInstall silent', 'RequestExecutionLevel user', 'OutFile "${OUT}"',
	'!include "LogicLib.nsh"', '!include "FileFunc.nsh"',
	'Section',
	'  ${GetParameters} $0',
	'  ReadEnvStr $1 PORTABLE_EXECUTABLE_FILE',
	'  ReadEnvStr $2 FAKE_LOG',
	"  System::Call 'kernel32::GetCurrentProcessId()i.r7'",
	"  System::Call 'kernel32::GetTickCount()i.r8'",
	'  FileOpen $3 "$2\\$8-$7.txt" w',
	'  FileWriteUTF16LE $3 "$EXEDIR|$1|$0$\\r$\\n"',
	'  FileClose $3',
	// «.drop» — при старте, как main.js при выключенном «Быстром запуске»; потом сон
	'  ClearErrors',
	'  ${GetOptions} $0 "/drop" $5',
	'  ${IfNot} ${Errors}',
	'    FileOpen $3 "$EXEDIR\\.drop" w',
	'    FileClose $3',
	'  ${EndIf}',
	'  ClearErrors',
	'  ${GetOptions} $0 "/sleep=" $4',
	'  ${IfNot} ${Errors}',
	'    Sleep $4',
	'  ${EndIf}',
	'  StrCpy $6 0',
	'  ClearErrors',
	'  ${GetOptions} $0 "/code=" $6',
	'  SetErrorLevel $6',
	'SectionEnd', ''].join('\r\n');

(async () => {
	const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-test-'));
	const TEMP = path.join(work, 'Темп');               // кириллица в пути — как у людей с русским именем
	const app = path.join(work, 'app'), exe = path.join(work, 'Протокол', 'Protocol.exe');
	const log = path.join(work, 'log');   // по файлу на запуск: «время-процесс.txt»
	fs.mkdirSync(TEMP, { recursive: true });
	fs.mkdirSync(log);
	fs.mkdirSync(path.join(app, 'resources'), { recursive: true });
	fs.mkdirSync(path.join(app, 'locales'), { recursive: true });
	try {
		const tools = require('app-builder-lib/out/toolsets/windows.js');
		const nsis = await tools.getMakeNsisPath('0.0.0');
		fs.writeFileSync(path.join(work, 'fake.nsi'), '﻿' + FAKE_NSI);
		execFileSync(nsis.path, ['-V1', '-DOUT=' + path.join(app, 'Protocol.exe'), path.join(work, 'fake.nsi')],
			{ stdio: 'ignore', env: Object.assign({}, process.env, nsis.env || {}) });
		fs.writeFileSync(path.join(app, 'resources', 'app.asar'), 'asar');
		fs.writeFileSync(path.join(app, 'locales', 'ru.pak'), 'ru');
		fs.mkdirSync(path.join(app, 'resources', 'mouse')); fs.writeFileSync(path.join(app, 'resources', 'mouse', 'protocol_mouse.exe'), 'помощник');
		fs.writeFileSync(path.join(app, 'bulk.bin'), crypto.randomBytes(24 * 1048576));   // чтобы распаковка шла заметное время

		const KEY = '1.0.0-0123456789';
		const r = await build({ app, out: exe, key: KEY, version: '1.0.0', level: 1, quiet: true });
		ok(fs.existsSync(exe) && r.files === 5, 'обёртка собрана: ' + (r.size / 1048576).toFixed(1) + ' МБ, файлов ' + r.files);

		const root = path.join(TEMP, 'Protocol'), dir = path.join(root, KEY);
		const env = Object.assign({}, process.env, { TEMP, TMP: TEMP, FAKE_LOG: log });
		function run(args) {
			return new Promise((res) => {
				const t = Date.now(), p = spawn(exe, args || [], { env, stdio: 'ignore' });
				p.on('exit', (code) => res({ code, ms: Date.now() - t }));
			});
		}
		const lines = () => fs.readdirSync(log).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
			.map((f) => fs.readFileSync(path.join(log, f), 'utf16le').trim());
		const clearLog = () => fs.readdirSync(log).forEach((f) => fs.unlinkSync(path.join(log, f)));
		const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

		// 1. первый запуск — распаковка
		let x = await run(['--a', 'b c']);
		let L = lines();
		ok(x.code === 0 && L.length === 1, 'первый запуск: приложение запущено, код 0');
		const [d1, pef, args] = (L[0] || '').split('|');
		ok(same(d1, dir), 'запущено из %TEMP%\\Protocol\\<ключ>: ' + d1);
		ok(same(pef, exe), 'PORTABLE_EXECUTABLE_FILE — путь самой обёртки (его ждёт автообновление)');
		ok(/--a "b c"|--a b c/.test(args || ''), 'аргументы переданы: ' + args);
		ok(['.files', '.ready', 'Protocol.exe', 'bulk.bin'].every((f) => fs.existsSync(path.join(dir, f))), 'в папке всё, «.files» и «.ready»');
		ok(fs.readdirSync(root).length === 1, '«.part»-папок не осталось');

		// 2. второй запуск — без распаковки
		fs.writeFileSync(path.join(dir, 'метка'), '1');
		const ready0 = fs.statSync(path.join(dir, '.ready')).mtimeMs;
		x = await run();
		ok(x.code === 0 && fs.existsSync(path.join(dir, 'метка')) && fs.statSync(path.join(dir, '.ready')).mtimeMs === ready0, 'второй запуск — готовое, без распаковки (' + x.ms + ' мс)');

		// 2а. антивирус унёс помощника в карантин (31.12.2026: тогда Protocol не запускался вовсе) — работает из той же распаковки
		const hlp = path.join(dir, 'resources', 'mouse', 'protocol_mouse.exe');
		ok(fs.existsSync(hlp), 'помощник распакован');
		fs.unlinkSync(hlp);
		x = await run();
		ok(x.code === 0 && fs.existsSync(path.join(dir, 'метка')) && !fs.existsSync(hlp), 'помощника убрал антивирус — запускается, заново не распаковывает');

		// 3. код выхода приложения — код обёртки
		x = await run(['/code=7']);
		ok(x.code === 7, 'код выхода передан: ' + x.code);

		// 4. Windows стёрла часть файлов — распаковать заново
		fs.unlinkSync(path.join(dir, 'locales', 'ru.pak'));
		x = await run();
		ok(x.code === 0 && fs.existsSync(path.join(dir, 'locales', 'ru.pak')) && !fs.existsSync(path.join(dir, 'метка')), 'пропал файл — распаковано заново');

		// 5. «.ready» нет (выключили ПК посреди распаковки) — заново
		fs.writeFileSync(path.join(dir, 'метка'), '1');
		fs.unlinkSync(path.join(dir, '.ready'));
		x = await run();
		ok(fs.existsSync(path.join(dir, '.ready')) && !fs.existsSync(path.join(dir, 'метка')), 'нет «.ready» — распаковано заново');

		// 5б. папку на миг держит чужой процесс (антивирус): переименование с первого раза не даётся —
		// обёртка повторяет, а не запускает из своей «.part» (иначе следующий запуск распаковал бы всё заново)
		clearLog();
		fs.unlinkSync(path.join(dir, 'locales', 'ru.pak'));
		const held = fs.openSync(path.join(dir, 'bulk.bin'), 'r');
		const hold = run();
		for (let i = 0; i < 400 && !fs.readdirSync(root).some((n) => /\.part\d+$/.test(n) && fs.existsSync(path.join(root, n, '.ready'))); i++) await sleep(20);
		await sleep(350);
		const early = lines().length;
		fs.closeSync(held);
		x = await hold;
		ok(x.code === 0 && early === 0 && same((lines()[0] || '').split('|')[0], dir) && fs.existsSync(path.join(dir, 'locales', 'ru.pak')) && fs.readdirSync(root).length === 1,
			'папку на миг держал другой процесс — дождалась и запустила из общей');

		// 6. приложение положило «.drop» — после выхода папки нет, нет и пустой %TEMP%\Protocol
		x = await run(['/drop']);
		ok(x.code === 0 && !fs.existsSync(dir), '«.drop» — папка стёрта после выхода');
		ok(!fs.existsSync(root), 'пустая %TEMP%\\Protocol тоже убрана');

		// 7. «.drop», а рядом другая версия — общую папку не трогает
		await run();
		fs.mkdirSync(path.join(root, '0.9.0-aaaaaaaaaa'));
		await run(['/drop']);
		ok(!fs.existsSync(dir) && fs.existsSync(path.join(root, '0.9.0-aaaaaaaaaa')), '«.drop» стирает только свою версию');
		fs.rmSync(root, { recursive: true, force: true });

		// 8. два запуска сразу на пустом кэше — оба работают, итог цельный, хвостов нет
		clearLog();
		const both = await Promise.all([run(['/sleep=1500']), run(['/sleep=1500'])]);
		L = lines();
		const left = fs.existsSync(root) ? fs.readdirSync(root) : [];
		ok(both.every((b) => b.code === 0) && L.length === 2, 'два запуска сразу — оба запустили приложение');
		ok(left.length === 1 && left[0] === KEY && fs.existsSync(path.join(dir, '.ready')), 'итог — одна готовая папка: ' + left.join(', '));
		ok(L.every((l) => same(l.split('|')[0], dir)), 'оба — из общей папки');

		// 9. занятая неполная папка (работает копия, у которой стёрли файл): запуск из своей «.part», после — стереть
		clearLog();
		const busy = run(['/sleep=4000']);
		await sleep(800);
		fs.unlinkSync(path.join(dir, 'bulk.bin'));
		x = await run();
		await busy;
		L = lines();
		const d9 = (L[1] || '').split('|')[0];
		ok(x.code === 0 && /\.part\d+$/.test(d9), 'общая занята и неполная — запуск из своей «.part»: ' + path.basename(d9));
		ok(!fs.existsSync(d9), 'своя «.part» стёрта после выхода');
		ok(['.files', '.ready', 'Protocol.exe', path.join('locales', 'ru.pak')].every((f) => fs.existsSync(path.join(dir, f))), 'у работающей копии файлы не стёрты');
		x = await run();
		ok(x.code === 0 && fs.existsSync(path.join(dir, 'bulk.bin')) && fs.readdirSync(root).length === 1, 'копия вышла — следующий запуск починил папку, хвостов нет');

		// 10. «.drop» и вторая копия: первая работает (её приложение положило «.drop» — быстрый
		// запуск выключен), вторая сразу выходит (одна копия за раз). Обёртка второй не должна
		// стереть папку из-под первой; сотрёт обёртка первой, когда та закроется.
		clearLog();
		const first = run(['/drop', '/sleep=7000']);
		await sleep(800);
		x = await run();
		ok(x.code === 0 && ['.files', '.ready', 'Protocol.exe', 'bulk.bin', path.join('locales', 'ru.pak')].every((f) => fs.existsSync(path.join(dir, f))),
			'«.drop» + вторая копия — у работающей первой ничего не стёрто (вторая ждала ' + (x.ms / 1000).toFixed(1) + ' с и ушла)');
		ok(fs.readdirSync(root).length === 1, '…и не оставила своих «.del»');
		await first;
		ok(!fs.existsSync(dir), 'первая закрылась — папка стёрта её обёрткой');

		// окно с сообщением: обёртка жива, приложение не запускалось. Заголовок окна — через PowerShell.
		async function boxed(p, what) {
			let title = '';
			for (let i = 0; i < 40 && !title; i++) {
				await sleep(250);
				try {
					title = execFileSync('powershell', ['-NoProfile', '-Command', '(Get-Process -Id ' + p.pid + ').MainWindowTitle'], { encoding: 'utf8' }).trim();
				} catch (e) { break; }
			}
			try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
			await sleep(500);
			return title;
		}

		// 11. «не хватило места»: распаковалось не всё (в .files лишний файл) — не запускать, сказать
		const exe2 = path.join(work, 'Протокол', 'Protocol2.exe'), KEY2 = '1.0.0-aaaaaaaaaa';
		await build({ app, out: exe2, key: KEY2, version: '1.0.0', level: 1, quiet: true, extraList: ['missing.bin'] });
		clearLog();
		let p = spawn(exe2, [], { env, stdio: 'ignore' });
		let title = await boxed(p);
		ok(title === 'Protocol' && lines().length === 0, 'распаковалось не всё — приложение не запущено, сообщение показано (окно «' + title + '»)');
		ok(!fs.readdirSync(root).some((n) => n.startsWith(KEY2)), '…и недораспакованное убрано');

		// 12. Windows не дала запустить (вместо Protocol.exe — не программа): две попытки и сообщение
		await run();
		fs.writeFileSync(path.join(dir, 'Protocol.exe'), 'not an exe');
		clearLog();
		p = spawn(exe, [], { env, stdio: 'ignore' });
		title = await boxed(p);
		ok(title === 'Protocol' && lines().length === 0, 'не запускается — сообщение, а не тихий выход (окно «' + title + '»)');
		// сборка той же версии, где сменилась только служба или помощник, — другая папка (25.12.2026: запустилась бы со старым кодом)
		const kd = path.join(work, 'ключ'), put = (f, t) => { fs.mkdirSync(path.dirname(path.join(kd, f)), { recursive: true }); fs.writeFileSync(path.join(kd, f), t); };
		put('Protocol.exe', '1'); put('resources/app.asar', '1'); put('resources/voice/s.py', '1'); put('resources/mouse/m.exe', '1');
		const k1 = cacheKey(kd, '1.0.0'), again = cacheKey(kd, '1.0.0'); put('resources/voice/s.py', '2'); const k2 = cacheKey(kd, '1.0.0'); put('resources/mouse/m.exe', '2'); const k3 = cacheKey(kd, '1.0.0');
		ok(k1 === again && new Set([k1, k2, k3]).size === 3 && /^1\.0\.0-[0-9a-f]{10}$/.test(k3), 'ключ распаковки меняется и от службы, и от помощников');
	} catch (e) { ok(false, 'ERR ' + (e.stack || e)); }
	try { fs.rmSync(work, { recursive: true, force: true }); } catch (e) {}
	console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'обёртка Protocol.exe: всё в порядке');
	process.exit(fails ? 1 : 0);
})();

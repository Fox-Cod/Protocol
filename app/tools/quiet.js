/**
 * Проверки с окнами — без окон на экране: node tools/quiet.js test/focus_test.js
 *
 * Окна проверок всплывали посреди работы и забирали фокус, а человек, нажимая свои клавиши, ронял сами проверки
 * (17.12.2026, просьба автора). Теперь Electron запускается на отдельном невидимом рабочем столе Windows.
 * Посмотреть глазами — SHOW=1 (в PowerShell: $env:SHOW=1).
 */
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const exe = require('electron'), args = ['-r', path.join(__dirname, 'no_net.js')].concat(process.argv.slice(2)), cwd = process.cwd();
const env = Object.assign({}, process.env);
delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
env.PROTOCOL_MOUSE_DRY = '1';   // щелчки и курсор человека проверки не трогают (system/mouse_hold.js)
env.PROTOCOL_EYES_STILL = '1';   // и настоящий экран не снимают: «Очевидец» читает только подложенные картинки (mouse/protocol_eyes.cs)
// Свой порт службы распознавания: на общем (8777) может работать Protocol самого человека, а main.js проверки, выходя, шлёт
// службе «стоп» — и останавливал бы чужую запись (найдено 24.12.2026)
if (!env.PROTOCOL_VOICE_PORT) env.PROTOCOL_VOICE_PORT = String(20000 + process.pid % 20000);
const show = env.SHOW || process.platform !== 'win32';
const r = show
	? spawnSync(exe, args, { stdio: 'inherit', env, cwd })
	: spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'quiet.ps1'),
		'-exe', exe, '-line', args.map((a) => (/\s/.test(a) ? '"' + a + '"' : a)).join(' '), '-cwd', cwd], { stdio: 'inherit', env, cwd, windowsHide: true });
process.exit(r.status == null ? 1 : r.status);

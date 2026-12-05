/**
 * Protocol.exe — portable с кэшем распаковки (04.12.2026; сценарий — tools/portable.nsi).
 *
 *   node tools/build-portable.js                     dist/win-unpacked → dist/Protocol.exe
 *   node tools/build-portable.js --app <папка> --out <exe> [--key <ключ>]   (для проверок)
 *
 * electron-builder собирает только папку (`--win dir`), обёртку — этот скрипт: шаблон
 * portable в electron-builder распаковывал ~330 МБ при каждом запуске (4,9 с), и своего
 * сценария он не принимает. Инструменты — те же, что у electron-builder (7za, makensis,
 * плагин Nsis7z), берутся его же функциями (при нужде докачиваются в его кэш).
 *
 * Ключ папки кэша — версия + отпечаток app.asar и Protocol.exe: новая сборка — новая
 * папка, даже с той же версией. В архив кладётся список файлов (.files) — по нему
 * обёртка проверяет, что Windows не стёрла часть распаковки.
 */
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');

const ROOT = path.join(__dirname, '..');
function arg(name, def) { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; }

function listFiles(dir, base, out) {
	base = base || dir; out = out || [];
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		const p = path.join(dir, e.name);
		if (e.isDirectory()) listFiles(p, base, out);
		else out.push(path.relative(base, p).split(path.sep).join('\\'));
	}
	return out;
}

function cacheKey(app, version) {
	const h = crypto.createHash('sha256');
	h.update(fs.readFileSync(path.join(app, 'resources', 'app.asar')));
	h.update(fs.readFileSync(path.join(app, 'Protocol.exe')));
	return version + '-' + h.digest('hex').slice(0, 10);
}

async function build(opts) {
	const app = path.resolve(opts.app), out = path.resolve(opts.out);
	const pkg = require(path.join(ROOT, 'package.json'));
	const version = opts.version || pkg.version;
	if (!fs.existsSync(path.join(app, 'Protocol.exe'))) throw new Error('нет ' + path.join(app, 'Protocol.exe') + ' — сначала electron-builder --win dir');
	if (!fs.existsSync(path.join(app, 'resources', 'app.asar'))) throw new Error('нет resources\\app.asar в ' + app);
	const key = opts.key || cacheKey(app, version);
	// тот же вид, что узнаёт приложение (KEY_RE в portable_cleanup.js): иначе «Быстрый запуск»
	// не покажется, а уборка не тронет старые версии
	if (!/^\d+\.\d+\.\d+[0-9A-Za-z.\-]*-[0-9a-f]{10}$/.test(key)) throw new Error('ключ должен быть «версия-10 знаков hex»: ' + key);
	const tools = require(path.join(ROOT, 'node_modules/app-builder-lib/out/toolsets/windows.js'));
	const zip = require(path.join(ROOT, 'node_modules/app-builder-lib/out/toolsets/7zip.js'));
	const za = await zip.getPath7za();
	const nsis = await tools.getMakeNsisPath('0.0.0');
	const plugins = path.join(await tools.getNsisPluginsPath('0.0.0'), 'x86-unicode');

	const work = fs.mkdtempSync(path.join(os.tmpdir(), 'protocol-build-'));
	try {
		const arch = path.join(work, 'app.7z');
		const files = listFiles(app);
		// обёртка читает .files в ANSI (FileRead): имя не латиницей не сверится — и каждый
		// запуск будет распаковкой заново. Не пускаем такую сборку вовсе.
		const bad = files.filter((f) => !/^[\x20-\x7e]+$/.test(f));
		if (bad.length) throw new Error('имена файлов сборки должны быть латиницей: ' + bad.join(', '));
		// extraList — только для проверки: файл, которого нет в архиве, = «распаковалось не всё»
		fs.writeFileSync(path.join(work, '.files'), files.concat(opts.extraList || []).join('\r\n') + '\r\n');
		// те же настройки, что у electron-builder для portable (compute7zCompressArgs, «normal»)
		const z = ['a', '-bd', '-mx=' + (opts.level || 9), '-mtc=off', '-mtm=off', '-mta=off', arch];
		execFileSync(za, z.concat(['.' + path.sep + '*']), { cwd: app, stdio: 'ignore' });
		execFileSync(za, z.concat(['.files']), { cwd: work, stdio: 'ignore' });
		fs.mkdirSync(path.dirname(out), { recursive: true });
		execFileSync(nsis.path, [
			'-V2', '-INPUTCHARSET', 'UTF8',
			'-DARCHIVE=' + arch, '-DPLUGINS=' + plugins, '-DOUT=' + out,
			'-DICON=' + path.resolve(opts.icon || path.join(ROOT, 'icon.ico')),
			'-DKEY=' + key, '-DVER=' + version, '-DVER4=' + version.replace(/[^\d.]/g, '').split('.').concat(['0', '0', '0']).slice(0, 4).join('.'),
			path.join(__dirname, 'portable.nsi')
		], { stdio: opts.quiet ? 'ignore' : 'inherit', env: Object.assign({}, process.env, nsis.env || {}) });
		return { out, key, files: files.length, size: fs.statSync(out).size };
	} finally {
		try { fs.rmSync(work, { recursive: true, force: true }); } catch (e) {}
	}
}

module.exports = { build, cacheKey, listFiles };

if (require.main === module) {
	const t = Date.now();
	build({ app: arg('app', path.join(ROOT, 'dist', 'win-unpacked')), out: arg('out', path.join(ROOT, 'dist', 'Protocol.exe')), key: arg('key'), level: arg('level') })
		.then((r) => console.log('Protocol.exe: ' + (r.size / 1048576).toFixed(1) + ' МБ, файлов ' + r.files + ', кэш %TEMP%\\Protocol\\' + r.key + ' · ' + ((Date.now() - t) / 1000).toFixed(0) + ' с'))
		.catch((e) => { console.error('сборка обёртки: ' + e.message); process.exit(1); });
}

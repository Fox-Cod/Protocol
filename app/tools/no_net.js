/**
 * Проверки не выходят в интернет (30.12.2026, просьба автора: «не оставлять следы» на серверах Protocol).
 *
 * Проверки с окнами запускают настоящий main.js, а он при старте идёт за базой, за новой версией и к счётчику запусков:
 * каждый прогон оставлял десятки запросов на воркерах автора, а счётчик мог посчитать проверку человеком.
 * Подключается в tools/quiet.js раньше самой проверки (electron -r). Чужой адрес отвечает «сети нет», как при вынутом
 * кабеле; свой (127.0.0.1) работает: на нём поддельные серверы проверок.
 * PROTOCOL_NET_LOG=<файл> — записать, кто куда просился. PROTOCOL_TEST_NET=1 — разрешить сеть (только осознанно).
 */
'use strict';
const net = require('net'), fs = require('fs'), path = require('path');
if (!global.__protocolNoNet && process.env.PROTOCOL_TEST_NET !== '1') {
	global.__protocolNoNet = true;
	const LOCAL = /^(localhost|127(\.\d{1,3}){3}|::1|\[::1\]|::ffff:127(\.\d{1,3}){3}|0\.0\.0\.0)$/i;
	const connect = net.Socket.prototype.connect;
	const who = path.basename(process.argv.filter((a) => /_test\.js$|overlay_render\.js$/.test(a))[0] || process.argv[1] || 'node');
	net.Socket.prototype.connect = function (...args) {
		let o = Array.isArray(args[0]) ? args[0][0] : args[0], h = '';
		if (o && typeof o === 'object') h = o.path && !o.port ? '' : o.host || 'localhost';
		else if (typeof o === 'string' && !/^\d+$/.test(o)) h = '';   // именованный канал
		else h = typeof args[1] === 'string' ? args[1] : 'localhost';
		if (!h || LOCAL.test(h)) return connect.apply(this, args);
		if (process.env.PROTOCOL_NET_LOG) try { fs.appendFileSync(process.env.PROTOCOL_NET_LOG, who + ' ' + h + '\n'); } catch (e) {}
		const e = Object.assign(new Error('getaddrinfo ENOTFOUND ' + h + ' (проверка без сети)'), { code: 'ENOTFOUND', hostname: h });
		process.nextTick(() => this.destroy(e));
		return this;
	};
	// окна: их запросы идут мимо Node — чужие имена просто не находятся
	// (privacy_test сам смотрит, не ходил ли Chromium наружу, — ему подменённые имена мешают)
	if (process.versions.electron && who !== 'privacy_test.js') try { require('electron').app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1'); } catch (e) {}
}

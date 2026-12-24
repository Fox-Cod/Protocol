/**
 * Удаление моделей и пакетов — в отдельном потоке (24.12.2026). «Полный сброс» стирал папку Voice (~12 ГБ, десятки тысяч
 * файлов) прямо в главном процессе: окно не отвечало, и Windows закрывала Protocol. Зовёт BI.off (bodycam_install.js).
 */
'use strict';
const { parentPort, workerData } = require('worker_threads');
const BI = require('./bodycam_install');
parentPort.postMessage({ started: true });
try {
  parentPort.postMessage({ ok: true, value: BI[workerData.name](...workerData.args) });
} catch (e) {
  parentPort.postMessage({ ok: false, message: String(e && e.message || e), code: e && e.code, path: e && e.path });
}

/**
 * «Полная приватность» (25.12.2026, просьба автора): Protocol не выходит в сеть совсем.
 *
 * Запрет — в одном месте под всеми запросами, а не у каждого: новый запрос, про который забыли,
 * тоже не уйдёт. Главный процесс: https, fetch и WebSocket Node открывают соединение через
 * net.Socket.connect — чужому адресу здесь отказ. Окна (ИИ) — webRequest сеанса. Свой адрес
 * (127.0.0.1 — служба распознавания) и именованные каналы работают как обычно.
 * Включили посреди скачивания — открытые соединения рвутся сразу.
 * Проверка — npm run test:privacy.
 */
'use strict';
const net = require('net');

const LOCAL = /^(localhost|127(\.\d{1,3}){3}|::1|\[::1\]|::ffff:127(\.\d{1,3}){3})$/i;
const TEXT = 'включена «Полная приватность» — Protocol не выходит в сеть (Настройки → Приватность и сеть)';
let off = false, put = false;
const open = new Set();   // соединения наружу, что открыты сейчас

// connect(порт, адрес) · connect({port, host}) · connect({path}) · connect([{…}, cb]) — так зовёт сам Node
function remote(args) {
  let o = args[0];
  if (Array.isArray(o)) o = o[0];
  if (o && typeof o === 'object') return o.path && !o.port ? '' : hostOf(o.host);
  if (typeof o === 'string' && !/^\d+$/.test(o)) return '';   // именованный канал
  return hostOf(typeof args[1] === 'string' ? args[1] : '');
}
function hostOf(h) { h = String(h || 'localhost'); return LOCAL.test(h) ? '' : h; }

function install() {
  if (put) return;
  put = true;
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    const host = remote(args);
    if (!host) return connect.apply(this, args);
    if (off) {
      const e = Object.assign(new Error(TEXT), { code: 'NET_OFF' });
      process.nextTick(() => this.destroy(e));
      return this;
    }
    open.add(this);
    this.once('close', () => open.delete(this));
    return connect.apply(this, args);
  };
}

/** Окна: запросы страниц. Файлы самого приложения (file://) сюда не попадают. */
function guard(ses) {
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (d, cb) => {
    let h = '';
    try { h = new URL(d.url).hostname; } catch (e) {}
    cb({ cancel: off && !LOCAL.test(h) });
  });
}

function set(on, ses) {
  off = !!on;
  if (off) for (const s of [...open]) { try { s.destroy(Object.assign(new Error(TEXT), { code: 'NET_OFF' })); } catch (e) {} }
  if (!ses) return;
  // сам Chromium: поиск прокси в местной сети и словарь правописания, если в Windows его нет
  try { ses.setSpellCheckerEnabled(!off); } catch (e) {}
  try { ses.setProxy({ mode: off ? 'direct' : 'system' }).catch(() => {}); } catch (e) {}
  if (off) try { ses.closeAllConnections().catch(() => {}); } catch (e) {}
}

module.exports = { install, guard, set, off: () => off, TEXT };

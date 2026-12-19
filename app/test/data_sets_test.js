'use strict';
// Какие наборы базы качать (data_sets.js, 29.11.2026). node test/data_sets_test.js
const DS = require('../system/data_sets.js');

let fails = 0;
function ok(cond, title) { console.log((cond ? '  ok    ' : '  FAIL  ') + title); if (!cond) fails++; }

const T0 = '2026-11-28T16:18:27Z';   // встроенная база
const T1 = '2026-12-01T03:40:00Z';   // облако 1 декабря
const has = (list) => (s) => list.indexOf(s) !== -1;

const bundledOld = { updated: T0, servers: { orlando: {}, dallas: {}, rules: {} } };   // до отпечатков
const remoteOld = { updated: T1, servers: { orlando: {}, dallas: {}, rules: {} } };
console.log('База без отпечатков — по дате, как раньше:');
ok(DS.staleServers(remoteOld, null, bundledOld, has([])).length === 3, 'новая дата — устарели все');
ok(DS.staleServers({ updated: T0, servers: remoteOld.servers }, null, bundledOld, has([])).length === 0, 'та же дата — свежие');

const bundled = { updated: T1, servers: { orlando: { sha: 'o1' }, dallas: { sha: 'd1' }, rules: { sha: 'r1' } } };
const remote = { updated: '2026-12-05T03:00:00Z', servers: { orlando: { sha: 'o2' }, dallas: { sha: 'd1' }, rules: { sha: 'r1' } } };
console.log('По отпечаткам:');
ok(JSON.stringify(DS.staleServers(remote, null, bundled, has([]))) === '["orlando"]', 'изменился один Орландо — качать только его');
const localAfter = { updated: T1, fetched: { orlando: remote.updated }, fetchedSha: { orlando: 'o2' } };
ok(DS.staleServers(remote, localAfter, bundled, has(['orlando'])).length === 0, 'Орландо скачан — свежо всё');
const remoteMiami = { updated: remote.updated, servers: Object.assign({ miami: { sha: 'm1' } }, remote.servers) };
ok(DS.staleServers(remoteMiami, localAfter, bundled, has(['orlando'])).join() === 'miami', 'новый сервер, которого нет во встроенной, — качать');
ok(DS.staleServers({ updated: T1, servers: { miami: { sha: 'm1' } } }, null, bundled, has([])).join() === 'miami',
   'нового сервера нет ни скачанным, ни встроенным — качать и при той же дате');
const legacy ={ updated: '2026-11-08T00:00:00Z', fetched: { orlando: '2026-11-08T00:00:00Z' } };
ok(DS.staleServers(remote, legacy, bundled, has(['orlando'])).join() === 'orlando',
   'скачан до отпечатков и старше — качать (по дате)');

console.log('Скачанное старше встроенного:');
const local08 = { updated: '2026-11-08T00:00:00Z', fetched: { orlando: '2026-11-08T00:00:00Z', miami: '2026-11-08T00:00:00Z' } };
ok(JSON.stringify(DS.olderThanBundled(['orlando', 'miami'], local08, bundled)) === '["orlando"]',
   'Орландо 08.11 при встроенной 01.12 — убрать; Майами нет во встроенной — оставить');
ok(DS.olderThanBundled(['orlando'], { fetched: { orlando: T1 } }, bundled).length === 0, 'скачан в день сборки — оставить');
ok(DS.olderThanBundled(['orlando'], { fetched: {}, updated: '' }, bundled).join() === 'orlando',
   'дата скачивания неизвестна — встроенная надёжнее');
ok(DS.olderThanBundled(['orlando'], null, bundled).length === 0, 'нет своего манифеста — ничего не трогаем');

console.log('Дата базы у пользователя:');
ok(DS.effectiveDate(['orlando', 'dallas'], localAfter, bundled, has(['orlando'])) === T1,
   'самая старая из наборов: Даллас встроенный (01.12), Орландо скачан (05.12) → 01.12');

console.log('Отпечаток набора (как parser/integrate.py):');
// Python: hashlib.sha256('{"а":1}'.encode('utf-8')).hexdigest()[:16]
ok(DS.fingerprint('{"а":1}') === require('crypto').createHash('sha256').update(Buffer.from('{"а":1}', 'utf8')).digest('hex').slice(0, 16)
   && DS.fingerprint('{"а":1}').length === 16, 'SHA-256 байтов UTF-8, 16 знаков');
ok(DS.fingerprint('{"а":1}') !== DS.fingerprint('{"а":2}'), 'другое содержимое — другой отпечаток');

console.log(fails ? '\nПРОВАЛЕНО: ' + fails : '\nOK: все проверки');
process.exit(fails ? 1 : 0);

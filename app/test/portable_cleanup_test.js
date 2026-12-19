// Уборка брошенных распаковок portable-версии — на настоящих папках.
//   node test/portable_cleanup_test.js
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const { cleanupStale, cleanupCache, cacheOf, setDrop, hasDrop } = require('../system/portable_cleanup.js');

let fails = 0;
const ok = (c, m) => { console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + m); if (!c) fails++; };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-test-'));
function unpack(name, pkgName) {
  const d = path.join(tmp, name);
  fs.mkdirSync(path.join(d, 'resources', 'app.asar'), { recursive: true });   // в Node app.asar — просто папка
  fs.writeFileSync(path.join(d, 'Protocol.exe'), 'exe');
  fs.writeFileSync(path.join(d, 'LICENSES.chromium.html'), 'lic');
  fs.writeFileSync(path.join(d, 'resources', 'app.asar', 'package.json'), JSON.stringify({ name: pkgName }));
  return d;
}

(async () => {
  try {
    unpack('3LnStale', 'protokol');                 // брошенная наша — удалить
    const cur = unpack('3LnCurrent', 'protokol');    // текущий запуск — не трогать
    unpack('3LnOther', 'some-other-app');            // чужое приложение на Electron
    fs.mkdirSync(path.join(tmp, 'просто папка'));    // посторонняя папка
    fs.writeFileSync(path.join(tmp, 'просто папка', 'Protocol.exe'), 'x');
    const busy = unpack('3LnBusy', 'protokol');      // работающая копия: процесс держит папку
    const holder = spawn(process.execPath, ['-e', 'setTimeout(()=>{},8000)'], { cwd: busy, stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 500));

    // «час спустя»: все папки старше 10 минут
    const r = cleanupStale({ tmp, current: cur, now: Date.now() + 3600e3 });
    const left = fs.readdirSync(tmp).sort();
    ok(r.removed.includes('3LnStale') && !fs.existsSync(path.join(tmp, '3LnStale')), 'брошенная распаковка Protocol удалена');
    ok(left.includes('3LnCurrent'), 'папка текущего запуска на месте');
    ok(left.includes('3LnOther'), 'чужое приложение на Electron не тронуто');
    ok(left.includes('просто папка'), 'посторонняя папка с Protocol.exe, но без app.asar — не тронута');
    ok(left.includes('3LnBusy') && r.kept.some((k) => k.name === '3LnBusy' && k.why === 'занята'), 'занятая (работающая копия) не тронута: ' + JSON.stringify(r.kept));
    ok(!left.some((n) => /\.protocol-old$/.test(n)), 'переименованных остатков нет');
    holder.kill();

    // свежая (моложе 10 минут) — не трогать: её, может быть, распаковывают прямо сейчас
    const r2 = cleanupStale({ tmp, current: cur });
    ok(fs.existsSync(path.join(tmp, '3LnBusy')) && r2.kept.some((k) => k.why === 'свежая'), 'свежая распаковка не тронута');

    // недоудалённое прошлым разом (*.protocol-old) добирается, если это наше
    unpack('3LnHalf.protocol-old', 'protokol');
    unpack('чужое.protocol-old', 'some-other-app');
    const r3 = cleanupStale({ tmp, current: cur, now: Date.now() + 3600e3 });
    ok(!fs.existsSync(path.join(tmp, '3LnHalf.protocol-old')), 'недоудалённая наша (*.protocol-old) добрана');
    ok(fs.existsSync(path.join(tmp, 'чужое.protocol-old')), 'чужая *.protocol-old не тронута');
    ok(!cleanupStale({ tmp: path.join(tmp, 'нет такой') }).removed.length, 'нет папки temp — тихо, без ошибок');

    // ── кэш распаковки %TEMP%\Protocol\<версия-отпечаток> (с 5.0.0) ──
    const root = path.join(tmp, 'Protocol');
    fs.mkdirSync(root);
    const mk = (name, pkgName, files) => {
      const d = unpack(path.join('Protocol', name), pkgName || 'protokol');
      if (files !== false) { fs.writeFileSync(path.join(d, '.files'), 'Protocol.exe\r\n'); fs.writeFileSync(path.join(d, '.ready'), name); }
      return d;
    };
    const curC = mk('4.10.0-aaaaaaaaaa');
    mk('4.9.9-bbbbbbbbbb');                                    // прошлая версия — убрать
    mk('4.9.8-cccccccccc', 'some-other-app');                  // имя наше, внутри чужое — не трогать
    mk('Чужая папка');                                         // имя не наше — не трогать
    mk('4.10.0-aaaaaaaaaa.part4242', 'protokol', false);       // брошенная распаковка — убрать
    mk('4.9.5-ffffffffff.del77', 'protokol', false);           // обёртка не дотёрла по «.drop» — убрать
    mk('4.9.5-ffffffffff.part9.old88', 'protokol', false);     // не дотёрла неполную — убрать
    mk('4.9.5-ffffffffff.bak1', 'protokol', false);            // чужой хвост — не трогать
    const busyC = mk('4.9.7-dddddddddd');                      // работает другая копия — не трогать
    const holderC = spawn(process.execPath, ['-e', 'setTimeout(()=>{},8000)'], { cwd: busyC, stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 500));
    const rc = cleanupCache({ root, current: curC, now: Date.now() + 3600e3 });
    const leftC = fs.readdirSync(root).sort();
    ok(leftC.includes('4.10.0-aaaaaaaaaa'), 'кэш: текущая версия на месте');
    ok(!leftC.includes('4.9.9-bbbbbbbbbb'), 'кэш: прошлая версия убрана');
    ok(!leftC.includes('4.10.0-aaaaaaaaaa.part4242'), 'кэш: брошенная «.part» убрана');
    ok(!leftC.includes('4.9.5-ffffffffff.del77') && !leftC.includes('4.9.5-ffffffffff.part9.old88'), 'кэш: недотёртые «.del»/«.old» обёртки убраны');
    ok(leftC.includes('4.9.5-ffffffffff.bak1'), 'кэш: незнакомый хвост не тронут');
    ok(leftC.includes('4.9.8-cccccccccc') && leftC.includes('Чужая папка'), 'кэш: чужое не тронуто');
    ok(leftC.includes('4.9.7-dddddddddd') && rc.kept.some((k) => k.why === 'занята'), 'кэш: занятая версия не тронута');
    ok(!leftC.some((n) => /\.protocol-old$/.test(n)), 'кэш: переименованных остатков нет');
    holderC.kill();
    mk('4.9.6-eeeeeeeeee');
    const rc2 = cleanupCache({ root, current: curC });
    ok(fs.existsSync(path.join(root, '4.9.6-eeeeeeeeee')) && rc2.kept.some((k) => k.why === 'свежая'), 'кэш: только что распакованная (её вот-вот запустят) не тронута');

    // запущены ли мы из кэша; «.drop»
    ok(cacheOf(curC, tmp) && cacheOf(curC, tmp).key === '4.10.0-aaaaaaaaaa', 'cacheOf: запуск из кэша узнан');
    ok(!cacheOf(path.join(tmp, '3LnCurrent'), tmp), 'cacheOf: старая распаковка electron-builder — не кэш');
    ok(!cacheOf(path.join(root, 'Чужая папка'), tmp), 'cacheOf: папка с чужим именем — не кэш');
    const c = cacheOf(curC, tmp);
    setDrop(c, true); ok(hasDrop(c), '«.drop» поставлен');
    setDrop(c, false); ok(!hasDrop(c), '«.drop» снят');
    const part = mk('4.10.0-aaaaaaaaaa.part77');
    const cp = cacheOf(part, tmp);
    ok(cp && cp.part, 'cacheOf: запуск из «.part» узнан');
    setDrop(cp, true); setDrop(cp, false);
    ok(hasDrop(cp), '«.drop» в «.part» (его поставила обёртка) не снимается');
  } catch (e) { ok(false, 'ERR ' + e.stack); }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'уборка распаковок: всё в порядке');
  process.exit(fails ? 1 : 0);
})();

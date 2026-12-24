// Настройки (23.12.2026, решение автора): два сброса внизу боковой панели настроек, «Данные» — копия Protocol,
// Voice — по переключателю в «Экспериментах». Настоящий main.js, отдельная папка данных; папка Bodycam — поддельная,
// во временной папке (PROTOCOL_BODYCAM_DIR). Запуск: npm run test:wipe (невидимый рабочий стол, tools/quiet.js).
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
{ const held = new Set();
  globalShortcut.register = (a) => { if (held.has(a)) return false; held.add(a); return true; };
  globalShortcut.unregister = (a) => { held.delete(a); };
  globalShortcut.unregisterAll = () => held.clear();
  globalShortcut.isRegistered = (a) => held.has(a); }
const UD = path.join(os.tmpdir(), 'protocol_wipe_' + Date.now());
fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
const BC = path.join(UD, 'Voice');
process.env.PROTOCOL_USER_DATA = UD;
process.env.PROTOCOL_BODYCAM_DIR = BC;
process.env.PROTOCOL_MIC_SINK = 'none';
delete process.env.PROTOCOL_VOICE_ENV;
require(path.join(__dirname, '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 120000);
const win = (re) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && re.test(w.webContents.getURL()));
async function until(f, ms) { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await f()) return true; await wait(100); } return !!(await f()); }
const fakeBodycam = () => { fs.mkdirSync(path.join(BC, 'models', 'tts'), { recursive: true }); fs.writeFileSync(path.join(BC, 'models', 'tts', 'm.pt'), 'x'); fs.writeFileSync(path.join(BC, 'installed.json'), '{}'); };

app.whenReady().then(async () => {
  try {
    await wait(2500);
    const main = win(/lumen\.html/);
    const ui = (c) => main.webContents.executeJavaScript(c);
    const errs = []; main.webContents.on('console-message', (e) => { const lvl = e.level === 'error' ? 3 : 0, msg = e.message || ''; if (lvl >= 3 && !/ERR_FILE|Failed to load resource/.test(msg)) errs.push(msg); });
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(2500);
    const sec = (name) => ui(`(function(){var b=Array.from(document.querySelectorAll('.navitem')).filter(function(x){return x.textContent.trim().indexOf(${JSON.stringify(name)})===0})[0];if(b)b.click();return !!b})()`);
    const openSet = async () => { await ui("document.querySelector('.setback') || Array.from(document.querySelectorAll('.footbtn')).filter(function(b){return /Настройки/.test(b.title)})[0].click(); 1"); await wait(600); };
    const voiceNav = "Array.from(document.querySelectorAll('.navitem')).some(function(b){return /^\\s*Voice/.test(b.textContent)})";

    console.log('Voice в «Экспериментах»:');
    const sup = await ui('window.winAPI.personaStatus().then(function(s){return !!(s&&s.supported)})');
    ok(!(await ui(voiceNav)), 'по умолчанию пункта Voice в боковой панели нет');
    await openSet(); await sec('Эксперименты'); await wait(300);
    if (sup) {
      const row = "Array.from(document.querySelectorAll('.swrow')).filter(function(r){return /^\\s*Voice/.test(r.textContent)})[0]";
      ok(await ui(`!!${row} && !${row}.querySelector('.sw.on') && !/Открыть/.test(${row}.textContent)`), 'в «Экспериментах» — переключатель Voice, выключен, «Открыть» нет');
      await ui(`${row}.querySelector('.sw').click(); 1`); await wait(300);
      ok(await ui(`${row}.querySelector('.sw.on') && /Открыть/.test(${row}.textContent)`) && (await ui("localStorage.getItem('lumenVoiceExp')")) === '1', 'включили — переключатель горит, запомнено, есть «Открыть»');
      await ui("document.querySelector('.setback').click(); 1"); await wait(500);
      ok(await ui(voiceNav), 'и пункт Voice появился в боковой панели');
      await ui("localStorage.setItem('lumenPersona', JSON.stringify({eng:'fast', voice:'aidar'})); 1");
      await openSet(); await sec('Эксперименты'); await wait(200);
      await ui(`${row}.querySelector('.sw').click(); 1`); await wait(400);
      ok(!(await ui("localStorage.getItem('lumenVoiceExp')")) && (await ui("JSON.parse(localStorage.getItem('lumenPersona')).eng")) === '', 'выключили — забыто, и у Alt+Q нет «Реплики» (eng пустой)');
      await ui("document.querySelector('.setback').click(); 1"); await wait(500);
      ok(!(await ui(voiceNav)), 'пункт Voice снова исчез');
    } else console.log('  (Voice не в этой сборке — пропущено)');

    console.log('«Данные»:');
    await openSet(); const okSec = await sec('Данные'); await wait(400);
    const dataTxt = await ui("(document.querySelector('.setouter')||document.body).textContent");
    if (!okSec) console.log('   раздел «Данные» не найден; пункты:', await ui("Array.from(document.querySelectorAll('.navitem')).map(function(b){return b.textContent.trim()}).join(' | ')"));
    ok(/Скачать копию/.test(dataTxt) && !/Сбросить всё/.test(dataTxt) && !document_has_danger(dataTxt), 'в «Данных» — «Скачать копию», сброса нет');
    function document_has_danger(t) { return /Точно сбросить/.test(t); }
    // копия: перехватываем скачивание
    await ui("localStorage.setItem('lumenTheme','light'); localStorage.setItem('lumenFavs', JSON.stringify({'orlando:uk:12.8':{t:1}})); localStorage.setItem('lumenSnap:orlando','big'); window.__dl=null; var _u=URL.createObjectURL; URL.createObjectURL=function(b){b.text().then(function(x){window.__dlt=x});return _u.call(URL,b)}; var _c=HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click=function(){var a=this;if(a.download){var n=a.download;var tm=setInterval(function(){if(window.__dlt!=null){clearInterval(tm);window.__dl={name:n,t:window.__dlt}}},20)}else _c.call(a)}; 1");
    await ui("Array.from(document.querySelectorAll('.mbtn')).filter(function(b){return /Скачать копию/.test(b.textContent)})[0].click(); 1");
    await until(() => ui('!!window.__dl'), 3000);
    const dl = await ui('window.__dl');
    let cp = null; try { cp = JSON.parse(dl.t); } catch (e) {}
    ok(dl && /^protocol-copy-\d{4}-\d\d-\d\d\.json$/.test(dl.name), 'файл копии: ' + (dl && dl.name));
    ok(cp && cp.kind === 'protocol-copy' && cp.all && cp.all.lumenTheme === 'light' && cp.all.lumenFavs && !cp.all['lumenSnap:orlando'], 'в копии — настройки и избранное окна, без снимка базы');
    // восстановление: меняем тему, вставляем копию в поле импорта
    await ui("localStorage.setItem('lumenTheme','dark'); 1");
    await ui(`document.getElementById('lumenImport').value=${JSON.stringify(JSON.stringify(cp))}; Array.from(document.querySelectorAll('.mbtn')).filter(function(b){return /Импортировать/.test(b.textContent)})[0].click(); 1`);
    await wait(2500);
    ok((await ui("localStorage.getItem('lumenTheme')")) === 'light', 'вставленная копия вернула всё как в ней (тема)');

    // запись не удалась (диск полон): не должна остаться половина своего, половина чужого. Отказ — подмена: у окна
    // Protocol предела в 5 МБ нет, 20 млн знаков помещаются (24.12.2026)
    await openSet(); await sec('Данные'); await wait(300);
    const big = { kind: 'protocol-copy', all: { lumenTheme: 'dark', lumenFavs: '{}', lumenChats: 'БОЛЬШОЕ' } };
    await ui("(function(){var s=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(v==='БОЛЬШОЕ')throw new Error('quota');return s.call(this,k,v)}})(); 1");
    await ui(`document.getElementById('lumenImport').value=${JSON.stringify(JSON.stringify(big))}; Array.from(document.querySelectorAll('.mbtn')).filter(function(b){return /Импортировать/.test(b.textContent)})[0].click(); 1`);
    await wait(600);
    ok((await ui("localStorage.getItem('lumenTheme')")) === 'light' && /orlando:uk:12\.8/.test(await ui("localStorage.getItem('lumenFavs')")) && /не поместилась/.test(await ui('document.body.textContent')), 'копия не поместилась — сказано, а всё своё на месте');

    console.log('сброс внизу боковой панели:');
    await openSet(); await wait(200);
    ok(await ui("document.querySelectorAll('.setwipe .setwb').length===2 && !document.querySelector('.setver')"), 'внизу боковой панели — две красные кнопки вместо версии');
    fakeBodycam();
    // голоса Voice лежат в той же папке models/, но в списке моделей Bodycam их быть не должно: корзина стёрла бы голос (24.12.2026)
    fs.mkdirSync(path.join(BC, 'python')); fs.writeFileSync(path.join(BC, 'python', 'python.exe'), '');
    for (const d of ['live', 'speaker', 'gigaam-v3']) { fs.mkdirSync(path.join(BC, 'models', d)); fs.writeFileSync(path.join(BC, 'models', d, 'm.bin'), 'x'); }
    { const dirs = (await ui('window.winAPI.voiceModels()')).map((m) => m.dir).filter((d) => /^bodycam:/.test(d));
      ok(dirs.join() === 'bodycam:gigaam-v3', 'в списке моделей Bodycam — только распознавание речи: ' + dirs.join());
      const r = await ui("window.winAPI.voiceModelDelete('bodycam:tts')");
      ok(r && !r.ok && fs.existsSync(path.join(BC, 'models', 'tts', 'm.pt')), 'голос Voice оттуда не удалить: ' + (r && r.error)); }
    await ui("localStorage.setItem('lumenFavs', JSON.stringify({a:1})); localStorage.setItem('lumenMark','1'); 1");
    await ui("document.querySelectorAll('.setwipe .setwb')[0].click(); 1"); await wait(200);
    ok(await ui("/Ещё раз/.test(document.querySelectorAll('.setwipe .setwb')[0].textContent)") && (await ui("localStorage.getItem('lumenFavs')")) !== null, 'первое нажатие «Сбросить данные» — только спрашивает');
    await ui("document.querySelectorAll('.setwipe .setwb')[0].click(); 1"); await wait(2500);
    const gone = "!JSON.parse(localStorage.getItem('lumenFavs')||'{}').a && !JSON.parse(localStorage.getItem('lumenFavs')||'{}').b && localStorage.getItem('lumenMark')===null";
    ok(await ui(gone), 'второе — данные окна стёрты');
    ok(fs.existsSync(path.join(BC, 'models', 'tts', 'm.pt')), 'Bodycam и Voice при этом на месте');
    // настоящая папка — десятки тысяч файлов: 24.12.2026 главный процесс замирал на всё удаление, и Windows закрывала Protocol
    for (let d = 0; d < 20; d++) { const p = path.join(BC, 'python', 'Lib', 'p' + d); fs.mkdirSync(p, { recursive: true }); for (let i = 0; i < 200; i++) fs.writeFileSync(path.join(p, i + '.py'), 'x'); }
    await openSet(); await wait(200);
    await ui("localStorage.setItem('lumenFavs', JSON.stringify({b:1})); localStorage.setItem('lumenMark','1'); 1");
    await ui("document.querySelectorAll('.setwipe .setwb')[1].click(); 1"); await wait(200);
    ok(await ui("/Ещё раз/.test(document.querySelectorAll('.setwipe .setwb')[1].textContent)") && fs.existsSync(BC), 'первое нажатие «Полный сброс» — только спрашивает');
    const left = () => fs.readdirSync(UD).filter((x) => /^Voice/.test(x));
    let gap = 0, last = Date.now(); const beat = setInterval(() => { const n = Date.now(); gap = Math.max(gap, n - last); last = n; }, 10);
    const t0 = Date.now(); let look = null;
    await ui("document.querySelectorAll('.setwipe .setwb')[1].click(); 1");
    while (Date.now() - t0 < 40000 && left().length) {
      if (!look) { look = await ui("(function(){var b=document.querySelectorAll('.setwipe .setwb')[1],s=b.querySelector('.pvspin'),t=b.querySelector('span:not(.pvspin)');return s?{w:s.offsetWidth,h:s.offsetHeight,cut:t.scrollWidth-t.clientWidth,txt:t.textContent}:null})()");
        if (look && process.env.SHOT) { try { fs.writeFileSync(path.join(process.env.SHOT, 'wipe.png'), (await main.webContents.capturePage()).toPNG()); } catch (e) {} } }
      await wait(20);
    }
    clearInterval(beat);
    ok(!left().length, 'второе — папка Bodycam и Voice удалена (4 тыс. файлов, ' + (Date.now() - t0) + ' мс)');
    ok(gap < 500, 'пока удаляется, Protocol отвечает: наибольшая пауза ' + gap + ' мс');
    ok(look && look.w <= 16 && look.w === look.h && look.cut <= 0, 'кружок загрузки круглый, текст целиком: ' + JSON.stringify(look));
    await wait(2500);
    ok(await ui(gone), 'и данные окна стёрты');
    await openSet(); await wait(200);
    await ui("document.querySelectorAll('.setwipe .setwb')[1].click(); document.querySelectorAll('.setwipe .setwb')[1].click(); 1"); await wait(2500);
    ok(await ui("!!document.querySelector('.app')"), 'полный сброс без установленного Bodycam — тоже проходит');
    ok(!errs.length, 'ошибок в окне нет' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  } catch (e) { bad++; console.log('ОШИБКА', e && e.stack || e); }
  console.log(bad ? '\nпровалов: ' + bad : '\nвсё прошло');
  app.exit(bad ? 1 : 0);
});

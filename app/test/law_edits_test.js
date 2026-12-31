// «Мои правки» (24.12.2026): закон целиком — вставить, сохранить, и на него смотрят поиск, ИИ, памятка; раздел с редакциями.
// Настоящий main.js, своя папка данных, без сети и без ИИ (ProtocolAI.ask подменён). Запуск: npm run test:lawedits; SHOT=<папка> — снимки.
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => true;
const UD = path.join(os.tmpdir(), 'protocol_lawedits_' + Date.now());
fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
process.env.PROTOCOL_USER_DATA = UD; process.env.PROTOCOL_MIC_SINK = 'none';
require(path.join(__dirname, '..', 'main.js'));
const { ipcMain } = require('electron');
// база «устарела», а скачивание кончается, когда скажем (release), — так фоновое обновление попадает ровно на открытый редактор
const dlWait = []; const release = () => { dlWait.splice(0).forEach((f) => f({ ok: true, count: 1 })); };
ipcMain.removeHandler('data-check-update'); ipcMain.handle('data-check-update', async () => ({ hasUpdate: true, stale: ['orlando'], remoteDate: '2099-01-01', localDate: '2026-12-21' }));
ipcMain.removeHandler('data-download'); ipcMain.handle('data-download', () => new Promise((r) => dlWait.push(r)));
let memo = null; ipcMain.on('memo-data', (e, d) => { memo = d; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 110000);
async function until(f, ms) { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(80); } return !!(await f()); }

// окно на невидимом столе — в фоне, таймеры Chromium там раз в секунду: проверка ждёт, пока станет верно
const chk = async (f, t) => ok(await until(async () => { try { return await f(); } catch (e) { return false; } }, 15000), t);

app.whenReady().then(async () => {
  try {
    await wait(1500);
    const main = BrowserWindow.getAllWindows().find((w) => /lumen\.html/.test(w.webContents.getURL()));
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(1200);
    const ui = (c) => main.webContents.executeJavaScript(c);
    const errs = []; main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load/.test(e.message)) errs.push(e.message); });
    const reload = async () => { main.webContents.reload(); await wait(600); await until(() => ui("!!document.querySelector('.home') && document.querySelectorAll('.navitem').length>20"), 8000); };
    const btn = (re, root) => ui(`(function(){var b=Array.from(document.querySelectorAll(${JSON.stringify((root || '') + ' button')})).filter(function(x){return ${re}.test(x.textContent)})[0]; if(!b) return false; b.click(); return true})()`);
    const nav = (re) => ui(`(function(){var b=Array.from(document.querySelectorAll('.navitem')).filter(function(x){return ${re}.test(x.textContent)})[0]; if(!b) return false; b.click(); return true})()`);
    const text = () => ui("(document.querySelector('.main')||document.body).textContent");
    const type = (sel, v) => ui(`(function(){var e=document.querySelector(${JSON.stringify(sel)}); var p=e.tagName==='TEXTAREA'?HTMLTextAreaElement:HTMLInputElement; Object.getOwnPropertyDescriptor(p.prototype,'value').set.call(e, ${JSON.stringify(v)}); e.dispatchEvent(new Event('input',{bubbles:true})); return 1})()`);
    const val = () => ui("document.querySelector('#leText').value");
    const search = async (q) => { await type('.cmd input', q); await wait(250); const t = await text(); return t; };
    const shot = async (n) => { if (!process.env.SHOT) return; await wait(450); fs.writeFileSync(path.join(process.env.SHOT, n + '.png'), (await main.webContents.capturePage()).toPNG()); };
    await ui("localStorage.setItem('lumenUI', JSON.stringify({server:'orlando', navOpen:true})); localStorage.setItem('lumenMemo', JSON.stringify({orlando:[]})); 1"); await reload();
    // ИИ — подмена: показывает, что дали бы модели
    const ask = async (q) => {
      await ui(`window.__ctx=null; if(!window.__ask0) window.__ask0=ProtocolAI.ask; window.makeProxyLLM=function(){return function(){return Promise.resolve('x')}}; ProtocolAI.ask=function(o){ var g=o.index.searchBalanced(o.question,20,4); window.__ctx=g.map(function(h){return o.ctxLine(h.doc)}).filter(Boolean).join('\\n'); return Promise.resolve({text:'ОТВЕТ: ок', kind:'general', cites:[], ms:{}}) }; 1`);
      await ui("document.querySelector('.navtop .makenote').click();1"); await wait(200);
      await ui("(function(){var t=document.querySelector('.aibar textarea, .aiin textarea, .main textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t," + JSON.stringify(q) + "); t.dispatchEvent(new Event('input',{bubbles:true})); return 1})()");
      await wait(120); await ui("(function(){var t=document.querySelector('.aibar textarea, .aiin textarea, .main textarea'); t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true})); return 1})()");
      await until(() => ui('window.__ctx!==null'), 3000); return String(await ui('window.__ctx'));
    };

    console.log('редактор:');
    ok(!(await nav('/Мои правки/')), 'без правок и режима разработчика пункта «Мои правки» нет');
    await ui("Array.from(document.querySelectorAll('.footbtn')).filter(function(b){return /Настр/.test(b.title)})[0].click(); 1"); await wait(300);
    await nav('/Вид и режимы/'); await wait(300);
    await ui("Array.from(document.querySelectorAll('.swrow')).filter(function(r){return /Режим разработчика/.test(r.textContent)})[0].querySelector('.sw').click(); 1");
    await ui("document.querySelector('.setback').click(); 1"); await wait(500);
    ok(await nav('/Мои правки/'), 'включили режим разработчика — появился раздел «Мои правки»'); await wait(300);
    await chk(async () => /Правок пока нет/.test(await text()) && !(await ui("!!document.querySelector('.modalbg')")), 'это раздел, а не окошко; пусто — подсказка');
    await shot('1_empty');
    await ui("document.querySelector('#lePick').click(); 1"); await wait(200);
    await chk(async () => (await ui("document.querySelectorAll('.lepick [data-pick]').length")) > 20, 'выбор закона — все документы сервера');
    await shot('2_pick');
    await ui("document.querySelector('[data-pick=\"uk\"]').click(); 1"); await until(() => ui("!!document.querySelector('#leText')"));
    const orig = await val(), n0 = Number(await ui("document.querySelector('#leCount').textContent"));
    ok(n0 > 60 && /^Глава|^Раздел|^#/.test(orig) && /\nСтатья 12\.8/.test(orig), `УК открыт одним текстом: ${n0} статей, ${Math.round(orig.length / 1000)} тыс. знаков`);
    await shot('3_editor');
    // своя статья и чужое слово вместо прежнего текста 12.8
    const mine = orig.replace(/\nСтатья 12\.8\.[^\n]*/, '\nСтатья 12.8. Ношение бластера').replace(/\s*$/, '\n\nСтатья 99.1. Угон дирижабля\nч. 1. Угон дирижабля с пассажирами.\nНаказание: 7 лет лишения свободы.\n');
    await type('#leText', mine); await wait(600);
    await chk(async () => Number(await ui("document.querySelector('#leCount').textContent")) === n0 + 1 && /на форуме — /.test(await text()), 'новая статья посчитана сразу, рядом — сколько на форуме');
    const pend = dlWait.length; await ui("window.__gap=0;window.__gapT=setInterval(function(){if(!document.querySelector('#leText')||!LAW_CACHE.orlando)window.__gap++},5);1"); release(); await wait(1500);
    ok(pend > 0 && (await ui('clearInterval(window.__gapT),window.__gap')) === 0 && (await val()) === mine, 'база обновилась в фоне посреди правки — редактор и набранное на месте');
    await type('#leFind', 'дирижабл'); await wait(150);
    await chk(async () => (await ui("document.querySelectorAll('.lelist button').length")) === 1, 'поиск по статьям редактора');
    await ui("document.querySelector('.lelist button').click(); 1"); await wait(150);
    await chk(async () => await ui("(function(){var t=document.querySelector('#leText'); return t.scrollTop>1000 && t.value.slice(t.selectionStart,t.selectionEnd).indexOf('Статья 99.1')===0})()"), 'щелчок по статье — к ней в тексте');
    await shot('4_jump');
    await type('#leName', 'Дирижабли'); await type('#leText', 'просто слова'); await ui("document.querySelector('#leSave').click(); 1"); await wait(150);
    await chk(async () => /Не нашёл ни одной статьи/.test(await text()), 'без статей не сохраняет');
    await type('#leText', 'Статья 1. Одна'); await ui("document.querySelector('#leSave').click(); 1"); await wait(150);
    await chk(async () => /нажмите «Сохранить» ещё раз/.test(await text()), 'статей втрое меньше — переспрашивает');
    // ушли без сохранения — черновик
    await type('#leText', mine); await nav('/Избранное/'); await wait(400);
    await chk(async () => !!(await ui("localStorage.getItem('lumenLawDraft')")), 'ушли, не сохранив, — черновик');
    await nav('/Мои правки/'); await wait(200); await ui("document.querySelector('#lePick').click(); 1"); await wait(150); await ui("document.querySelector('[data-pick=\"uk\"]').click(); 1"); await wait(300);
    await chk(async () => await ui("!!document.querySelector('#leDraft')") && (await val()) === orig, 'открыли снова — текст форума и предложение вернуть черновик');
    await btn('/Вернуть$/', '#leDraft'); await wait(400);
    await chk(async () => (await val()) === mine && (await ui("document.querySelector('#leName').value")) === 'Дирижабли', 'черновик вернулся вместе с названием');
    await ui("document.querySelector('#leSave').click(); 1"); await wait(500);
    await chk(async () => /Ваша редакция «Дирижабли»/.test(await text()) && !(await ui("localStorage.getItem('lumenLawDraft')")), 'сохранено: на странице закона — «ваша редакция», черновика нет');
    await chk(async () => await ui("Array.from(document.querySelectorAll('.card')).filter(function(c){return /Угон дирижабля/.test(c.textContent)&&/новая/.test(c.textContent)}).length===1 && Array.from(document.querySelectorAll('.card')).filter(function(c){return /бластера/.test(c.textContent)&&/правка/.test(c.textContent)}).length===1"), 'в списке — «новая» и «правка» у моих статей, у остальных нет');
    await shot('5_law');

    console.log('на правки смотрят остальные:');
    await chk(async () => /Угон дирижабля/.test(await search('дирижабль')) && /Угон дирижабля/.test(await search('ук 99.1')), 'поиск: словами и по номеру');
    await chk(async () => /Ношение бластера/.test(await search('ук 12.8')), 'поиск: УК 12.8 — моя редакция');
    await type('.cmd input', '');
    const c1 = await ask('угон дирижабля');
    ok(/УК ст\. 99\.1\] Угон дирижабля/.test(c1) && /7 лет/.test(c1), 'ИИ получает мою статью');
    await chk(async () => /Учитывает ваши правки: УК/.test(await text()), 'под полем чата — «учитывает ваши правки: УК»');
    await until(() => memo && memo.arts && (memo.arts['УК'] || []).indexOf('99.1') >= 0, 4000);
    ok(memo && memo.arts && (memo.arts['УК'] || []).indexOf('99.1') >= 0, 'памятка знает УК 99.1 — ссылка в своём тексте откроется');

    console.log('правка статьи (режим разработчика) поверх редакции:');
    await search('ук 99.1'); await ui("document.querySelector('.card').click(); 1"); await wait(250);
    await type('.edwrap textarea', 'Угон цеппелина'); await wait(1500);
    await chk(async () => /Угон цеппелина/.test(await search('цеппелин')), 'поиск нашёл правку статьи новыми словами');
    await type('.cmd input', '');
    await chk(async () => /Угон цеппелина/.test(await ask('угон цеппелина')), 'и ИИ тоже');

    console.log('перезапуск окна:');
    await reload();
    await chk(async () => /Угон цеппелина/.test(await search('ук 99.1')), 'редакция и правка на месте'); await type('.cmd input', '');
    ok(await nav('/Мои правки/'), 'раздел виден и без режима разработчика: правки есть'); await wait(300);
    await chk(async () => await ui("document.querySelectorAll('.lebox').length===1 && document.querySelector('.leed').classList.contains('on') && document.querySelectorAll('.leeds .diff').length===1"), 'в разделе — закон с редакцией и одна правка статьи');
    await btn('/Отличия от форума/'); await wait(250);
    await chk(async () => /1 изменено|изменено/.test(await text()) && await ui("Array.from(document.querySelectorAll('.lediff .diff')).some(function(d){return /99\\.1/.test(d.textContent)&&/новая/.test(d.textContent)}) && document.querySelectorAll('.lediff .diff').length===2"), 'отличия от форума: изменённая и новая, ничего лишнего');
    await shot('6_page');

    console.log('настройки раздела:');
    const opt = async (k) => { await ui(`document.querySelector('[data-le="${k}"]').click(); 1`); await wait(250); };
    const go = async () => { await type('.cmd input', ''); await nav('/Мои правки/'); await wait(250); };
    await opt('ai');
    const c2 = await ask('угон дирижабля');
    await chk(async () => !/дирижабл|цеппелин/.test(c2) && !/Учитывает ваши правки/.test(await text()), '«ИИ по моим правкам» выключено — модели текст форума');
    await chk(async () => /цеппелина/.test(await search('ук 99.1')), 'а поиск показывает мой');
    await go(); await opt('ai'); await opt('scene');
    await until(() => memo && memo.arts && (memo.arts['УК'] || []).indexOf('99.1') < 0, 4000);
    ok(memo.arts && memo.arts['УК'].indexOf('99.1') < 0, '«Памятка и Bodycam» выключено — памятка по форуму');
    await opt('scene');
    // запись остановлена, но сцена на экране — правка законов её не стирает (24.12.2026)
    await ui("localStorage.setItem('lumenDevHooks','1'); 1"); await go();
    const same = async () => ui("window.__b0 === window.__bcDev.brain()");
    await until(() => ui("!!(window.__bcDev && window.__bcDev.brain())"), 6000);
    await ui("window.__b0=window.__bcDev.brain(); window.__bcDev.t0(Date.now()-60000); window.__bcDev.tick(); 1"); await wait(200);
    await opt('scene'); await wait(1300);
    ok(await same(), 'сцена Bodycam ещё не сброшена — правка законов её не стирает');
    await ui("window.__bcDev.t0(0); window.__bcDev.tick(); 1"); await wait(300);
    ok(!(await same()), 'сброшена — законы для новой сцены свежие');
    await opt('scene'); await opt('on');
    await chk(async () => !/Угон/.test(await search('дирижабль')) && !/бластер/.test(await search('ук 12.8')), '«Мои правки» выключены — везде форум');
    await go(); await opt('on'); ok(/бластера/.test(await search('ук 12.8')), 'включили — вернулись');
    await go(); await opt('mark'); await ui("document.querySelector('.lebox .lebhd .mbtn').click(); 1"); await wait(300);
    await chk(async () => !(await ui("!!document.querySelector('.editflag')")), 'плашки выключаются'); await go(); await opt('mark');

    console.log('закон на форуме изменился:');
    await ui("var m=JSON.parse(localStorage.getItem('lumenLawEds')); m.orlando.uk.eds[0].src='old'; localStorage.setItem('lumenLawEds', JSON.stringify(m)); 1"); await reload(); await nav('/Мои правки/'); await wait(300);
    await chk(async () => /изменился после вашей редакции/.test(await text()) && /бластера/.test(await search('ук 12.8')), 'предупреждение, действует моя'); await go();
    await opt('onchange:forum');
    await chk(async () => !/бластера/.test(await search('ук 12.8')), '«Взять форумный» — действует форум'); await go();
    await btn('/Всё равно брать мою/'); await wait(250);
    await chk(async () => /бластера/.test(await search('ук 12.8')), '«Всё равно брать мою» — снова моя'); await go(); await opt('onchange:warn');

    console.log('редакции: дубль, файл, выбор, удаление:');
    await btn('/Дубль/'); await wait(250);
    await chk(async () => (await ui("document.querySelectorAll('.leed').length")) === 2 && (await ui("document.querySelectorAll('.leed.on').length")) === 1, 'дубль — вторая редакция, действует прежняя');
    await ui("window.__dl=null; var u0=URL.createObjectURL; URL.createObjectURL=function(b){b.text().then(function(t){window.__dl=t}); return 'blob:x'}; var c0=HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click=function(){}; 1");
    await btn('/В файл/'); await until(() => ui('!!window.__dl'), 3000);
    const file = JSON.parse(await ui('window.__dl')); ok(file.kind === 'protocol-law' && file.law.id === 'uk' && file.server === 'orlando', 'файл редакции');
    await ui("document.querySelector('.lebox input[type=radio]').click(); 1"); await wait(300);
    await chk(async () => !/бластера/.test(await search('ук 12.8')), '«Как на форуме» — текст форума, редакции целы'); await go();
    for (let i = 2; i > 0; i--) { await btn('/Удалить/', '.leed'); await until(() => btn('/Точно удалить/', '.leed'), 2500); await until(async () => (await ui("document.querySelectorAll('.leed').length")) < i, 2500); }
    await chk(async () => (await ui("document.querySelectorAll('.lebox').length")) === 0 && !(await ui("Object.keys(localStorage).some(function(k){return k.indexOf('lumenLawEd:')===0})")), 'удалили обе — закона в списке нет, тексты стёрты');
    // файл обратно — через импорт
    file.parts[0].chapters[0].articles[0].evil = '<img src=x onerror=1>'; file.name = 'От друга';
    await ui("Array.from(document.querySelectorAll('.footbtn')).filter(function(b){return /Настр/.test(b.title)})[0].click(); 1"); await wait(300); await nav('/^\\s*Данные/'); await wait(300);
    await ui(`document.getElementById('lumenImport').value=${JSON.stringify(JSON.stringify(file))}; 1`); await btn('/Импортировать/'); await wait(500);
    await chk(async () => !/evil|onerror/.test(await ui("Object.keys(localStorage).filter(function(k){return k.indexOf('lumenLawEd:')===0}).map(function(k){return localStorage[k]}).join('')")), 'из файла берётся только текст закона');
    await ui("document.querySelector('.setback').click(); 1"); await wait(400);
    await chk(async () => /бластера/.test(await search('ук 12.8')), 'редакция из файла действует'); await type('.cmd input', '');
    await ui(`document.getElementById('lumenImport')||1`);

    console.log('место кончилось:');
    await nav('/Мои правки/'); await wait(200); await btn('/Изменить/', '.leed'); await wait(300);
    const keep = await val(); await type('#leText', keep + '\nСтатья 99.2. Ещё одна\nтекст');
    await ui("window.__si=Storage.prototype.setItem; Storage.prototype.setItem=function(k,v){ if(String(k).indexOf('lumenLawEd:')===0) throw new Error('QuotaExceededError'); return window.__si.call(this,k,v)}; document.querySelector('#leSave').click(); 1"); await wait(250);
    await chk(async () => /Не хватило места/.test(await text()) && /99\.2/.test(await val()), 'не сохранилось — сказано, текст в поле цел');
    await ui("Storage.prototype.setItem=window.__si; document.querySelector('#leSave').click(); 1"); await wait(400);
    await chk(async () => /Ещё одна/.test(await search('ук 99.2')), 'место появилось — сохранено');
    if (process.env.SHOT) {
      await type('.cmd input', ''); await ui("localStorage.setItem('lumenTheme','light'); 1"); await reload(); await nav('/Мои правки/'); await btn('/Отличия от форума/'); await shot('7_light_page');
      await btn('/Изменить/', '.leed'); await shot('8_light_editor'); main.setSize(700, 560); await shot('9_small_editor'); await nav('/Мои правки/'); await shot('10_small_page');
    }
    ok(!errs.length, 'ошибок в окне нет' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  } catch (e) { bad++; console.log('ОШИБКА', e && e.stack || e); }
  console.log(bad ? '\nпровалов: ' + bad : '\nвсё прошло'); app.exit(bad ? 1 : 0);
});

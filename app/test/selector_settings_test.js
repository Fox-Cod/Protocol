/** Настройки → «Селектор»: режим, вид, макросы — доходят до Селектора и сохраняются.  npm run test:selset  (SHOT=<папка> — снимки) */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, globalShortcut } = require('electron');
require('electron').desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true;
const APP = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_selset_userdata');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
app.setPath('userData', UD); process.chdir(APP); app.setAppPath(APP);
const M = require(path.join(APP, 'main.js'));
const SHOT = process.env.SHOT || '';
let fails = 0; const log = [];
const ok = (c, w) => { if (!c) fails++; log.push((c ? '  ок      ' : '  ПРОВАЛ  ') + w); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(1500);
    const main = BrowserWindow.getAllWindows().find((w) => /lumen\.html/.test(w.webContents.getURL()));
    const errs = [];
    main.webContents.on('console-message', (e, lv, msg) => { if (lv >= 3) errs.push(msg); });
    await main.loadFile(path.join(APP, 'lumen.html')); await wait(1800);
    const ui = (js) => main.webContents.executeJavaScript(js);
    const click = async (sel) => { const r = await ui(`(function(){var e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;e.click();return true})()`); await wait(120); if (!r) ok(false, 'нет на странице: ' + sel); };
    const byText = async (sel, t) => { const r = await ui(`(function(){var e=Array.from(document.querySelectorAll(${JSON.stringify(sel)})).filter(function(x){return x.textContent.indexOf(${JSON.stringify(t)})>=0})[0];if(!e)return false;e.click();return true})()`); await wait(150); if (!r) ok(false, 'нет кнопки: ' + t); };
    const type = async (sel, v) => { await ui(`(function(){var e=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))})()`); await wait(100); };
    const ls = async (k) => JSON.parse(await ui(`localStorage.getItem(${JSON.stringify(k)})`));
    const shot = async (n) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await wait(350); try { await main.webContents.capturePage(); await wait(250); fs.writeFileSync(path.join(SHOT, n + '.png'), (await main.webContents.capturePage()).toPNG()); } catch (e) {} };
    const goSec = async () => { if (!(await ui("!!document.querySelector('.nav .setback')"))) await click('.footbtn[title="Настройки"]'); await byText('.nav .navitem', 'Селектор'); await wait(350); };

    await goSec();
    ok(await ui("document.querySelector('.ttl').textContent") === 'Селектор', 'раздел «Селектор» открывается');
    ok(await ui("(function(){var a=Array.from(document.querySelectorAll('.nav > *')).filter(function(e){return !e.closest('[data-appear-ghost]')});return a[0].className==='setback'&&/Настройки/.test(a[1].textContent)&&a[2].classList.contains('navsel')&&document.querySelectorAll('.navsel').length===1&&a.filter(function(e){return /^\\s*Селектор/.test(e.textContent)}).length===1})()"), 'в боковой панели Селектор — первый, под «Назад» и «Настройки», один раз');
    { const f = '.footbtn[title="Селектор"]';
      ok(await ui(`(function(){var b=document.querySelector('${f}');return b.previousElementSibling.classList.contains('vchip')&&b.nextElementSibling.title==='Горячие клавиши'&&b.classList.contains('on')&&document.querySelectorAll('.footbtn.on').length===1})()`), 'внизу кнопка Селектора — между версией и клавишами, горит одна она');
      await click(f); await wait(400); ok(!(await ui("!!document.querySelector('.nav .setback')")), 'второе нажатие — на «Обзор»');
      await click(f); await wait(400); ok(await ui("document.querySelector('.ttl').textContent") === 'Селектор', 'нажали — снова раздел «Селектор»'); }
    { const { clipboard, ClipboardItem } = require('electron');   // без обращений к буферу: он человека
      ok(['readText', 'writeText', 'read', 'write', 'clear'].every((k) => typeof clipboard[k] === 'function') && typeof ClipboardItem === 'function', 'буфер Electron умеет то, что зовёт system/clip_keep.js'); }
    await click('[data-sl="pick:release"]'); { const c = await ls('lumenSelectorCfg'); ok(c.pick === 'release' && await ui("/не останавливается/.test(document.querySelector('.slctl').textContent)"), '«Как выбирать»: отпусканием — сохранено'); }
    await click('[data-sl="mode:press"]'); ok(!(await ui("[].some.call(document.querySelectorAll('[data-sl=\"pick:click\"]'),function(x){return !x.closest('[data-appear-ghost]')})")), '«Нажать» — выбора «отпусканием» нет'); await click('[data-sl="at:cursor"]'); await click('[data-sl="idle:30"]'); await click('[data-sl="size:l"]'); await click('[data-sl="nums"]');
    await type('.slrng', '60'); await click('[data-c="color"] .slcol[title="#74edae"]');
    { const c = await ls('lumenSelectorCfg'); ok(c.mode === 'press' && c.at === 'cursor' && c.idle === 30 && c.size === 'l' && c.nums === false && c.alpha === 60 && c.color === '#74edae', 'режим и вид сохранены: ' + JSON.stringify(c)); }
    { const v = await ui("document.querySelectorAll('.slseg').length + '/' + document.querySelectorAll('.slseg em:not([data-appear-ghost])').length"); ok(v === '3/0', 'образец показывает то же: 3 кружка без цифр (' + v + ')'); }

    // фон позади значков: по умолчанию — почти чёрный; свой — сохраняется и виден в образце, выбранное и значки — под него
    { const look = () => ui("(function(){var g=function(s){return getComputedStyle(document.querySelector(s))};return [g('.slseg:not(.on)').backgroundColor,g('.slseg:not(.on)').color,g('.slseg.on').backgroundColor].join(' | ')})()");
      await click('[data-c="color"] .slcol.none');
      const a = await look(); ok((await ls('lumenSelectorCfg')).bg === '' && a === 'rgb(23, 18, 31) | rgb(155, 139, 255) | rgb(255, 255, 255)', 'фон по умолчанию — почти чёрный, значки переливом: ' + a);
      await click('[data-c="bg"] .slcol[title="#7c74ff"]'); const p = await look(); ok(p === 'rgb(124, 116, 255) | rgb(255, 255, 255) | rgb(255, 255, 255)', 'цвет Protocol — в палитре, значки на нём белые: ' + p);
      await click('[data-c="bg"] .slcol[title="#ffd35c"]'); const b = await look(); ok((await ls('lumenSelectorCfg')).bg === '#ffd35c' && b === 'rgb(255, 211, 92) | rgb(23, 18, 31) | rgb(91, 63, 214)', 'светлый фон — значки тёмные, выбранное — фиолетовым: ' + b);
      await shot('bg-yellow');
      await click('[data-c="bg"] .slcol[title="#3a3457"]'); const c = await look(); ok(/^rgb\(58, 52, 87\) \| rgb\(155, 139, 255\)/.test(c), 'прежний тёмный — значки снова переливом: ' + c);
      await click('[data-c="bg"] .slcol.own'); await type('.cp-hex', '#123456'); await ui('ColorPick.close()'); ok((await ls('lumenSelectorCfg')).bg === '#123456', 'любой свой цвет');
      await click('[data-c="bg"] .slcol.none'); ok((await ls('lumenSelectorCfg')).bg === '', 'обратно — цвет Protocol'); }

    // виды (24.12.2026): выбор сохраняется, образец — такой же и целиком в рамке; у полосы и края место своё
    { const V = require('../ui/selector_look.js').VIEWS.map((v) => v[0]);
      ok(await ui("document.querySelectorAll('.slvw').length") === 6 && await ui("document.querySelector('.slvw.on').dataset.sl") === 'view:ring', 'видов шесть, по умолчанию — «Круг»');
      for (const n of [3, 8, 10]) {
        await ui(`localStorage.setItem('lumenSelector', ${JSON.stringify(JSON.stringify(['main', 'memo', 'cam', 'ai', 'pick', 'note', 'focus', 'p:pk', 'notes', 'p:uk'].slice(0, n)))}); 1`); await main.webContents.reload(); await wait(1800); await goSec();
        for (const v of V) {
          await click(`[data-sl="view:${v}"]`); await click('[data-sl="size:auto"]'); await wait(260);
          const r = await ui("(function(){var q=function(e){return !e.closest('[data-appear-ghost]')},b=document.querySelector('.slview').getBoundingClientRect(),s=Array.from(document.querySelectorAll('.slview .slseg')).filter(q);return {n:s.length,out:s.filter(function(e){var r=e.getBoundingClientRect();return r.left<b.left-1||r.right>b.right+1||r.top<b.top-1||r.bottom>b.bottom+1}).length,on:document.querySelectorAll('.slvw.on').length,at:Array.from(document.querySelectorAll('[data-sl=\"at:cursor\"]')).filter(q).length}})()");
          ok((await ls('lumenSelectorCfg')).view === v && r.n === n && !r.out && r.on === 1 && r.at === (v === 'bar' || v === 'edge' ? 0 : 1), 'вид «' + v + '», действий ' + n + ': ' + JSON.stringify(r));
          await ui("document.querySelector('.main').scrollTop = 0; 1"); await shot('view-' + v + '-' + n);
        }
      }
      await click('[data-sl="view:ring"]'); await ui("localStorage.removeItem('lumenSelector'); 1"); await main.webContents.reload(); await wait(1800); await goSec(); }

    // Bodycam: в Селекторе (по умолчанию) или окном; место и размер подсказки — только у первого
    ok(await ui("document.querySelector('[data-sl=\"cam:in\"]').className==='on' && !!document.querySelector('[data-sl=\"cue:top\"]')"), 'Bodycam — по умолчанию в Селекторе, есть место подсказки');
    await ui("document.querySelector('[data-sl=\"cam:in\"]').scrollIntoView({block:'center'}); 1"); await shot('bodycam');
    for (const s of ['xs', 's', 'xl']) {   // размеры (24.12.2026)
      await click('[data-sl="size:' + s + '"]'); await click('[data-sl="cueSize:' + s + '"]'); await shot('size-' + s);
      const c = await ls('lumenSelectorCfg'); ok(c.size === s && c.cueSize === s && await ui(`document.querySelector('[data-sl="size:${s}"]').className === 'on' && document.querySelectorAll('[data-sl^="size:"].on').length === 1 && document.querySelector('.slring').style.transform === 'scale(${{ xs: 0.42, s: 0.55, xl: 1.25 }[s]})'`), 'размер круга и подсказки — ' + s.toUpperCase());
    }
    await click('[data-sl="cue:top"]'); await click('[data-sl="cueSize:l"]'); await click('[data-sl="cam:win"]');
    { const c = await ls('lumenSelectorCfg'); ok(c.cam === 'win' && c.cue === 'top' && c.cueSize === 'l' && !(await ui("Array.from(document.querySelectorAll('[data-sl=\"cue:top\"]')).some(function(e){return !e.closest('[data-appear-ghost]')})")), '«Окном» — сохранилось, настройки подсказки ушли'); }
    await click('[data-sl="cam:in"]');
    ok(await ui("!!document.querySelector('[data-sl=\"wheel:any\"]')"), 'у колёсика — «Где работает»');
    // действия по желанию
    ok(await ui("document.querySelectorAll('.selrow').length === 3 && document.querySelectorAll('.selgrp button').length >= 18"), 'в круге три, остальное — «Можно добавить»');
    await ui("document.querySelector('.selrow').scrollIntoView(); 1"); await wait(400); await shot('acts');
    await click('[data-add="ai"]'); await click('[data-add="p:uk"]');
    ok(M._selector.items().map((x) => x.id).join() === 'main,memo,cam,ai,p:uk' && await ui("!document.querySelector('[data-add=ai]')"), 'добавили два — сразу в круге');
    await click('.selreset'); ok(M._selector.items().length === 3, '«Как было» — снова три');
    // группы с заголовками: у каждого есть под собой настройки, два заголовка подряд не стоят
    for (const n of ['Вид и режимы', 'Горячие клавиши', 'Приватность', 'Данные', 'О программе', 'Селектор']) {
      await byText('.nav .navitem', n);
      const h = await ui("(function(){var q=function(e){return !e.closest('[data-appear-ghost]')},a=Array.from(document.querySelectorAll('.setpage .sechd')).filter(q);return [a.length, a.filter(function(e){var x=e.nextElementSibling;return !x||!x.classList.contains('foldb')||!x.firstChild.children.length}).length]})()");
      ok(h[0] >= (n === 'Горячие клавиши' ? 1 : 2) && !h[1], n + ': групп ' + h[0] + ', пустых нет');
    }
    // прозрачность фона окна — «Вид и режимы»: фон, а не текст
    await byText('.nav .navitem', 'Вид и режимы');
    { const sw = "Array.from(document.querySelectorAll('.swrow')).filter(function(r){return /Подсказки клавиш в футере/.test(r.textContent)})", bar = () => ui("!!document.querySelector('.hkstrip')"), till = async (v) => { for (let i = 0; i < 40 && (await bar()) !== v; i++) await wait(100); return bar(); };   // окно в фоне рисует с задержкой
      const was = await bar(); await ui(sw + "[0].querySelector('.sw').click(); 1"); const off = await till(false); await ui(sw + "[0].querySelector('.sw').click(); 1");
      ok(was && !off && await till(true), '«Подсказки клавиш в футере» — здесь, полоса убирается и возвращается'); }
    const bg = () => ui("(function(){var g=function(s){return getComputedStyle(document.querySelector(s)).backgroundColor};return g('.app')+' '+g('.nav')})()");
    const b0 = await bg(); ok(/0\.9\)/.test(b0) && await ui("document.querySelector('#bgClear').value") === '25', 'по умолчанию — 25 %, фон как был: ' + b0);
    await type('#bgClear', '100'); await ui("document.body.classList.add('winblur'); getComputedStyle(document.querySelector('.app')).opacity; document.querySelector('.app').getAnimations().forEach(function (x) { x.finish() }); 1"); await wait(300); const b1 = await bg();
    ok(b1.split(') ').every((x) => /, 0\.\d+\)?$/.test(x)) && /0\.6\)/.test(b1) && await ui("localStorage.getItem('lumenBgClear')") === '40' && main.getOpacity() === 1 && await ui("getComputedStyle(document.querySelector('.app')).opacity === '1'"), '100 % — фон на 40 % прозрачнее, не больше; текст прежний: ' + b1);
    { const sh = "(function(){var r=document.documentElement,t=r.getAttribute('data-theme');r.setAttribute('data-theme','light');var b=document.querySelector('.makenote'),n=document.querySelector('.nav .navitem'),o=[b?getComputedStyle(b).textShadow:'none',getComputedStyle(n).textShadow];r.setAttribute('data-theme',t);return o})()", v = await ui(sh);
      ok(v[0] === 'none' && v[1] !== 'none', 'светлая тема: у белого текста цветной кнопки тени нет, у обычного есть', v); }
    await shot('clear100');
    await type('#bgClear', '55'); await shot('clear55');
    await type('#bgClear', '0'); ok(/^rgb\(/.test(await bg()), '0 % — сплошной: ' + await bg());
    await byText('.swrow .mbtn', 'Как было'); ok(await bg() === b0 && await ui("localStorage.getItem('lumenBgClear')") === null, '«Как было» — снова как по умолчанию');
    await goSec();
    // макрос
    await click('.mcadd');
    ok(M._selector.items().length === 4, 'новый макрос сразу в круге');
    await type('.mcname', 'Показать жетон');
    await type('.mcl input', '/me достал жетон');
    await byText('.mcbd .mbtn', 'Строка');
    ok(await ui("document.querySelectorAll('.mcl').length") === 2, 'вторая строка добавлена');
    await ui("document.querySelectorAll('.mcl > input')[1].focus(); 1"); await wait(50);
    await byText('.mccmd', '/do');
    ok(await ui("document.querySelectorAll('.mcl > input')[1].value") === '/do ', 'команда /do — в строку, где курсор');
    await byText('.mccmd', 'Все команды');
    ok(await ui("document.querySelectorAll('.mccg button').length") === 26, 'список команд — все 26');
    ok(await ui("/что происходит вокруг/.test(document.querySelectorAll('.mcl')[1].textContent)"), 'под строкой — зачем команда');
    await ui("document.querySelector('.mclines').scrollIntoView(); 1"); await shot('cmds');
    await click('.mccg [data-c="/mark"]');
    ok(await ui("document.querySelectorAll('.mcl > input')[1].value") === '/mark', '/mark — без продолжения');
    await click('.mccg [data-c="/su"]');
    ok(await ui("document.querySelectorAll('.mcl > input')[1].value") === '/su ' && await ui("/ID количество причина/.test(document.querySelectorAll('.mcl')[1].textContent)"), '/su — подсказка, что вписать');
    await click('.mccg [data-c="/f"]');
    ok(await ui("document.querySelectorAll('.mcl > input')[1].value") === '/f ', 'другая команда заменяет прежнюю');
    await ui("(function(){var e=document.querySelectorAll('.mcl > input')[1];var d=new DataTransfer();d.setData('text','/do На жетоне: LSPD\\n/me убрал жетон\\n/cuff 12');e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()"); await wait(200);
    ok(await ui("document.querySelectorAll('.mcl').length") === 5, 'вставка трёх строк — три строки');
    ok(await ui("Array.from(document.querySelectorAll('.mccmd')).some(function(b){return b.textContent==='/cuff'})"), 'своя команда появилась среди кнопок');
    await type('.mcw input', '2.5'); await click('.mcicb:nth-child(2)'); await click('.mcbd .slcol[title="#ffd35c"]');
    { const m = M._macro.list()[0]; ok(m && m.name === 'Показать жетон' && m.icon === 'badge' && m.color === '#ffd35c' && m.lines[0].wait === 2.5 && m.lines.map((l) => l.t).join('|') === '/me достал жетон|/f|/do На жетоне: LSPD|/me убрал жетон|/cuff 12', 'макрос дошёл до main.js: ' + JSON.stringify(m)); }
    await shot('sec_dark'); await ui("document.querySelector('.mcard').scrollIntoView(); 1"); await shot('macro_dark');
    // клавиша чата
    await click('.pvkc'); await ui("window.dispatchEvent(Object.assign(new KeyboardEvent('keydown',{key:'y',code:'KeyY',keyCode:89,bubbles:true,cancelable:true}))); 1"); await wait(150);
    ok((await ls('lumenMacros')).chat.key === 'Y' && M._macro.cfg().chat.vk === 89, 'клавиша чата — Y');
    await byText('.scseg button', 'Вставкой'); ok(M._macro.cfg().how === 'paste', 'ввод — вставкой');
    ok(!(await ui("localStorage.getItem('lumenPersona')") || '').includes('"pttVk":89'), 'рация Voice не тронута');

    // предел круга
    for (let i = 0; i < 7; i++) await click('.mcadd');
    ok(M._selector.items().length === 10 && M._macro.list().length === 8, 'макросов 8, в круге — 10, лишний ждёт');
    // перезапуск окна
    await main.webContents.reload(); await wait(2200);
    ok(M._selector.items().length === 10 && M._macro.list()[0].name === 'Показать жетон' && M._macro.cfg().chat.vk === 89, 'после перезапуска всё на месте');
    await goSec();
    ok(await ui("Array.from(document.querySelectorAll('.selrow')).filter(function(r){return /Показать жетон/.test(r.textContent)}).length") === 1, 'макрос — в списке действий круга');
    // удаление — вторым нажатием
    await goSec(); await ui("document.querySelector('.mcbd') || document.querySelector('.mchd').click(); 1"); await wait(150); await click('.mcdel'); ok(M._macro.list().length === 8, 'первое нажатие «Удалить» — только спросить'); await click('.mcdel');
    ok(M._macro.list().length === 7 && M._selector.items().every((x) => x.label !== 'Показать жетон'), 'второе — удалён и из круга');
    // испорченное хранилище
    await ui("localStorage.setItem('lumenMacros','{\"list\":[null,{\"id\":5},{\"id\":\"q\",\"lines\":[null,{\"t\":7}]}],\"chat\":3}');localStorage.setItem('lumenSelectorCfg','[1]');localStorage.setItem('lumenSelector','[\"m:нет\",4]'); 1");
    await main.webContents.reload(); await wait(2200); await goSec();
    ok(await ui("document.querySelector('.ttl').textContent") === 'Селектор' && M._selector.items().length === 3, 'мусор в настройках — раздел открывается, в круге прежние три');
    // размеры окна и светлая тема: ничего не вылезает вбок
    await click('.mchd');
    await ui("localStorage.setItem('x','1');var b=document.querySelector('.main');b.scrollTop=0;1");
    for (const [w, h] of [[700, 560], [1040, 720], [1500, 900]]) {
      main.setSize(w, h); await wait(450);
      const over = await ui("(function(){var m=document.querySelector('.setpage').getBoundingClientRect();return Array.from(document.querySelectorAll('.setpage *')).filter(function(e){var r=e.getBoundingClientRect();return r.width&&r.right>m.right+1&&!e.closest('.slview')}).slice(0,3).map(function(e){return e.className||e.tagName})})()");
      ok(!over.length, w + '×' + h + ': за край не вылезает' + (over.length ? ': ' + over : '')); await shot('w' + w);
    }
    main.setSize(1040, 720); await byText('.nav .navitem', 'Вид и режимы'); await byText('.scseg button', 'Светлая'); await goSec(); await shot('light');
    await ui("var m=document.querySelectorAll('.mcard')[0]; m && m.querySelector('.mchd').click(); m && m.scrollIntoView(); 1"); await shot('light_macro');
    ok(!errs.length, 'ошибок в окне нет' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
    // страховка: отрисовка упала — не пустое окно без рамки, а понятный экран с выходом
    await ui("window.__g = SelectorLook.place; SelectorLook.place = function () { throw new Error('проверка страховки') }; var b = Array.from(document.querySelectorAll('.nav .navitem')).filter(function (x) { return /Селектор/.test(x.textContent) })[0]; b && b.click(); 1");
    await wait(500);
    const gd = await ui("(function(){var g=document.querySelector('.guard');return g?g.textContent:''})()");
    ok(/не смог показать окно/.test(gd) && /проверка страховки/.test(gd) && /Закрыть Protocol/.test(gd), 'окно упало — экран-страховка с кнопками'); await shot('guard');
    await ui("Array.from(document.querySelectorAll('.guard button'))[0].click(); 1"); await wait(2500);
    ok(await ui("!document.querySelector('.guard') && document.querySelectorAll('.navitem').length > 3"), '«Открыть заново» — окно вернулось');
  } catch (e) { ok(false, 'сбой: ' + (e && e.stack || e)); }
  console.log(log.join('\n') + '\n' + (fails ? 'ПРОВАЛОВ: ' + fails : 'раздел «Селектор»: всё в порядке')); app.exit(fails ? 1 : 0);
});

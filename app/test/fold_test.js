/** Настройки: группы под заголовками сворачиваются — все, плавно, и это помнится.  npm run test:fold  (SHOT=<папка> — снимки, FILM=1 — замер по кадрам) */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, globalShortcut } = require('electron');
require('electron').desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true;
const APP = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_fold_userdata');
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
    // щелчок по заголовку прячет группу, второй возвращает; соседние — на месте, свёрнутое помнится (25.12.2026)
    { const L = "function live(s){return Array.from(document.querySelectorAll(s)).filter(function(e){return !e.closest('[data-appear-ghost]')})}";
      const under = (k) => ui(`(function(){${L};var h=live('.setpage [data-fold]').filter(function(e){return e.dataset.fold===${JSON.stringify(k)}})[0];if(!h)return -1;var b=h.nextElementSibling,s=b.classList.contains('shut');if(s!==b.hasAttribute('inert')||s!==(getComputedStyle(b).visibility==='hidden')||s!==(b.offsetHeight===0)||(!s&&getComputedStyle(b.firstChild).overflowY!=='visible'))return -2;return s?0:b.offsetHeight})()`);
      const keys = () => ui(`(function(){${L};return live('.setpage [data-fold]').map(function(e){return e.dataset.fold})})()`);
      const head = async (k) => { await ui(`document.querySelector('.setpage [data-fold=${JSON.stringify(k)}] .sechb').click();1`); await calm(); };
      const calm = async () => { await wait(60); for (let i = 0; i < 20; i++) { if (!(await ui("(function(){var a=document.getAnimations().filter(function(a){var t=a.effect&&a.effect.target;return t&&t.closest&&t.closest('.setpage')&&a.effect.getComputedTiming().endTime<1e6});a.forEach(function(x){try{x.finish()}catch(e){}});return a.length})()"))) return; await wait(30); } };   // движение дожимаем сами: на занятом ПК кадров может не быть секундами
      const all = {}, bad = [];
      for (const n of ['Селектор', 'Вид и режимы', 'Горячие клавиши', 'Приватность', 'Данные', 'О программе']) {
        await byText('.nav .navitem', n); await wait(300); await calm(); const ks = await keys(), was = {}; for (const k of ks) was[k] = all[k] = await under(k);
        for (const k of ks) { await head(k); if (await under(k) !== 0) bad.push(k + ' не спряталась: ' + await ui("(function(){var b=document.querySelector('.foldb.shut')||document.querySelector('.foldb'),c=getComputedStyle(b);return [b.className,b.hasAttribute('inert'),c.visibility,b.offsetHeight].join(' ')})()")); for (const o of ks) if (ks.indexOf(o) > ks.indexOf(k) && await under(o) !== was[o]) bad.push(k + ' задела ' + o); }
        if (n === 'Селектор') { await ui("document.querySelector('.main').scrollTop=0;1"); await shot('fold-all'); if (await ui("getComputedStyle(document.querySelector('.selreset')).visibility==='visible'")) bad.push('«Как было» у свёрнутой группы'); }
      }
      ok(Object.keys(all).length >= 17 && !bad.length, 'сворачиваются все группы: ' + Object.keys(all).length + (bad.length ? ' — ' + bad.slice(0, 4).join('; ') : ''));
      await main.loadFile(path.join(APP, 'lumen.html')); await wait(1500); await goSec();
      ok((await keys()).length === 7 && await under('selector:Вид') === 0 && await under('selector:Действия') === 0, 'после перезапуска свёрнутые так и остались');
      for (const n of ['Селектор', 'Вид и режимы', 'Горячие клавиши', 'Приватность', 'Данные', 'О программе']) { await byText('.nav .navitem', n); await wait(300); await calm(); for (const k of await keys()) { await head(k); if (await under(k) !== all[k]) bad.push(k + ': было ' + all[k] + ', вернулось ' + await under(k)); } }
      ok(!bad.length && await ls('lumenSetFold') === null, 'второй щелчок возвращает всё как было' + (bad.length ? ' — ' + bad.slice(0, 4).join('; ') : ''));
      await goSec(); await click('[data-add="ai"]'); await click('.selreset'); await calm(); ok(await under('selector:Действия') === all['selector:Действия'] && await ls('lumenSetFold') === null, '«Как было» рядом с заголовком группу не сворачивает');
      await ui("document.querySelector('[data-fold=\"selector:Вид\"] .sechb').focus();1"); main.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' }); main.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' }); await wait(120); await calm();
      ok(await under('selector:Вид') === 0, 'с клавиатуры — пробелом'); await shot('fold-one'); await head('selector:Вид');
      // без рывка: по кадрам — ширина страницы и сам заголовок на месте, следующий едет в одну сторону и не прыгает
      const film = (k) => ui(`new Promise(function(done){${L};var h=live('.setpage [data-fold]').filter(function(e){return e.dataset.fold===${JSON.stringify(k)}})[0],a=live('.setpage [data-fold]'),nx=a[a.indexOf(h)+1],pg=document.querySelector('.setpage'),t0=performance.now(),f=[];
        var put=function(t){f.push([t,pg.getBoundingClientRect().width,h.getBoundingClientRect().top,nx.getBoundingClientRect().top])};put(-16);h.querySelector('.sechb').click();
        setTimeout(function(){var A=document.getAnimations().filter(function(a){return a.transitionProperty&&a.effect.target.closest('.setpage')});A.forEach(function(a){a.pause()});
          for(var t=0;t<=256;t+=16){A.forEach(function(a){a.currentTime=Math.min(t,a.effect.getComputedTiming().endTime-0.01)});put(t)}A.forEach(function(a){a.finish()});put(272);done(f)},40)})`);
      const jerks = [];
      for (const [n, k, only] of [['Селектор', 'selector:Вид'], ['Селектор', 'selector:Оформление', 1], ['Селектор', 'selector:Действия'], ['Приватность', 'net:ИИ и голосовой вопрос'], ['Данные', 'data:Файлы Protocol'], ['Вид и режимы', 'view:Оформление']]) {
        await byText('.nav .navitem', n); await wait(450); if (only) await ui(`document.querySelector('.setpage [data-fold="${k}"]').scrollIntoView();1`);
        for (const way of ['закрытие', 'открытие']) { const f = await film(k), y = f.map((x) => x[3]), all2 = Math.abs(y[y.length - 1] - y[0]), dir = Math.sign(y[y.length - 1] - y[0]); let step = 0, back = 0, mid = 0;
          for (let i = 1; i < f.length; i++) { const d = (y[i] - y[i - 1]) * dir, dt = Math.max(16, f[i][0] - f[i - 1][0]); step = Math.max(step, d / dt * 16 / all2); back = Math.max(back, -d); if (y[i] !== y[0] && y[i] !== y[y.length - 1]) mid++; }
          const w = Math.max(...f.map((x) => x[1])) - Math.min(...f.map((x) => x[1])), own = Math.max(...f.map((x) => x[2])) - Math.min(...f.map((x) => x[2])), say = `${k} ${way}: ширина ±${w.toFixed(0)}, заголовок ±${own.toFixed(0)}, шаг ${(step * 100).toFixed(0)} % из ${all2.toFixed(0)} px, назад ${back.toFixed(1)}, кадров ${mid}`;
          if (process.env.FILM) log.push('    ' + say); if (w > 0.5 || (!only && own > 0.5) || step > 0.3 || back > 1 || mid < 4) jerks.push(say); } }
      ok(!jerks.length, 'сворачивается плавно, страница вбок не прыгает' + (jerks.length ? ':\n      ' + jerks.join('\n      ') : '')); await goSec();
      await click('.pvkc'); await head('selector:Ввод в чат игры'); await head('selector:Ввод в чат игры'); ok(!(await ui("!!document.querySelector('.pvkc.cap')")), 'спрятали поле клавиши — нажатий оно больше не ждёт'); }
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

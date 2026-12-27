/** Окошко «Свой цвет» (ui/color_pick.js): мышь, клавиши, код, закрытие, место при любом размере текста.  npm run test:color  (SHOT=<папка> — снимки) */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, globalShortcut } = require('electron');
require('electron').desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true;
const APP = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_color_userdata');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false, offline: true }));
app.setPath('userData', UD); process.chdir(APP); app.setAppPath(APP);
require(path.join(APP, 'main.js'));
const SHOT = process.env.SHOT || '';
let fails = 0;
const ok = (c, w) => { if (!c) fails++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + w); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(1500);
    const main = BrowserWindow.getAllWindows().find((w) => /lumen\.html/.test(w.webContents.getURL())), wc = main.webContents, errs = [];
    wc.on('console-message', (e, lv, msg) => { if (lv >= 3) errs.push(msg); });
    await main.loadFile(path.join(APP, 'lumen.html')); await wait(1500);
    const ui = (js) => wc.executeJavaScript(js), cfg = async (k) => (await ui("JSON.parse(localStorage.getItem('lumenSelectorCfg')||'{}')"))[k];
    const until = async (js, ms = 2000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await ui(js)) return true; await wait(40); } return false; };
    const shot = async (n) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await wait(450); try { await wc.capturePage(); await wait(200); fs.writeFileSync(path.join(SHOT, n + '.png'), (await wc.capturePage()).toPNG()); } catch (e) {} };
    const mid = (s, x = 0.5, y = 0.5) => ui(`(function(){var r=document.querySelector(${JSON.stringify(s)}).getBoundingClientRect();return {x:Math.round(r.left+r.width*${x}),y:Math.round(r.top+r.height*${y})}})()`);
    const mouse = (type, p, held) => { wc.sendInputEvent({ type, x: p.x, y: p.y, button: 'left', clickCount: 1, modifiers: held ? ['leftButtonDown'] : [] }); };
    const click = async (p) => { mouse('mouseDown', p); mouse('mouseUp', p); await wait(120); };
    const key = async (k, mods = []) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods }); wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods }); await wait(120); };
    const OWN = '[data-c="bg"] .slcol.own', open = async () => { await ui(`document.querySelector('${OWN}').scrollIntoView({block:'center',behavior:'instant'})`); await wait(150); await click(await mid(OWN)); return until("!!document.querySelector('.cpick:not(.out)')"); };
    const shut = () => until("!document.querySelector('.cpick')");

    await ui("document.querySelector('.footbtn[title=\"Селектор\"]').click()"); await until(`!!document.querySelector('${OWN}')`); await wait(400);
    ok(!(await ui("document.querySelectorAll('input[type=color]').length")), 'системного окна цвета больше нет');
    ok(await open(), 'щелчок по «+» — своё окошко'); await wait(250); await shot('1-dark');

    // мышь: оттенок, тон
    let a = await mid('.cp-sv', 0.2, 0.2), b = await mid('.cp-sv', 0.8, 0.4);
    mouse('mouseMove', a); mouse('mouseDown', a); for (let i = 1; i <= 6; i++) { mouse('mouseMove', { x: Math.round(a.x + (b.x - a.x) * i / 6), y: Math.round(a.y + (b.y - a.y) * i / 6) }, true); await wait(16); }
    await wait(100); const c1 = await cfg('bg'), t1 = await ui("ColorPick.toHsv(" + JSON.stringify(c1) + ")");
    ok(/^#[0-9a-f]{6}$/.test(c1) && Math.abs(t1.s - 0.8) < 0.03 && Math.abs(t1.v - 0.6) < 0.03, 'ведут мышь — цвет меняется сразу: ' + c1);
    mouse('mouseMove', { x: 5, y: 300 }, true); await wait(80); ok(Math.abs((await ui('ColorPick.toHsv(document.querySelector(".cp-hex").value.toLowerCase())')).s) < 0.02 && await ui("!!document.querySelector('.cpick')"), 'увели за край, не отпуская, — край поля, окошко на месте');
    mouse('mouseUp', { x: 5, y: 300 }); await wait(60);
    await click(await mid('.cp-sv', 0.9, 0.1)); await click(await mid('.cp-h', 0.34)); const c2 = await cfg('bg'), t2 = await ui('ColorPick.toHsv(' + JSON.stringify(c2) + ')');
    ok(Math.abs(t2.h - 122) < 12 && Math.abs(t2.s - 0.9) < 0.03, 'полоса тонов: зелёный — ' + c2);
    ok(await ui(`(function(){var e=document.querySelector('[data-c="bg"] .slcol.on');return e.title.indexOf('${c2}')>0})()`), 'свой цвет виден среди кружков и отмечен');
    await shot('2-green');

    // код
    const type = async (v) => { await ui(`(function(){var e=document.querySelector('.cp-hex');e.focus();e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(80); return cfg('bg'); };
    ok(await type('#7C3AED') === '#7c3aed' && await type('4ed0c4') === '#4ed0c4' && await type('69, 7, 3') === '#450703' && await type('#abc') === '#aabbcc', 'код: #7C3AED, 4ed0c4, «69, 7, 3», #abc');
    ok(await type('#12') === '#aabbcc' && await ui("document.querySelector('.cp-hex').classList.contains('bad')"), 'недописанный код цвет не меняет — рамка красная');
    ok(await type('300, 0, 0') === '#aabbcc', 'и невозможный тоже');

    // было → стало, закрытие
    await click(await mid('.cp-was')); ok(await cfg('bg') === '#17121f', 'щелчок по прежнему цвету — вернулся: ' + await cfg('bg'));
    await type('#ff0000'); let mins = 0; main.minimize = () => { mins++; };
    await key('Escape'); ok(await shut() && await cfg('bg') === '#17121f' && !mins, 'Esc — прежний цвет, окошко закрыто, Protocol не свернулся');
    await open(); await type('#00aa55'); await key('Return'); ok(await shut() && await cfg('bg') === '#00aa55', 'Enter — оставить');
    await open(); await type('#3355ff'); await click(await mid('.ttl')); ok(await shut() && await cfg('bg') === '#3355ff', 'щелчок мимо — оставить');
    await open(); await click(await mid(OWN)); ok(await shut(), 'второй щелчок по «+» — закрыть');
    await open(); await click(await mid('.cp-sv', 0.5, 0.5)); const k0 = await ui("ColorPick.toHsv(document.querySelector('.cp-hex').value.toLowerCase())"); for (let i = 0; i < 3; i++) await key('Right', ['shift']); const k1 = await ui("ColorPick.toHsv(document.querySelector('.cp-hex').value.toLowerCase())");
    ok(Math.abs(k1.s - k0.s - 0.3) < 0.03, 'стрелками тоже (Shift — крупнее)');
    await ui("document.querySelector('.footbtn[title=\"Селектор\"]').click()"); ok(await shut(), 'ушли из раздела — окошко закрылось');

    // нажали в миг закрытия: окошко ещё гаснет, но ничего уже не меняет и не падает (27.12.2026)
    await ui("document.querySelector('.footbtn[title=\"Селектор\"]').click()"); await until(`!!document.querySelector('${OWN}')`); await wait(300);
    await open(); const e0 = errs.length, c0 = await cfg('bg');
    const late = await ui(`(function(){var b=document.querySelector('.cpick'),q=function(s){return b.querySelector(s)},eye=0,was=window.EyeDropper;window.EyeDropper=function(){eye++;this.open=function(){return Promise.reject()}};
      ColorPick.close();q('.cp-was').click();q('.cp-pip').click();var h=q('.cp-hex');h.value='#123456';h.dispatchEvent(new Event('input',{bubbles:true}));q('.cp-h').dispatchEvent(new Event('input',{bubbles:true}));
      q('.cp-sv').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));window.EyeDropper=was;return {eye:eye,inert:b.inert}})()`);
    await shut(); ok(!late.eye && late.inert && errs.length === e0 && await cfg('bg') === c0, 'нажатия в закрывающемся окошке — без ошибок, цвет прежний');
    await ui("document.querySelector('.footbtn[title=\"Селектор\"]').click()"); await wait(200);

    // чёрный и серый: тон не сбивается
    ok(await ui("(function(){for(var i=0;i<4096;i+=7){var h='#'+('000'+i.toString(16)).slice(-3).replace(/./g,'$&$&');if(ColorPick.toHex(ColorPick.toHsv(h))!==h)return false}return true})()"), 'цвет → тон и обратно — без потерь');
    await ui("document.querySelector('.footbtn[title=\"Селектор\"]').click()"); await until(`!!document.querySelector('${OWN}')`); await wait(300);
    await open(); await type('#2040ff'); const h0 = await ui("document.querySelector('.cp-h').value"); await click(await mid('.cp-sv', 0.5, 0.999)); await click(await mid('.cp-sv', 0.9, 0.1));
    ok(Math.abs(await ui("document.querySelector('.cp-h').value") - h0) < 3, 'увели в чёрный и обратно — тон прежний'); await key('Return'); await shut();

    // размер текста, маленькое окно, светлая тема
    const bad = [];
    for (const z of [0.8, 1, 1.25, 1.5]) for (const [w, h] of [[1040, 720], [820, 560]]) {
      main.setSize(w, h); await ui(`document.body.style.zoom=${z};1`); await wait(250);
      for (const s of [OWN, '[data-c="color"] .slcol.own']) {
        await ui(`document.querySelector('${s}').scrollIntoView({block:'center',behavior:'instant'})`); await wait(120);
        await ui(`document.querySelector('${s}').click()`); await wait(230);
        const g = await ui(`(function(){var r=document.querySelector('.cpick:not(.out)').getBoundingClientRect(),a=document.querySelector('${s}').getBoundingClientRect();return {in:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,gap:Math.min(Math.abs(r.top-a.bottom),Math.abs(a.top-r.bottom),Math.abs(a.left-r.right),Math.abs(r.left-a.right)),r:[r.left,r.top,r.right,r.bottom].map(Math.round).join(),w:innerWidth+'×'+innerHeight}})()`);
        if (!g.in || g.gap > 30) bad.push(z + ' ' + w + ' ' + JSON.stringify(g));
        if (z === 1.25 && w === 820 && s === OWN) await shot('3-zoom');
        await ui('ColorPick.close()'); await shut();
      }
    }
    ok(!bad.length, 'целиком в окне и рядом с кнопкой при любом размере текста и окна' + (bad.length ? ': ' + bad.slice(0, 4).join(' | ') : ''));
    main.setSize(1040, 720); await ui("document.body.style.zoom=1;document.documentElement.dataset.theme='light';1"); await wait(200); await open(); await wait(200); await shot('4-light');
    ok(!errs.length, 'ошибок в окне нет' + (errs.length ? ': ' + errs.slice(0, 2).join(' | ') : ''));
  } catch (e) { ok(false, 'ERR ' + (e.stack || e)); }
  console.log(fails ? '\nПРОВАЛОВ: ' + fails : '\nсвой цвет: всё в порядке');
  app.exit(fails ? 1 : 0);
});

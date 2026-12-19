// Цвет текста в заметках (09.12.2026): очистка (note_format.js) и палитра окна заметки.
//  - canon пропускает цвет только числом #rrggbb, вложенный цвет — внутренний главнее,
//    «без цвета» снимает цвет и внутри цветного, соседние куски одного цвета — один,
//    через стиль не проходит ничего, кроме цвета; повторная очистка ничего не меняет;
//  - окно заметки: выделить → «A» → готовый цвет, недавние (запомнились, × убирает,
//    «Очистить»), весь спектр (число), «без цвета», заголовок, звёздочка видит цвет.
// Запуск: npx electron test/note_color_test.js
'use strict';
const path = require('path');
const { app, BrowserWindow } = require('electron');
const os = require('os');
app.setPath('userData', path.join(os.tmpdir(), 'protocol_notecolor_' + Date.now()));   // своё хранилище: недавние и вкладка — с нуля
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg, extra) => { console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + msg + (c || extra === undefined ? '' : '\n          ' + extra)); if (!c) fails++; };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 60000);

app.whenReady().then(async () => {
  const w = new BrowserWindow({ x: -3000, y: 100, width: 340, height: 320, show: false, frame: false,
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  await w.loadFile(path.join(__dirname, '..', 'windows', 'sticker.html'));
  w.showInactive(); await wait(300);
  const ev = (js) => w.webContents.executeJavaScript(js, true);
  await ev(`localStorage.removeItem('lumenNoteColors'); 1`);

  console.log('очистка:');
  const C = (h) => ev(`NoteFmt.canon(${JSON.stringify(h)})`);
  const CI = (h) => ev(`NoteFmt.canonInline(${JSON.stringify(h)})`);
  let r;
  r = await C('<div>а <font color="#F87171">красный</font> б</div>');
  ok(r === '<div>а <span style="color:#f87171">красный</span> б</div>', 'font color → span #rrggbb', r);
  r = await C('<div><span style="color: rgb(96, 165, 250)">синий</span></div>');
  ok(r === '<div><span style="color:#60a5fa">синий</span></div>', 'rgb(...) → #rrggbb', r);
  r = await C('<div><span style="color:#abc">x</span></div>');
  ok(r === '<div><span style="color:#aabbcc">x</span></div>', '#abc → #aabbcc', r);
  r = await C('<div><font color="#ff0000">кр <font color="#00ff00">зел</font> кр</font></div>');
  ok(r === '<div><span style="color:#ff0000">кр </span><span style="color:#00ff00">зел</span><span style="color:#ff0000"> кр</span></div>', 'вложенный цвет — внутренний главнее', r);
  r = await C('<div><font color="#ff0000">кр <font color="#010203">без</font> кр</font></div>');
  ok(r === '<div><span style="color:#ff0000">кр </span>без<span style="color:#ff0000"> кр</span></div>', '«без цвета» снимает цвет внутри цветного', r);
  r = await C('<div><font color="#ff0000">а</font><font color="#ff0000">б</font></div>');
  ok(r === '<div><span style="color:#ff0000">аб</span></div>', 'соседние куски одного цвета склеены', r);
  r = await C('<div><font color="#ff0000"><b>жир</b> обычный</font></div>');
  ok(r === '<div><b><span style="color:#ff0000">жир</span></b><span style="color:#ff0000"> обычный</span></div>', 'цвет внутри жирного', r);
  r = await C('<div><span style="color:red;background:url(javascript:alert(1));position:fixed">x</span></div>');
  ok(r === '<div>x</div>', 'цвет словом и посторонний стиль — выброшены', r);
  r = await C('<div><span style="color:#ff0000" onclick="alert(1)" class="evil">x</span><img src=x onerror="alert(1)"><script>alert(2)</script></div>');
  ok(r === '<div><span style="color:#ff0000">x</span></div>', 'обработчики, картинка и скрипт — нет', r);
  r = await C('<div><span style="color:inherit">x</span></div>');
  ok(r === '<div>x</div>', 'color:inherit — без цвета', r);
  r = await C('<div><font color="#ff0000">"><script>alert(1)</script></font></div>');
  ok(r === '<div><span style="color:#ff0000">&quot;&gt;</span></div>', 'текст в цвете экранирован', r);
  const twice = await ev(`(function(){ var h='<div><font color="#ff0000">кр <b>ж</b> <font color="#010203">н</font></font></div><ul><li><span style="color:rgb(1,2,4)">п</span></li></ul>'; var a=NoteFmt.canon(h); return a === NoteFmt.canon(a) ? 'ok' : a + ' | ' + NoteFmt.canon(a) })()`);
  ok(twice === 'ok', 'повторная очистка ничего не меняет', twice);
  r = await ev(`NoteFmt.toText('<div>а <span style="color:#ff0000">кр</span></div>')`);
  ok(r === 'а кр', 'обычный текст — без цвета', r);
  r = await CI('<b>Заг</b> <font color="#22D3EE">лов</font>');
  ok(r === 'Заг <span style="color:#22d3ee">лов</span>', 'заголовок: цвет остаётся, жирный — нет', r);
  r = await ev(`NoteFmt.key('', '', '<div>x</div>') === NoteFmt.key('', '', '<div><span style="color:#ff0000">x</span></div>')`);
  ok(r === false, 'звёздочка: другой цвет — другая заметка');

  console.log('окно заметки:');
  // выделить слово «два» в тексте или заголовке
  const sel = (where, word) => ev(`(function(){ var el = document.getElementById(${JSON.stringify(where)}); el.focus();
    var tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), n; while ((n = tw.nextNode())) { var i = n.nodeValue.indexOf(${JSON.stringify(word)}); if (i >= 0) {
      var r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + ${word.length}); var s = getSelection(); s.removeAllRanges(); s.addRange(r); return true } } return false })()`);
  const click = (q) => ev(`(function(){ var e = document.querySelector(${JSON.stringify(q)}); if (!e) return false; e.dispatchEvent(new MouseEvent('mousedown', {bubbles:true, cancelable:true})); e.click(); return true })()`);
  const html = (id) => ev(`NoteFmt.canon(document.getElementById(${JSON.stringify(id || 'body')}).innerHTML)`);
  const recent = () => ev(`JSON.parse(localStorage.getItem('lumenNoteColors') || '[]').join(',')`);

  await ev(`document.getElementById('body').innerHTML = '<div>один два три</div><div>четыре пять</div>'; document.getElementById('title').innerHTML = 'Заголовок два'; 1`);
  await sel('body', 'два'); await wait(150);
  ok(await ev(`document.getElementById('fmt').classList.contains('show')`), 'панель над выделенным появилась');
  ok(await click('#fmt button[data-cmd=color]'), 'кнопка «A» есть');
  await wait(200);
  ok(await ev(`document.getElementById('cpop').classList.contains('show')`), 'палитра открылась');
  ok(await ev(`document.querySelectorAll('#cpre .sw').length`) === 10, '9 готовых цветов и «без цвета»');
  ok(await ev(`getComputedStyle(document.getElementById('crecbox')).display === 'none'`), 'недавних нет — блока «Недавние» нет');
  ok(await ev(`document.querySelector('#ctabs button.on').getAttribute('data-tab')`) === 'pal', 'сначала вкладка «Палитра»');
  ok(await ev(`document.querySelector('#cpre .sw.none').classList.contains('cur')`), 'текст не покрашен — кольцо на «без цвета»');
  await click('#cpre .sw[data-c="#f87171"]'); await wait(150);
  r = await html();
  ok(r === '<div>один <span style="color:#f87171">два</span> три</div><div>четыре пять</div>', 'выделенное покрашено', r);
  ok(!(await ev(`document.getElementById('cpop').classList.contains('show')`)), 'палитра закрылась');
  ok(await recent() === '#f87171', 'цвет попал в недавние', await recent());

  // весь спектр: число
  await sel('body', 'пять'); await wait(100);
  await click('#fmt button[data-cmd=color]'); await wait(150);
  ok(await ev(`document.querySelectorAll('#crec .sw').length`) === 1, 'недавние показаны в палитре');
  await click('#ctabs button[data-tab=spec]'); await wait(80);
  ok(await ev(`document.getElementById('csv').offsetWidth > 0 && document.getElementById('cpre').offsetWidth === 0`), 'вкладка «Спектр» открылась');
  ok(await ev(`document.getElementById('chex').value`) === '#f87171', 'спектр начинается с последнего цвета');
  await ev(`(function(){ var i = document.getElementById('chex'); i.focus(); i.value = '#12ab34'; i.dispatchEvent(new Event('input', {bubbles:true})); return 1 })()`);
  await wait(50);
  await click('#capply'); await wait(150);
  r = await html();
  ok(r === '<div>один <span style="color:#f87171">два</span> три</div><div>четыре <span style="color:#12ab34">пять</span></div>', 'цвет числом (поле забрало фокус — выделение вернулось)', r);
  ok(await recent() === '#12ab34,#f87171', 'недавние — свежий первым', await recent());

  // квадрат и полоса оттенка; «Спектр» запомнился
  await sel('body', 'один'); await click('#fmt button[data-cmd=color]'); await wait(150);
  ok(await ev(`document.querySelector('#ctabs button.on').getAttribute('data-tab')`) === 'spec', 'вкладка запомнилась');
  const pick = (id, fx, fy) => ev(`(function(){ var el = document.getElementById(${JSON.stringify(id)}), b = el.getBoundingClientRect(), opt = {bubbles:true, clientX: b.left + b.width * ${fx}, clientY: b.top + b.height * ${fy}, pointerId: 1, buttons: 1};
    el.setPointerCapture = function(){}; el.dispatchEvent(new PointerEvent('pointerdown', opt)); el.dispatchEvent(new PointerEvent('pointerup', opt)); return document.getElementById('chex').value })()`);
  r = await pick('csv', 1, 0); ok(r === '#00ff00' || /^#[0-9a-f]{6}$/.test(r), 'квадрат даёт цвет', r);
  r = await pick('chue', 1 / 3, 0.5); ok(r === '#00ff00', 'полный цвет, оттенок на трети полосы — зелёный', r);
  r = await pick('csv', 1, 0.5); ok(r === '#008000', 'яркость наполовину — тёмно-зелёный', r);
  r = await pick('csv', 0, 0); ok(r === '#ffffff', 'левый верхний угол — белый', r);
  r = await pick('csv', 1, 0.5);
  await click('#capply'); await wait(150);
  ok(/<span style="color:#008000">один<\/span>/.test(await html()), 'спектр покрасил');
  await sel('body', 'один'); await click('#fmt button[data-cmd=color]'); await wait(150);
  ok(await ev(`document.getElementById('chex').value`) === '#008000', 'спектр открылся на цвете выделенного');
  await click('#ctabs button[data-tab=pal]'); await wait(50);
  ok(await ev(`document.querySelector('#crec .sw[data-c="#008000"]').classList.contains('cur')`), 'кольцо на цвете выделенного в недавних');
  await ev(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true})); 1`); await wait(60);

  // убрать один из недавних, потом все
  await sel('body', 'три'); await click('#fmt button[data-cmd=color]'); await wait(150);
  ok(await recent() === '#008000,#12ab34,#f87171', 'три недавних', await recent());
  await click('#crec .sw[data-c="#12ab34"] .x'); await wait(80);
  ok(await recent() === '#008000,#f87171', '× убрал один', await recent());
  ok(await ev(`document.getElementById('cpop').classList.contains('show')`), 'палитра осталась открытой');
  ok(await html() === '<div><span style="color:#008000">один</span> <span style="color:#f87171">два</span> три</div><div>четыре <span style="color:#12ab34">пять</span></div>', 'текст не тронут');
  await click('#cclear'); await wait(80);
  ok(await recent() === '', '«Очистить» убрал все', await recent());
  ok(await ev(`getComputedStyle(document.getElementById('crecbox')).display === 'none'`), 'блок «Недавние» снова скрыт');
  await ev(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true})); 1`); await wait(80);
  ok(!(await ev(`document.getElementById('cpop').classList.contains('show')`)), 'Esc закрыл палитру');

  // без цвета
  await sel('body', 'два'); await click('#fmt button[data-cmd=color]'); await wait(150);
  await click('#cpre .sw.none'); await wait(150);
  r = await html();
  ok(r === '<div><span style="color:#008000">один</span> два три</div><div>четыре <span style="color:#12ab34">пять</span></div>', '«без цвета» снял цвет', r);
  ok(await recent() === '', '«без цвета» в недавние не попал', await recent());
  // то, что видно на экране, а не только сохранённое (09.12: «без цвета» красил текст в почти чёрный)
  const liveColor = (word) => ev(`(function(){ var tw = document.createTreeWalker(document.getElementById('body'), NodeFilter.SHOW_TEXT), n;
    while ((n = tw.nextNode())) if (n.nodeValue.indexOf(${JSON.stringify(word)}) >= 0) return getComputedStyle(n.parentNode).color; return '' })()`);
  const baseColor = await ev(`getComputedStyle(document.getElementById('body')).color`);
  ok(await liveColor('два') === baseColor, '«без цвета» на экране — цвет всего текста', await liveColor('два') + ' / ' + baseColor);
  ok(!/010203/.test(await ev(`document.getElementById('body').innerHTML`)), 'служебного «без цвета» в заметке не осталось');
  ok(await ev(`String(getSelection())`) === 'два', 'выделение осталось на месте', await ev(`String(getSelection())`));
  // «без цвета» на части цветного слова
  await sel('body', 'пя'); await click('#fmt button[data-cmd=color]'); await wait(150);
  await click('#cpre .sw.none'); await wait(150);
  ok(await liveColor('пя') === baseColor, 'часть цветного слова — цвет всего текста', await liveColor('пя'));
  ok(await liveColor('ть') === 'rgb(18, 171, 52)', 'остаток слова — прежний цвет', await liveColor('ть'));
  r = await html();
  ok(r === '<div><span style="color:#008000">один</span> два три</div><div>четыре пя<span style="color:#12ab34">ть</span></div>', 'и в сохранённом так же', r);
  ok(await ev(`String(getSelection())`) === 'пя', 'выделение — на той же части', await ev(`String(getSelection())`));
  // палитра снова видит: не покрашено
  await click('#fmt button[data-cmd=color]'); await wait(150);
  ok(await ev(`document.querySelector('#cpre .sw.none').classList.contains('cur')`), 'кольцо — на «без цвета»');
  await ev(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true})); 1`); await wait(60);

  // заголовок
  await sel('title', 'два'); await wait(150);
  ok(await ev(`getComputedStyle(document.querySelector('#fmt button[data-cmd=color]')).display !== 'none'`), 'в заголовке «A» тоже есть');
  await click('#fmt button[data-cmd=color]'); await wait(150);
  await click('#cpre .sw[data-c="#facc15"]'); await wait(150);
  r = await ev(`NoteFmt.canonInline(document.getElementById('title').innerHTML)`);
  ok(r === 'Заголовок <span style="color:#facc15">два</span>', 'заголовок покрашен', r);

  // щелчок мимо закрывает
  await sel('body', 'четыре'); await click('#fmt button[data-cmd=color]'); await wait(150);
  await ev(`document.getElementById('bar').dispatchEvent(new MouseEvent('mousedown', {bubbles:true})); 1`); await wait(80);
  ok(!(await ev(`document.getElementById('cpop').classList.contains('show')`)), 'щелчок мимо закрыл палитру');

  console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'цвет текста в заметках: всё в порядке');
  app.exit(fails ? 1 : 0);
}).catch((e) => { console.log('ошибка', e); app.exit(1); });

/**
 * Раздел «Видео»: правая кнопка мыши — быстрые действия на полосе, картинке, отметке (30.12.2026).
 *   npm run test:videomenu   (настоящий main.js, невидимый рабочий стол; SHOT=<папка> — снимки)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, dialog, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const ROOT = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_vmenu_' + process.pid), VID = path.join(UD, 'Видео'), SHOT = process.env.SHOT;
const VM = require('../video/video_main.js'), FIT = require('../video/fit.js');
for (const d of ['local', 'Видео', 'Готово']) fs.mkdirSync(path.join(UD, d), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(ROOT); app.setAppPath(ROOT); app.setPath('videos', VID);
app.on('browser-window-created', (e, w) => w.webContents.setAudioMuted(true));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 100000);
const SRC = path.join(VID, 'Задержание.mp4'), OUT = path.join(UD, 'Готово'); fs.copyFileSync(path.join(__dirname, 'fixtures', 'record_two_tracks.mp4'), SRC);
{ const b = Buffer.alloc(2e7); b.writeUInt32BE(2e7, 0); b.write('free', 4); fs.appendFileSync(SRC, b); }   // пустое место в конце: ролик «весит» 20 МБ, как настоящий
let saveTo = null; dialog.showSaveDialog = async () => saveTo ? { canceled: false, filePath: saveTo } : { canceled: true };

require('../main.js');
app.whenReady().then(async () => { try {
  const find = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => find() && find().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = find(), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  main.setSize(1040, 720); await wait(200);
  const T = (s) => ui(`[].map.call(document.querySelectorAll('${s}'),function(x){return x.textContent.trim()}).join(' | ')`);
  const press = (s, t) => ui(`(function(){var b=[].filter.call(document.querySelectorAll('${s}'),function(b){return (b.textContent.trim()||b.getAttribute('aria-label')||'').indexOf(${JSON.stringify(t || '')})===0&&!b.disabled})[0];if(b)b.click();return !!b})()`);
  const nav = () => ui("[].filter.call(document.querySelectorAll('.navitem'),function(b){return b.textContent.trim().indexOf('Видео')===0})[0].click();1");
  const segs = () => ui("ProtocolVideo._.P.segs.map(function(s){return (s.off?'-':'')+Math.round(s.a*10)/10+'…'+Math.round(s.b*10)/10}).join(' ')");
  const snap = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await wait(350); for (let k = 0; k < 6; k++) try { const i = await main.webContents.capturePage(); if (!i.isEmpty()) { fs.writeFileSync(path.join(SHOT, name + '.png'), i.toPNG()); return; } } catch (e) { await wait(200); } };
  // всё в окне и ничего не вылезло; окошко — тоже целиком на странице
  const fits = () => ui("(function(){var m=document.querySelector('.main'),b=m.getBoundingClientRect(),out=[].filter.call(document.querySelectorAll('.vep *'),function(e){if(e.closest('.vebar')||e.closest('svg')||e.closest(':is(.vechips,.velist)'))return false;var r=e.getBoundingClientRect();return r.width&&(r.right>b.right+1||r.left<b.left-1||r.bottom>b.bottom+1||r.top<b.top-1)}).map(function(e){return e.className||e.tagName});return out.concat(m.scrollHeight>m.clientHeight+1?['прокрутка']:[]).join()})()");
  const saved = () => until(async () => /Готово|не /.test(await T('.vedone b, .veerr')), 40000);
  const open = async () => { await until(() => ui("!!document.querySelector('.verec:not(.work) .veli button')")); await press('.verec:not(.work) .veli button'); await until(() => ui("(document.querySelector('.vepic video')||{}).readyState>=2"), 10000); };

  const P = 'ProtocolVideo._.P', items = () => T('.vectx button span'), covs = () => ui(`JSON.stringify(${P}.covers.map(function(v){return {k:v.k||'',a:v.a,b:v.b,x:v.x,y:v.y,w:v.w,h:v.h,blur:!!v.blur}}))`).then(JSON.parse);
  const box = (s) => ui(`(function(){var r=document.querySelector('${s}').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`);
  // правый щелчок — событием своего окна, настоящую мышь не трогаем
  const right = async (x, y) => { const p = { x: Math.round(x), y: Math.round(y), clickCount: 1 }; main.webContents.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y }); main.webContents.sendInputEvent({ type: 'mouseDown', button: 'right', ...p }); main.webContents.sendInputEvent({ type: 'mouseUp', button: 'right', ...p }); await wait(180); };
  const bar = async (t) => { const r = await box('.vetrk'); const k = await ui(`ProtocolVideo._.toU(${t})/ProtocolVideo._.pieces().len`); await right(r[0] + r[2] * k, r[1] + r[3] / 2); }, pic = async (x, y) => { const r = await box('.vecv'); await right(r[0] + r[2] * x, r[1] + r[3] * y); };
  const mid = async (s) => { const r = await box(s); await right(r[0] + r[2] / 2, r[1] + r[3] / 2); }, act = async (t) => { const r = await press('.vectx button', t); await wait(120); return r; };
  const key = async (k, o) => { await ui(`(document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',Object.assign({key:'${k}',code:'${k}',bubbles:true,cancelable:true},${JSON.stringify(o || {})})));1`); await wait(100); };
  const inside = () => ui("(function(){var m=document.querySelector('.vectx');if(!m)return 'нет меню';var r=m.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight?'':[r.left,r.top,r.right,r.bottom].join()})()");
  const near = (a, b, d) => Math.abs(a - b) <= (d || 0.4), cur = () => ui(P + '.cur');

  console.log('полоса:');
  await nav(); await open(); ok(/Правая кнопка/.test(await T('.venomk')), 'подсказка о правой кнопке — на виду'); await bar(30);
  ok(near(await cur(), 30) && /^Разрезать здесь \| Начать отсюда \| Закончить здесь \| Отметить момент \| Подпись отсюда$/.test(await items()) && await inside() === '', 'ползунок встал сюда; кусок один — «Убрать» нет', [await cur(), await items(), await inside()]); await snap('1-bar');
  await act('Разрезать здесь'); ok(await segs() === '0…30 30…90' && !(await items()), 'разрезало там, где щёлкнули', await segs());
  await bar(60); ok(await ui("(function(){var c=function(t){var b=[].find.call(document.querySelectorAll('.vectx button'),function(x){return x.textContent.indexOf(t)===0});return getComputedStyle(b).color},p=document.createElement('i');p.style.color='var(--danger)';document.body.appendChild(p);var d=getComputedStyle(p).color;p.remove();return c('Убрать этот кусок')===d&&c('Разрезать')!==d})()"), '«Убрать этот кусок» — красным, остальное обычным'); await snap('1-red');
  await act('Убрать этот кусок'); ok(await segs() === '0…30 -30…90', 'убран кусок под мышкой', await segs());
  await bar(20); ok(!/Убрать/.test(await items()), 'остался один кусок — «Убрать» нет', await items()); await key('Escape'); await key('Delete'); ok(await segs() === '0…30 -30…90', 'последний кусок не убрать и клавишей', await segs()); await mid('.vegap'); ok(/^Вернуть убранное · 1:00$/.test(await items()) && await inside() === '', 'на стыке — «Вернуть убранное»', await items()); await snap('1-gap'); await act('Вернуть'); ok(await segs() === '0…30 30…90', 'вернулся', await segs());
  await bar(80); await act('Отменить последнее'); await bar(10); await act('Отметить момент'); ok(await ui("!!document.querySelector('.vemked')") && near(await ui(`${P}.mk.m.t`), 10), 'отметка — здесь же'); await key('Escape');
  await ui(`while(${P}.hist.length)ProtocolVideo._.undo();${P}.redo=[];ProtocolVideo._.set({});1`); await bar(20); await act('Начать отсюда'); await bar(70); await act('Закончить здесь'); ok(await ui(`(function(){var g=${P}.segs;return g.length===3&&g[0].off&&!g[1].off&&g[2].off&&Math.abs(g[1].a-20)<0.5&&Math.abs(g[1].b-70)<0.5})()`), 'начало и конец', await segs()); await ui(`while(${P}.hist.length)ProtocolVideo._.undo();1`); await wait(80);
  // ползунок в начале + «Закончить здесь» убирали весь ролик, дорожка пустела (найдено 31.12.2026)
  await ui(`while(${P}.hist.length)ProtocolVideo._.undo();${P}.redo=[];ProtocolVideo._.set({});1`); await key('Home'); await key('KeyO'); ok(await ui(`${P}.segs.length===1&&!${P}.segs[0].off&&!${P}.hist.length&&!!document.querySelector('.veseg')&&/передвиньте ползунок/.test(document.body.innerText)`), '«Закончить здесь» в самом начале ролик не стирает, а подсказывает');

  console.log('картинка:');
  await pic(0.7, 0.3); ok(/^Приблизить здесь \| Замазать здесь \| Подпись здесь \| Разрезать здесь \| Отметить момент \| Сохранить кадр \| Смотреть на весь экран$/.test(await items()) && await inside() === '' && await ui("document.querySelector('.vepic video').paused"), 'меню картинки, просмотр не запустился', [await items(), await inside()]); await snap('2-pic');
  await act('Замазать здесь'); let c = await covs(); ok(c.length === 1 && c[0].blur && near(c[0].x + c[0].w / 2, 0.7, 0.01) && near(c[0].y + c[0].h / 2, 0.3, 0.01) && c[0].b > 89, 'замазано там, где щёлкнули, обводить не надо', c);
  await mid('.vecov'); ok(await T('.vectx b') === 'Замазано' && /^Сделать чёрным \| Начало — здесь \| Конец — здесь \| Убрать$/.test(await items()), 'на замазанном — своё меню', await items()); await snap('3-cover'); await act('Сделать чёрным'); ok(!(await covs())[0].blur, 'чёрным');
  await ui(`ProtocolVideo._.set({pick:0});1`); { const r = await box('.vecvb'); await right(r[0] + r[2] * 40 / 90, r[1] + r[3] / 2); } await act('Конец — здесь'); c = await covs(); ok(near(c[0].b, 40, 0.6) && c[0].a === 0, 'на полосе: конец — где щёлкнули', c); await mid('.vecvb'); await act('На весь ролик'); ok((await covs())[0].b > 89, 'на весь ролик');
  await mid('.vecvb'); await act('Убрать'); ok(!(await covs()).length, 'убрано'); await ui('ProtocolVideo._.undo();ProtocolVideo._.set({pick:0});1'); await wait(80); ok((await covs()).length === 1, 'Ctrl+Z — вернулось'); await ui('ProtocolVideo._.P.covers=[];ProtocolVideo._.set({pick:0});1');
  await pic(0.02, 0.98); await act('Подпись здесь'); c = await covs(); ok(c[0].k === 'text' && c[0].x === 0 && near(c[0].y + c[0].h, 1, 0.001) && await ui('document.activeElement.className') === 'vect', 'подпись у края — целиком на картинке, курсор в поле', c); await ui("document.activeElement.blur();ProtocolVideo._.setCover(ProtocolVideo._.P.pick,{t:'Пример'});1"); await wait(80);
  await mid('.vecov.text'); await act('Изменить текст'); await wait(60); ok(await ui('document.activeElement.className') === 'vect', '«Изменить текст» — курсор в поле'); await ui('ProtocolVideo._.P.covers=[];ProtocolVideo._.set({pick:0});1');
  await pic(0.5, 0.5); await act('Приблизить здесь'); c = await covs(); ok(c[0].k === 'zoom' && near(c[0].w, 0.5, 0.01) && near(c[0].x, 0.25, 0.01), 'приблизить — серединой туда же', c); await ui('ProtocolVideo._.set({pick:0});1'); await wait(200);
  await pic(0.5, 0.5); ok(/^Изменить приближение/.test(await items()), 'на приближённом — «Изменить приближение»', await items()); await act('Замазать здесь'); c = await covs(); ok(near(c[1].x + c[1].w / 2, 0.5, 0.01), 'место считается по настоящей картинке', c); await ui('ProtocolVideo._.P.covers=[];ProtocolVideo._.set({pick:0});1');

  console.log('отметка:');
  await ui(`(function(){var c=${P}.clips[0];c.marks=[{t:12,label:'Надеты наручники'},{t:40,label:'Обыск'}];${P}.hist=[];ProtocolVideo._.set({})})();1`); await bar(25); await key('Escape');
  await mid('.velist span:nth-child(2) button'); ok(await T('.vectx b') === 'Обыск' && await items() === 'Исправить | Перенести к ползунку | Убрать отметку', 'в списке справа — тоже', await items()); await snap('4-mark'); await act('Перенести'); ok(near(await ui(`${P}.clips[0].marks.filter(function(m){return m.label==='Обыск'})[0].t`), 25), 'перенесена к ползунку');
  await mid('.vemk'); await act('Исправить'); ok(await ui("document.querySelector('.vemked input').value") === 'Надеты наручники', 'точка на полосе — «Исправить»'); await key('Escape'); await mid('.vemk'); await act('Убрать отметку'); ok(await ui(`${P}.clips[0].marks.length`) === 1, 'и убрать');

  console.log('закрывается и помещается:');
  await bar(50); await key('Escape'); ok(!(await items()) && await ui("!!document.querySelector('.vebar')") && main.isVisible(), 'Esc — только меню');
  await bar(50); await key('ArrowDown'); await key('ArrowDown'); ok(await ui("document.activeElement.textContent.indexOf('Начать отсюда')===0"), 'стрелками — по пунктам'); await key('Escape');
  await bar(50); { const r = await box('.vecv'); main.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', x: Math.round(r[0] + 20), y: Math.round(r[1] + 20), clickCount: 1 }); main.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', x: Math.round(r[0] + 20), y: Math.round(r[1] + 20), clickCount: 1 }); } await wait(150); ok(!(await items()), 'щелчок мимо — закрыто'); await ui("var v=document.querySelector('.vepic video');if(!v.paused)document.querySelector('.veplay').click();1");
  await right(...(await box('.vehd input').then((r) => [r[0] + 30, r[1] + 8]))); ok(!(await items()), 'на названии видео меню нет');
  for (const [a, b] of [[720, 560], [1040, 720], [1500, 900]]) { main.setSize(a, b); await wait(350); await bar(89); const i1 = await inside(); await pic(0.97, 0.95); const i2 = await inside(), sc = await ui("(function(){var m=document.querySelector('.main');return m.scrollWidth<=m.clientWidth&&m.scrollHeight<=m.clientHeight+1})()"); ok(sc, 'меню не растягивает раздел'); ok(i1 === '' && i2 === '', a + '×' + b + ': у края — целиком в окне', [i1, i2]); await snap('5-' + a); await key('Escape'); ok(await fits() === '', 'раздел помещается', await fits()); }
  main.setSize(1040, 720); await wait(300); await ui("document.documentElement.setAttribute('data-theme','light');1"); await bar(40); await snap('6-light'); await key('Escape');
  ok(!errs.length, 'ошибок в окне нет', errs);
} catch (e) { bad++; console.log('  ПРОВАЛ  ' + (e && e.stack || e)); }
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0);
});

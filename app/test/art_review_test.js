/**
 * «Разбор» статьи (31.12.2026): сверка ответа с законом, хранение, «закон изменился», предел в день, страница.
 *   npm run test:razbor     ИИ подменён в окне, в сеть ничего не уходит
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const UD = path.join(os.tmpdir(), 'protocol_razbor_' + process.pid);
fs.mkdirSync(path.join(UD, 'local'), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
process.chdir(path.join(__dirname, '..')); app.setAppPath(path.join(__dirname, '..'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 90000);

// ---- без окна: свой закон, чтобы проверка не зависела от обновлений базы ----
const R = require('../laws/art_review.js'), RC = require('../laws/report_calc.js');
const art = (num, title, ...parts) => ({ num, title, parts: parts.map((p) => ({ n: p[0], t: p[1] })) });
const UK = { id: 'uk', short: 'УК', title: 'Уголовный кодекс', parts: [] };
const A = art('10.3.', 'Грабёж, то есть открытое хищение чужого имущества', ['ч. 1', 'Имущество дороже $15.000. См. ст. 5.1 и 5.2, порядок — в ст. 17 ПК.'], ['Наказание', '3 года лишения свободы.']);
const chap = [art('10.1', 'Кража, то есть тайное хищение чужого имущества', ['Наказание', '4 года лишения свободы.']), art('10.2', 'Утратила силу'), A, art('10.4', 'Разбой: нападение с целью хищения', ['Наказание', '5 лет лишения свободы.'])];
const rowOf = (a, loc) => ({ a, raw: a, loc, chapter: loc });
const rows = chap.map((a) => rowOf(a, 'Глава X')).concat([art('5.1', 'Понятие наказания и его виды в штате'), art('5.2', 'Сложение наказаний по нескольким статьям'), art('17', 'Чужая статья семнадцать этого кодекса')].map((a) => rowOf(a, 'Глава V')));
const inp = R.input(UK, rows[2], rows);
ok(R.can(UK, A) && !R.can(UK, chap[1]) && !R.can({ title: 'Конституция штата' }, A) && R.can({ title: 'Кодекс штата San Andreas об административных правонарушениях' }, A), 'кнопка — у четырёх кодексов и не у «Утратила силу»');
ok(Object.keys(inp.rows).sort().join() === '10.1,10.4,5.1,5.2' && !/Утратила/.test(inp.user), 'уходят соседи по главе и статьи по ссылкам; «ст. 17 ПК» — не статья 17 этого кодекса');
const P = (t, live) => R.verify(R.parse(t, live), inp);
let v = P('ПРОЩЕ: Забрали чужое открыто.\nНЕ ПУТАТЬ: 10.1. — там забирают тайно.\n**НЕ ПУТАТЬ:** ст. 10.4 — там нападают.\nНЕ ПУТАТЬ: 10.9 — такой нет.\nНЕ ПУТАТЬ: 10.2 — утратила силу.\nПРИМЕР: Двое выхватили сумку и убежали.\nЭто грабёж.\nПРОВЕРИТЬ: Дороже ли вещь $15 000.\nПРОВЕРИТЬ: Видел ли хозяин.\nПРОВЕРИТЬ: Лишнее.');
ok(v.simple && v.confuse.map((c) => c.num).join() === '10.1,10.4' && /грабёж/.test(v.example) && v.check.length === 2, 'ответ разобран; выдуманная статья и недействующая убраны; $15 000 = $15.000');
ok(!P('ПРОЩЕ: За это дают 7 лет.').simple && !P('ПРОЩЕ: За это дают пять лет.').simple && !P('ПРОЩЕ: По УК РФ это грабёж.').simple && !P('ПРОЩЕ: См. ст. 12.8.').simple, 'чужой срок, реальный закон и чужой номер до экрана не доходят');
v = P('ПРОЩЕ: Да.\nЗАЩИТЕ: 5.2 ч. 1 — сложение наказаний.\nЗАЩИТЕ: 10.3 ч. 1 — вещь дешевле.\nЗАЩИТЕ: 88.8 — выдумка.\nЗАЩИТЕ: Отдал сам.\nНУЖНО: чужая вещь\nУМЫСЕЛ: ч. 1 — умышленно.\nОШИБКА: Путают с 10.1.\nНЕ СКАЗАНО: в статье не сказано, что такое «открыто».');
ok(v.defend.map((c) => c.num).join() === '5.2,10.3,' && /^ч\. 1/.test(v.defend[0].diff) && v.must.length === 1 && v.intent && v.slip && v.silent.length === 1, 'защите, что должно быть, умысел, ошибка, о чём молчит; выдуманная статья защиты убрана');
{ const g = [art('4', 'Необходимая оборона', ['ч. 1', 'Защита от нападения — не преступление.']), art('2.2', 'Формы вины', ['', 'Умысел и неосторожность.']), art('5.9', 'Срок давности', ['', 'Не нужен для разбора вовсе.'])].map((a) => rowOf(a, 'Глава II. Понятие преступления')), all = rows.concat(g);
  const i2 = R.input(UK, rows[2], all); ok(i2.rows['4'] && i2.rows['2.2'] && !i2.rows['5.9'] && /ОБЩИЕ СТАТЬИ/.test(i2.user) && !/ОБЩИЕ СТАТЬИ/.test(R.input(UK, g[0], all).user), 'с преступлением уходят общие статьи — оборона, вина; с самой общей статьёй — нет'); }
ok(P('ПРОЩЕ: Во всех трёх частях — умышленно.').simple && !P('ПРОЩЕ: Держат три часа.').simple, '«трёх частях» — не три часа');
ok(P('ПРИМЕР: 2 игрока отняли сумку.').example && !P('ПРИМЕР: Ему дали 2 года.').example, 'в примере можно «2 игрока», но не свой срок');
ok(P('ПРОЩЕ: Забрали чужое открыто, ст. 10', true).simple === 'Забрали чужое открыто, ст.' && P('ПРОЩЕ: Коротко.\nНЕ ПУТАТЬ: 10.', true).confuse.length === 0, 'пока ответ идёт, недописанное не мелькает');
global.ReportCalc = RC;
ok(R.punish('orlando', { uk: UK }, UK, chap[0], 'Глава X. Преступления против собственности')[0].text === '4 года' && !R.punish('orlando', { uk: UK }, UK, chap[0], 'Глава V. Виды и назначение наказаний').length, 'наказание — у статей о преступлениях, не у общих («Судимость»)');
ok(RC.variants(art('1', 'Х', ['ч. 1', 'Лишение свободы. Дополнено 16.05.2026 года.']))[0].term === null, 'дата «2026 года» — не срок');

require('../main.js');
app.whenReady().then(async () => { try {
  const win = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => win() && win().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = win(), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  const shot = async (n) => { if (!process.env.SHOT) return; fs.mkdirSync(process.env.SHOT, { recursive: true }); await wait(250); fs.writeFileSync(path.join(process.env.SHOT, n + '.png'), (await main.webContents.capturePage()).toPNG()); };
  // статья с наказанием и её соседка — из встроенной базы: номера меняются с обновлениями
  const uk = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'orlando.json'), 'utf8')).uk, T = (n) => String(n).replace(/\.$/, '');
  let me, nb, cons; uk.parts.forEach((p) => p.chapters.forEach((c) => { const l = c.articles.filter((a) => R.can(uk, a) && RC.variants(a)[0].term); if (!me && l.length > 3) { me = l[0]; nb = l[1]; } }));
  const fav = (law, a) => ({ s: 'orlando', law, num: a.num, title: a.title, short: law === 'uk' ? 'УК' : 'К' });
  const other = Object.values(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'orlando.json'), 'utf8'))).find((l) => l && l.parts && !R.codeOf(l) && l.parts[0].chapters[0].articles.length); cons = other.parts[0].chapters[0].articles[0];
  await ui(`localStorage.setItem('lumenServer','orlando');localStorage.setItem('lumenFavs',${JSON.stringify(JSON.stringify({ ['orlando:uk:' + me.num]: fav('uk', me), ['orlando:' + other.id + ':' + cons.num]: fav(other.id, cons) }))});1`);
  main.setSize(1040, 720);
  const ANS = 'ПРОЩЕ: Проверочное объяснение простыми словами: причинили вред, и закон за это наказывает.\nНЕ ПУТАТЬ: ' + T(nb.num) + ' — там другой исход, поэтому и статья другая.\nНЕ ПУТАТЬ: 77.7 — такой статьи нет.\nПРИМЕР: Двое поспорили у заправки, один ударил другого. Этого уже достаточно.\nПРОВЕРИТЬ: Кто начал и есть ли свидетели.\nПРОВЕРИТЬ: Умышленно ли это было.\nЗАЩИТЕ: ' + T(nb.num) + ' — проверочная строка для защиты.\nНУЖНО: удар или другое насилие\nНУЖНО: боль или травма\nУМЫСЕЛ: Проверочная строка про умысел.\nОШИБКА: Проверочная строка про ошибку.\nНЕ СКАЗАНО: В статье не сказано, что считать травмой.';
  const boot = async () => {
    await main.loadFile(path.join(__dirname, '..', 'lumen.html'));
    await ui(`window.__q=[];window.__fb=[];window.__ans=${JSON.stringify(ANS)};window.makeProxyLLM=function(){return function(s,u,o){return new Promise(function(done,no){window.__q.push({s:s,u:u});window.__part=function(t){o.onDelta(t)};window.__done=function(){done(window.__ans)};window.__fail=function(){no(new Error('связь с ИИ оборвалась'))}})}};window.proxyFeedback=function(x){window.__fb.push(x);return Promise.resolve({ok:true})};1`);
  };
  const click = (sel) => until(() => ui(`(function(){var b=document.querySelector(${JSON.stringify(sel)});if(b)b.click();return !!b})()`));
  const open = async (short) => { await until(() => ui(`(function(){var b=[].filter.call(document.querySelectorAll('.navitem'),function(b){return /Избранное/.test(b.textContent)})[0];if(b)b.click();return !!b})()`));
    await until(() => ui(`(function(){var r=[].filter.call(document.querySelectorAll('.frow'),function(r){return (r.querySelector('.no').textContent.indexOf('УК ')===0)===${short === 'УК'}})[0];if(r)r.click();return !!r})()`)); return until(() => ui(`!!document.querySelector('.artacts')`)); };
  const has = (re) => until(() => ui(`${re}.test((document.getElementById('artReview')||{}).textContent||'')`)), Q = () => ui('window.__q.length');

  await boot(); await open('К');
  ok(await ui(`!document.getElementById('rzBtn')`), 'у остальных законов кнопки нет');
  await open('УК'); ok(await ui(`!!document.getElementById('rzBtn') && !document.getElementById('artReview')`) && await Q() === 0, 'у статьи УК кнопка есть, сам ничего не запрашивает');
  await click('#rzBtn');
  ok(await has('/Наказание/') && await has('/Читаю статью/') && await Q() === 1, 'по нажатию: наказание сразу из закона, один запрос к ИИ');
  ok(await ui(`/^Ты — юрист ролевого проекта/.test(__q[0].s) && __q[0].u.length<19000 && __q[0].u.indexOf(${JSON.stringify('Статья ' + T(me.num) + '.')})>0`), 'запрос: промпт с опознаваемым началом, текст статьи, размер в пределах воркера');
  await ui(`__part(${JSON.stringify(ANS.slice(0, 60))});1`);
  ok(await has('/Проверочное объяснение/') && await has('/Дописываю/'), 'ответ появляется по ходу'); await shot('1_live');
  await ui(`window.__done();1`);
  ok(await has('/Кто начал/') && await ui(`document.querySelectorAll('#artReview .rzrow.conf:not(.def) p').length===1 && document.querySelectorAll('#artReview .rzrow.def p').length===1 && !document.querySelector('#artReview .must') && !/77\\.7/.test(document.getElementById('artReview').textContent)`), 'готово: пять блоков, подробности свёрнуты, несуществующая статья не показана'); await shot('2_ready');
  await click('#artReview .rzmore'); ok(await has('/травмой/') && await ui(`['must','int','slip','sil'].every(function(c){return !!document.querySelector('#artReview .'+c)}) && JSON.parse(localStorage.lumenRazbor).more===true`), '«Подробнее» — ещё четыре, выбор помнится');
  if (process.env.SHOT) { main.setSize(1040, 1100); await ui(`document.getElementById('artReview').scrollIntoView();1`); await shot('6_more'); main.setSize(1040, 720); }
  ok(await ui(`(function(){var e=document.getElementById('artReview');return e.scrollWidth<=e.clientWidth+1})()`), 'в окне 1040×720 ничего не вылезает вбок');
  await click('#artReview .fbbtn'); await until(() => ui(`!!document.querySelector('#artReview .fbacts .pri')`)); ok(await ui('__fb.length') === 0, '«Плохой ответ» сначала спрашивает');
  await click('#artReview .fbacts .pri'); ok(await has('/Отправлено автору/') && await ui(`__fb[0].kind==='razbor' && /^Разбор: УК/.test(__fb[0].q) && /Проще:/.test(__fb[0].a)`), 'уходят статья и разбор');
  await click('#artReview .conf button'); ok(await until(() => ui(`document.querySelector('h1.ttl').textContent.indexOf(${JSON.stringify(T(nb.num))})>0`)) && await until(() => ui(`!document.getElementById('artReview')`)) && await Q() === 1, 'номер открывает статью, новый разбор сам не делается');

  await boot(); await open('УК'); await click('#rzBtn');
  ok(await has('/Кто начал/') && await Q() === 0, 'после перезапуска — сразу, без запроса');
  await ui(`(function(){var v=JSON.parse(localStorage.lumenRazbor),k=Object.keys(v.items)[0];v.items[k].deps[1][1]='x.1';localStorage.lumenRazbor=JSON.stringify(v)})()`);
  await boot(); await open('УК'); await click('#rzBtn');
  ok(await has('/Закон изменился/') && await ui(`!/Кто начал/.test(document.getElementById('artReview').textContent)`) && await Q() === 0, 'изменилась соседняя статья — прежний не показан, без спроса не запрашивает'); await shot('3_changed');
  await click('#artReview .rzask button'); await until(async () => await Q() === 1); await ui(`window.__fail();1`);
  ok(await has('/связь с ИИ оборвалась/') && await ui(`JSON.parse(localStorage.lumenRazbor).n===1`), 'сбой связи — понятный текст, попытка не засчитана'); await shot('4_error');
  await ui(`__ans='ПРОЩЕ: За это дают 77 лет.';document.querySelector('#artReview .rzask button').click();1`); await until(async () => await Q() === 2); await ui(`window.__done();1`);
  ok(await has('/не сошёлся с текстом/') && await ui(`JSON.parse(localStorage.lumenRazbor).n===2`), 'ответ с чужим сроком не показан');
  await ui(`(function(){var v=JSON.parse(localStorage.lumenRazbor);v.n=20;localStorage.lumenRazbor=JSON.stringify(v)})();document.querySelector('#artReview .rzask button').click();1`);
  ok(await has('/20 новых разборов в день/') && await Q() === 2, 'двадцать в день, дальше — завтра');
  await ui(`localStorage.setItem('lumenAI','0');1`); await boot(); await open('УК'); await click('#rzBtn');
  ok(await has('/ИИ выключен/') || await has('/ИИ выключен/i'), 'ИИ выключен — запроса нет'); ok(await Q() === 0 && await has('/Наказание/'), 'наказание видно и без ИИ');
  if (process.env.SHOT) { await ui(`localStorage.setItem('lumenAI','1');document.documentElement.setAttribute('data-theme','light');1`); main.setSize(720, 720); await shot('5_narrow_light'); }
  ok(!errs.length, 'без ошибок в окне' + (errs.length ? ': ' + errs.slice(0, 2).join(' | ') : ''));
} catch (e) { bad++; console.log('  ПРОВАЛ  сбой проверки: ' + (e && e.stack)); }
console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0); });

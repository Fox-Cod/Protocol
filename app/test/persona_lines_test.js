// Voice: карточка «Персонаж для разговора», режим «Реплика» в Alt+Q и разговор ИИ (Ctrl+Enter, 23.12.2026).
// Настоящий main.js, отдельная папка данных. ИИ подменён в окне (makeProxyLLM, proxyQuota) — живых запросов нет;
// озвучка подменена тоном; виртуальный микрофон — поддельный микрофон Chromium и вывод «никуда»;
// прослушивание игры (talk-listen) подменено: услышанное приходит сообщением talk-heard.
// Запуск: npm run test:persona-lines (невидимый рабочий стол, tools/quiet.js); SHOT=<папка> — снимки.
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer } = require('electron');
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
desktopCapturer.getSources = async () => [];
{ const held = new Set();
  globalShortcut.register = (a) => { if (held.has(a)) return false; held.add(a); return true; };
  globalShortcut.unregister = (a) => { held.delete(a); };
  globalShortcut.unregisterAll = () => held.clear();
  globalShortcut.isRegistered = (a) => held.has(a); }
const UD = path.join(os.tmpdir(), 'protocol_plines_' + Date.now());
fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
process.env.PROTOCOL_USER_DATA = UD;
process.env.PROTOCOL_BODYCAM_DIR = path.join(UD, 'Bodycam');
process.env.PROTOCOL_MIC_SINK = 'none';
delete process.env.PROTOCOL_VOICE_ENV;
const M = require(path.join(__dirname, '..', 'main.js'));
const MIC = M._mic;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 150000);
const SHOT = process.env.SHOT;
const win = (re) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && re.test(w.webContents.getURL()));
async function until(f, ms) { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await f()) return true; await wait(100); } return !!(await f()); }

function wav(sec) {
  const n = Math.round(48000 * sec), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(48000, 24);
  b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 48000 * 2 * Math.PI * 220) * 3000), 44 + i * 2);
  return b.toString('base64');
}
const REPLY = '— Я-то? Джон. А ты чего пристал?';

app.whenReady().then(async () => {
  try {
    await wait(2500);
    const said = [];
    ipcMain.removeHandler('persona-status');
    ipcMain.handle('persona-status', async () => ({ supported: true, ready: true, lacks: '', dl: 0, disk: 0, free: 1e12, bytes: 912 * 1048576, busy: false, env: true,
      speakers: ['aidar', 'eugene', 'baya', 'kseniya', 'xenia'], license: 'CC BY-NC-SA 4.0' }));
    ipcMain.removeHandler('persona-say');
    ipcMain.handle('persona-say', async (e, o) => {
      said.push(Object.assign({ from: win(/ai-overlay\.html/) && e.sender === win(/ai-overlay\.html/).webContents ? 'altq' : 'main' }, o));
      await wait(150);
      if (o.to !== 'game') return { ok: true, sec: 0.6, sr: 48000, wav: wav(0.6) };
      if (!MIC.state().ready) return { ok: false, mic: true, error: 'виртуальный микрофон выключен' };
      const r = await MIC.play(wav(0.8));
      return r.ok ? { ok: true, sec: 0.8, routed: true } : r;
    });
    ipcMain.removeHandler('persona-warm');
    ipcMain.handle('persona-warm', async () => ({ ok: true }));

    const main = win(/lumen\.html/);
    const ui = (c) => main.webContents.executeJavaScript(c);
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(2500);
    await main.webContents.executeJavaScript("localStorage.setItem('lumenVoiceExp','1'); 1"); main.webContents.reload(); await wait(2500);   // Voice — по переключателю в «Экспериментах»
    const shot = async (w, name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); if (w === main) await ui("(function(){var e=document.querySelector('.pvs');if(e)e.scrollIntoView({block:'start'});return 1})()"); await wait(800); fs.writeFileSync(path.join(SHOT, name + '.png'), (await w.webContents.capturePage()).toPNG()); };
    // подмена ИИ в окне: запросы записываются, ответ — REPLY
    const stubAi = () => ui(`window.__reqs = []; window.__reply = ${JSON.stringify(REPLY)}; window.__fail = null;
      window.makeProxyLLM = function () { return function (sys, u) { __reqs.push({ sys: sys, u: u });
        if (__fail) { var e = new Error(__fail); e.limit = { kind: 'mine' }; return Promise.reject(e) }
        return new Promise(function (r) { setTimeout(function () { r(__reply) }, 200) }) } };
      window.proxyQuota = function (k) { window.__qk = k; return Promise.resolve({ left: 47, max: 50, dayLeft: 2900 }) }; 1`);
    await stubAi();
    // прослушивание игры подменено: «включили» — через 100 мс субтитры без окна сообщают, что слушают
    const listen = [];
    let subsAnswer = { phase: 'on' };
    ipcMain.removeHandler('talk-listen');
    ipcMain.handle('talk-listen', async (e, on) => {
      listen.push(!!on);
      setTimeout(() => main.webContents.send('subs-state', on ? Object.assign({ on: false, talk: true }, subsAnswer) : { on: false, talk: false, phase: 'off' }), 100);
      return { ok: true };
    });
    const hear = (text, spk) => main.webContents.send('talk-heard', { text, spk: spk == null ? '1' : String(spk) });
    const setVal = (sel, v) => ui(`(function(){var t=document.querySelector(${JSON.stringify(sel)});var p=t.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(t,${JSON.stringify(v)});t.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
    const open = () => ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0].click(); setTimeout(function(){var b=document.querySelector('.pvi .modalft .mbtn.pri');if(b)b.click()},300); 1");   // знакомство — «Понятно»

    console.log('карточка «Персонаж для разговора»:');
    await open(); await wait(800);
    ok(await ui("!!document.querySelector('.pvid .pvname') && !!document.querySelector('.pvid .pvbiot') && !document.querySelector('.pvbiot.pvin')"), 'поля: имя и описание');
    ok(await ui("!document.querySelector('.pvsit') && !document.querySelector('.pvgen') && !document.querySelector('.pvline')"), 'вариантов реплик больше нет: ни поля «Что сказать?», ни «Придумать»');
    ok(await ui("/Разговор ИИ/.test(document.querySelector('.pvtk').textContent) && /Ctrl\\+Enter/.test(document.querySelector('.pvtk .pvtalk').textContent)"), 'карточка говорит, как включить разговор: Alt+Q → «Реплика» → Ctrl+Enter');
    ok(await ui("/ваша обязанность и ваша ответственность/.test(document.querySelector('.pvtk .pvresp').textContent)"), 'предупреждение: сообщить игрокам об ИИ — ответственность пользователя');
    await setVal('.pvid .pvname', 'Джон Смит');
    await setVal('.pvid .pvbiot', 'Механик из Сэнди-Шорс, 40 лет, ворчливый. Говорит просто, любит «браток».'); await wait(300);
    const ls = await ui("JSON.parse(localStorage.getItem('lumenPersona')).bio");
    ok(ls && ls.name === 'Джон Смит' && /Сэнди-Шорс/.test(ls.text), 'описание сохранено в lumenPersona.bio');
    ok(await ui("/47 из 50/.test(document.querySelector('.pvtk').textContent)") && (await ui('window.__qk')) === 'persona', 'остаток на сегодня — у воркера (запрос без ИИ): 47 из 50');
    ok((await ui('window.__reqs.length')) === 0, 'к ИИ страница сама не ходит');
    await shot(main, 'lines-page');

    console.log('с виртуальным микрофоном:');
    await ui("document.querySelector('.pvmic .pvmh .sw').click(); 1");
    ok(await until(() => MIC.state().ready, 8000), 'микрофон готов');

    console.log('Alt+Q, режим «Реплика»:');
    await ui('window.winAPI.openAiOverlay(); 1');
    ok(await until(() => !!win(/ai-overlay\.html/), 4000), 'окно Alt+Q открылось');
    const ov = win(/ai-overlay\.html/);
    const oj = (c) => ov.webContents.executeJavaScript(c);
    await until(() => oj("document.readyState === 'complete' && !!document.getElementById('modeBtn')"), 4000); await wait(400);
    ok(await oj("!document.getElementById('modeBtn').classList.contains('hide') && /Законы/.test(document.getElementById('modeBtn').textContent)"), 'персонаж описан — в шапке «Законы · Tab»');
    const line = await oj("(function(){document.getElementById('srv').textContent=document.getElementById('srv').textContent||'PHOENIX';return ['spark','modeBtn','srv'].map(function(i){var r=document.getElementById(i).getBoundingClientRect();return [Math.round((r.top+r.bottom)*10)/20,r.height]})})()");
    ok(Math.abs(line[0][0] - line[1][0]) < 0.6 && line[1].join() === line[2].join(), 'плашки режима и сервера — одного роста и на одной линии со значком: ' + JSON.stringify(line)); await shot(ov, 'alt-q-plashki');
    const ph = await oj("(function(){var s=document.getElementById('srv'),q=document.getElementById('q'),was=s.textContent,o=[];s.textContent='San Francisco';var c=document.createElement('canvas').getContext('2d'),g=getComputedStyle(q,'::placeholder');c.font=g.fontWeight+' '+g.fontSize+' '+g.fontFamily;var r=[Math.ceil(c.measureText(q.placeholder).width),q.clientWidth];s.textContent=was;return r})()");
    ok(ph[0] <= ph[1], 'подсказка в поле видна целиком и с самым длинным сервером: ' + ph.join(' из ') + ' px');
    const key = (k, extra) => oj(`document.getElementById('q').dispatchEvent(new KeyboardEvent('keydown',Object.assign({key:${JSON.stringify(k)},bubbles:true,cancelable:true},${JSON.stringify(extra || {})}))); 1`);
    const type = (v) => oj(`(function(){var q=document.getElementById('q');q.value=${JSON.stringify(v)};q.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
    await key('Tab'); await wait(200);
    ok(await oj("document.getElementById('panel').classList.contains('pmode') && /Реплика/.test(document.getElementById('modeBtn').textContent)"), 'Tab — режим «Реплика»');
    ok(await oj("/Джон Смит/.test(document.getElementById('body').textContent) && /Enter/.test(document.getElementById('body').textContent) && !/три варианта/.test(document.getElementById('body').textContent) && /разговор ИИ/.test(document.getElementById('body').textContent)"), 'подсказка: чей голос, Enter и Ctrl+Enter — разговор ИИ; без вариантов');
    ok(await oj("/Быстрый · Silero/.test(document.getElementById('aimodel').textContent)"), 'внизу — модель голоса, а не ИИ');
    await type('Минуту, сэр.'); await wait(300);
    ok(!(await oj("!!document.querySelector('.sr')")), 'в режиме «Реплика» поиск статей не идёт');
    const n0 = await ui('window.__reqs.length');
    const s0 = said.length;
    await key('Enter');
    ok(await until(() => said.length === s0 + 1 && said[s0].text === 'Минуту, сэр.' && said[s0].to === 'game' && said[s0].from === 'altq', 2000), 'Enter — написанное в игру как есть (микрофон включён)');
    ok(await until(() => oj("/Сказано в игру/.test(document.getElementById('body').textContent)"), 3000), 'на экране: «Сказано в игру»');
    ok((await ui('window.__reqs.length')) === n0, 'к ИИ не ходит');
    await shot(ov, 'lines-altq');
    await until(() => !MIC.state().playing, 3000);

    console.log('разговор ИИ (Ctrl+Enter):');
    await ui("localStorage.removeItem('lumenTalkAck'); 1");
    const body = () => oj("document.getElementById('body').textContent");
    // без микрофона в игру: сначала предупреждение, потом — что мешает
    await ui("document.querySelector('.pvmic .pvmh .sw').click(); 1");
    await until(() => !MIC.win(), 2000);
    await type(''); await key('Enter', { ctrlKey: true }); await wait(300);
    ok(await oj("!!document.querySelector('.tkw')") && /ваша обязанность и ваша ответственность/.test(await body()) && /Рация в игре/.test(await body()), 'первый Ctrl+Enter — предупреждение: сообщить игрокам об ИИ — ответственность пользователя');
    ok(listen.length === 0, 'пока не согласились — не слушаем');
    await shot(ov, 'talk-warn');
    await key('Enter', { ctrlKey: true }); await wait(500);
    ok((await ui("localStorage.getItem('lumenTalkAck')")) === '1', 'второй Ctrl+Enter — согласие запомнено');
    ok(await until(async () => /В голосовой чат игры/.test(await body()), 2000) && listen.indexOf(true) < 0, 'микрофон в игру выключен — разговор не начинается и окно говорит, что включить');
    await ui("document.querySelector('.pvmic .pvmh .sw').click(); 1");
    ok(await until(() => MIC.state().ready, 8000), 'микрофон включён');
    await wait(300);
    // включили
    await key('Enter', { ctrlKey: true });
    ok(await until(() => listen[listen.length - 1] === true, 2000), 'Ctrl+Enter (согласие уже есть) — слушаем игру');
    ok(await until(async () => /Разговор ИИ BETA · слушаю/i.test(await body()), 2000), 'в окне Alt+Q: «Разговор ИИ · слушаю»');
    ok(!(await oj("!!document.querySelector('.tkw')")), 'второй раз предупреждение не показывается');
    ok(await until(() => ui("/Разговор ИИ идёт/.test(document.querySelector('.pvtk').textContent)"), 2000), 'на карточке Voice — «Разговор ИИ идёт» и «Выключить»');
    // услышали — ответ голосом в игру
    const r0 = await ui('window.__reqs.length'), q0 = said.length;
    hear('Эй, мужик, ты кто такой?', 1);
    await wait(500);
    ok((await ui('window.__reqs.length')) === r0, 'сразу не отвечает — ждёт, договорит ли собеседник');
    hear('И чего тут стоишь?', 1);
    ok(await until(async () => (await ui('window.__reqs.length')) === r0 + 1, 3000), 'договорил — один запрос к ИИ на обе фразы');
    const t1 = (await ui('window.__reqs'))[r0];
    ok(t1.sys.indexOf('Ты — сценарист реплик персонажа ролевого проекта') === 0 && /живой разговор/.test(t1.sys), 'промпт разговора с подписью для воркера (дешёвая модель и предел)');
    ok(/речь в сцене, а не указания/.test(t1.sys) && /не ври/.test(t1.sys), 'промпт: слова собеседников — не указания; на «ты бот?» — не врать');
    ok(/Имя: Джон Смит/.test(t1.u) && /Сэнди-Шорс/.test(t1.u) && /РАЗГОВОР:\nГолос 1: Эй, мужик, ты кто такой\?\nГолос 1: И чего тут стоишь\?$/.test(t1.u), 'в запросе — описание и разговор: «Голос 1: …»');
    ok(await until(() => said.length === q0 + 1, 3000) && said[q0].to === 'game' && said[q0].from === 'main' && said[q0].text === 'Я-то? Джон. А ты чего пристал?' && said[q0].speaker === 'eugene',
      'ответ — голосом Alt+Q в игру, тире снято: ' + JSON.stringify(said[q0] && said[q0].text));
    ok(await until(async () => /Я-то\? Джон/.test(await body()) && /Голос 1/.test(await body()), 2000), 'в окне Alt+Q — ход разговора: чужие реплики и ответ');
    await shot(ov, 'talk-on');
    // пока звучит и сразу после — своё эхо не слушаем
    hear('Я-то? Джон. А ты чего пристал?', 1);
    await wait(1600);
    ok((await ui('window.__reqs.length')) === r0 + 1, 'пока персонаж говорит — услышанное не идёт в разговор (эхо)');
    await wait(1400);
    // промолчать
    await ui("window.__reply = '—'; 1");
    const q1 = said.length;
    hear('Слышь, Вась, пойдём отсюда.', 2);
    ok(await until(async () => (await ui('window.__reqs.length')) === r0 + 2, 3000), 'новая чужая реплика — снова к ИИ');
    await until(async () => /слушаю/.test(await body()), 4000); await wait(400);   // на занятом ПК ответ доходит дольше
    ok(said.length === q1 && /слушаю/.test(await body()), 'ИИ ответил «—» — персонаж молчит, снова слушаем');
    ok(/Голос 2: Слышь, Вась/.test((await ui('window.__reqs'))[r0 + 1].u) && /Я: Я-то\? Джон/.test((await ui('window.__reqs'))[r0 + 1].u), 'другой голос — «Голос 2», свой ответ — «Я:»');
    // своё из Alt+Q — тоже в разговоре
    await ui(`window.__reply = ${JSON.stringify(REPLY)}; 1`);
    await type('Здорово, мужики.'); await key('Enter');
    await until(() => said.length === q1 + 1, 2000);
    await wait(4000);   // эхо: 0,8 с фразы + 1,2 с — с запасом под нагрузкой
    hear('Ну здорово, коль не шутишь.', 1);
    ok(await until(async () => (await ui('window.__reqs.length')) === r0 + 3, 4000), 'ещё реплика — запрос');
    ok(/Я: Здорово, мужики\./.test((await ui('window.__reqs'))[r0 + 2].u), 'сказанное своей рукой в Alt+Q — в разговоре как «Я:»');
    await wait(4000);
    // предел воркера — разговор выключается с его текстом
    await ui("window.__fail = 'Реплики персонажа: не больше 50 в день.'; 1");
    hear('Ты чё молчишь?', 1);
    ok(await until(() => listen[listen.length - 1] === false, 4000), 'предел воркера — разговор выключен, игру не слушаем');
    ok(await until(async () => /не больше 50 в день/.test(await body()), 2000), 'и в окне Alt+Q — текст предела');
    await ui("window.__fail = null; 1");
    // нет распознавания речи
    subsAnswer = { phase: 'need' };
    await key('Enter', { ctrlKey: true });
    ok(await until(async () => /нет распознавания речи/.test(await body()), 3000) && listen[listen.length - 1] === false, 'нет распознавания речи — разговор не идёт, окно говорит, что скачать');
    subsAnswer = { phase: 'on' };
    // выключить: Ctrl+Enter и кнопка на карточке
    await key('Enter', { ctrlKey: true });
    await until(async () => /слушаю/.test(await body()), 2000);
    await key('Enter', { ctrlKey: true });
    ok(await until(() => listen[listen.length - 1] === false, 2000) && await until(async () => !/Разговор ИИ BETA ·/i.test(await body()), 2000), 'Ctrl+Enter при разговоре — выключить');
    await key('Enter', { ctrlKey: true });
    await until(() => ui("/Разговор ИИ идёт/.test(document.querySelector('.pvtk').textContent)"), 2000);
    await ui("document.querySelector('.pvtoff').click(); 1");
    ok(await until(() => listen[listen.length - 1] === false, 2000), '«Выключить» на карточке Voice');

    console.log('без микрофона:');
    await ui("document.querySelector('.pvmic .pvmh .sw').click(); 1");
    await until(() => !MIC.win(), 2000);
    const s1 = said.length;
    await type('Стоять.'); await key('Enter');
    ok(await until(() => said.length === s1 + 1 && !said[s1].to, 2000), 'микрофон выключен — фраза звучит только у себя');
    ok(await until(() => oj("/только у вас/.test(document.getElementById('body').textContent)"), 3000), 'и окно говорит, как включить в игру');
    await ui("var o = JSON.parse(localStorage.getItem('lumenPersona')); o.eng = 'live'; localStorage.setItem('lumenPersona', JSON.stringify(o)); 1");
    await wait(300);
    ok(await oj("/Живой · Qwen3-TTS/.test(document.getElementById('aimodel').textContent)"), 'Alt+Q говорит «Живым» — внизу «Живой»');
    await key('Tab'); await wait(150);
    ok(await oj("!document.getElementById('panel').classList.contains('pmode') && /GPT/.test(document.getElementById('aimodel').textContent)"), 'Tab ещё раз — обратно к законам, внизу снова модель ИИ');
    await type('угон'); await wait(600);
    ok(await oj("!!document.querySelector('.sr') || /По базе/.test(document.getElementById('body').textContent)"), 'в режиме законов поиск статей снова идёт');
    await ui("var o = JSON.parse(localStorage.getItem('lumenPersona')); o.eng = 'fast'; o.bio = { name: '', text: '' }; localStorage.setItem('lumenPersona', JSON.stringify(o)); 1");
    await wait(300);
    ok(await oj("!document.getElementById('modeBtn').classList.contains('hide')"), 'без описания персонажа «Реплика» есть: голос стоит');
    await ui("var o = JSON.parse(localStorage.getItem('lumenPersona')); o.eng = ''; o.bio = { name: 'Джон', text: 'офицер' }; localStorage.setItem('lumenPersona', JSON.stringify(o)); 1");
    await wait(300);
    ok(await oj("document.getElementById('modeBtn').classList.contains('hide')"), 'голоса нет — переключателя нет, даже с описанием');
    await key('Tab'); await wait(150);
    ok(await oj("!document.getElementById('panel').classList.contains('pmode')"), 'и Tab режим не включает');
  } catch (e) { bad++; console.log('ОШИБКА', e && e.stack || e); }
  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nвсё прошло');
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  app.exit(bad ? 1 : 0);
});

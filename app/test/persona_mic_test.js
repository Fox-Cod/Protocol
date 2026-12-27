// Голос персонажа, этап 2 (22.12.2026): виртуальный микрофон — мост windows/mic-bridge.html и карточка
// «В голосовой чат игры». Настоящий main.js, отдельная папка данных. Микрофон — поддельный Chromium
// (use-fake-device-for-media-stream), вывод — «никуда» (PROTOCOL_MIC_SINK=none): ни настоящий микрофон,
// ни настоящий кабель VB-Audio проверка не трогает. Модель Silero не грузится — озвучку подменяет тон.
// Запуск: npm run test:persona-mic (невидимый рабочий стол, tools/quiet.js); SHOT=<папка> — снимки окна.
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
const UD = path.join(os.tmpdir(), 'protocol_pmic_' + Date.now());
fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
process.env.PROTOCOL_USER_DATA = UD;
process.env.PROTOCOL_BODYCAM_DIR = path.join(UD, 'Bodycam');
process.env.PROTOCOL_MIC_SINK = 'none';
// Рация в игре: поддельный помощник вместо protocol_ptt.exe — пишет полученное в журнал, клавиш не жмёт и не читает
const PTT_LOG = path.join(UD, 'ptt.log'), PTT_DOWN = path.join(UD, 'ptt.down');
fs.writeFileSync(path.join(UD, 'ptt_fake.js'), [
  "const fs=require('fs');const L=" + JSON.stringify(PTT_LOG) + ",D=" + JSON.stringify(PTT_DOWN) + ";",
  "const say=(s)=>process.stdout.write(s+'\\n');say('R');let b='';",
  "process.stdin.setEncoding('utf8');process.stdin.on('data',(c)=>{b+=c;let i;while((i=b.indexOf('\\n'))>=0){const l=b.slice(0,i);b=b.slice(i+1);",
  "fs.appendFileSync(L,l+'\\n');const f=l.split('\\t');",
  "if(f[0]==='W')say(fs.existsSync(D)?'D':'U');else if(f[0]==='P')say('P');else if(f[0]==='L')say('L');else if(f[0]==='F')say('F\\tGTA5\\tMajestic Multiplayer');}});",
  "process.stdin.on('end',()=>{fs.appendFileSync(L,'EOF\\n');process.exit(0)});",
].join('\n'));
process.env.PROTOCOL_PTT_FAKE = path.join(UD, 'ptt_fake.js');
const pttLog = () => { try { return fs.readFileSync(PTT_LOG, 'utf8').split('\n').filter(Boolean); } catch (e) { return []; } };
delete process.env.PROTOCOL_VOICE_ENV;
const M = require(path.join(__dirname, '..', 'main.js'));
const MIC = M._mic;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 180000);
const SHOT = process.env.SHOT;
const win = (re) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && re.test(w.webContents.getURL()));
const bridge = () => MIC.win();
const bridgeAny = () => win(/mic-bridge\.html/);   // и брошенные окна моста
async function until(f, ms) { const t = Date.now(); while (Date.now() - t < (ms || 8000)) { if (f()) return true; await wait(100); } return !!f(); }

function wav(sec) {
  const n = Math.round(48000 * sec), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(48000, 24);
  b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 48000 * 2 * Math.PI * 220) * 3000), 44 + i * 2);
  return b.toString('base64');
}

app.whenReady().then(async () => {
  try {
    await wait(2500);
    const main = win(/lumen\.html/);
    const ui = (c) => main.webContents.executeJavaScript(c);
    const shot = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await ui("(function(){var e=document.querySelector('.pvsay');if(e)e.scrollIntoView({block:'start'});return 1})()"); await wait(200); try { fs.writeFileSync(path.join(SHOT, name + '.png'), (await main.webContents.capturePage()).toPNG()); } catch (e) { console.log('  (снимок ' + name + ' не вышел: ' + (e && e.message) + ')'); } };

    console.log('мост (главный процесс):');
    ok(!bridge() && !MIC.on(), 'при запуске моста нет — микрофон не открыт');
    MIC.apply({ on: true });
    ok(!!bridge(), 'включили — появилось скрытое окно моста');
    ok(bridge() && !bridge().isVisible() && !bridge().isFocusable(), 'окно моста не видно и фокус не берёт');
    const ready = await until(() => MIC.state().ready || !!MIC.state().error, 10000);
    const s1 = MIC.state();
    ok(ready && s1.ready, 'мост готов: поддельный микрофон → вывод «никуда»' + (s1.error ? ' (ошибка: ' + s1.error + ')' : ''));
    ok(s1.cableLabel === 'без вывода (проверка)', 'вывод — проверочный, не настоящий кабель: ' + s1.cableLabel);
    ok(Array.isArray(s1.inputs) && s1.inputs.length >= 1 && s1.inputs.every((d) => !/cable\s*output/i.test(d.label) && d.id !== 'default'),
      'микрофоны в списке — без самого кабеля и «по умолчанию»: ' + (s1.inputs || []).map((d) => d.label).join(' | '));
    ok(M._micAllowed(bridge().webContents), 'мосту микрофон разрешён, пока включено');

    // уровень — в главное окно
    await ui("window.__lv = []; window.__st = []; window.winAPI.onPersonaMicLevel(function (v) { __lv.push(v) }); window.winAPI.onPersonaMic(function (s) { __st.push(s) }); 1");
    MIC.meter(true); await wait(2200);
    const lvN = (await ui('window.__lv')).length;
    for (let i = 0; i < 40 && !(await ui('window.__lv.some(function(v){return v>0})')); i++) await wait(100);   // писк поддельного микрофона — раз в секунду
    MIC.meter(false);
    const lv = await ui('window.__lv');
    ok(lvN >= 12, 'уровень микрофона приходит ~10 раз в секунду: ' + lvN + ' за 2,2 с');
    ok(lv.some((v) => v > 0), 'поддельный микрофон слышен: наибольший уровень ' + Math.max.apply(null, lv.concat(0)));
    const n0 = (await ui('window.__lv')).length; await wait(500);
    ok((await ui('window.__lv')).length === n0, 'выключили показ уровня — сообщения прекратились');

    // VB-CABLE сам стал выводом Windows по умолчанию (частое после установки) — «себе» играем мимо него
    const br = (c) => bridge().webContents.executeJavaScript(c);
    const mon = await br("(function(){var d=function(i,l){return {deviceId:i,label:l}};return [pickMon([d('default','По умолчанию - Наушники'),d('a','Наушники'),d('b','CABLE Input (VB-Audio Virtual Cable)')]),pickMon([d('default','По умолчанию - CABLE Input (VB-Audio Virtual Cable)'),d('b','CABLE Input (VB-Audio Virtual Cable)'),d('a','Наушники')]),pickMon([d('default','По умолчанию - CABLE Input (VB-Audio Virtual Cable)'),d('b','CABLE Input (VB-Audio Virtual Cable)')])]})()");
    ok(mon[0].id === '' && !mon[0].warn, 'вывод по умолчанию — наушники: играем туда, без предупреждений');
    ok(mon[1].id === 'a' && /идёт в кабель/.test(mon[1].warn) && mon[2].id === 'none', 'вывод по умолчанию — сам кабель: играем в наушники, а нет их — никуда; сказано, что исправить');
    // гарнитуру выдернули и тут же выбрали другой микрофон: две сборки разом — поток должен остаться один
    const live = await br("(function(){window.__s=[];var g=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=function(c){return g(c).then(function(s){__s.push(s);return new Promise(function(r){setTimeout(function(){r(s)},250)})})};start();start();return new Promise(function(r){setTimeout(function(){navigator.mediaDevices.getUserMedia=g;r([__s.length,__s.filter(function(s){return s.getTracks().some(function(t){return t.readyState==='live'})}).length])},3500)})})()");
    ok(live[0] >= 3 && live[1] === 1 && MIC.state().ready, 'две сборки моста разом — открытый микрофон один (открывали ' + live[0] + ', осталось ' + live[1] + ')');

    const p1 = await MIC.play(wav(0.6));
    ok(p1 && p1.ok && Math.abs(p1.sec - 0.6) < 0.05, 'фраза ушла в мост: ' + JSON.stringify(p1));
    ok(await until(() => MIC.state().playing, 1000), 'пока звучит — playing');
    ok(await until(() => !MIC.state().playing, 2500), 'дозвучала — playing снят');
    const p2 = await MIC.play(wav(3));
    ok(p2 && p2.ok, 'длинная фраза ушла');
    await wait(300); MIC.stop();
    ok(await until(() => !MIC.state().playing, 600), '«Стоп» обрывает фразу сразу');
    // две фразы почти разом: звучит только вторая, и «Стоп» обрывает её (27.12.2026 — первая играла дальше сама по себе)
    const two = await br("(function(){var n=0,s=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(){n++;return s.apply(this,arguments)};return Promise.all([play('" + (Buffer.isBuffer(wav(2)) ? wav(2).toString('base64') : wav(2)) + "'),play('" + (Buffer.isBuffer(wav(2)) ? wav(2).toString('base64') : wav(2)) + "')]).then(function(r){AudioBufferSourceNode.prototype.start=s;var p=playing.length;stopPlay();return {ok:r.map(function(x){return x.ok}),n:n,p:p}})})()");
    ok(!two.ok[0] && two.ok[1] && two.n === two.p, 'две фразы разом — звучит только вторая: ' + JSON.stringify(two));
    const bad1 = await MIC.play('не base64 и не wav');
    ok(bad1 && !bad1.ok && bad1.error, 'битый звук — отказ, а не зависание: ' + (bad1 && bad1.error));

    await ui('window.__st = []; 1');
    MIC.apply({ on: true, micVol: 0.5, ttsVol: 1.5, monitor: false, duck: false });
    await wait(600);
    const st2 = await ui('window.__st');
    ok(MIC.state().ready && !st2.some((s) => s.ready === false), 'громкость и переключатели — на ходу, микрофон не переоткрывается');

    const bw = bridge().webContents;
    MIC.apply({ on: false });
    ok(!bridge(), 'выключили — окна моста нет');
    ok(!MIC.on() && !MIC.state().ready, 'состояние: выключено');
    ok(!M._micAllowed(bw), 'старому окну моста микрофон больше не разрешён');
    const p3 = await MIC.play(wav(0.3));
    ok(p3 && !p3.ok, 'выключенный мост фразу не берёт: ' + (p3 && p3.error));
    MIC.apply({ on: true }); await until(() => MIC.state().ready, 8000);
    bridge().webContents.forcefullyCrashRenderer();
    ok(await until(() => !MIC.state().ready && /упал/.test(MIC.state().error || ''), 3000), 'мост упал — понятная ошибка: ' + MIC.state().error);
    ok(await until(() => !bridgeAny(), 1500), 'упавшее окно моста закрыто, не висит скрытым');
    MIC.apply({ on: false });

    console.log('карточка «В голосовой чат игры» (озвучка подменена):');
    const said = [];
    ipcMain.removeHandler('persona-status');
    ipcMain.handle('persona-status', async () => ({ supported: true, ready: true, lacks: '', dl: 0, disk: 0, free: 1e12, bytes: 912 * 1048576, busy: false, env: true,
      speakers: ['aidar', 'eugene', 'baya', 'kseniya', 'xenia'], license: 'CC BY-NC-SA 4.0' }));
    ipcMain.removeHandler('persona-say');
    ipcMain.handle('persona-say', async (e, o) => {
      said.push(o); await wait(200);
      if (o.to !== 'game') return { ok: true, sec: 0.6, sr: 48000, wav: wav(0.6) };
      if (!MIC.state().ready) return { ok: false, mic: true, error: 'виртуальный микрофон выключен' };
      const r = await M._ptt.play(wav(1.2), 1.2, MIC.cfg());   // как в main.js: через рацию в игре
      if (r && r.stopped) return { ok: false, stopped: true };
      return r && r.ok ? { ok: true, sec: 1.2, routed: true } : { ok: false, mic: true, error: (r && r.error) || 'не прозвучало' };
    });
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(2500);
    await main.webContents.executeJavaScript("localStorage.setItem('lumenVoiceExp','1'); 1"); main.webContents.reload(); await wait(2500);   // Voice — по переключателю в «Экспериментах»
    await ui("localStorage.removeItem('lumenPersona'); 1");
    const open = () => ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0].click(); setTimeout(function(){var b=document.querySelector('.pvi .modalft .mbtn.pri');if(b)b.click()},300); 1");   // знакомство — «Понятно»
    await open(); await wait(800);
    const card = await ui("(function(){var c=document.querySelector('.pvmic');return c?{t:c.querySelector('.pvih').textContent,on:c.querySelector('.pvmh .sw').classList.contains('on'),body:!!c.querySelector('.pvlvl')}:null})()");
    ok(card && /голосовой чат игры/.test(card.t) && !card.on && !card.body, 'карточка есть, по умолчанию выключено');
    ok(!bridgeAny(), 'по умолчанию мост не создан');
    ok(!(await ui("!!document.querySelector('.pvgo')")), 'кнопки «Сказать в игру» нет, пока выключено');
    await shot('pmic-off');

    await ui("document.querySelector('.pvmic .pvmh .sw').click(); 1");
    ok(await until(() => !!bridge(), 2000), 'переключатель — мост создан');
    ok(await until(() => MIC.state().ready, 8000), 'мост готов');
    await ui("window.__lv2 = []; window.winAPI.onPersonaMicLevel(function (v) { __lv2.push(v) }); 1");
    await wait(1500);
    const on = await ui("(function(){var c=document.querySelector('.pvmic');var i=c.querySelector('.pvlvl i');return {ok:/работает/i.test(c.textContent),lvl:i?i.style.width:'',game:/CABLE Output/.test(c.textContent),go:!!document.querySelector('.pvgo')}})()");
    ok(on.ok, 'на карточке «Работает»');
    ok(on.game, 'подсказка: в игре выбрать «CABLE Output»');
    ok(on.go, 'появилась «Сказать в игру»');
    const devs = await ui("Array.from(document.querySelectorAll('.pvdev')).map(function(b){return (b.classList.contains('on')?'*':'')+b.textContent})");
    ok(devs[0] === '*Как в Windows' && devs.length === 1 + MIC.state().inputs.length, 'выбор микрофона: «Как в Windows» выбрано, дальше устройства: ' + devs.join(' | '));
    await ui("document.querySelectorAll('.pvdev')[2].click(); 1");
    ok(await until(() => MIC.state().ready && MIC.state().input === MIC.state().inputs[1].label, 6000), 'выбрали другой микрофон — мост открыл его: ' + MIC.state().input);
    ok(await ui("document.querySelectorAll('.pvdev')[2].classList.contains('on')"), 'выбранный подсвечен');
    await ui("document.querySelectorAll('.pvdev')[0].click(); 1");
    ok(await until(() => MIC.state().ready && JSON.parse(JSON.stringify(MIC.state())).input !== MIC.state().inputs[1].label, 6000), 'обратно «Как в Windows» — системный: ' + MIC.state().input);
    // Уровень самого моста проверен выше. Здесь — что страница его показывает: у поддельного устройства Chromium
    // «пики» звука при открытом главном окне иногда не доходят (общий на всех генератор), поэтому уровень подаётся сам.
    const lv2 = await ui('window.__lv2');
    MIC.meter(false); await wait(250);           // нули моста не перебивают поданное
    for (const v of [0.02, 0.2, 0.6]) { main.webContents.send('persona-mic-level', v); await wait(120); }
    const w1 = await ui("parseFloat(document.querySelector('.pvlvl i').style.width) || 0");
    main.webContents.send('persona-mic-level', 0); await wait(120);
    const w0 = await ui("parseFloat(document.querySelector('.pvlvl i').style.width) || 0");
    MIC.meter(true);
    ok(lv2.length >= 10 && w1 > 50 && w0 === 0, 'полоска уровня идёт за микрофоном: громко ' + w1 + '%, тишина ' + w0 + '% (от моста пришло ' + lv2.length + ' сообщений уровня)');
    const ls1 = await ui("JSON.parse(localStorage.getItem('lumenPersona')).mic");
    ok(ls1 && ls1.on === true, 'включение сохранено (lumenPersona.mic)');
    await shot('pmic-on');

    await ui("(function(){var t=document.querySelector('.pvin');var set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;set.call(t,'Добрый день, офицер Смит, LSPD.');t.dispatchEvent(new Event('input',{bubbles:true}));return 1})()");
    await wait(200);
    await ui("document.querySelector('.pvgo').click(); 1");
    ok(await until(() => said.length && said[said.length - 1].to === 'game', 1500), '«Сказать в игру» — озвучка с to: game, голос ' + (said.length ? said[said.length - 1].speaker : '?'));
    ok(await until(() => MIC.state().playing, 2000), 'фраза звучит в мосте');
    await wait(150);
    ok(await ui("(function(){var b=document.querySelector('.pvgo');return !!b&&/Стоп/.test(b.textContent)})()"), 'пока звучит — кнопка «Стоп»');
    await shot('pmic-playing');
    await ui("document.querySelector('.pvgo').click(); 1");
    ok(await until(() => !MIC.state().playing, 800), '«Стоп» на странице обрывает фразу в мосте');
    await wait(300);
    ok(await ui("/Сказать в игру/.test(document.querySelector('.pvgo').textContent)"), 'кнопка вернулась к «Сказать в игру»');
    const n1 = said.length;
    await ui("document.querySelector('.pvin').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); 1");
    ok(await until(() => said.length > n1 && said[said.length - 1].to === 'game', 1500), 'Enter в поле — тоже в игру');
    await until(() => !MIC.state().playing, 3000);

    console.log('рация в игре:');
    const hud = () => { const w = M._pttWin(); return w && !w.isDestroyed() ? w : null; };
    const hudText = async () => { const w = hud(); if (!w || !w.isVisible()) return ''; try { return await w.webContents.executeJavaScript("document.getElementById('tt').textContent + ' | ' + document.getElementById('ts').textContent"); } catch (e) { return ''; } };
    const goIdle = () => ui("(function(){var b=document.querySelector('.pvgo');return !!b&&/Сказать в игру/.test(b.textContent)})()");
    const idleWait = async (ms) => { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await goIdle()) return true; await wait(100); } return false; };
    const say = async () => { await idleWait(); const k = said.length; await ui("document.querySelector('.pvgo').click(); 1"); await until(() => said.length > k, 1500); };
    await idleWait(6000);
    ok(await ui("document.querySelectorAll('.pvptt .pvpm').length === 4 && document.querySelectorAll('.pvptt .pvpm')[0].classList.contains('on')"), 'четыре режима, выбрана «Подсказка»');
    ok(await ui("/Зажмите N/.test(document.querySelector('.pvptt .pvhint').textContent) && document.querySelector('.pvkc').textContent === 'N'"), 'объяснение режима и клавиша N');
    ok(M._mic.cfg().ptt === 'hint', 'главный процесс знает режим: ' + M._mic.cfg().ptt);
    await say();
    await wait(300); const ht = await hudText();
    const hudShot = async (name) => { if (!SHOT || !hud()) return; try { fs.writeFileSync(path.join(SHOT, name + '.png'), (await hud().webContents.capturePage()).toPNG()); } catch (e) {} };
    await hudShot('ptt-hud-ready');
    ok(/Зажмите N/.test(ht), 'подсказка: окошко «' + ht + '»');
    ok(!MIC.state().playing, 'фраза ещё не идёт — секунда на рацию');
    ok(await until(() => MIC.state().playing, 2500), 'потом фраза пошла');
    await until(() => !MIC.state().playing, 4000); await wait(400);
    const ht2 = await hudText();
    ok(/Отпустите N/.test(ht2) || !hud() || !hud().isVisible(), 'в конце — «Отпустите N»: «' + ht2 + '»');
    await ui("(function(){var e=document.querySelector('.pvptt');if(e)e.scrollIntoView({block:'center'});return 1})()");
    if (SHOT) { await wait(200); try { fs.writeFileSync(path.join(SHOT, 'ptt-card.png'), (await main.webContents.capturePage()).toPNG()); } catch (e) {} }
    ok(pttLog().length === 0, 'в режиме подсказки помощник не запускался');
    await shot('pmic-ptt');

    await ui("document.querySelectorAll('.pvptt .pvpm')[1].click(); 1"); await wait(400);
    ok(M._mic.cfg().ptt === 'toggle' && JSON.parse(await ui("localStorage.getItem('lumenPersona')")).mic.ptt === 'toggle', 'открытый микрофон — сохранён и передан');
    await until(() => !hud() || !hud().isVisible(), 1500);
    await say();
    ok(await until(() => MIC.state().playing, 600), 'открытый микрофон — фраза сразу');
    ok(!hud() || !hud().isVisible(), 'и без окошка');
    await ui("document.querySelector('.pvgo').click(); 1"); await until(() => !MIC.state().playing, 1000);

    await ui("document.querySelector('.pvkc').click(); 1"); await wait(150);
    ok(await ui("/Нажмите клавишу/.test(document.querySelector('.pvkc').textContent)"), 'клавиша: «Нажмите клавишу…»');
    await ui("window.dispatchEvent(new KeyboardEvent('keydown',{key:'b',code:'KeyB',keyCode:66,bubbles:true})); 1"); await wait(300);
    const pk = JSON.parse(await ui("localStorage.getItem('lumenPersona')")).mic;
    ok(pk.pttVk === 66 && pk.pttKey === 'B' && M._mic.cfg().pttVk === 66, 'нажали B — рация на B (' + pk.pttVk + ', ' + pk.pttKey + ')');
    await ui("document.querySelector('.pvkc').click(); 1"); await wait(150);
    await ui("window.dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true})); 1"); await wait(150);
    ok(await ui("/Нажмите клавишу/.test(document.querySelector('.pvkc').textContent)"), 'левая кнопка мыши не назначается');
    await ui("window.dispatchEvent(new MouseEvent('mousedown',{button:3,bubbles:true})); 1"); await wait(300);
    ok(M._mic.cfg().pttVk === 5 && M._mic.cfg().pttKey === 'Мышь 4', 'кнопка мыши 4 — назначена');
    await ui("document.querySelector('.pvkc').click(); 1"); await wait(150);
    await ui("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,bubbles:true})); 1"); await wait(300);
    ok(M._mic.cfg().pttVk === 5 && await ui("document.querySelector('.pvkc').textContent === 'Мышь 4'"), 'Esc — отмена, клавиша прежняя');
    await ui("document.querySelector('.pvkc').click(); 1"); await wait(150);
    await ui("window.dispatchEvent(new KeyboardEvent('keydown',{key:'n',code:'KeyN',keyCode:78,bubbles:true})); 1"); await wait(300);

    await ui("document.querySelectorAll('.pvptt .pvpm')[3].click(); 1"); await wait(400);
    ok(await ui("/не пишите в чат/.test(document.querySelector('.pvptt .pvhint').textContent)"), '«Нажимать за меня» — предупреждение про чат');
    await say();
    ok(await until(() => pttLog().includes('P\t78'), 3000), 'помощник получил «зажать N»: ' + pttLog().join(' '));
    ok(await until(() => MIC.state().playing, 1500), 'фраза идёт, пока клавиша зажата');
    await hudShot('ptt-hud-press');
    await until(() => !MIC.state().playing, 4000);
    ok(await until(() => pttLog().includes('L'), 1500), 'после фразы — «отпустить»');
    const nL = pttLog().filter((l) => l === 'L').length;
    await say(); await until(() => MIC.state().playing, 1500); await wait(150);
    await ui("document.querySelector('.pvgo').click(); 1");
    ok(await until(() => pttLog().filter((l) => l === 'L').length > nL, 1000) && await until(() => !MIC.state().playing, 800), '«Стоп» посреди — фраза оборвана, клавиша отпущена');

    await ui("document.querySelectorAll('.pvptt .pvpm')[2].click(); 1"); await wait(400);
    await say(); await wait(500);
    ok(/Зажмите N/.test(await hudText()) && !MIC.state().playing && pttLog().includes('W\t78'), 'ждать клавишу — фраза ждёт, помощник смотрит N');
    fs.writeFileSync(PTT_DOWN, '1');
    await ui("document.querySelector('.pvgo').click(); 1"); await wait(300);   // «Стоп» во время ожидания
    ok(!MIC.state().playing && (!hud() || !hud().isVisible() || !/Зажмите/.test(await hudText())), '«Стоп» во время ожидания — фразы нет');
    await say();
    ok(await until(() => MIC.state().playing, 1500), 'клавиша уже зажата — фраза сразу');
    await until(() => !MIC.state().playing, 4000);
    fs.unlinkSync(PTT_DOWN);
    if (process.env.DBG) console.log('журнал помощника:', pttLog().join(' | '));
    await idleWait(6000);
    await ui("document.querySelectorAll('.pvptt .pvpm')[0].click(); 1"); await wait(300);

    await ui("(function(){var r=document.querySelectorAll('.pvvol input')[0];var set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(r,'0.4');r.dispatchEvent(new Event('input',{bubbles:true}));return 1})()");
    await ui("document.querySelectorAll('.pvtg .sw')[0].click(); 1"); await wait(300);
    const ls2 = await ui("JSON.parse(localStorage.getItem('lumenPersona'))");
    ok(ls2.mic.micVol === 0.4 && ls2.mic.monitor === false, 'громкость и «Слышать самому» сохранены: ' + JSON.stringify(ls2.mic));
    await ui("document.querySelectorAll('.pvc')[1].click(); 1"); await wait(300);
    const ls3 = await ui("JSON.parse(localStorage.getItem('lumenPersona'))");
    ok(ls3.voice === 'aidar' && ls3.mic && ls3.mic.micVol === 0.4, 'выбор голоса и настройки микрофона хранятся рядом, не затирают друг друга');

    console.log('после перезапуска окна:');
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(1500);
    ok(await until(() => MIC.state().ready, 8000), 'включённый микрофон поднялся сам, без захода на страницу');
    await open(); await wait(800);
    const after = await ui("(function(){var c=document.querySelector('.pvmic');return {on:c.querySelector('.pvmh .sw').classList.contains('on'),vol:document.querySelectorAll('.pvvol input')[0].value}})()");
    ok(after.on && Math.abs(Number(after.vol) - 0.4) < 0.001, 'на странице: включено, громкость 40 %');

    console.log('нет кабеля и ошибки (состояние подставлено):');
    main.webContents.send('persona-mic-state', { on: true, ready: false, cable: false, inputs: [], error: 'нет виртуального кабеля' }); await wait(300);
    const nc = await ui("(function(){var c=document.querySelector('.pvmic');return {steps:c.querySelectorAll('.pvsteps li').length,site:/VB-Audio/.test(c.textContent),again:/Проверить снова/.test(c.textContent),go:!!document.querySelector('.pvgo')}})()");
    ok(nc.steps === 4 && nc.site && nc.again, 'нет кабеля — шаги установки, сайт и «Проверить снова»');
    ok(!nc.go, 'без кабеля «Сказать в игру» нет');
    await shot('pmic-nocable');
    main.webContents.send('persona-mic-state', { on: true, ready: false, error: 'микрофон занят другой программой' }); await wait(300);
    ok(await ui("/занят другой программой/.test(document.querySelector('.pvmic').textContent)"), 'другая ошибка — её текст на карточке');
    await ui("Array.from(document.querySelectorAll('.pvmic .bcbtn')).filter(function(b){return /Проверить снова/.test(b.textContent)})[0].click(); 1");
    ok(await until(() => MIC.state().ready, 8000), '«Проверить снова» — мост пересобрался и готов');

    console.log('выключение:');
    await ui("document.querySelector('.pvmic .pvmh .sw').click(); 1");
    ok(await until(() => !bridgeAny(), 2000), 'переключатель выключен — моста нет, микрофон отпущен');
    ok(!(await ui("!!document.querySelector('.pvgo')")), '«Сказать в игру» пропала');
    await ui("document.querySelector('.pvmic .pvmh .sw').click(); 1");
    await until(() => MIC.state().ready, 8000);
    // проверяется в миг закрытия окна: дальше Protocol выходит сам, и выход здесь придержан до итога
    let atClose = null, pttAt = null;
    const pttBefore = !!M._pttWin();
    main.once('closed', () => { atClose = !!bridgeAny(); pttAt = { win: !!M._pttWin(), helper: M._ptt.running() }; });
    app.on('will-quit', (e) => e.preventDefault());
    main.close();
    ok(await until(() => atClose !== null, 3000) && atClose === false, 'закрыли Protocol — мост закрыт вместе с окном');
    ok(pttBefore && pttAt && !pttAt.win && !pttAt.helper, 'и окошко рации с помощником — иначе спрятанное окошко держало бы Protocol запущенным (' + JSON.stringify(pttAt) + ')');
  } catch (e) { bad++; console.log('ОШИБКА', e && e.stack || e); }
  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nвсё прошло');
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  app.exit(bad ? 1 : 0);
});

// Голос персонажа (22.12.2026): экран «Голос персонажа», состояние, «Прослушать».
// Настоящий main.js, отдельная папка данных и пустая папка распознавания. Модель Silero здесь не грузится
// (она выполняет свой код при загрузке) — озвучку подменяет короткий синтетический звук.
// Запуск: npm run test:persona (невидимый рабочий стол, tools/quiet.js); SHOT=<папка> — снимки окна.
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
{ const held = new Set();
  globalShortcut.register = (a) => { if (held.has(a)) return false; held.add(a); return true; };
  globalShortcut.unregister = (a) => { held.delete(a); };
  globalShortcut.unregisterAll = () => held.clear();
  globalShortcut.isRegistered = (a) => held.has(a); }
const UD = path.join(os.tmpdir(), 'protocol_persona_' + Date.now());
const BC = path.join(UD, 'Bodycam');
fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), JSON.stringify({ autoUpdate: false, stats: false }));
process.env.PROTOCOL_USER_DATA = UD;
process.env.PROTOCOL_BODYCAM_DIR = BC;
delete process.env.PROTOCOL_VOICE_ENV;
const MJ = require(path.join(__dirname, '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 180000);
const SHOT = process.env.SHOT;
const win = (re) => BrowserWindow.getAllWindows().find((w) => re.test(w.webContents.getURL()));

// WAV 48 кГц, моно, 0,6 с тона — вместо голоса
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
    await main.loadFile(path.join(__dirname, '..', 'lumen.html')); await wait(2500);
    const ui = (c) => main.webContents.executeJavaScript(c);
    const gone = async (q) => { for (let i = 0; i < 30 && !(await ui(`!document.querySelector('${q}')`)); i++) await wait(100); };   // на невидимом столе рисование запаздывает
    const shot = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); try { fs.writeFileSync(path.join(SHOT, name + '.png'), (await main.webContents.capturePage()).toPNG()); } catch (e) { console.log('  (снимок ' + name + ' не вышел)'); } };
    const invoke = (ch, arg) => ui('window.winAPI.' + ch + '(' + (arg ? JSON.stringify(arg) : '') + ')');

    console.log('главный процесс (голоса не скачаны):');
    const st = await invoke('personaStatus');
    ok(st.supported && !st.ready && st.lacks === 'python' && st.dl > 200 * 1048576 && st.speakers.length === 5,
      'состояние: не скачано, скачать ' + (st.dl / 1048576).toFixed(0) + ' МБ, голосов в списке ' + st.speakers.length + ', на диске ~' + (st.disk / 1048576).toFixed(0) + ' МБ');
    ok(/CC BY-NC-SA/.test(st.license), 'лицензия голосов видна: ' + st.license);
    const L = st.live || {};
    ok(L.supported && !L.ready && L.lacks === 'python' && L.dl > 2 * 1073741824 && L.dl < 3.5 * 1073741824 && L.disk > L.dl && /Apache-2\.0/.test(L.license),
      '«Живой»: не стоит, скачать ' + (L.dl / 1073741824).toFixed(2) + ' ГБ, на диске ~' + (L.disk / 1073741824).toFixed(1) + ' ГБ, лицензия ' + L.license);
    const say0 = await invoke('personaSay', { text: 'Проверка', speaker: 'aidar' });
    ok(say0 && !say0.ok && say0.need, 'озвучка без голосов — понятный отказ: ' + (say0 && say0.error));
    const bad1 = await invoke('personaSay', { text: 'Проверка', speaker: '../x' });
    ok(bad1 && !bad1.ok && /голоса/.test(bad1.error), 'чужое имя голоса не пропускается');
    const bad2 = await invoke('personaSay', { text: '   ', speaker: 'aidar' });
    // «Живой» (22.12.2026): голос — образец; чужое имя и путь не пропускаются
    const lb = await invoke('personaSay', { text: 'Проверка', engine: 'live', voice: '../../x' });
    ok(lb && !lb.ok && /голоса/.test(lb.error), '«Живой»: чужое имя голоса не пропускается: ' + (lb && lb.error));
    const ln = await invoke('personaSay', { text: 'Проверка', engine: 'live', voice: 'f20' });
    ok(ln && !ln.ok && ln.need && /Живой/.test(ln.error), '«Живой» не стоит — понятный отказ: ' + (ln && ln.error));
    const dn = await invoke('personaDesign', { instruct: 'низкий хриплый голос' });
    ok(dn && !dn.ok && dn.need, 'создать голос без «Живого» — отказ: ' + (dn && dn.error));
    const d0 = await invoke('personaDesign', { instruct: ' ' });
    ok(d0 && !d0.ok && /опишите/.test(d0.error), 'пустое описание — «опишите голос»');
    const sv = await invoke('personaVoiceSave', { token: 'нет-такого', name: 'x' });
    ok(sv && !sv.ok && /забыт/.test(sv.error), 'сохранить забытый вариант — отказ: ' + (sv && sv.error));
    ok(!(await invoke('personaVoiceRef', 'c../evil')).ok && !(await invoke('personaVoiceDel', 'cnope1')).ok, 'чужой голос — ни образца, ни удаления');
    // образец готового голоса лежит в app.asar — служба получает копию в userData/voices/preset
    const r22 = MJ._liveRef('f20');
    ok(r22 === path.join(UD, 'voices', 'preset', 'live_f20.ogg') && fs.readFileSync(r22).equals(fs.readFileSync(path.join(__dirname, '..', 'ui', 'voices', 'live_f20.ogg'))),
      'образец готового голоса — копией рядом со своими: ' + path.relative(UD, r22));
    fs.writeFileSync(r22, 'испорчено');
    ok(fs.readFileSync(MJ._liveRef('f20')).length > 1000, 'испорченная копия образца — заменяется');
    ok(MJ._liveRef('x22') === '' && MJ._liveRef('../f20') === '', 'неизвестный голос — пусто');
    // крика отдельным образцом нет (ломал голос, 24.12.2026): лишние знаки до модели не доходят, голос тот же
    ok(MJ._liveText('Стой!! Чего?!! Да ну??') === 'Стой! Чего?! Да ну?' && MJ._liveText('Руки вверх!') === 'Руки вверх!', '«!!» — тем же голосом, один знак');
    // кэш озвученного: не больше 12 фраз и 32 МБ; одна фраза одновременно — один запрос; ошибка не запоминается
    {
      const C = MJ._sayCache, SC = MJ._sayCached; C.clear();
      let calls = 0; const mk = (n) => () => { calls++; return Promise.resolve({ ok: true, wav: 'x'.repeat(n) }); };
      const [a1, a2] = await Promise.all([SC('k1', mk(10)), SC('k1', mk(10))]);
      ok(calls === 1 && a1 === a2, 'одна фраза одновременно — один запрос к службе');
      await SC('bad', () => Promise.resolve({ ok: false, error: 'x' }));
      ok(!C.has('bad'), 'неудачная озвучка не запоминается');
      for (let i = 0; i < 15; i++) await SC('s' + i, mk(100));
      ok(C.size === 12 && C.has('s14') && !C.has('k1'), 'не больше 12 фраз, старые уходят: ' + C.size);
      for (let i = 0; i < 5; i++) await SC('big' + i, mk(10 * 1024 * 1024));
      let bytes = 0; for (const v of C.values()) bytes += v.wav.length;
      ok(bytes <= 32 * 1024 * 1024 && C.has('big4') && !C.has('big0'), 'длинные фразы — не больше 32 МБ: ' + (bytes / 1048576).toFixed(0) + ' МБ, ' + C.size + ' шт.');
      calls = 0; await SC('big4', mk(1)); ok(calls === 0, 'повтор — из памяти, без службы');
      C.clear();
    }
    fs.writeFileSync(path.join(UD, 'voices', 'cgood1.wav'), Buffer.from(wav(1.2), 'base64'));
    fs.writeFileSync(path.join(UD, 'voices', 'voices.json'), JSON.stringify([{ id: 'cgood1', name: 'Дед', desc: 'хриплый', at: 1 }, { id: '../evil', name: 'x' }, { id: 'cmissing', name: 'нет файла' }, null]));
    const lv = MJ._liveVoices();
    ok(lv.length === 1 && lv[0].id === 'cgood1' && MJ._liveRef('cgood1') === path.join(UD, 'voices', 'cgood1.wav'), 'свои голоса: испорченные записи и без файла — отброшены');
    const ref1 = await invoke('personaVoiceRef', 'cgood1');
    ok(ref1 && ref1.ok && ref1.wav.length > 1000, 'образец своего голоса отдаётся сразу');
    ok(bad2 && !bad2.ok, 'пустая фраза — отказ');
    ok(!fs.existsSync(BC), 'вопросы о состоянии ничего не создают на диске');

    console.log('экран, голоса не скачаны:');
    ok((await ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)}).length")) === 0, 'по умолчанию Voice в боковой панели нет — включается в «Экспериментах»');
    await ui("localStorage.setItem('lumenVoiceExp','1'); 1"); main.webContents.reload(); await wait(2500);
    const nav = await ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)}).length");
    ok(nav === 1, 'пункт Voice в боковой панели');
    ok(await ui("(function(){var b=Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0];var e=b.querySelector('.exp');return !!e&&!b.querySelector('.beta')&&/исчезнуть/.test(e.title)})()"), 'у пункта — знак «Эксперимент», не BETA');
    await ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0].click(); 1"); await wait(700);
    // знакомство (22.12.2026): при первом заходе — окно; «Понятно» запоминается, «Как это работает» открывает снова
    const intro = await ui("(function(){var m=document.querySelector('.pvi');return m?m.textContent:''})()");
    ok(/Это эксперимент/.test(intro) && /измениться или исчезнуть/.test(intro) && /не главная цель Protocol/.test(intro), 'первый заход — окно знакомства: эксперимент, может исчезнуть, не главная цель');
    await shot('persona-intro');
    await ui("document.querySelector('.pvi .modalbody').scrollTop = 99999; 1"); await wait(150); await shot('persona-intro-end');
    ok(/«Быстрый» \(Silero\)/.test(intro) && /«Живой» \(Qwen3-TTS\)/.test(intro) && /около 3 ГБ видеопамяти/.test(intro) && /CABLE Output/.test(intro) && /не хранятся/.test(intro), 'в окне — обе модели, нагрузка, как в игру, что уходит в сеть');
    ok(await ui("/Voice/.test(document.querySelector('.pvtopbar .crumbs').textContent) && /Эксперимент/.test(document.querySelector('.pvtopbar .exp').textContent) && !document.querySelector('.pvtopbar .beta') && !!document.querySelector('.pvhero h1')"), 'заголовок страницы — Voice, «Эксперимент»');
    await ui("document.querySelector('.pvi .modalft .mbtn').click(); 1"); await gone('.pvi');
    ok(await ui("!document.querySelector('.pvi') && localStorage.getItem('lumenVoiceIntro') !== '1'"), '«Закрыть» — окно уходит, но знакомство не засчитано');
    await ui("document.querySelector('.pvhow').click(); 1"); await wait(200);
    ok(await ui("!!document.querySelector('.pvi')"), '«Как это работает» — окно снова');
    await ui("document.querySelector('.pvi .modalft .mbtn.pri').click(); 1"); await gone('.pvi');
    ok(await ui("!document.querySelector('.pvi') && localStorage.getItem('lumenVoiceIntro') === '1'"), '«Понятно» — окно уходит и больше само не открывается');
    // Protocol закрыли на странице Voice — при запуске она открывается сразу, и состояние спрашивается само (23.12.2026:
    // раньше — только по щелчку в меню, и страница вечно показывала «Проверяю…»)
    await wait(300); main.webContents.reload(); await wait(3000);
    ok(await ui("!!document.querySelector('.pvtopbar') && !!document.querySelector('.pvopt') && !/Проверяю/.test(document.querySelector('.pvp').textContent)"), 'перезапуск в разделе Voice — страница загрузилась, не «Проверяю…»');
    // выбор модели до установки: «Живой» (Qwen3) и «Быстрый» (Silero), по пять образцов
    main.webContents.setAudioMuted(true);   // образцы звучат по-настоящему — не в колонки человека
    const opts = await ui("Array.from(document.querySelectorAll('.pvopt')).map(function(o){return o.className.replace('pvopt ','') + ':' + o.querySelectorAll('.pvvr').length}).join(',')");
    ok(opts === 'live:5,fast:5', 'две карточки, по пять образцов: ' + opts);
    const fastNames = await ui("Array.from(document.querySelectorAll('.pvopt.fast .pvvn b')).map(function(b){return b.textContent}).join(',')");
    ok(fastNames === 'Ксеня,Евгений,Бая,Айдар,Ксения', 'у «Быстрого» — голоса Silero парами к живым: ' + fastNames);
    ok(/бесконечно/.test(await ui("document.querySelector('.pvopt.live .pvinf').textContent")), 'у «Живого» сказано, что голосов бесконечно');
    const heads = await ui("[document.querySelector('.pvopt.live .pvnum').textContent, document.querySelector('.pvopt.live .pvvlh').textContent, document.querySelector('.pvopt.fast .pvnum').textContent].join('|')");
    ok(/∞/.test(heads.split('|')[0]) && /5 примеров из ∞/.test(heads) && /^5/.test(heads.split('|')[2]), 'в заголовках: «∞ голосов», «5 примеров из ∞»; у «Быстрого» — «5 голосов»: ' + heads);
    const fastBtn = await ui("(function(){var b=document.querySelector('.pvopt.fast .pvobtn');return b?b.textContent+'|'+b.disabled:''})()");
    ok(/Установить «Быстрый»\|false/.test(fastBtn), 'кнопка «Установить «Быстрый»» доступна: ' + fastBtn);
    ok(/\d/.test(await ui("document.querySelector('.pvopt.fast .pvmeta').textContent")), 'у «Быстрого» видно, сколько скачать');
    const liveBtn = await ui("(function(){var b=document.querySelector('.pvopt.live .pvobtn');return b?b.textContent+'|'+b.disabled:''})()");
    ok(/Установить «Живой»\|false/.test(liveBtn), 'кнопка «Установить «Живой»» доступна: ' + liveBtn);
    const liveMeta = await ui("document.querySelector('.pvopt.live .pvmeta').textContent");
    ok(/\d,\d+ ГБ|\d ГБ/.test(liveMeta), 'у «Живого» видно настоящий объём скачивания: ' + liveMeta.replace(/\s+/g, ' ').trim());
    // образцы — настоящие файлы ui/voices: играют, один за раз, второй щелчок — стоп
    await ui("document.querySelectorAll('.pvopt.live .pvvr')[0].click(); 1"); await wait(600);
    ok(await ui("document.querySelectorAll('.pvopt.live .pvvr')[0].classList.contains('on') && !!document.querySelector('.pveq')"), 'образец «Живого» звучит (файл открылся)');
    await shot('persona-pick');
    await ui("document.querySelectorAll('.pvopt.fast .pvvr')[2].click(); 1"); await wait(600);
    ok(await ui("document.querySelectorAll('.pvvr.on').length") === 1 && await ui("document.querySelectorAll('.pvopt.fast .pvvr')[2].classList.contains('on')"), 'щелчок по другому — звучит только он');
    await ui("document.querySelectorAll('.pvopt.fast .pvvr')[2].click(); 1"); await wait(150);
    ok(await ui("document.querySelectorAll('.pvvr.on').length") === 0, 'второй щелчок — стоп');
    const files = fs.readdirSync(path.join(__dirname, '..', 'ui', 'voices')).filter((f) => /\.ogg$/.test(f)).length;
    ok(files === 10, 'все 10 образцов на месте: ' + files);
    ok(!/pvwarn/.test(await ui("document.querySelector('.pvopt.live').innerHTML")) || st.gpu.nvidia !== true, 'с NVIDIA предупреждения нет');
    // без NVIDIA — предупреждение «не проверено»
    ipcMain.removeHandler('persona-status');
    ipcMain.handle('persona-status', async () => Object.assign({}, st, { gpu: { nvidia: false } }));
    await ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0].click(); 1"); await wait(700);
    const warn = await ui("(function(){var w=document.querySelector('.pvopt.live .pvcap');return w?w.textContent:''})()");
    const capCut = () => ui("(function(){var p=document.querySelector('.pvopt.live .pvcap');return p.scrollWidth-p.clientWidth})()");
    ok((await capCut()) <= 0, 'подпись без NVIDIA помещается целиком');
    ok(/Без NVIDIA/.test(warn) && /проверен мало/.test(warn), 'без NVIDIA — честная подпись: ' + warn.slice(0, 80));
    ok(!(await ui("!!document.querySelector('.pvopt.fast .pvwarn')")), 'у «Быстрого» предупреждения нет');
    await shot('persona-pick-nogpu');
    if (SHOT) {
      await ui("document.querySelector('.pvopt.live .pvof').scrollIntoView({block:'end'}); 1"); await wait(800);
      await shot('persona-pick-bottom');
      await ui("document.documentElement.setAttribute('data-theme','light'); 1"); await wait(500);
      await shot('persona-pick-light');
      await ui("document.documentElement.setAttribute('data-theme','dark'); 1"); await wait(300);
    }
    // «Установить «Быстрый»» — без «живого» движка
    let instArg = 'нет';
    ipcMain.removeHandler('persona-install');
    ipcMain.handle('persona-install', async (e, o) => { instArg = JSON.stringify(o); return { ok: false, error: 'проверка' }; });
    await ui("document.querySelector('.pvopt.fast .pvobtn').click(); 1"); await wait(300);
    ok(instArg === '{}', '«Установить «Быстрый»» ставит Silero: ' + instArg);
    await wait(300);
    await ui("document.querySelector('.pvopt.live .pvobtn').click(); 1"); await wait(300);
    ok(instArg === '{"engine":"live"}', '«Установить «Живой»» — с движком live: ' + instArg);
    // мало места — «Живой» не ставится, «Быстрый» можно
    ipcMain.removeHandler('persona-status');
    ipcMain.handle('persona-status', async () => Object.assign({}, st, { live: Object.assign({}, st.live, { free: 2 * 1073741824 }) }));
    await ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0].click(); 1"); await wait(700);
    const shortL = await ui("(function(){var b=document.querySelector('.pvopt.live .pvobtn');return b.disabled+'|'+document.querySelector('.pvopt.live .pvof').textContent+'|'+document.querySelector('.pvopt.fast .pvobtn').disabled})()");
    ok(/^true\|.*мало места.*\|false$/.test(shortL), 'мало места для «Живого» — его кнопка погашена, «Быстрый» доступен: ' + shortL);
    // стоит прежний «Живой» (PyTorch) — предложить обновить, место прежнего видно, само ничего не качается
    let dropArg = 'нет';
    const goVoice = async () => { await ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0].click(); 1"); await wait(700); };
    const oldLive = Object.assign({}, st.live, { old: true, ready: false, bytes: 10 * 1073741824 });
    ipcMain.removeHandler('persona-status');
    ipcMain.handle('persona-status', async () => Object.assign({}, st, { live: oldLive }));
    instArg = 'нет';
    await goVoice();
    const od = await ui("(function(){var c=document.querySelector('.pvopt.live');return c.querySelector('.pvobtn').textContent+'|'+c.querySelector('.pvcap').textContent+'|'+c.querySelector('.pvof').textContent})()");
    ok(/^Обновить «Живой»\|.*легче и быстрее.*\|.*Удалить · 10,0 ГБ/.test(od) && instArg === 'нет', 'прежний «Живой» — «Обновить» и «Удалить», само не качается: ' + od);
    ok((await capCut()) <= 0, 'подпись об обновлении помещается целиком');
    await wait(300); await shot('_'); await shot('persona-pick-old');
    await ui("document.querySelector('.pvopt.live .pvobtn').click(); 1"); await wait(300);
    ok(instArg === '{"engine":"live"}', '«Обновить «Живой»» — та же установка: ' + instArg);
    ipcMain.removeHandler('persona-status');
    ipcMain.handle('persona-status', async () => Object.assign({}, st, { ready: true, lacks: '', live: oldLive }));
    await goVoice();
    const oc = await ui("(function(){var c=Array.from(document.querySelectorAll('.pvrow')).filter(function(x){return /обновился/.test(x.textContent)})[0];return c?c.textContent:''})()");
    ok(/«Живой» обновился/.test(oc), 'стоит «Быстрый» и прежний «Живой» — на странице карточка об обновлении: ' + oc.slice(0, 120));
    await wait(300); await shot('_'); await shot('persona-main-old');
    // «Живой» стоит — «Установлен» и «Убрать» вторым нажатием
    ipcMain.removeHandler('persona-status');
    ipcMain.handle('persona-status', async () => Object.assign({}, st, { live: Object.assign({}, st.live, { ready: true, lacks: '', dl: 0, bytes: 8 * 1073741824 }) }));
    ipcMain.removeHandler('persona-drop');
    ipcMain.handle('persona-drop', async (e, o) => { dropArg = JSON.stringify(o); return { ok: true, freed: 8 * 1073741824 }; });
    await ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0].click(); 1"); await wait(700);
    ok(!(await ui("!!document.querySelector('.pvpick')")) && await ui("!!document.querySelector('.pveng')"), '«Живой» стоит — страница сразу с голосами, не с выбором');
    await ui("document.querySelector('.pvtopbar .pvmodels').click(); 1"); await wait(400);
    ok(await ui("!!document.querySelector('.pvpick') && !!document.querySelector('.pvback')"), '«Модели голоса» — снова выбор, с «К голосам»');
    const lr = await ui("(function(){var c=document.querySelector('.pvopt.live');return !!c.querySelector('.pvok')+'|'+!c.querySelector('.pvobtn')+'|'+c.querySelector('.pvmeta').textContent})()");
    ok(/^true\|true\|.*8,0 ГБ/.test(lr), '«Живой» стоит — «Установлен», кнопки установки нет, на диске 8,0 ГБ: ' + lr.replace(/\s+/g, ' '));
    await shot('persona-pick-liveready');
    await ui("document.querySelector('.pvopt.live .pvof .bcbtn').click(); 1"); await wait(200);
    ok(dropArg === 'нет' && /Точно удалить/.test(await ui("document.querySelector('.pvopt.live .pvof .bcbtn').textContent")), 'первое нажатие «Удалить» — только переспрашивает');
    await ui("document.querySelector('.pvopt.live .pvof .bcbtn').click(); 1"); await wait(400);
    ok(dropArg === '{"engine":"live"}', 'второе — убирает именно «Живой»: ' + dropArg);

    await ui("document.querySelector('.pvback').click(); 1"); await wait(300);
    ok(!(await ui("!!document.querySelector('.pvpick')")), '«К голосам» — обратно к голосам');

    console.log('экран, «Живой» стоит (озвучка и создание голоса подменены):');
    let liveSt = Object.assign({}, st, { live: Object.assign({}, st.live, { ready: true, lacks: '', dl: 0, bytes: 10 * 1073741824, voices: [{ id: 'cgood1', name: 'Дед', desc: 'хриплый', at: 1 }] }) });
    const lsaid = [], designs = [];
    let saved = null, deleted = null;
    ipcMain.removeHandler('persona-status');
    ipcMain.handle('persona-status', async () => liveSt);
    ipcMain.removeHandler('persona-say');
    ipcMain.handle('persona-say', async (e, o) => { lsaid.push(o); await wait(200); return { ok: true, sec: 0.6, sr: 48000, wav: wav(0.6) }; });
    ipcMain.removeHandler('persona-design');
    ipcMain.handle('persona-design', async (e, o) => { designs.push(o); await wait(300); return { ok: true, token: 'tok' + designs.length, sec: 1, wav: wav(0.8) }; });
    ipcMain.removeHandler('persona-voice-save');
    ipcMain.handle('persona-voice-save', async (e, o) => { saved = o; const v = liveSt.live.voices.concat([{ id: 'cnew22', name: o.name, desc: 'описание', at: 2 }]); liveSt = Object.assign({}, liveSt, { live: Object.assign({}, liveSt.live, { voices: v }) }); return { ok: true, id: 'cnew22', voices: v }; });
    ipcMain.removeHandler('persona-voice-del');
    ipcMain.handle('persona-voice-del', async (e, id) => { deleted = id; const v = liveSt.live.voices.filter((x) => x.id !== id); liveSt = Object.assign({}, liveSt, { live: Object.assign({}, liveSt.live, { voices: v }) }); return { ok: true, voices: v }; });
    await ui("localStorage.removeItem('lumenPersona'); 1");
    main.webContents.reload(); await wait(2800);
    await ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0].click(); 1"); await wait(700);
    const lcards = await ui("Array.from(document.querySelectorAll('.pvgrid .pvc .pvn b')).map(function(b){return b.textContent}).join(',')");
    ok(lcards === 'Алина, 20,Витёк, 20,Вика, 25,Михалыч, 60,Тёмка, 15,Дед,Свой голос', 'пять готовых голосов, свой и «Свой голос»: ' + lcards);
    ok(await ui("!!document.querySelector('.pvengn') && !document.querySelector('.pveng .pvseg')"), 'стоит только «Живой» — без переключателя моделей');
    if (SHOT) {
      await ui("var m=document.querySelector('.main'); if (m) m.scrollTop = 0; 1"); await wait(400); await shot('persona-live-top');
      await ui("document.documentElement.setAttribute('data-theme','light'); 1"); await wait(500); await shot('persona-live-top-light');
      await ui("document.documentElement.setAttribute('data-theme','dark'); 1"); await wait(300);
    }
    ok(await ui("document.querySelector('.pvc.on .pvn b').textContent") === 'Алина, 20', 'по умолчанию — первый готовый голос');
    ok(!(await ui("Array.from(document.querySelectorAll('.pvset .pvl')).some(function(x){return /Скорость|Высота/.test(x.textContent)})")), 'у «Живого» нет скорости и высоты — подачу задаёт фраза');
    await ui("document.querySelectorAll('.pvgrid .pvc')[2].click(); 1"); await wait(200);
    const lcfg = JSON.parse(await ui("localStorage.getItem('lumenPersona')"));
    ok(lcfg.lvoice === 'f25' && lcfg.eng === 'live' && lcfg.voice === 'eugene', 'выбор «Живого» голоса запоминается отдельно, Alt+Q узнаёт модель: ' + JSON.stringify({ lvoice: lcfg.lvoice, eng: lcfg.eng }));
    lsaid.length = 0;
    await ui("document.querySelectorAll('.pvgrid .pvc')[0].querySelector('.pvplay').click(); 1"); await wait(300);
    ok(lsaid.length === 0, '«Прослушать» у готового — его записанный образец, без озвучки');
    await ui("document.querySelectorAll('.pvgrid .pvc')[0].querySelector('.pvplay').click(); 1"); await wait(100);
    await ui("document.querySelectorAll('.pvgrid .pvc')[5].querySelector('.pvplay').click(); 1"); await wait(500);
    ok(lsaid.length === 0 && /Стоп/.test(await ui("document.querySelectorAll('.pvgrid .pvc')[5].querySelector('.pvplay').textContent")), 'свой голос — его образец звучит сразу');
    await wait(1300);
    await ui("(function(){var a=document.querySelector('.pvsay .pvin');a.focus();a.setSelectionRange(a.value.length,a.value.length);return 1})()"); await wait(100);
    main.webContents.insertText('Документы в бардачке'); await wait(150);
    await ui("document.querySelector('.pvsay .bcbtn').click(); 1"); await wait(500);
    ok(lsaid.length === 1 && lsaid[0].engine === 'live' && lsaid[0].voice === 'f25' && lsaid[0].text === 'Документы в бардачке' && !lsaid[0].speaker,
      'своя фраза — «Живым» голосом f25: ' + JSON.stringify(lsaid[0]));
    await wait(800);
    const pvv = () => ui("document.querySelector('.pvsay .pvin').value");
    // ни кнопки «Крик», ни обещания крика в подсказке
    await ui("(function(){var a=document.querySelector('.pvsay .pvin');a.focus();a.setSelectionRange(a.value.length,a.value.length);return 1})()"); await wait(100);
    main.webContents.insertText('!!'); for (let i = 0; i < 30 && !/!!$/.test(await pvv()); i++) await wait(100);
    ok((await pvv()) === 'Документы в бардачке!!' && (await ui("!document.querySelector('.pvshout') && !/Крик/.test(document.querySelector('.pvsay').textContent) && /Пишите грамотно/.test(document.querySelector('.pvstage .pvhint').textContent) && !/крик/i.test(document.querySelector('.pvstage .pvhint').textContent)")), 'крика нет ни кнопкой, ни в подсказке; подсказка: писать грамотно (' + (await pvv()) + ')');
    await shot('persona-live-shout');
    // свой голос: описание → «Создать» → «Другой вариант» → имя → «Сохранить»
    await ui("document.querySelector('.pvadd').click(); 1"); await wait(300);
    ok(await ui("!!document.querySelector('.pvdz') && !document.querySelector('.pvadd')") && /бесконечно/.test(await ui("document.querySelector('.pvdz').textContent")), '«Свой голос» открывает карточку создания');
    ok(await ui("document.querySelector('.pvdz .bcbtn.pri').disabled"), 'без описания «Создать» погашена');
    await ui("document.querySelector('.pvdzex button').click(); 1"); await wait(200);
    ok(/Пожилой мужчина/.test(await ui("document.querySelector('.pvdzt').value")) && !(await ui("document.querySelector('.pvdz .bcbtn.pri').disabled")), 'пример описания — щелчком в поле');
    await shot('persona-live-design');
    await ui("document.querySelector('.pvdz .bcbtn.pri').click(); 1"); await wait(80);
    ok(/Создаю/.test(await ui("document.querySelector('.pvdz .bcbtn.pri').textContent")), 'создаётся — «Создаю голос…»');
    await wait(700);
    ok(designs.length === 1 && designs[0].seed === 1 && /Пожилой/.test(designs[0].instruct) && /Другой вариант/.test(await ui("document.querySelector('.pvdz .bcbtn.pri').textContent")) && await ui("!!document.querySelector('.pvdzsave')"),
      'голос создан: звучит, «Другой вариант» и поле имени');
    await ui("document.querySelector('.pvdz .bcbtn.pri').click(); 1"); await wait(700);
    ok(designs.length === 2 && designs[1].seed === 2 && designs[1].instruct === designs[0].instruct, '«Другой вариант» — то же описание, другое зерно');
    await ui("document.querySelector('.pvdzsave .pvinp').focus(); 1");
    main.webContents.insertText('Шериф'); await wait(150);
    await shot('persona-live-design-done');
    await ui("document.querySelector('.pvdzsave .bcbtn').click(); 1"); await wait(500);
    ok(saved && saved.token === 'tok2' && saved.name === 'Шериф', 'сохраняется последний вариант с именем: ' + JSON.stringify(saved));
    ok(await ui("document.querySelector('.pvc.on .pvn b').textContent") === 'Шериф' && !(await ui("!!document.querySelector('.pvdz')")), 'сохранённый голос — в списке и выбран, карточка закрыта');
    await shot('persona-live');
    // удалить свой — вторым нажатием; был выбран — снова первый готовый
    const delBtn = "Array.from(document.querySelectorAll('.pvgrid .pvc')).filter(function(c){return /Шериф/.test(c.textContent)})[0].querySelector('.pvdel')";
    await ui(delBtn + ".click(); 1"); await wait(150);
    ok(deleted === null && /Удалить\?/.test(await ui(delBtn + ".textContent")), 'первое нажатие — «Удалить?»');
    await ui(delBtn + ".click(); 1"); await wait(400);
    ok(deleted === 'cnew22' && await ui("document.querySelector('.pvc.on .pvn b').textContent") === 'Алина, 20', 'второе — удалён; выбран был он — снова первый готовый');
    // стоят обе модели — переключатель; «Быстрый» говорит своими голосами
    liveSt = Object.assign({}, liveSt, { ready: true, lacks: '', bytes: 912 * 1048576, env: true });
    main.webContents.reload(); await wait(2800);
    await ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0].click(); 1"); await wait(700);
    ok(await ui("document.querySelector('.pveng .pvseg button.on').textContent") === 'Живой', 'стоят обе — переключатель, по умолчанию «Живой»');
    await shot('persona-both');
    await ui("document.querySelectorAll('.pveng .pvseg button')[1].click(); 1"); await wait(300);
    ok(await ui("document.querySelector('.pvc.on .pvn b').textContent") === 'Евгений' && JSON.parse(await ui("localStorage.getItem('lumenPersona')")).eng === 'fast', '«Быстрый» — его голоса, Alt+Q узнаёт');
    await ui("document.querySelectorAll('.pveng .pvseg button')[0].click(); 1"); await wait(300);
    ok(await ui("document.querySelector('.pvc.on .pvn b').textContent") === 'Алина, 20', 'обратно на «Живой» — его голос на месте');
    // Alt+Q — своя модель: по умолчанию «Быстрый», «Живой» — с предупреждением о задержке в игре
    const aq = () => ui("(function(){var o=JSON.parse(localStorage.getItem('lumenPersona'));var a=document.querySelector('.pvaq');return o.eng+'|'+(a?a.querySelector('.pvseg button.on').textContent:'')+'|'+!!(a&&a.querySelector('.pvaqw'))})()");
    ok(await aq() === 'fast|Быстрый|false', 'страница на «Живом», а Alt+Q по умолчанию — «Быстрым», без предупреждения: ' + await aq());
    await ui("document.querySelectorAll('.pvaq .pvseg button')[1].click(); 1"); await wait(300);
    ok(await aq() === 'live|Живой|true' && /делит видеокарту/.test(await ui("document.querySelector('.pvaqw').textContent")), 'Alt+Q «Живым» — предупреждение о видеокарте: ' + await aq());
    await ui("document.querySelectorAll('.pvaq .pvseg button')[0].click(); 1"); await wait(300);
    await ui("localStorage.setItem('lumenPersona', JSON.stringify({ engine: 'live', lvoice: 'cgone99' })); 1");
    main.webContents.reload(); await wait(2800);
    await ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0].click(); 1"); await wait(700);
    ok(await ui("document.querySelector('.pvc.on .pvn b').textContent") === 'Алина, 20', 'выбранного своего голоса больше нет — первый готовый');
    await ui("localStorage.removeItem('lumenPersona'); 1");

    console.log('экран, голоса есть (озвучка подменена):');
    const said = [];
    ipcMain.removeHandler('persona-status');
    ipcMain.handle('persona-status', async () => Object.assign({}, st, { ready: true, lacks: '', bytes: 912 * 1048576, env: true, live: Object.assign({}, st.live, { ready: false }) }));
    ipcMain.removeHandler('persona-say');
    ipcMain.handle('persona-say', async (e, o) => { said.push(o); await wait(250); return { ok: true, sec: 0.6, sr: 48000, wav: wav(0.6) }; });
    ipcMain.removeHandler('persona-warm');
    let warmed = 0;
    ipcMain.handle('persona-warm', async () => { warmed++; return { ok: true }; });
    await ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0].click(); 1"); await wait(700);
    const cards = await ui("Array.from(document.querySelectorAll('.pvc .pvn b')).map(function(b){return b.textContent}).join(',')");
    ok(cards === 'Евгений,Айдар,Бая,Ксения,Ксеня', 'пять голосов: ' + cards);
    ok(await ui("document.querySelector('.pvc.on .pvn b').textContent") === 'Евгений', 'по умолчанию выбран Евгений');
    await ui("document.querySelectorAll('.pvc')[3].click(); 1"); await wait(200);
    ok(await ui("document.querySelector('.pvc.on .pvn b').textContent") === 'Ксения' && JSON.parse(await ui("localStorage.getItem('lumenPersona')")).voice === 'kseniya',
      'щелчок по карточке выбирает голос и запоминает');
    await ui("document.querySelectorAll('.pvc')[1].querySelector('.pvplay').click(); 1"); await wait(80);
    ok(await ui("!!document.querySelectorAll('.pvc')[1].querySelector('.pvspin')") && await ui("document.querySelector('.pvc.on .pvn b').textContent") === 'Ксения',
      '«Прослушать» — крутилка, выбор голоса не меняется');
    await wait(400);
    ok(said.length === 1 && said[0].speaker === 'aidar' && /командир/.test(said[0].text), 'озвучена своя фраза Айдара: ' + (said[0] && said[0].text));
    ok(/Стоп/.test(await ui("document.querySelectorAll('.pvc')[1].querySelector('.pvplay').textContent")), 'звучит — кнопка «Стоп»');
    await shot('persona-voices');
    await wait(900);
    ok(/Прослушать/.test(await ui("document.querySelectorAll('.pvc')[1].querySelector('.pvplay').textContent")), 'кончилось — снова «Прослушать»');
    await ui("document.querySelectorAll('.pvc')[0].querySelector('.pvplay').click(); 1"); await wait(500);
    await ui("document.querySelectorAll('.pvc')[0].querySelector('.pvplay').click(); 1"); await wait(100);
    ok(/Прослушать/.test(await ui("document.querySelectorAll('.pvc')[0].querySelector('.pvplay').textContent")), '«Стоп» останавливает');
    // быстрые щелчки по двум голосам: звучит только последний
    said.length = 0;
    await ui("document.querySelectorAll('.pvc')[2].querySelector('.pvplay').click(); document.querySelectorAll('.pvc')[4].querySelector('.pvplay').click(); 1"); await wait(500);
    const playing = await ui("Array.from(document.querySelectorAll('.pvplay')).filter(function(b){return /Стоп/.test(b.textContent)}).length");
    ok(said.length === 2 && playing === 1 && /Стоп/.test(await ui("document.querySelectorAll('.pvc')[4].querySelector('.pvplay').textContent")), 'два щелчка подряд — звучит только последний');
    await wait(800);

    await ui("Array.from(document.querySelectorAll('.pvseg')[0].children).filter(function(b){return /Быстрее/.test(b.textContent)})[0].click(); Array.from(document.querySelectorAll('.pvseg')[1].children).filter(function(b){return /Ниже/.test(b.textContent)})[0].click(); 1"); await wait(200);
    const ta = "document.querySelector('.pvin')";
    await ui(ta + ".focus(); 1"); await wait(150);
    ok(warmed >= 1, 'поле фразы в фокусе — служба прогревается заранее');
    said.length = 0;
    main.webContents.insertText('Руки на руль'); await wait(150);
    await ui("document.querySelector('.pvsay .bcbtn').click(); 1"); await wait(500);
    ok(said.length === 1 && said[0].text === 'Руки на руль' && said[0].speaker === 'kseniya' && said[0].rate === 'fast' && said[0].pitch === 'low',
      'своя фраза — выбранным голосом, скоростью и высотой: ' + JSON.stringify(said[0]));
    await wait(800);
    main.webContents.reload(); await wait(2800);
    const cfg = JSON.parse(await ui("localStorage.getItem('lumenPersona')"));
    ok(cfg.voice === 'kseniya' && cfg.rate === 'fast' && cfg.pitch === 'low', 'после перезапуска выбор на месте');
    await ui("localStorage.setItem('lumenPersona', JSON.stringify({voice:'evil', rate:'warp', pitch:'x'})); 1");
    main.webContents.reload(); await wait(2800);
    await ui("Array.from(document.querySelectorAll('.navitem')).filter(function(b){return /^\\s*Voice/.test(b.textContent)})[0].click(); 1"); await wait(600);
    ok(await ui("document.querySelector('.pvc.on .pvn b').textContent") === 'Евгений', 'испорченная запись — значения по умолчанию');
    console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nVoice: всё в порядке');
  } catch (e) { bad++; console.log('ОШИБКА ' + (e && e.stack || e)); }
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  app.exit(bad ? 1 : 0);
});

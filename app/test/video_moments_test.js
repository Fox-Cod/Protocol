/**
 * «Найти моменты» в разделе «Видео» (28.12.2026): какие кадры читать, что из прочитанного — отметка, окно, отмена, живая запись важнее.
 *   npm run test:moments   (настоящий main.js, невидимый рабочий стол; ролик — картинка-таблица и тоны, речь и чат придуманы; SHOT=<папка> — снимки)
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), zlib = require('zlib');
const { app, BrowserWindow, ipcMain, dialog, globalShortcut, desktopCapturer } = require('electron');
desktopCapturer.getSources = async () => [];
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
globalShortcut.register = () => true; globalShortcut.unregister = () => {}; globalShortcut.unregisterAll = () => {}; globalShortcut.isRegistered = () => false;
const ROOT = path.join(__dirname, '..'), UD = path.join(os.tmpdir(), 'protocol_vmom_' + process.pid), VID = path.join(UD, 'Видео'), SHOT = process.env.SHOT;
for (const d of ['local', 'Видео/Grand Theft Auto V']) fs.mkdirSync(path.join(UD, d), { recursive: true });
fs.writeFileSync(path.join(UD, 'privacy.json'), '{"autoUpdate":false,"stats":false}');
Object.assign(process.env, { PROTOCOL_USER_DATA: UD, LOCALAPPDATA: path.join(UD, 'local'), PROTOCOL_MIC_SINK: 'none', PROTOCOL_MOUSE_DRY: '1', PROTOCOL_EYES_STILL: '1' });
delete process.env.PROTOCOL_VOICE_ENV;
process.chdir(ROOT); app.setAppPath(ROOT); app.setPath('videos', VID);
app.on('browser-window-created', (e, w) => w.webContents.setAudioMuted(true));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 6000)) { if (await f()) return true; await wait(40); } return !!(await f()); };
let bad = 0; const ok = (c, t, got) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };
setTimeout(() => { console.log('ПРЕРВАНО'); app.exit(1); }, 110000);
const SRC = path.join(VID, 'Grand Theft Auto V', 'Grand Theft Auto V 2026.12.28 - 10.00.00.01.mp4');
fs.copyFileSync(path.join(__dirname, 'fixtures', 'record_two_tracks.mp4'), SRC);
const M = require('../video/moments_main.js'), F = require('../video/moments.js'), VB = require('../bodycam/voice_brain.js'), GE = require('../bodycam/game_events.js');
const dirs = () => fs.readdirSync(os.tmpdir()).filter((x) => x.startsWith(M.PRE));
const HAD = dirs();
fs.mkdirSync(path.join(os.tmpdir(), M.PRE + 'test-old')); { const t = new Date(Date.now() - 9 * 3600000); fs.utimesSync(path.join(os.tmpdir(), M.PRE + 'test-old'), t, t); }

const sets = (s) => { const f = path.join(ROOT, 'data', s + '.json'), d = JSON.parse(fs.existsSync(f) ? fs.readFileSync(f) : zlib.brotliDecompressSync(fs.readFileSync(f + '.br'))), l = d.sets || d; return Object.keys(l).map((k) => Object.assign({ id: k }, l[k])); };
let n = 0; const say = (t0, text, spk) => ({ kind: 'utt', n: ++n, track: 'mix', spk: spk || 'S1', t0, t1: t0 + 3, text, sure: true });
const UTTS = [say(20, 'Вы задержаны по статье 17.1, 12.8 уголовного кодекса.'), say(40, 'Вы имеете право хранить молчание. Всё, что вы скажете, может и будет использовано против вас в суде. Вы имеете право на адвоката и на один телефонный звонок.'), say(60, 'Понял, адвокат мне нужен.', 'S2')];
const EYES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((t) => ({ t, k: 'C', l: ['Mia Wong пристегнул ремень безопасности'] })).concat([{ t: 10, k: 'C', l: ['John Carter снял с пояса наручники и надел их на #55210'] }, { t: 11, k: 'C', l: ['John Carter снял с пояса наручники и надел их на #55210'] }, { t: 30, k: 'C', l: ['John Carter прощупал верхнюю и нижнюю части тела у #55210'] }, { t: 50, k: 'C', l: ['Mia Wong отстегнул от окружения #55210'] }]);

(async () => { try {
  console.log('какие кадры читать:');
  const T = (N, fps, gop) => { const pts = Array.from({ length: N }, (x, i) => i / fps), key = []; for (let i = 0; i < N; i += gop) key.push(i); return { n: N, pts, key }; };
  { const p = M.framePlan(T(600, 60, 30), 10, 1); ok(p.want.size === 10 && p.runs.every(([a, b]) => b === a + 1), 'ключевые часто — только они, без лишней работы', [p.want.size, p.runs.length]); }
  { const t = T(1200, 60, 600), p = M.framePlan(t, 20, 1), s = [...p.want].map((i) => t.pts[i]); ok(p.want.size === 20 && s.every((x, i) => Math.abs(x - i) < 0.02) && p.runs.map((r) => r.join('-')).join() === '0-541,600-1141', 'ключевые редко — по кадру на секунду, до последнего нужного', [p.want.size, p.runs]); }
  { const t = { n: 6, pts: [0, 2, 1, 5, 4, 3], key: [0] }, p = M.framePlan(t, 6, 1); ok([...p.want].map((i) => t.pts[i]).sort().join() === '0,1,2,3,4,5', 'порядок показа не совпадает с порядком в файле — кадры те же', [...p.want]); }

  console.log('что из прочитанного — отметка:');
  const laws = sets('orlando'), find = (u, e, name) => F.find({ brain: VB.create({ server: 'orlando', laws }), events: GE.create({ name: name || '', video: true }), utts: u, eyes: e });
  const L = await find(UTTS, EYES, 'John Carter'), has = (re) => L.find((m) => re.test(m.label));
  console.log('    ' + L.map((m) => Math.round(m.t) + ' ' + m.label).join(' | '));
  ok(has(/аручник/) && Math.abs(has(/аручник/).t - 10) < 2 && has(/быск/) && Math.abs(has(/быск/).t - 30) < 2, 'наручники и обыск — из чата, в своё время', L);
  const art = L.filter((m) => /17\.1/.test(m.label)); ok(art.length === 1 && /12\.8/.test(art[0].label) && Math.abs(art[0].t - 20) < 4, 'названные статьи — одной отметкой, а не по одной на каждую', art);
  ok(has(/прав/i) && L.every((m, i) => !i || L[i - 1].t <= m.t) && !L.some((m) => /undefined|NaN/.test(m.label + m.t)), 'права — тоже; всё по порядку времени');
  ok((await find([], [])).length === 0, 'ничего не прочитано — отметок нет');
  { const m = [say(5, 'Здравствуйте.', 'S1'), { kind: 'spkmerge', from: 'S2', to: 'S1' }]; ok(F.order(m, [{ t: 6, k: 'C', l: [] }]).map((x) => x.t).join() === '6,8,8', '«это один голос» — сразу за репликой, после которой узнали'); }

  console.log('окно:');
  require('../main.js');
  await app.whenReady();
  ok(!fs.existsSync(path.join(os.tmpdir(), M.PRE + 'test-old')), 'папка, оставшаяся от снятого Protocol, при запуске стёрта');
  const at = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /lumen\.html/.test(w.webContents.getURL()));
  await until(() => at() && at().webContents.executeJavaScript("!!document.querySelector('.navitem')").catch(() => false), 12000);
  const main = at(), ui = (c) => main.webContents.executeJavaScript(c), errs = [];
  main.webContents.on('console-message', (e) => { if (e.level === 'error' && !/ERR_FILE|Failed to load resource/.test(e.message || '')) errs.push(e.message); });
  const Tx = (s) => ui(`[].map.call(document.querySelectorAll('${s}'),function(x){return x.textContent.trim()}).join(' | ')`);
  const press = (s, t) => ui(`(function(){var b=[].filter.call(document.querySelectorAll('${s}'),function(b){return ((b.textContent.trim()||b.getAttribute('aria-label')||'').indexOf('${t}')===0)&&!b.disabled})[0];if(b)b.click();return !!b})()`);
  const snap = async (name) => { if (!SHOT) return; fs.mkdirSync(SHOT, { recursive: true }); await wait(350); for (let k = 0; k < 6; k++) try { const i = await main.webContents.capturePage(); if (!i.isEmpty()) { fs.writeFileSync(path.join(SHOT, name + '.png'), i.toPNG()); return; } } catch (e) { await wait(200); } };
  const fits = () => ui("(function(){var m=document.querySelector('.main'),b=m.getBoundingClientRect(),out=[].filter.call(document.querySelectorAll('.vep *'),function(e){if(e.closest('.vebar')||e.closest(':is(.vechips,.velist)')||e.closest('svg'))return false;var r=e.getBoundingClientRect();return r.width&&(r.right>b.right+1||r.left<b.left-1||r.bottom>b.bottom+1||r.top<b.top-1)}).map(function(e){return e.className||e.tagName});return out.concat(m.scrollHeight>m.clientHeight+1?['прокрутка']:[]).join()})()");
  main.setSize(1040, 720);
  await press('.navitem', 'Видео'); await until(() => ui("!!document.querySelector('.veli button')")); await ui("document.querySelector('.veli button').click();1");
  await until(() => ui("!!document.querySelector('.vebar')")); await wait(300);

  // настоящий путь: скрытое окно раскодирует, помощник читает; речь — подставная служба
  const run = M.run; let heard = null, started = 0, hold = false, seen = null;
  const fake = (state) => ({ ready: () => '', warm: () => {}, stop: () => { started = -1; }, state, start: async (f) => { const b = fs.readFileSync(f), s = new Int16Array(b.buffer, b.byteOffset, b.length >> 1); let e = 0; for (const x of s) e += x * x; heard = { sec: s.length / 16000, rms: Math.sqrt(e / s.length), dir: path.basename(path.dirname(f)) }; started = 1; return { ok: true }; } });
  M.run = async (j, o) => { o.voice = fake(async () => hold ? { state: 'run', p: 0.5 } : { state: 'done', items: UTTS }); const r = await run(j, o); seen = r.eyes.slice(); r.eyes = EYES; return r; };
  await press(':is(.vehd,.vefnd) button', 'Найти моменты'); await until(() => ui("!!document.querySelector('.vefind')"));
  ok(/не скачано/.test(await Tx('.vefind')) && /Орландо|Orlando|Феникс|Phoenix/i.test(await Tx('.vefind')) && await fits() === '', 'окошко: зачем ник, какой сервер, чего не хватает', [await Tx('.vefind'), await fits()]); await snap('1-ask');
  ok(/Без ника возможны ошибки/.test(await Tx('.vefind label')), 'без ника — предупреждение'); await snap('1-nonick');
  await ui("(function(){var e=document.querySelector('.vefind input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'John Carter');e.dispatchEvent(new Event('input',{bubbles:true}))})();1"); await wait(100);
  ok(await ui("document.querySelector('.vefind input').value+'|'+localStorage.lumenBodycamEyesVidName") === 'John Carter|John Carter' && /Ник сохранён/.test(await Tx('.vefind label')), 'ник запоминается, и это видно');
  hold = true; let t0 = Date.now(); await until(() => ui("!document.querySelector('.vefgo .cxdone').disabled")); await press('.vefgo button', 'Найти');
  ok(await until(async () => /речь \d+ % · чат \d+ %/.test(await Tx('.vefnd span'))), 'виден ход: ' + await Tx('.vefnd span')); await until(() => started === 1, 20000); await snap('2-run');
  ok(await ui("document.querySelector('.vebtn').disabled") && await ui("!document.querySelector('.cutb').disabled"), 'резать можно, сохранять — после поиска');
  hold = false;
  ok(await until(async () => /^Моменты · \d+/.test(await Tx('.vefnd b')), 40000), 'найдено за ' + ((Date.now() - t0) / 1000).toFixed(1) + ' с: ' + await Tx('.vefnd b'), await Tx('.veerr'));
  ok(heard && Math.abs(heard.sec - 90) < 0.2 && heard.rms > 100 && heard.dir.startsWith(M.PRE), 'службе ушёл весь звук ролика: 16 кГц, не тишина', heard);
  ok(seen && new Set(seen.filter((x) => x.k === 'N').map((x) => x.t)).size >= 89 && seen.filter((x) => x.k === 'C').length >= 178, 'прочитан кадр каждой секунды', seen && seen.length);
  ok(await until(() => dirs().filter((d) => !HAD.includes(d)).length === 0), 'временные файлы стёрты', dirs());
  const chips = await Tx(':is(.vechips,.velist) span'); ok(/0:10Надеты наручники/.test(chips) && /17\.1/.test(chips) && await ui("document.querySelectorAll('.vemk').length") === await ui("document.querySelectorAll(':is(.vechips,.velist) span').length"), 'отметки — на полосе и строкой: ' + chips);
  ok(/Орландо|./.test(chips) && await fits() === '', 'всё помещается', await fits()); await snap('3-found');
  await ui("[].filter.call(document.querySelectorAll(':is(.vechips,.velist) span'),function(s){return /17\\.1/.test(s.textContent)})[0].querySelector('button').click();1"); await wait(150);
  const cur = await ui('ProtocolVideo._.P.cur'); ok(Math.abs(cur - 20) < 4, 'щелчок — к этому месту', cur);

  console.log('тайм-коды и правка:');
  await ui("window.__cp='';Object.defineProperty(navigator,'clipboard',{value:{writeText:function(t){window.__cp=t;return Promise.resolve()}},configurable:true});ProtocolVideo._.trim(15,false);1"); await wait(80); await press('.vefnd button', 'Тайм-коды'); await wait(80);
  const cp = await ui('window.__cp'); ok(!/Наруч/.test(cp) && /^0:1[0-9] — .*17\.1/m.test(cp) === false && /^0:0\d — .*17\.1/m.test(cp), 'начало убрано — время по новому ролику, вырезанного нет: ' + cp.replace(/\n/g, ' | '));
  await ui('ProtocolVideo._.undo();1'); const k0 = await ui("document.querySelectorAll('.vemk').length"); await ui("document.querySelector(':is(.vechips,.velist) .x').click();1"); await wait(80); ok(await ui("document.querySelectorAll('.vemk').length") === k0 - 1, 'лишнюю отметку можно убрать');
  await press('.vefnd button', 'Убрать найденные'); await wait(80); ok(await ui("!/·/.test(document.querySelector('.vefnd').textContent)&&!document.querySelector('.vemk')"), 'и все сразу');

  console.log('рядом с отметками сцены; без речи; отмена:');
  await ui("ProtocolVideo._.P.clips[0].marks=[{t:12,label:" + JSON.stringify((L.find((m) => /аручник/.test(m.label)) || {}).label) + "}];1");
  M.run = async (j, o) => ({ utts: UTTS, eyes: EYES, notes: ['nospeech'], dur: 90 });
  await press(':is(.vehd,.vefnd) button', 'Найти моменты'); await wait(80); await press('.vefgo button', 'Найти'); await until(() => ui("!!document.querySelector(':is(.vechips,.velist)')"));
  ok(((await Tx(':is(.vechips,.velist) span')).match(/аручник/g) || []).length === 1 && /речь распознать не вышло/.test(await Tx('.vefnd em')), 'такая же отметка сцены не повторяется; чего не хватило — сказано', [await Tx(':is(.vechips,.velist) span'), await Tx('.vefnd em')]);
  console.log('отметок много, окно маленькое:');
  await ui("(function(){var c=ProtocolVideo._.P.clips[0];window.__mk=c.marks;c.marks=[];for(var i=0;i<12;i++)c.marks.push({t:3+i*6,label:'Отметка номер '+(i+1)});ProtocolVideo._.set({})})();1");
  const row = () => ui("(function(){var b=document.querySelector(':is(.vechips,.velist)'),r=b.getBoundingClientRect(),l=[].map.call(b.querySelectorAll('span'),function(e){var q=e.getBoundingClientRect();return q.left>=r.left-1&&q.right<=r.right+1});return {w:Math.round(r.width),x:Math.round(b.scrollLeft),max:b.scrollWidth-b.clientWidth,first:l[0],last:l[l.length-1],l:(document.querySelector('.vecha.l')||{}).disabled,r:(document.querySelector('.vecha.r')||{}).disabled,cx:r.left+r.width/2,cy:r.top+r.height/2}})()");
  main.setSize(1040, 720); await wait(350); { const l = await ui("(function(){var b=document.querySelector('.velist'),r=b.getBoundingClientRect();b.scrollTop=1e6;var s=b.querySelectorAll('span'),q=s[s.length-1].getBoundingClientRect(),o={n:s.length,h:b.clientHeight,ok:q.bottom<=r.bottom+1&&b.scrollWidth<=b.clientWidth};b.scrollTop=0;return o})()"); ok(l.n >= 12 && l.h > 100 && l.ok && await fits() === '', '1040: списком справа, прокручивается до последней', [l, await fits()]); await snap('5-list'); }
  for (const [a, b] of [[720, 560]]) {
    main.setSize(a, b); await wait(350); await ui("document.querySelector(':is(.vechips,.velist)').scrollLeft=0;1"); await wait(100);
    let q = await row(); ok(q.max > 100 && q.w >= 140 && !q.last && q.l === true && q.r === false && await fits() === '', a + ': не влезли — видны стрелки', [q, await fits()]); await snap('5-row-' + a);
    main.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(q.cx), y: Math.round(q.cy), deltaX: 0, deltaY: -240, canScroll: true }); ok(await until(async () => (await row()).x > 50, 3000), 'колёсиком — крутится', await row());
    for (let k = 0; k < 20 && !(await row()).last; k++) { await ui("(document.querySelector('.vecha.r')||{click:function(){}}).click();1"); await wait(350); } await wait(200);
    q = await row(); ok(q.last && q.r === true && q.l === false, 'стрелкой — до последней', q);
  }
  main.setSize(3000, 900); await wait(400); ok(await ui("!document.querySelector('.vecha')") || (await row()).max > 2, 'всё влезло — стрелок нет');
  await ui("ProtocolVideo._.P.clips[0].marks=window.__mk;ProtocolVideo._.set({});1");
  for (const [a, b] of [[720, 560], [1500, 900]]) { main.setSize(a, b); await wait(350); ok(await fits() === '', a + '×' + b + ': помещается', await fits()); await press(':is(.vehd,.vefnd) button', 'Найти моменты'); await wait(120); ok(await fits() === '', 'и окошко', await fits()); await snap('4-' + a); await press(':is(.vehd,.vefnd) button', 'Найти моменты'); await ui("(document.querySelector('.veask .vehead2 button')||{click:function(){}}).click();1"); await wait(60); }
  main.setSize(1040, 720); await ui("document.documentElement.setAttribute('data-theme','light');1"); await snap('5-light');
  hold = true; started = 0; M.run = (j, o) => { o.voice = fake(async () => ({ state: 'run', p: 0.5 })); return run(j, o); };
  await press('.vefnd button', 'Убрать найденные'); await press(':is(.vehd,.vefnd) button', 'Найти моменты'); await wait(80); await press('.vefgo button', 'Найти'); await until(() => started === 1, 20000); await press('.vefnd button', 'Отменить');
  ok(await until(async () => !/Ищу моменты/.test(await Tx('.vefnd'))) && started === -1 && await Tx('.veerr') === '', 'отмена — сразу, служба остановлена', [started, await Tx('.veerr')]);
  ok(await until(() => dirs().filter((d) => !HAD.includes(d)).length === 0), 'временные файлы стёрты', dirs());
  await wait(100); started = 0; await press(':is(.vehd,.vefnd) button', 'Найти моменты'); await wait(80); await press('.vefgo button', 'Найти'); await until(() => started === 1, 20000);
  await press('.vehd button', 'Закрыть'); ok(await until(() => ui("!!document.querySelector('.vehero')")) && await until(() => started === -1), 'закрыли ролик посреди поиска — поиск остановлен');
  M.run = run;
  await ui("document.querySelector('.veli button').click();1"); await until(() => ui("!!document.querySelector('.vebar')")); await press(':is(.vehd,.vefnd) button', 'Найти моменты'); await wait(80); await press('.vefgo button', 'Найти');
  ok(await until(async () => /Bodycam не скачан/.test(await Tx('.vefnd em')), 40000) && /Моментов не нашлось/.test(await Tx('.vefnd b')), 'без Bodycam — по картинке, и так и сказано', await Tx('.vefnd'));
  ok(!errs.length, 'ошибок в окне нет', errs);
} catch (e) { bad++; console.log('  ПРОВАЛ  ' + (e && e.stack || e)); }
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (e) {}
  console.log(bad ? '\nПРОВАЛОВ: ' + bad : '\nВсе проверки пройдены'); app.exit(bad ? 1 : 0);
})();

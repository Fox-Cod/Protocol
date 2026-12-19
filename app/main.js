const { app, BaseWindow, View, BrowserWindow, Menu, ipcMain, globalShortcut, shell, screen, session, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
// PROTOCOL_USER_DATA — отдельная папка настроек: проверка собранного .exe не
// должна трогать настоящие заметки, избранное и счётчик пользователя.
if (process.env.PROTOCOL_USER_DATA) app.setPath('userData', process.env.PROTOCOL_USER_DATA);
// Один Protocol на папку данных (30.11.2026). Portable-версия запускается ~5 с, и
// двойной щелчок по .exe давал две копии: у второй заняты все горячие клавиши, обе
// восстанавливали одни и те же заметки (на экране дважды) и писали в одну папку.
// Вторая копия выходит сразу, первая выходит вперёд. Блокировка — по userData, поэтому
// проверки с PROTOCOL_USER_DATA работают рядом с настоящим Protocol.
let summonMain = null;            // = bringToFrontForInput, когда окно создано
const firstInstance = app.requestSingleInstanceLock();
if (!firstInstance) { app.exit(0); }
app.on('second-instance', () => { try { if (summonMain) summonMain(); } catch (e) {} });
const privacyFile = () => path.join(app.getPath('userData'), 'privacy.json');
let privacy = {};
const https = require('https');
const os = require('os');

// ── Отчёт о проблеме (13.11.2026): журнал ошибок этого запуска ──
// Обёртка над ipcMain.handle ставится до первого обработчика: любой ответ
// {ok:false, error} (не отмена) и любой брошенный сбой попадают в журнал с
// именем обработчика. Так видно всё — скачивание базы, обновление, установку
// Bodycam, запуск записи, — без правки каждого обработчика. Текст чистится
// от путей с именем пользователя и адресов (diag.js).
const DIAG = require('./system/diag.js');
const diagLog = DIAG.makeLog(40);
const diagSvc = DIAG.makeLog(25);   // журнал службы Bodycam: «слушаю», «звук только GTA5»…
let diagSvcErr = '';                // хвост stderr службы — трассировка, если она упала
const _ipcHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, fn) => _ipcHandle(channel, async (...args) => {
  try {
    const r = await fn(...args);
    if (r && r.ok === false && r.error && !r.cancelled && channel !== 'diag-report') diagLog.add(channel, r.error);
    return r;
  } catch (err) {
    diagLog.add(channel, 'сбой: ' + ((err && err.message) || err));
    throw err;
  }
});

// Репозиторий для проверки обновлений
const REPO = 'Fox-Cod/Protocol';

// ── Анонимный счётчик запусков ────────────────────────────────────────────
// С включённым автообновлением счётчик скачиваний на GitHub перестал что-либо
// значить: люди обновляются молча. Без этого приложение улучшается вслепую.
//
// Наружу уходит РОВНО два поля: дневной хеш и версия. Хеш — это
// SHA-256(случайный номер установки + сегодняшняя дата), поэтому завтра у того
// же человека он будет другим: счётчик умеет сказать «сколько разных людей
// заходило сегодня» и физически не может связать вчерашнего с сегодняшним.
// Сам номер установки лежит в userData/stats.json и наружу не уходит никогда.
//
// Пустой адрес полностью выключает всю эту машинерию.
const STATS_WORKER_URL = ''   /* сервер автора убран из открытой версии — поднимите свой, см. app/README.md */;

const statsFile = () => path.join(app.getPath('userData'), 'stats.json');

function statsState() {
  try { return JSON.parse(fs.readFileSync(statsFile(), 'utf8')) || {}; } catch (e) { return {}; }
}

// Тело запроса собирается ЗДЕСЬ И ТОЛЬКО ЗДЕСЬ, потому что ровно эти байты
// показываются человеку в настройках («что именно уходит»). Разъедься сборка
// и показ — и объяснение станет враньём, а это хуже, чем не объяснять вовсе.
function statsPayload() {
  const day = new Date().toISOString().slice(0, 10);
  const st = statsState();
  if (!st.id) {
    st.id = require('crypto').randomBytes(16).toString('hex');
    try { fs.writeFileSync(statsFile(), JSON.stringify(st)); } catch (e) {}
  }
  const digest = require('crypto').createHash('sha256').update(st.id + '|' + day).digest('hex').slice(0, 32);
  return {
    day,
    lastPing: st.lastPing || '',
    url: STATS_WORKER_URL + '/ping',
    // note видно всякому, кто смотрит трафик: запрос объясняет сам себя,
    // не дожидаясь, пока человек найдёт объяснение в настройках
    body: { d: digest, v: app.getVersion(), note: 'анонимный счётчик запусков Protocol; d = SHA-256(случайное число + сегодняшняя дата), меняется каждые сутки' },
  };
}

// Отдаём окну то же самое, что уйдёт на сервер. Номер установки (st.id)
// сюда не попадает и не должен: наружу уходит только его хеш.
ipcMain.handle('stats-preview', () => {
  const p = statsPayload();
  return { url: p.url, body: p.body, day: p.day, lastPing: p.lastPing, enabled: privacy.stats !== false && !!STATS_WORKER_URL };
});

// Пинг раз в сутки и только при согласии. Любая ошибка глотается: счётчик —
// не та вещь, ради которой пользователь должен видеть сообщение об ошибке.
function pingStats() {
  if (!STATS_WORKER_URL) return;
  if (privacy.stats === false) return;
  const p = statsPayload();
  const day = p.day;
  const st = statsState();
  if (st.lastPing === day) return;
  const body = JSON.stringify(p.body);
  let u;
  try { u = new URL(STATS_WORKER_URL + '/ping'); } catch (e) { return; }
  const req = https.request({
    hostname: u.hostname, path: u.pathname, method: 'POST', timeout: 6000,
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      'x-app-secret': DATA_APP_SECRET,  // та же константа, что у воркера базы (см. ниже по файлу)
      'User-Agent': 'Protocol-App',
    },
  }, (res) => {
    res.resume();
    // День отмечаем только при успехе, иначе оффлайн-запуск съел бы попытку
    if (res.statusCode === 200) {
      st.lastPing = day;
      try { fs.writeFileSync(statsFile(), JSON.stringify(st)); } catch (e) {}
    }
  });
  req.on('error', () => {});
  req.on('timeout', () => { try { req.destroy(); } catch (e) {} });
  req.end(body);
}

// Сравнение версий: 1 если a<b (b новее), -1 если a>b, 0 равны
function compareVersions(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x < y) return 1;
    if (x > y) return -1;
  }
  return 0;
}

// Спросить у GitHub последнюю версию релиза.
// manualEvent — если задан, это ручная проверка: всегда отвечаем результатом
// (есть новее / уже последняя / ошибка), а не только шлём баннер.
function checkForUpdate(manualEvent) {
  const options = {
    hostname: 'api.github.com',
    path: `/repos/${REPO}/releases/latest`,
    method: 'GET',
    headers: { 'User-Agent': 'Protocol-App', 'Accept': 'application/vnd.github+json' },
    timeout: 8000,
  };
  let replied = false;   // ошибка и обрыв могут прийти оба — ответ один
  const reply = (payload) => {
    if (replied) return;
    replied = true;
    if (manualEvent && manualEvent.sender && !manualEvent.sender.isDestroyed()) {
      manualEvent.sender.send('update-check-result', payload);
    }
  };
  const req = https.request(options, (res) => {
    // Байтами, а не «data += c»: кусок, превращённый в текст сам по себе,
    // режет русскую букву на границе — в списке изменений выходило «�».
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('error', () => reply({ status: 'error' }));
    res.on('close', () => { if (!res.complete) reply({ status: 'error' }); });
    res.on('end', () => {
      const data = Buffer.concat(chunks).toString('utf8');
      try {
        if (res.statusCode !== 200) { reply({ status: 'error' }); return; }
        const json = JSON.parse(data);
        const latest = (json.tag_name || json.name || '').replace(/^v/, '');
        if (!latest) { reply({ status: 'error' }); return; }
        const url = json.html_url || `https://github.com/${REPO}/releases/latest`;
        // Тело релиза — это список изменений. Показываем его прямо в окне,
        // чтобы человек видел, ЧТО обновляется, а не только «доступна версия».
        const notes = String(json.body || '').slice(0, 8000);
        // Портативная сборка — один .exe в ассетах релиза.
        const asset = (json.assets || []).find((a) => /\.exe$/i.test(a.name || ''));
        // GitHub сам считает SHA-256 каждого файла релиза (поле digest,
        // «sha256:…»). Сверяем с ним скачанное: размер не ловит подмену
        // файла того же размера. У старых релизов поля нет — тогда как раньше.
        const dg = asset && /^sha256:([0-9a-f]{64})$/i.exec(String(asset.digest || ''));
        const payload = {
          version: latest, url, notes,
          asset: asset ? asset.browser_download_url : '',
          size: asset ? asset.size : 0,
          sha256: dg ? dg[1].toLowerCase() : '',
          published: json.published_at || '',
        };
        if (compareVersions(app.getVersion(), latest) === 1) {
          latestUpdate = payload;
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('update-available', payload);
          }
          reply(Object.assign({ status: 'update' }, payload));
        } else {
          reply({ status: 'latest', version: app.getVersion(), notes, url });
        }
      } catch (e) { reply({ status: 'error' }); }
    });
  });
  req.on('error', () => reply({ status: 'error' }));   // нет интернета
  req.on('timeout', () => { req.destroy(); reply({ status: 'error' }); });
  req.end();
}

let mainWindow;

// ── Назначение горячей клавиши в настройках (12.11.2026) ──
// Пока человек нажимает новую комбинацию, до окна она может не дойти:
//  • Alt+буква окно гасит само (before-input-event ниже) — иначе Windows
//    открывает системное меню и окно «замерзает»;
//  • комбинацию, уже занятую Protocol (Alt+Q, Alt+V…), перехватывает
//    глобальная клавиша раньше окна и выполняет своё действие.
// Поэтому на время назначения главный процесс сам передаёт нажатое окну
// ('hotkey-captured'), а глобальные клавиши не срабатывают.
let hkCapturing = false;
const gsRegister = globalShortcut.register.bind(globalShortcut);
globalShortcut.register = (accel, fn) => gsRegister(accel, (...args) => {
  if (hkCapturing && mainWindow && !mainWindow.isDestroyed()) { mainWindow.webContents.send('hotkey-captured', { accel }); return; }
  return fn(...args);
});
ipcMain.on('hotkey-capture', (e, on) => { if (mainWindow && e.sender === mainWindow.webContents) hkCapturing = !!on; });
// Обмен клавишами в настройках: «Избранное» берёт Alt+X, который «Статья с экрана»
// отдаёт следующим сообщением. Пока не отдала — register() отказывает, и раньше
// действие тут же возвращало себе старую клавишу, а второе потом не могло занять
// её: оба оставались без клавиш до перезапуска. Вторая попытка через 350 мс.
function registerSoon(accel, fn) {
  let ok = false;
  try { ok = globalShortcut.register(accel, fn); } catch (e) {}
  if (ok) return Promise.resolve(true);
  return new Promise((res) => setTimeout(() => {
    let ok2 = false;
    try { ok2 = globalShortcut.register(accel, fn); } catch (e) {}
    res(ok2);
  }, 350));
}
let latestUpdate = null;          // последний известный релиз (см. checkForUpdate)
const stickers = new Set();

// ══════════════════════════════════════════════════════════════════
//  Автообновление приложения
//
//  Сборка портативная — это один Protocol.exe без установщика. Заменить
//  работающий .exe на месте Windows не даст, поэтому схема такая:
//    1) качаем новый файл в userData/update/
//    2) пишем рядом .cmd, который ЖДЁТ выхода приложения, подменяет файл,
//       запускает его снова и удаляет себя
//    3) закрываем приложение — дальше всё делает .cmd
//  Пользователь в любой момент может отключить автозагрузку в настройках:
//  тогда остаётся только уведомление со списком изменений.
// ══════════════════════════════════════════════════════════════════
const { spawn } = require('child_process');
const UA = require('./system/update_apply');
const updateDir = () => {
  const d = path.join(app.getPath('userData'), 'update');
  try { fs.mkdirSync(d, { recursive: true }); } catch (e) {}
  return d;
};

// Скачивание с поддержкой редиректов GitHub и отчётом о прогрессе.
// Пишется в «.part» и переименовывается только целым (30.11.2026). Раньше ответ
// шёл в файл через res.pipe без обработки ошибок ответа: оборванное посреди файла
// соединение не завершало промис никогда — окно навсегда оставалось «загружается…».
// stream.pipeline ловит обрыв и сети, и диска; таймаут — тишина в сокете 60 с.
const { pipeline } = require('stream');
function downloadFile(url, dest, onProgress, redirects) {
  return new Promise((resolve, reject) => {
    if ((redirects || 0) > 5) return reject(new Error('слишком много перенаправлений'));
    let req;
    try {
      req = https.get(url, { headers: { 'User-Agent': 'Protocol-App' } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          let next;
          try { next = new URL(res.headers.location, url).href; } catch (e) { return reject(new Error('неверное перенаправление')); }
          return resolve(downloadFile(next, dest, onProgress, (redirects || 0) + 1));
        }
        if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
        const total = parseInt(res.headers['content-length'] || '0', 10);
        let got = 0;
        const part = dest + '.part';
        const out = fs.createWriteStream(part);
        res.on('data', (c) => { got += c.length; if (onProgress) onProgress(got, total); });
        pipeline(res, out, (err) => {
          if (!err && total && got !== total) err = new Error('связь оборвалась — скачано ' + got + ' из ' + total + ' байт');
          if (err && (err.message === 'aborted' || err.code === 'ECONNRESET' || err.code === 'ERR_STREAM_PREMATURE_CLOSE')) {
            err = new Error('связь оборвалась посреди файла — попробуйте ещё раз');
          }
          if (err) { try { fs.unlinkSync(part); } catch (e) {} return reject(err); }
          try { fs.renameSync(part, dest); } catch (e) { return reject(e); }
          resolve({ path: dest, size: got });
        });
      });
    } catch (e) { return reject(e); }   // не-https адрес и т. п. — https.get бросает сразу
    req.on('error', reject);
    req.setTimeout(60000, () => { req.destroy(new Error('таймаут загрузки — нет данных 60 с')); });
  });
}

// Папка обновлений не копит старое (30.11.2026): скачали 4.8.1, не поставили, вышла
// 4.8.2 — 105 МБ прежней версии лежали навсегда. Удаляются недокачанные «.part» и
// версии не новее этой (уже стоят или устарели); keep — та, что качается/ждёт установки.
function cleanupUpdateDir(keep) {
  try {
    const d = path.join(app.getPath('userData'), 'update');
    if (!fs.existsSync(d)) return;
    for (const f of fs.readdirSync(d)) {
      const m = /^Protocol-(.+?)\.exe(\.part)?$/i.exec(f);
      if (!m) continue;
      const p = path.join(d, f);
      if (keep && path.resolve(p) === path.resolve(keep)) continue;
      const older = compareVersions(app.getVersion(), m[1]) !== 1;   // не новее текущей
      const other = keep && !m[2];                                  // другая версия, чем качаем
      if (m[2] || older || other) { try { fs.unlinkSync(p); } catch (e) {} }
    }
  } catch (e) {}
}

// Скачанный файл обновления — тот ли, что в релизе. Без суммы в релизе
// (старые релизы) проверить нечем — считаем верным, как и раньше.
async function updateFileOk(file) {
  if (!latestUpdate || !latestUpdate.sha256) return true;
  try { return (await BI.sha256File(file)) === latestUpdate.sha256; }
  catch (e) { return false; }
}

// Одна загрузка за раз: автозагрузка в фоне и кнопка «Скачать» не тянут файл
// дважды в одно и то же место — второй вызов получает ту же загрузку.
let updDownloading = null;
function ipcDownloadOnce() {
  if (!updDownloading) updDownloading = updateDownload().finally(() => { updDownloading = null; });
  return updDownloading;
}
ipcMain.handle('update-download', () => ipcDownloadOnce());
async function updateDownload() {
  try {
    if (!latestUpdate || !latestUpdate.asset) return { ok: false, error: 'нет файла в релизе' };
    if (!/^[0-9A-Za-z.\-]+$/.test(String(latestUpdate.version))) return { ok: false, error: 'странный номер версии в релизе' };
    const dest = path.join(updateDir(), 'Protocol-' + latestUpdate.version + '.exe');
    cleanupUpdateDir(dest);
    // Уже скачан целиком — второй раз не тянем.
    if (fs.existsSync(dest) && latestUpdate.size && fs.statSync(dest).size === latestUpdate.size
        && await updateFileOk(dest)) {
      return { ok: true, path: dest, cached: true };
    }
    const send = (done, total) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update-download-progress', { done, total });
      }
    };
    const res = await downloadFile(latestUpdate.asset, dest, send);
    if (latestUpdate.size && res.size !== latestUpdate.size) {
      try { fs.unlinkSync(dest); } catch (e) {}
      return { ok: false, error: 'файл скачан не полностью' };
    }
    if (!(await updateFileOk(dest))) {
      try { fs.unlinkSync(dest); } catch (e) {}
      return { ok: false, error: 'контрольная сумма не совпала с релизом — файл удалён, обновление не установлено' };
    }
    return { ok: true, path: dest };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

// Установка — один раз: двойной щелчок по «Установить» запускал два скрипта
// подмены, и тот, что проигрывал, по своей ветке «не вышло» запускал программу —
// после обновления открывались два Protocol (30.11.2026).
let updInstalling = false;
ipcMain.handle('update-install', async (e, arg) => {
  if (updInstalling) return { ok: true, already: true };
  try {
    const src = arg && arg.path;
    if (!src || !fs.existsSync(src)) return { ok: false, error: 'файл обновления не найден' };
    // Ещё раз перед подменой: между скачиванием и установкой файл лежит в
    // userData, и путь приходит из окна.
    if (path.dirname(path.resolve(src)) !== path.resolve(updateDir())) {
      return { ok: false, error: 'файл обновления не из папки обновлений' };
    }
    if (!(await updateFileOk(src))) {
      try { fs.unlinkSync(src); } catch (err) {}
      return { ok: false, error: 'контрольная сумма не совпала с релизом — обновление не установлено' };
    }
    // Заменяется файл, который скачал человек, а не временная копия
    // portable-распаковщика (подробно — update_apply.js; до 4.2.0 обновление
    // из-за этого не доходило до Protocol.exe).
    const cur = UA.updateTarget(process.env, app.getPath('exe'), app.isPackaged);
    if (!cur) return { ok: false, error: 'запуск из исходников — обновлять нечего' };
    if (!UA.canWriteDir(path.dirname(cur))) {
      return { ok: false, error: 'нет прав на запись в папку «' + path.dirname(cur) + '». Скачайте новую версию со страницы релизов и замените файл вручную' };
    }
    updInstalling = true;
    const cmd = path.join(updateDir(), 'apply-update.cmd');
    const job = { src, dst: cur, log: path.join(updateDir(), 'update.log') };
    fs.writeFileSync(cmd, UA.applyScript(job), 'utf8');
    UA.applyLogStart(job);
    // пути — переменными окружения: в тексте скрипта кириллица без консоли ломается
    const child = spawn('cmd.exe', ['/c', cmd], { detached: true, stdio: 'ignore', windowsHide: true,
      env: Object.assign({}, process.env, UA.applyEnv(job)) });
    child.unref();
    setTimeout(() => { try { app.quit(); } catch (err) {} }, 400);
    return { ok: true };
  } catch (e) {
    updInstalling = false;   // скрипт не запустился — можно попробовать снова
    return { ok: false, error: String((e && e.message) || e) };
  }
});

// ── Хранилище стикеров (позиции, размер, текст) между запусками ──
const { writeSafe, flusher } = require('./system/safe_write.js');
// окно записало что-то в localStorage (preload.js) — на диск в течение секунды, а не когда решит Chromium
ipcMain.on('storage-written', flusher(() => session.defaultSession.flushStorageData()));
const stickersFile = () => path.join(app.getPath('userData'), 'stickers.json');
function loadStickerData() {
  try { return JSON.parse(fs.readFileSync(stickersFile(), 'utf-8')); }
  catch { return {}; }
}
function saveStickerData(data) {
  try { writeSafe(stickersFile(), JSON.stringify(data)); } catch {}
}
function persistStickers() {
  // заметки прошлого запуска, не выведенные на экран (настройка «Открывать последние
  // заметки» выключена): не стираются, пока не включат снова
  const data = Object.assign({}, dormantStickers);
  for (const s of stickers) {
    if (s.isDestroyed()) continue;
    const id = s._stickerId;
    if (!id) continue;
    const [x, y] = s.getPosition();
    const [w, h] = s.getSize();
    data[id] = { x, y, w, h, text: s._stickerText || '', html: s._stickerHtml || '', title: s._stickerTitle || '', titleHtml: s._stickerTitleHtml || '', titleAlign: s._stickerTitleAlign || '',
      opacity: s._stickerOpacity, dark: s._stickerDark, fontSize: s._stickerFontSize };
  }
  saveStickerData(data);
}
let noFocusMode = false;   // режим «не красть фокус у игры»
let dormantStickers = {};  // заметки прошлого запуска, которые не вывели (см. restoreNotes)
let isQuitting = false;    // приложение закрывается — не трогаем файл стикеров из обработчиков
let userAlwaysTop = false; // пользователь сам включил «поверх других окон» кнопкой ⇧

const winStateFile = () => path.join(app.getPath('userData'), 'window-state.json');
function readWinState() { try { return JSON.parse(fs.readFileSync(winStateFile(), 'utf8')); } catch (e) { return null; } }
let _wsTimer = null;
function writeWinState() {
  if (_wsTimer) clearTimeout(_wsTimer);
  _wsTimer = setTimeout(() => { try { if (mainWindow && !mainWindow.isDestroyed()) fs.writeFileSync(winStateFile(), JSON.stringify(mainWindow.getBounds())); } catch (e) {} }, 300);
}

// Размер окна по умолчанию (13.11.2026: 820×680 → 1040×720): в 820 строки Bodycam
// («Сцена на двоих», пульт записи) переносились. Не больше рабочей области
// экрана — на ноутбуке 1366×768 окно не вылезает. Им же — «Сброс» в настройках.
function defaultWinSize() {
  const wa = screen.getPrimaryDisplay().workAreaSize;
  return { width: Math.min(1040, wa.width - 40), height: Math.min(720, wa.height - 40) };
}

function createWindow() {
  const _ws = readWinState() || {};
  const _def = defaultWinSize();      // сохранённый размер главнее
  mainWindow = new BrowserWindow({
    width: _ws.width || _def.width,
    height: _ws.height || _def.height,
    x: (typeof _ws.x === 'number' ? _ws.x : undefined),
    y: (typeof _ws.y === 'number' ? _ws.y : undefined),
    minWidth: 480,
    minHeight: 440,
    title: 'Protocol',
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  Menu.setApplicationMenu(null);
  mainWindow.removeMenu();               // полностью убираем меню, чтобы Alt+буква не активировала его
  mainWindow.setMenuBarVisibility(false);
  ['resize', 'move', 'close'].forEach(function (ev) { mainWindow.on(ev, writeWinState); });
  // UI приложения. Чтобы вернуть старый интерфейс — поставь 'GovHelper.html'.
  mainWindow.loadFile('lumen.html');

  // Блокируем системное меню по Alt (Alt+F и т.п. больше не «замораживают» окно).
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.alt && !input.control && !input.meta) {
      // одиночный Alt или Alt+одна буква/цифра — гасим (это триггеры системного меню)
      if (input.key === 'Alt' || (input.key && input.key.length === 1) || hkCapturing) {
        if (input.key === 'Alt' || !input.shift || hkCapturing) event.preventDefault();
        // назначают клавишу — погашенное нажатие отдаём полю (см. hkCapturing)
        if (hkCapturing && input.key !== 'Alt') {
          mainWindow.webContents.send('hotkey-captured', { key: input.key, code: input.code, alt: true, ctrl: false, shift: !!input.shift, meta: false });
        }
      }
    }
  });

  // После разворачивания из панели задач — вернуть режим «не красть фокус», если он был.
  // Флаг перепроверяется уже ПОСЛЕ задержки: если окно развернули горячей
  // клавишей ради ввода (ИИ, избранное), режим за эти 300 мс уже снят —
  // раньше он возвращался поверх, и печатать в поле было нельзя.
  mainWindow.on('restore', () => {
    if (!mainWindow._restoreNoFocus) return;
    setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed() || !mainWindow._restoreNoFocus) return;
      applyFocusMode(true, { raise: true });   // окно только что развернули — оно на виду
    }, 300);
  });

  // Закрытие главного окна → приложение уходит.
  // ВАЖНО: сначала сохраняем стикеры, потом закрываем. Иначе обработчик
  // 'closed' у каждого стикера дёргает persistStickers() на уже редеющем
  // списке окон и затирает файл — заметки пропадают при следующем запуске.
  mainWindow.on('closed', () => {
    isQuitting = true;
    persistStickers();                 // снимок всех позиций/текста ДО закрытия
    for (const s of stickers) { if (!s.isDestroyed()) s.close(); }
    stickers.clear();
    if (aiOverlayWin && !aiOverlayWin.isDestroyed()) aiOverlayWin.close(); // закрываем ИИ-оверлей вместе с приложением
    // Окно разбора сцены тоже. Пока оно открыто, «все окна закрыты» не
    // наступает, приложение не завершается, а служба продолжает держать
    // микрофон — при том что разбор живёт в главном окне и окно сцены
    // перестаёт обновляться. То есть микрофон включён, а показывать нечего.
    voiceShutdown();
    // Памятка — тоже (10.12.2026, жалоба пользователя: Protocol закрыли, а памятка осталась
    // на экране и держала приложение запущенным). Место — до закрытия.
    saveMemoPos();
    if (memoWin && !memoWin.isDestroyed()) memoWin.destroy();
    TAB.destroy();
    mainWindow = null;
  });
}

// Режим разработчика: открыть/закрыть DevTools по запросу из окна.
// Эти два обработчика жили внутри createWindow, и аварийное пересоздание
// окна (кнопка в трее, activate) вешало их второй раз: DevTools открывались
// и тут же закрывались, сброс окна срабатывал дважды.
ipcMain.on('open-devtools', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.toggleDevTools();
});

ipcMain.on('reset-app-state', () => {
  try { if (fs.existsSync(winStateFile())) fs.unlinkSync(winStateFile()); } catch (e) {}
  // «Сбросить всё» забывает и знакомые голоса Bodycam — отпечатки не должны пережить полный сброс
  try { fs.unlinkSync(path.join(app.getPath('userData'), 'bodycam_voices.json')); } catch (e) {}
  // и места заметок: ключи там — заголовки и тексты заметок
  stickerPlaces = {}; clearTimeout(placesT);
  try { fs.unlinkSync(placesFile()); } catch (e) {}
  // и памятку офицера (11.12.2026, просьба пользователя): окно закрывается — иначе оно жило бы
  // со старыми заметками в памяти и записало бы их обратно; место и размер окна — по умолчанию.
  // Сводку забываем: главное окно перезагрузится и пришлёт новую.
  memoCache = null;
  if (memoWin && !memoWin.isDestroyed()) { clearTimeout(memoWin._t); memoWin.destroy(); }
  try { fs.unlinkSync(memoFile()); } catch (e) {}
  // и субтитры: включённые жили бы дальше, а место окна пережило бы сброс
  SUBS.reset().catch(() => {});
  hiddenAll = null;
  try { if (mainWindow && !mainWindow.isDestroyed()) { const d = defaultWinSize(); mainWindow.setSize(d.width, d.height); mainWindow.center(); } } catch (e) {}
});

// Режим «не красть фокус у игры»: окно не активируется при клике,
// поэтому звук и управление остаются в игре. Печатать в поля нельзя.
// Сквозная прозрачность главного окна для мыши. Вынесена отдельно, потому что
// окно временно «ловит» мышь обратно, когда курсор над блоком управления, —
// иначе выключить режим было бы нечем.
function setMainClickThrough(on) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  // forward:true обязателен: без него окно перестаёт получать и движения мыши,
  // а значит не узнает, что курсор вернулся на кнопку «Фокус».
  try { mainWindow.setIgnoreMouseEvents(!!on, { forward: true }); } catch (err) {}
}

// Окно просит вернуть себе мышь, пока курсор над блоком управления.
ipcMain.on('win-mouse-through', (e, on) => {
  if (!noFocusMode) return;            // вне игрового режима это не наше дело
  setMainClickThrough(on);
});

/**
 * Режим «Фокус игры» — ЕДИНСТВЕННОЕ место, где он включается и выключается.
 *
 * Раньше каждый из путей (кнопка, горячая клавиша, вызов окна для ввода,
 * аварийный вызов, разворачивание) трогал свой набор окон. Вызов окна
 * горячей клавишей снимал режим с главного окна, но не говорил об этом
 * интерфейсу и не трогал заметки: кнопка «Фокус» продолжала гореть, заметки
 * оставались сквозными, а следующее Ctrl+D «выключало» уже выключенное —
 * нажимать приходилось дважды. Теперь состояние живёт здесь, а интерфейс
 * только показывает его (nofocus-restored).
 *
 * Что делает режим с окнами:
 *   главное — не фокусируется, мышь насквозь (кроме блока управления),
 *             держится поверх игры;
 *   заметки и окно Bodycam — мышь насквозь целиком: их видно, но курсор игры
 *             о них не спотыкается. Bodycam ведётся клавишей этапа, а не мышью.
 */
// raise — поднимать ли главное окно поверх игры. Режим меняет только то,
// берёт ли окно мышь и фокус, а не то, какое окно впереди: включённый
// клавишей из игры, он вытаскивал поверх GTA Protocol, который пользователь
// убрал за игру (жалоба 31.10.2026). Поднимаем, только если окно и так на
// виду: нажата кнопка в нём самом, его развернули, или оно уже закреплено
// «поверх всех» — тогда уровень повыше, чтобы игра «Без рамки» не накрыла.
// Вернуть фокус в игру, оставив окно на экране: ответ или статья остаются на виду.
// Игра без фокуса глушит звук: пока Protocol активен, звука нет. Окно после этого —
// нефокусируемое: щелчок по нему фокус больше не заберёт. Почему не просто «спрятать
// и показать» и не голый setFocusable(false) — game_focus.js.
const raiseTop = require('./system/game_focus.js').raise;
// Без уровня Electron ставит окно «поверх всех», но позади панели задач, а пока на экране игра, панель сама не
// «поверх всех» — и булавка не держала Protocol ровно тогда, когда нужна (17.12.2026). Уровень — как у заметок.
function pinMain(on) { if (on) raiseTop(mainWindow); else mainWindow.setAlwaysOnTop(false); }
const GF = require('./system/game_focus.js')({
  desktopCapturer,
  own: () => BrowserWindow.getAllWindows().concat(TAB.win() || []),
  spare: () => new BaseWindow({ x: -32000, y: -32000, width: 1, height: 1, show: false, frame: false, focusable: false, skipTaskbar: true, hasShadow: false }),
});
// окно Protocol взяло фокус — самое время узнать, где игра и откуда пришли: к возврату всё готово
// Окно показали, когда «Фокус игры» уже включён, — знак режима разыгрывается (focus_mark.js), а не стоит готовым
app.on('browser-window-created', (e, w) => {
  const mark = () => { if (noFocusMode && !w._calm && !w.isDestroyed()) w.webContents.executeJavaScript('window.FocusMark && FocusMark.again()').catch(() => {}); };
  w.on('show', mark); w.on('restore', mark);
});
// Полоска у верхнего края экрана — одна на все окна поверх игры (focus_tab.js). Видна, пока режим включён и на экране
// есть заметка, Bodycam, памятка или сам Protocol поверх игры. Субтитры сами по себе её не зовут: текста может и не быть.
const TAB = require('./system/focus_tab.js')({ BaseWindow, View, screen, created: (w) => { if (privacy.hideCapture === true) w.setContentProtection(true); } });
let tabT = null;
function tabNow() {
  clearTimeout(tabT);
  tabT = setTimeout(() => {
    if (isQuitting) return;
    const seen = (w) => !!w && !w.isDestroyed() && w.isVisible() && !w.isMinimized();
    const list = [memoWin, sceneWin, ...stickers].filter(seen);
    if (seen(mainWindow) && mainWindow.isAlwaysOnTop()) list.push(mainWindow);
    const near = noFocusMode && list.sort((a, b) => (b._front || 0) - (a._front || 0))[0];
    try { TAB.set(near ? near.getBounds() : null); } catch (e) {}
  }, 60);
}
app.on('browser-window-created', (e, w) => { ['show', 'hide', 'minimize', 'restore', 'closed', 'moved'].forEach((n) => w.on(n, tabNow)); });
let frontN = 0;
app.on('browser-window-focus', (e, w) => { w._front = ++frontN; GF.focused(w); });
app.on('browser-window-blur', (e, w) => { GF.blurred(w); });
let focusBackOn = true;   // настройка «Возвращать фокус в игру» (приходит из окна)
ipcMain.on('set-focus-back', (e, v) => { focusBackOn = !!v; });
function giveFocusBack(w) {
  if (!focusBackOn) return false;
  if (!w || w.isDestroyed() || !w.isVisible() || w.isMinimized() || !w.isFocused()) return false;
  try { GF.toGame(w); } catch (e) { return false; }
  return true;
}
// Окно больше не нужно: настройка включена — фокус в игру, выключена — туда, откуда позвали
function leave(w, keep) { if (focusBackOn) GF.toGame(w, keep); else GF.toBack(w, keep); }
// Спрятать окно, отдав фокус самим: куда его денет Windows — как повезёт
function hideAndLeave(w) {
  if (!w || w.isDestroyed()) return;
  try { if (w.isVisible() && w.isFocused()) leave(w); } catch (e) {}
  w.hide();
}

// «Спрятать всё поверх игры» (Alt+H): всё, что Protocol держит на экране, — разом, и обратно тем же
// нажатием. Ничего не выключается: запись, субтитры и ответ ИИ идут дальше, просто не видны.
let hiddenAll = null;
function hideAllToggle() {
  const live = (w) => !!w && !w.isDestroyed();
  if (hiddenAll) { showAllBack(); return; }
  const list = [mainWindow, memoWin, sceneWin, aiOverlayWin, SUBS.win(), ...stickers].filter((w) => live(w) && w.isVisible() && !w.isMinimized());
  if (!list.length) return;
  hiddenAll = list;
  const act = list.find((w) => w.isFocused());
  if (act) { try { leave(act, true); } catch (e) {} }
  for (const w of list) w.hide();
  memoTell();
}
function showAllBack() {
  const list = hiddenAll || [];
  hiddenAll = null;
  for (const w of list) if (!w.isDestroyed() && !w.isVisible()) w.showInactive();
  memoTell();
}

// Главное окно, ставшее «поверх всех», ложится и на свои же окна: заметка, памятка или Bodycam над ним
// пропадали под Protocol, стоило включить «Фокус игры» (жалоба автора 16.12.2026). Возвращаем их наверх
// в том же порядке: выше то, что трогали последним. Фокус при этом не берётся.
// Заодно: окно, переставшее быть «поверх всех» по любой причине, возвращается (game_focus.js, raise).
function overlaysUp() {
  const list = [memoWin, sceneWin, SUBS.win(), ...stickers, aiOverlayWin].filter((w) => w && !w.isDestroyed() && w.isVisible());
  for (const w of list) { try { if (!w.isAlwaysOnTop()) raiseTop(w); } catch (e) {} }
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isAlwaysOnTop()) return;
  list.sort((a, b) => (a._front || 0) - (b._front || 0))
    .forEach((w) => { try { w.moveTop(); } catch (e) {} });
}

function applyFocusMode(on, opts) {
  const wasActive = !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused());
  noFocusMode = !!on;
  const raise = !!(opts && opts.raise) || (noFocusMode && wasActive);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow._restoreNoFocus = false;
    // Свёрнутое нефокусируемое окно потом не развернуть — режим
    // применится при разворачивании (обработчик 'restore').
    if (mainWindow.isMinimized()) {
      mainWindow._restoreNoFocus = noFocusMode;
      if (!noFocusMode) setMainClickThrough(false);
    } else {
      // Режим включили, сидя в Protocol (Ctrl+D или кнопка «Фокус»): окно остаётся поверх
      // игры дочитать, а фокус — обратно в игру (06.11.2026: «пропадает звук, приходится
      // быстро возвращаться в игру»). Включили из игры — фокус не трогаем вовсе.
      if (!noFocusMode) mainWindow.setFocusable(true);
      // Настройка «Возвращать фокус» выключена, а окно активно — фокус остаётся здесь, пока
      // человек сам не уйдёт: голый setFocusable(false) выкинул бы его в соседнее окно.
      else if (!wasActive) GF.calm(mainWindow);
      else if (!giveFocusBack(mainWindow)) {
        const w = mainWindow;
        w.once('blur', () => { if (noFocusMode && !w.isDestroyed() && !w.isMinimized()) { GF.calm(w); overlaysUp(); } });
      }
      // Мало сделать окно нефокусируемым: курсор всё равно цепляется за него,
      // кнопки подсвечиваются, а клик уходит в Protocol вместо игры.
      setMainClickThrough(noFocusMode);
      if (noFocusMode) {
        if (raise || mainWindow.isAlwaysOnTop()) raiseTop(mainWindow);
      } else if (!userAlwaysTop) mainWindow.setAlwaysOnTop(false);
    }
    mainWindow.webContents.send('nofocus-restored', noFocusMode);
  }
  for (const s of stickers) {
    if (s.isDestroyed()) continue;
    // сквозная заметка и так не берёт ни мышь, ни фокус; печатали в ней — фокус в игру
    if (noFocusMode) giveFocusBack(s);
    else if (!s.isFocusable()) { s.setFocusable(true); s.setSkipTaskbar(true); }
    setStickerClickThrough(s, noFocusMode);
  }
  applySceneFocus();
  applyMemoFocus();
  SUBS.focus();
  overlaysUp();
  tabNow();
  // Включили клавишей, сидя в другой программе: режим — для игры, туда и фокус
  // (автор, 12.12.2026). Уже в игре — ничего не меняется. Настройка выключена — не трогаем.
  if (noFocusMode && !wasActive && focusBackOn && opts && opts.key) GF.pull().catch(() => {});
}

// кнопка «Фокус» в самом окне — значит, окно на виду: держим его поверх игры
ipcMain.on('win-nofocus', (e, on) => applyFocusMode(on, { raise: true }));
// Клавиша «Фокус игры» — из игры, окно может стоять за ней: не поднимаем.
function toggleFocusMode() {
  applyFocusMode(!(noFocusMode || (mainWindow && mainWindow._restoreNoFocus)), { key: true });
}
// Интерфейс спрашивает при загрузке: после перезагрузки окна (DevTools,
// аварийное пересоздание) он иначе считал бы режим выключенным.
ipcMain.handle('get-nofocus', () => noFocusMode);

// Кнопки главного окна
ipcMain.on('win-minimize', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  // Перед сворачиванием обязательно делаем окно фокусируемым и видимым в панели задач,
  // иначе не-фокусируемое окно «исчезает» и его не вызвать обратно.
  const wasNoFocus = noFocusMode;
  mainWindow.setAlwaysOnTop(false);      // снимаем screen-saver уровень, мешающий сворачиванию
  mainWindow.setFocusable(true);
  mainWindow.setSkipTaskbar(false);
  mainWindow._restoreNoFocus = wasNoFocus;
  mainWindow.minimize();
});
ipcMain.on('win-close', () => mainWindow && mainWindow.close());

// Открыть страницу релиза в браузере (кнопка «Обновить» в баннере)
ipcMain.on('open-release-page', (e, url) => {
  try { shell.openExternal(safeWebUrl(url) || `https://github.com/${REPO}/releases/latest`); } catch (err) {}
});

// Открыть внешнюю ссылку в системном браузере. Только https: shell.openExternal
// открывает и file:, и ms-msdt:, и прочие схемы, через которые запускаются
// программы, — окно не должно уметь передать туда что угодно.
function safeWebUrl(url) {
  try { const u = new URL(String(url || '')); return u.protocol === 'https:' ? u.href : ''; } catch (e) { return ''; }
}
ipcMain.on('open-external', (e, url) => { const u = safeWebUrl(url); try { if (u) shell.openExternal(u); } catch (err) {} });
// Папка данных (настройки → «О программе»): к сообщению об ошибке прикладывают
// её содержимое. Путь только свой — окно ничего не передаёт.
ipcMain.on('open-user-data', () => { try { shell.openPath(app.getPath('userData')); } catch (err) {} });
// Папка скачанной базы (окно «База данных»). Папки ещё может не быть — userDataDir создаст.
ipcMain.on('open-data-dir', () => { try { shell.openPath(userDataDir()); } catch (err) {} });
ipcMain.on('check-update', (e) => checkForUpdate(e));
ipcMain.on('set-privacy', (e, obj) => {
  privacy = Object.assign({}, privacy, obj || {});
  try { writeSafe(privacyFile(), JSON.stringify(privacy)); } catch (err) {}
  if (obj && 'hideCapture' in obj) applyCaptureHide();
});

// «Быстрый запуск» (04.12.2026). Обёртка Protocol.exe (tools/portable.nsi) распаковывает
// приложение один раз на сборку в %TEMP%\Protocol\<версия-отпечаток> и дальше запускает
// готовое: 0,25 с вместо ~5 с. Выключено — после выхода папка стирается (файл «.drop»,
// стирает обёртка: свои файлы, пока работаем, нам не удалить), и каждый запуск — с
// распаковкой, как в 4.9.0 и раньше (быстрый запуск — с 5.0.0). Только при запуске из этого кэша; из исходников и из старой
// обёртки — нет (fastCache = null, окно настройку не показывает).
const PC = require('./system/portable_cleanup.js');
let fastCache = null;
function fastStartInfo() {
  if (!fastCache) return { active: false };
  return { active: true, enabled: privacy.fastStart !== false, pending: PC.hasDrop(fastCache),
    size: PC.dirSize(fastCache.root), current: PC.dirSize(fastCache.dir) };
}
function fastRm() {
  let ofs = null;
  try { ofs = require('original-fs'); } catch (e) {}
  return ofs ? (p) => ofs.rmSync(p, { recursive: true, force: true }) : undefined;
}
ipcMain.handle('fast-start-info', () => fastStartInfo());
ipcMain.handle('fast-start-set', (e, on) => {
  privacy = Object.assign({}, privacy, { fastStart: !!on });
  try { writeSafe(privacyFile(), JSON.stringify(privacy)); } catch (err) {}
  PC.setDrop(fastCache, !on);
  return fastStartInfo();
});
// «Очистить»: другие версии — сразу, своя — после закрытия (следующий запуск распакует заново)
ipcMain.handle('fast-start-clear', () => {
  if (!fastCache) return { active: false };
  // просит сам человек — хватит минуты защиты (вдруг другую версию только что распаковали)
  try { PC.cleanupCache({ root: fastCache.root, current: fastCache.dir, rm: fastRm(), minAge: 60000 }); } catch (err) {}
  PC.setDrop(fastCache, true);
  return fastStartInfo();
});

// «Скрывать от записи и трансляций» (03.12.2026, по умолчанию выключено).
// setContentProtection = SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE): OBS, Discord,
// Xbox Game Bar, «Ножницы» видят вместо окон то, что под ними. NVIDIA (ShadowPlay /
// NVIDIA App) такое окно считает защищённым содержимым и не пишет НИЧЕГО — ни игру, ни
// рабочий стол (проверил автор 08.11.2026; поэтому функция тогда была убрана). Обойти
// это нельзя: прятать окно от захвата Windows умеет только этим флагом. Отсюда — только
// по желанию, с предупреждением в настройках. Действует на все окна, и на новые.
function applyCaptureHide() {
  const on = privacy.hideCapture === true;
  BrowserWindow.getAllWindows().concat(TAB.win() || []).forEach((w) => { try { if (!w.isDestroyed()) w.setContentProtection(on); } catch (err) {} });
}
app.on('browser-window-created', (e, w) => { if (privacy.hideCapture === true) { try { w.setContentProtection(true); } catch (err) {} } });

ipcMain.on('win-top', (e, val) => {
  userAlwaysTop = !!val;
  if (mainWindow) pinMain(!!val);
  if (val) overlaysUp();   // закреплённый Protocol не закрывает свои же заметки и памятку
});

// Пропускать ли мышь сквозь окно-заметку.
// forward:true нужен, чтобы окно всё же получало движения курсора — иначе
// на части систем окно перестаёт перерисовываться.
function setStickerClickThrough(win, on) {
  try { win.setIgnoreMouseEvents(!!on, { forward: true }); } catch (err) {}
  // Сообщаем окну — оно подсветит рамку синим, чтобы было видно,
  // что заметка сейчас сквозная для мыши.
  try {
    if (win.webContents && !win.webContents.isDestroyed())
      win.webContents.send('sticker-nofocus', !!on);
  } catch (err) {}
}

// ── Место и размер заметки — по её содержимому (30.11.2026) ──
// Открытые заметки и так встают на место после перезапуска (stickers.json). Но
// закрытая и снова выведенная «На экран» (из избранного, статьи) появлялась в
// стандартном месте 280×200. Теперь место и размер помнятся по заголовку и тексту:
// та же заметка встаёт туда же. Не больше 200 мест; невидимое (сменили монитор,
// разрешение) не используется — заметка не уедет за экран.
const placesFile = () => path.join(app.getPath('userData'), 'sticker_places.json');
let stickerPlaces = null, placesT = null;
function stickerPlacesMap() {
  if (!stickerPlaces) { try { stickerPlaces = JSON.parse(fs.readFileSync(placesFile(), 'utf8')) || {}; } catch (e) { stickerPlaces = {}; } }
  return stickerPlaces;
}
function placeKey(title, text) { return (String(title || '').trim() || 'Заметка') + '\u0001' + String(text || '').trim(); }
function savePlacesNow() {
  clearTimeout(placesT); placesT = null;
  if (!stickerPlaces) return;
  try { writeSafe(placesFile(), JSON.stringify(stickerPlaces)); } catch (e) {}
}
function rememberPlace(s) {
  try {
    if (!s || s.isDestroyed() || s.isMinimized()) return;
    const b = s.getBounds(), m = stickerPlacesMap();
    m[placeKey(s._stickerTitle, s._stickerText)] = { x: b.x, y: b.y, w: b.width, h: b.height, t: Date.now() };
    const keys = Object.keys(m);
    if (keys.length > 200) keys.sort((a, c) => (m[a].t || 0) - (m[c].t || 0)).slice(0, keys.length - 200).forEach((k) => { delete m[k]; });
    clearTimeout(placesT); placesT = setTimeout(savePlacesNow, 500);
  } catch (e) {}
}
// место, если оно видно на одном из экранов (хотя бы шапка заметки)
function placeFor(title, text) {
  const b = stickerPlacesMap()[placeKey(title, text)];
  if (!b || !(b.w > 0 && b.h > 0)) return null;
  const seen = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return b.x < a.x + a.width - 40 && b.x + b.w > a.x + 40 && b.y >= a.y - 10 && b.y < a.y + a.height - 30;
  });
  if (!seen) return null;
  // другая открытая заметка стоит ровно там — сдвинуть, чтобы не легла поверх
  let x = b.x, y = b.y;
  for (let i = 0; i < 10; i++) {
    const busy = [...stickers].some((o) => { if (o.isDestroyed()) return false; const p = o.getPosition(); return Math.abs(p[0] - x) < 6 && Math.abs(p[1] - y) < 6; });
    if (!busy) break;
    x += 24; y += 24;
  }
  return { x, y, w: b.w, h: b.h };
}

// Создать отдельное окно-стикер поверх всего
function spawnSticker(opts = {}) {
  // без своего места (новая из избранного, статьи, «Создать заметку») — место этой заметки
  if (typeof opts.x !== 'number' || typeof opts.y !== 'number') {
    const pl = placeFor(opts.title, opts.text);
    if (pl) opts = Object.assign({}, opts, { x: pl.x, y: pl.y, w: opts.w || pl.w, h: opts.h || pl.h });
  }
  const s = new BrowserWindow({
    width: opts.w || 280,
    height: opts.h || 200,
    x: (typeof opts.x === 'number') ? opts.x : undefined,
    y: (typeof opts.y === 'number') ? opts.y : undefined,
    minWidth: 170,
    minHeight: 110,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  s._stickerId = opts.id || ('s_' + Date.now() + '_' + Math.floor(Math.random()*1000));
  s._stickerText = opts.text || '';
  s._stickerHtml = opts.html || '';   // оформленный текст (note_format.js); пусто — заметка из обычного
  s._stickerTitle = opts.title || '';
  s._stickerTitleHtml = opts.titleHtml || '';   // заголовок с оформлением (курсив, подчёркнутый)
  s._stickerTitleAlign = opts.titleAlign === 'center' ? 'center' : '';   // заголовок по центру
  s._stickerOpacity = opts.opacity;
  s._stickerDark = opts.dark;
  s._stickerFontSize = opts.fontSize;
  s.setAlwaysOnTop(true, 'screen-saver');
  // Заметка, созданная уже в игровом режиме, сразу должна быть сквозной
  if (noFocusMode) { if (!giveFocusBack(s)) GF.calm(s); setStickerClickThrough(s, true); }
  s.loadFile('windows/sticker.html');
  s.webContents.once('did-finish-load', () => {
    s.webContents.send('sticker-init', {
      text: s._stickerText, html: s._stickerHtml, title: s._stickerTitle, titleHtml: s._stickerTitleHtml, titleAlign: s._stickerTitleAlign,
      opacity: s._stickerOpacity, dark: s._stickerDark, fontSize: s._stickerFontSize,
    });
    if (noFocusMode) s.webContents.send('sticker-nofocus', true);
  });
  const save = () => { s._saveT && clearTimeout(s._saveT); s._saveT = setTimeout(persistStickers, 400); };
  s.on('move', save);
  s.on('resize', save);
  stickers.add(s);
  // Пока приложение закрывается, не пересохраняем — иначе затрём файл
  // на редеющем списке окон и потеряем позиции при следующем запуске.
  // место этой заметки — при перемещении, изменении размера и закрытии
  const place = () => { s._placeT && clearTimeout(s._placeT); s._placeT = setTimeout(() => rememberPlace(s), 400); };
  s.on('move', place);
  s.on('resize', place);
  s.on('close', () => { clearTimeout(s._placeT); rememberPlace(s); });
  s.on('closed', () => { stickers.delete(s); if (!isQuitting) persistStickers(); });
  return s;
}

// ═══════════════ БЫСТРЫЙ ИИ-ОВЕРЛЕЙ ПОВЕРХ ИГРЫ ═══════════════
// Компактное окно только с полем ввода и ответом. Вызов/скрытие по Ctrl+Q.
// Не крадёт фокус у игры (голосовой чат Majestic продолжает работать).
let aiOverlayWin = null;

function aiOverlayFile() { return path.join(app.getPath('userData'), 'ai_overlay_pos.json'); }
function loadAiOverlayPos() {
  try { return JSON.parse(fs.readFileSync(aiOverlayFile(), 'utf8')); } catch (e) { return null; }
}
function saveAiOverlayPos() {
  if (!aiOverlayWin || aiOverlayWin.isDestroyed()) return;
  try {
    const b = aiOverlayWin.getBounds();
    fs.writeFileSync(aiOverlayFile(), JSON.stringify({ x: b.x, y: b.y, w: b.width, h: b.height }));
  } catch (e) {}
}

// quiet — открыть, не забирая фокус у игры (голосовой вопрос: говорить можно,
// не выходя из игры, и звук игры не глохнет)
function createAiOverlay(quiet) {
  const pos = loadAiOverlayPos() || {};
  // Прозрачное окно без системной тени: скругление и рамку рисует сама
  // страница (раньше квадратное тёмное окно торчало углами из-за панели).
  // Высоту подгоняет страница под ответ (ai-overlay-fit), руками её не тянут.
  aiOverlayWin = new BrowserWindow({
    width: Math.max(380, Math.min(560, pos.w || 440)),
    height: 160,
    x: (typeof pos.x === 'number') ? pos.x : undefined,
    y: (typeof pos.y === 'number') ? pos.y : undefined,
    frame: false,
    show: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  aiOverlayWin.setAlwaysOnTop(true, 'screen-saver');
  aiOverlayWin.loadFile(path.join(__dirname, 'windows', 'ai-overlay.html'));
  // Показываем окно ТОЛЬКО когда контент готов — иначе прозрачное окно
  // может отрисоваться пустым/невидимым до загрузки ai-overlay.html.
  aiOverlayWin.once('ready-to-show', () => {
    if (quiet) { aiOverlayWin.showInactive(); try { aiOverlayWin.setOpacity(0.95); } catch (e) {} return; }
    aiOverlayWin.show();
    aiOverlayWin.focus();
    try { aiOverlayWin.setOpacity(0.95); } catch (e) {} // лёгкая прозрачность по умолчанию
  });
  const save = () => { aiOverlayWin._saveT && clearTimeout(aiOverlayWin._saveT); aiOverlayWin._saveT = setTimeout(saveAiOverlayPos, 400); };
  aiOverlayWin.on('move', save);
  aiOverlayWin.on('resize', save);
  aiOverlayWin.on('closed', () => { aiOverlayWin = null; });
  return aiOverlayWin;
}

let aiOverlayKey = 'Alt+Q';   // клавиша быстрого ИИ, какая реально назначена (подсказка в окне)
let aiOverlayAsked = false;   // в открытом окне уже задан вопрос — Alt+Q закрывает
// Окно Alt+Q снова принимает ввод: после вопроса оно было нефокусируемым
// (фокус ушёл обратно в игру, см. ai-overlay-return-focus)
function aiOverlayTakeFocus() {
  if (!aiOverlayWin || aiOverlayWin.isDestroyed()) return;
  aiOverlayWin.setFocusable(true);
  aiOverlayWin.setSkipTaskbar(true);   // setFocusable(true) сам кладёт окно в панель задач
  aiOverlayWin.show();
  aiOverlayWin.focus();
  aiOverlayAsked = false;   // окно очищается под новый вопрос (resetForInput)
  aiOverlayWin.webContents.send('ai-overlay-voicekey', voiceAskAccel);
  aiOverlayWin.webContents.send('ai-overlay-focus', aiOverlayKey);
}

function toggleAiOverlay() {
  if (aiOverlayWin && !aiOverlayWin.isDestroyed()) {
    // Видно и в фокусе — спрятать. Вопрос уже задан (ответ на экране или
    // ещё идёт) — тоже спрятать, даже если фокус в игре: так просил автор
    // 07.11.2026 («Alt+Q — закрыть»); новый вопрос — следующим Alt+Q.
    // Видно без вопроса, а фокус ушёл — вернуть фокус в поле.
    if (aiOverlayWin.isVisible() && (aiOverlayWin.isFocused() || aiOverlayAsked)) { aiOverlayAsked = false; hideAndLeave(aiOverlayWin); }
    else aiOverlayTakeFocus();
    return;
  }
  createAiOverlay();
  aiOverlayWin.webContents.once('did-finish-load', () => {
    aiOverlayWin.webContents.send('ai-overlay-voicekey', voiceAskAccel);
    aiOverlayWin.webContents.send('ai-overlay-focus', aiOverlayKey);
  });
}

ipcMain.on('ai-overlay-hide', () => { aiOverlayAsked = false; hideAndLeave(aiOverlayWin); });
// Вопрос отправлен — фокус обратно в игру, ответ остаётся на экране (звук
// игры возвращается, пока ИИ думает). Просит только само окно Alt+Q.
ipcMain.on('ai-overlay-return-focus', (e) => {
  if (!aiOverlayWin || aiOverlayWin.isDestroyed() || e.sender !== aiOverlayWin.webContents) return;
  if (giveFocusBack(aiOverlayWin)) aiOverlayWin.webContents.send('ai-overlay-away', aiOverlayKey);
});
// Щелчок в поле вопроса, когда фокус в игре: окно снова принимает ввод
ipcMain.on('ai-overlay-want-focus', (e) => {
  if (!aiOverlayWin || aiOverlayWin.isDestroyed() || e.sender !== aiOverlayWin.webContents) return;
  if (!aiOverlayWin.isFocused()) aiOverlayTakeFocus();
});
// Плитка «Быстрый ИИ» на главной: только открыть (уже открыто — в фокус), не переключать
ipcMain.on('ai-overlay-open', () => {
  if (aiOverlayWin && !aiOverlayWin.isDestroyed() && aiOverlayWin.isVisible()) { aiOverlayTakeFocus(); return; }
  toggleAiOverlay();
});
// Высота — по содержимому окна: ответ виден целиком. Ширина и место — прежние.
ipcMain.on('ai-overlay-fit', (e, h) => {
  if (!aiOverlayWin || aiOverlayWin.isDestroyed()) return;
  const b = aiOverlayWin.getBounds();
  const nh = Math.max(110, Math.min(680, Math.round(Number(h) || 0)));
  if (Math.abs(nh - b.height) > 1) aiOverlayWin.setBounds({ x: b.x, y: b.y, width: b.width, height: nh });
});
// ═══ Голосовой вопрос в Быстром ИИ (11.11.2026) ═══
// Своя клавиша: окно Alt+Q открывается, не забирая фокус у игры, и слушает
// одну фразу — микрофон закрывается сам после паузы (или вторым нажатием).
// Пишет звук само окно (Chromium) — Windows показывает значок микрофона ровно
// на это время; распознаёт GigaAM в службе Bodycam, звук нигде не хранится.
// Выключено — клавиша не занята, а доступ к микрофону запрещён всем окнам.
let voiceAskAccel = '';
let voiceAskListening = false;
function voiceAskPress() {
  if (!voiceAskAccel) return;
  if (aiOverlayWin && !aiOverlayWin.isDestroyed()) {
    if (voiceAskListening) { aiOverlayWin.webContents.send('ai-overlay-listen-stop'); return; }
    if (!aiOverlayWin.isVisible()) aiOverlayWin.showInactive();
    aiOverlayAsked = false;
    aiOverlayWin.webContents.send('ai-overlay-listen', voiceAskAccel);
    return;
  }
  createAiOverlay(true);
  aiOverlayWin.webContents.once('did-finish-load', () => {
    aiOverlayWin.webContents.send('ai-overlay-voicekey', voiceAskAccel);
    aiOverlayWin.webContents.send('ai-overlay-focus', aiOverlayKey);
    aiOverlayWin.webContents.send('ai-overlay-listen', voiceAskAccel);
  });
}
// null — выключить. Ответ: встала ли клавиша (false — занята другой программой)
ipcMain.handle('set-voiceask-hotkey', async (e, accel) => {
  if (voiceAskAccel) { try { globalShortcut.unregister(voiceAskAccel); } catch (err) {} }
  voiceAskAccel = '';
  if (!accel || typeof accel !== 'string') {
    if (aiOverlayWin && !aiOverlayWin.isDestroyed()) aiOverlayWin.webContents.send('ai-overlay-voicekey', '');
    return { ok: true, off: true };
  }
  const ok = await registerSoon(accel, voiceAskPress);
  if (ok) voiceAskAccel = accel;
  if (aiOverlayWin && !aiOverlayWin.isDestroyed()) aiOverlayWin.webContents.send('ai-overlay-voicekey', voiceAskAccel);
  return { ok };
});
ipcMain.on('ai-overlay-listening', (e, on) => {
  if (aiOverlayWin && !aiOverlayWin.isDestroyed() && e.sender === aiOverlayWin.webContents) voiceAskListening = !!on;
});
// Что нужно для голосового вопроса: служба Bodycam и скачанная GigaAM
function voiceAskReady() {
  const av = voiceAvailable();
  if (!av.supported) return { ok: false, error: 'Распознавание речи не входит в эту сборку.' };
  if (bodycamJob && bodycamJob.kind === 'install') return { ok: false, error: 'Распознавание речи ещё ставится — подождите немного.' };
  const n = voiceLightNeed();
  if (n) return { ok: false, error: 'Нужно распознавание речи' + (n.dl ? ' (скачать ' + (n.dl / 1073741824).toFixed(1).replace('.', ',') + ' ГБ)' : '') + ' — поставьте его во вкладке Bodycam. Оно одно на Bodycam, субтитры и голосовой вопрос.' };
  return { ok: true };
}
// Пока человек говорит — служба поднимается и грузит модель
ipcMain.handle('voice-dictate-warm', async (e) => {
  if (!aiOverlayWin || e.sender !== aiOverlayWin.webContents || !voiceAskAccel) return { ok: false };
  const r = voiceAskReady();
  if (!r.ok) return r;
  const h = await ensureVoiceProc();
  if (!h) return { ok: false, error: 'служба распознавания не запустилась' };
  await voiceReq('POST', '/dictate-warm', {});
  return { ok: true };
});
ipcMain.handle('voice-dictate', async (e, pcm) => {
  if (!aiOverlayWin || e.sender !== aiOverlayWin.webContents || !voiceAskAccel) return { ok: false, error: 'голосовой вопрос выключен' };
  if (typeof pcm !== 'string' || pcm.length > 1000000) return { ok: false, error: 'слишком длинная фраза' };
  const r = voiceAskReady();
  if (!r.ok) return r;
  voiceDictating++;
  try {
    const h = await ensureVoiceProc();
    if (!h) return { ok: false, error: 'служба распознавания не запустилась' };
    const res = await voiceReq('POST', '/dictate', { pcm });
    return res || { ok: false, error: 'служба не ответила' };
  } finally { voiceDictating--; voiceIdleTouch(); }
});
// Микрофон — только окну Alt+Q и только при включённом голосовом вопросе.
// Остальные разрешения — как было (Electron по умолчанию их даёт).
function micAllowed(wc) {
  return !!(voiceAskAccel && aiOverlayWin && !aiOverlayWin.isDestroyed() && wc === aiOverlayWin.webContents);
}
function setupMicPermission() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, perm, cb, details) => {
    if (perm === 'media') {
      const types = (details && details.mediaTypes) || [];
      return cb(micAllowed(wc) && types.indexOf('video') < 0);
    }
    cb(true);
  });
  ses.setPermissionCheckHandler((wc, perm) => perm === 'media' ? micAllowed(wc) : true);
}

// ═══ Сцена на двоих (13.11.2026) ═══
// Два офицера в одной сцене Bodycam: соединение с комнатой на воркере
// (worker-duo/) по коду из 6 знаков. Отсюда — только соединение и
// переподключение; что слать и что принимать, решает окно (VoiceBrain.duo).
// Через комнату идут только факты сцены — этапы, сроки, режим, пункты прав;
// реплик и звука нет. Обрыв — переподключение (1–15 с), окно затем досылает
// своё целиком и получает чужое.
const DUO_URL = process.env.PROTOCOL_DUO_URL || ''   /* сервер автора убран из открытой версии — поднимите свой, см. app/README.md */;
const DUO_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
let duo = null;     // { code, server, create, ws, tries, timer, ping, fatal }
function duoEmit(ev) { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('duo-event', ev); }
function duoOpen() {
  const d = duo;
  if (!d) return;
  let ws;
  try {
    ws = new WebSocket(DUO_URL + '/room/' + d.code + '?create=' + (d.create ? 1 : 0) + '&server=' + encodeURIComponent(d.server) + '&v=1');
  } catch (e) { duoRetry(); return; }
  d.ws = ws;
  ws.onopen = () => {
    if (duo !== d) { try { ws.close(1000); } catch (e) {} return; }
    d.tries = 0;
    duoEmit({ t: 'link', on: true });
    clearInterval(d.ping);
    d.ping = setInterval(() => { try { if (ws.readyState === 1) ws.send('{"t":"ping"}'); } catch (e) {} }, 25000);
  };
  ws.onmessage = (m) => {
    if (duo !== d) return;
    let x;
    try { x = JSON.parse(String(m.data)); } catch (e) { return; }
    if (!x || x.t === 'pong') return;
    if (x.t === 'welcome') d.create = false;      // переподключение — уже не «создать»
    if (x.t === 'error') d.fatal = x.why;
    duoEmit(x);
  };
  ws.onclose = () => {
    clearInterval(d.ping);
    if (duo !== d) return;
    duoEmit({ t: 'link', on: false });
    if (d.fatal) { duo = null; return; }
    duoRetry();
  };
  ws.onerror = () => {};
}
function duoRetry() {
  const d = duo;
  if (!d) return;
  d.tries += 1;
  clearTimeout(d.timer);
  d.timer = setTimeout(() => { if (duo === d) duoOpen(); }, [1000, 2000, 4000, 8000, 15000][Math.min(d.tries - 1, 4)]);
}
function duoLeave() {
  const d = duo;
  duo = null;
  if (!d) return;
  clearTimeout(d.timer);
  clearInterval(d.ping);
  try { if (d.ws) d.ws.close(1000); } catch (e) {}
}
ipcMain.handle('duo-join', (e, o) => {
  if (!mainWindow || e.sender !== mainWindow.webContents) return { ok: false };
  const code = String((o && o.code) || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!DUO_CODE_RE.test(code)) return { ok: false, error: 'Код — 6 знаков: буквы и цифры' };
  if (!DUO_URL) return { ok: false, error: 'Сцена на двоих не настроена: нет своего сервера комнат (servers/README.md)' };
  duoLeave();
  duo = { code, server: String((o && o.server) || '').slice(0, 40), create: !!(o && o.create), tries: 0 };
  duoOpen();
  return { ok: true, code };
});
ipcMain.on('duo-leave', (e) => { if (mainWindow && e.sender === mainWindow.webContents) duoLeave(); });
ipcMain.on('duo-send', (e, msg) => {
  if (!mainWindow || e.sender !== mainWindow.webContents || !duo || !duo.ws || duo.ws.readyState !== 1 || !msg) return;
  try { duo.ws.send(JSON.stringify(msg)); } catch (err) {}
});

// ═══ Статья с экрана (12.11.2026) ═══
// Клавиша: снимок экрана под курсором → окно во весь экран с этим снимком →
// выделить мышью текст (Enter — весь экран) → распознавание Windows на этом ПК
// → главное окно находит статьи (номера и по смыслу) → карточки рядом с
// выделением. Снимок живёт только в памяти, на диск — лишь вырезка на время
// распознавания (удаляется сразу), в сеть ничего не уходит.
const OCR = require('./system/screen_ocr.js');
let pickWin = null, pickImg = null, pickAccel = '', pickSeq = 0;
const pickWait = new Map();     // номер запроса → resolve ответа главного окна
async function screenPickPress() {
  if (pickWin && !pickWin.isDestroyed()) { pickWin.close(); return; }
  const disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const sf = disp.scaleFactor || 1;
  let src = null;
  try {
    const list = await desktopCapturer.getSources({ types: ['screen'],
      thumbnailSize: { width: Math.round(disp.size.width * sf), height: Math.round(disp.size.height * sf) } });
    src = list.find((x) => String(x.display_id) === String(disp.id)) || list[0];
  } catch (e) {}
  if (!src || !src.thumbnail || src.thumbnail.isEmpty()) return;
  pickImg = src.thumbnail;
  const b = disp.bounds;
  pickWin = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    frame: false, show: false, resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, backgroundColor: '#000000', hasShadow: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js') },
  });
  pickWin.setAlwaysOnTop(true, 'screen-saver');
  pickWin.loadFile(path.join(__dirname, 'windows', 'screen-pick.html'));
  const img = pickImg;
  pickWin.webContents.once('did-finish-load', () => {
    if (!pickWin || pickWin.isDestroyed()) return;
    // JPEG вместо PNG: снимок 4K в PNG — десятки мегабайт строкой через IPC
    pickWin.webContents.send('pick-image', { src: 'data:image/jpeg;base64,' + img.toJPEG(88).toString('base64'), key: pickAccel });
  });
  pickWin.once('ready-to-show', () => { if (pickWin && !pickWin.isDestroyed()) { pickWin.show(); pickWin.focus(); } });
  pickWin.on('closed', () => { pickWin = null; pickImg = null; });
}
ipcMain.handle('set-screenpick-hotkey', async (e, accel) => {
  if (pickAccel) { try { globalShortcut.unregister(pickAccel); } catch (err) {} }
  pickAccel = '';
  if (!accel || typeof accel !== 'string') return { ok: true, off: true };
  const ok = await registerSoon(accel, () => { screenPickPress(); });
  if (ok) pickAccel = accel;
  return { ok };
});
// Выделение (в пикселях окна; пусто — весь экран) → текст → статьи
ipcMain.handle('pick-ocr', async (e, r) => {
  if (!pickWin || e.sender !== pickWin.webContents || !pickImg) return { error: 'окно закрыто' };
  const full = pickImg.getSize();
  const k = full.width / Math.max(1, pickWin.getBounds().width);
  let img = pickImg;
  if (r && r.w >= 6 && r.h >= 6) {
    const x = Math.max(0, Math.round(r.x * k)), y = Math.max(0, Math.round(r.y * k));
    img = pickImg.crop({ x, y, width: Math.min(full.width - x, Math.round(r.w * k)), height: Math.min(full.height - y, Math.round(r.h * k)) });
  }
  // мелкий текст игрового чата распознаётся заметно лучше, если его увеличить
  const sz = img.getSize();
  if (sz.height < 700 && sz.width < 2400) img = img.resize({ width: sz.width * 2, quality: 'best' });
  const file = path.join(app.getPath('temp'), 'protocol_ocr_' + process.pid + '_' + Date.now() + '.png');
  let res;
  try {
    fs.writeFileSync(file, img.toPNG());
    res = await OCR.ocrFile(file);
  } finally {
    try { fs.unlinkSync(file); } catch (err) {}
  }
  if (res.error) return res.error === 'nolang' ? { error: 'nolang' } : { error: 'Не получилось распознать: ' + res.error };
  const text = res.lines.join('\n');
  if (!text.trim()) return { lines: [], found: [] };
  if (!mainWindow || mainWindow.isDestroyed()) return { lines: res.lines, found: [], error: 'Главное окно Protocol закрыто — статьи искать негде.' };
  const id = ++pickSeq;
  const found = await new Promise((resolve) => {
    pickWait.set(id, resolve);
    mainWindow.webContents.send('screen-text', { id, text });
    setTimeout(() => { if (pickWait.has(id)) { pickWait.delete(id); resolve(null); } }, 8000);
  });
  return { lines: res.lines, found: (found && found.items) || [], error: found ? '' : 'Protocol не ответил' };
});
ipcMain.on('screen-text-result', (e, r) => {
  if (!mainWindow || e.sender !== mainWindow.webContents || !r) return;
  const done = pickWait.get(r.id);
  if (done) { pickWait.delete(r.id); done(r); }
});
// Карточка статьи или «искать в Protocol» — открыть в главном окне, окно выделения закрыть
ipcMain.on('pick-open', (e, ref) => {
  if (!pickWin || e.sender !== pickWin.webContents || typeof ref !== 'string' || ref.length > 200) return;
  pickWin.close();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('scene-action', { type: 'ref', ref });
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});
ipcMain.on('pick-close', (e) => { if (pickWin && e.sender === pickWin.webContents) pickWin.close(); });

// Щелчок по статье в ответе — Protocol открывает её (тот же путь, что ссылки Bodycam).
// Предел длины — 200, как у «Статьи с экрана»: метка места с названием закона свода
// («СЗГС ст.1 («О средствах массовой информации штата»)», 08.12.2026) длиннее прежних 40.
ipcMain.on('ai-overlay-ref', (e, ref) => {
  if (mainWindow && !mainWindow.isDestroyed() && typeof ref === 'string' && ref.length <= 200) {
    mainWindow.webContents.send('scene-action', { type: 'ref', ref });
  }
});

// ═══ Памятка офицера (10.12.2026, просьба пользователя через автора) ═══
// Окно поверх игры: порядок задержания, Миранда, сроки, госслужащий, ордер — из
// законов выбранного сервера (memo_data.js) — и свои статьи офицера. Сводку
// собирает главное окно (там законы) и присылает сюда готовой (memo-data); окно
// ничего не считает. Фокус у игры не забирает, в «Фокусе игры» сквозное.
// Открывается кнопкой в «Избранном» (клавиши нет — решение автора 10.12.2026).
let memoWin = null;
let memoCache = null;    // последняя сводка из главного окна: окно может открыться раньше
const memoFile = () => path.join(app.getPath('userData'), 'memo-window.json');
function loadMemoPos() { try { return JSON.parse(fs.readFileSync(memoFile(), 'utf8')) || {}; } catch (e) { return {}; } }
// «На весь экран» (12.12.2026): место обычного окна при этом не трогаем — в него возвращаются
let memoHud = false;
function saveMemoPos() {
  if (!memoWin || memoWin.isDestroyed()) return;
  try {
    const b = memoWin.getBounds(), was = loadMemoPos();
    const p = memoHud ? { x: was.x, y: was.y, w: was.w, h: was.h, hud: true, at: { x: b.x, y: b.y } } : { x: b.x, y: b.y, w: b.width, h: b.height };
    fs.writeFileSync(memoFile(), JSON.stringify(p));
  } catch (e) {}
}
// На 1 px ниже экрана: окно ровно во весь экран Windows приняла бы за полноэкранную
// программу (прячет панель задач, глушит уведомления)
function memoHudBounds(near) {
  const b = screen.getDisplayMatching(near).bounds;
  return { x: b.x, y: b.y, width: b.width, height: b.height - 1 };
}
function setMemoHud(on) {
  if (!memoWin || memoWin.isDestroyed() || on === memoHud) return;
  const cur = memoWin.getBounds();
  if (on) { saveMemoPos(); memoHud = true; memoWin.setBounds(memoHudBounds(cur)); }
  else { memoHud = false; memoWin.setBounds(memoBounds()); }
  saveMemoPos();
  memoWin.webContents.send('memo-hud', memoHud);
  applyMemoFocus();
}
ipcMain.on('memo-hud', (e, on) => { if (memoWin && e.sender === memoWin.webContents) setMemoHud(!!on); });
// Мышь над пустым местом — игре, над карточкой или пультом — памятке: следит само окно
// (движения доходят и до сквозного — forward), как у окна Bodycam
ipcMain.on('memo-through', (e, on) => {
  if (!memoWin || memoWin.isDestroyed() || e.sender !== memoWin.webContents || noFocusMode || !memoHud) return;
  try { memoWin.setIgnoreMouseEvents(!!on, { forward: true }); } catch (err) {}
});
// Сохранённое место, если оно на каком-нибудь экране; иначе — у правого края основного
function memoBounds() {
  const pos = loadMemoPos();
  const w = Math.max(300, Math.min(1400, pos.w || 600)), h = Math.max(200, Math.min(1200, pos.h || 520));
  if (typeof pos.x === 'number' && typeof pos.y === 'number') {
    const vis = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return pos.x + 60 > a.x && pos.x < a.x + a.width - 60 && pos.y >= a.y - 10 && pos.y < a.y + a.height - 40;
    });
    if (vis) return { x: pos.x, y: pos.y, width: w, height: h };
  }
  const a = screen.getPrimaryDisplay().workArea;
  return { x: a.x + a.width - w - 24, y: a.y + 80, width: Math.min(w, a.width - 48), height: Math.min(h, a.height - 120) };
}
function applyMemoFocus() {
  if (!memoWin || memoWin.isDestroyed()) return;
  try { memoWin.setIgnoreMouseEvents(noFocusMode || memoHud, { forward: true }); } catch (e) {}
  try { memoWin.webContents.send('memo-nofocus', noFocusMode); } catch (e) {}
}
function createMemoWin() {
  const saved = loadMemoPos();
  memoHud = saved.hud === true;
  const at = memoHud && saved.at && Number.isFinite(saved.at.x) && Number.isFinite(saved.at.y) ? { x: saved.at.x, y: saved.at.y, width: 200, height: 200 } : null;
  memoWin = new BrowserWindow(Object.assign(memoHud ? memoHudBounds(at || memoBounds()) : memoBounds(), {
    minWidth: 300,
    minHeight: 200,
    frame: false,
    show: false,
    // прозрачное, без системной тени: скругление и рамку рисует страница (как Alt+Q и Bodycam)
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    // фокус у игры не забирает: памятку читают, не выходя из игры (прокрутка колесом работает и так)
    focusable: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js') },
  }));
  // новое окно Electron урезает до рабочей области — без панели задач (жалоба 16.12.2026): весь экран задаём ещё раз
  if (memoHud) memoWin.setBounds(memoHudBounds(at || memoBounds()));
  memoWin.setAlwaysOnTop(true, 'screen-saver');
  // на весь экран — сразу, с первого кадра: иначе карточки сначала легли бы как в обычном окне
  memoWin.loadFile(path.join(__dirname, 'windows', 'memo.html'), memoHud ? { hash: 'hud' } : {});
  // Показать — когда карточки уже на своих местах (memo-painted), а не при первой отрисовке:
  // страница сначала пустая, и на весь экран было видно, как карточки прыгают (жалоба 12.12.2026)
  const w = memoWin;
  w._show = () => {
    if (w._shown || w.isDestroyed()) return;
    w._shown = true;
    w.showInactive();
    applyMemoFocus();
  };
  w.once('ready-to-show', () => setTimeout(w._show, 1500));      // страница не ответила — всё равно показать
  const save = () => { memoWin._t && clearTimeout(memoWin._t); memoWin._t = setTimeout(saveMemoPos, 400); };
  memoWin.on('move', save);
  memoWin.on('resize', save);
  memoWin.on('closed', () => { memoWin = null; });
  return memoWin;
}
function memoShown() { return !!(memoWin && !memoWin.isDestroyed() && memoWin.isVisible()); }
function memoTell() { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('memo-shown', memoShown()); }
function memoShow() {
  if (memoWin && !memoWin.isDestroyed()) {
    if (memoHud) {                              // разрешение экрана могло смениться
      const b = memoWin.getBounds(), t = memoHudBounds(b);
      if (b.x !== t.x || b.y !== t.y || b.width !== t.width || b.height !== t.height) memoWin.setBounds(t);
    }
    memoWin._shown = true; memoWin.showInactive(); applyMemoFocus();
  }
  else createMemoWin().once('show', memoTell);
  memoTell();
}
function memoHide() { if (memoWin && !memoWin.isDestroyed()) { memoWin._shown = true; hideAndLeave(memoWin); } memoTell(); }
ipcMain.on('memo-open', (e, on) => { if (on === false) memoHide(); else memoShow(); });
ipcMain.on('memo-hide', (e) => { if (memoWin && e.sender === memoWin.webContents) memoHide(); });
ipcMain.on('memo-data', (e, d) => {
  if (!mainWindow || e.sender !== mainWindow.webContents || !d || typeof d !== 'object') return;
  memoCache = d;
  if (memoWin && !memoWin.isDestroyed()) memoWin.webContents.send('memo-data', memoCache);
});
ipcMain.on('memo-painted', (e) => { if (memoWin && !memoWin.isDestroyed() && e.sender === memoWin.webContents && memoWin._show) memoWin._show(); });
ipcMain.on('memo-ready', (e) => {
  if (!memoWin || e.sender !== memoWin.webContents) return;
  memoWin.webContents.send('memo-hud', memoHud);
  if (memoCache) memoWin.webContents.send('memo-data', memoCache);
  memoWin.webContents.send('memo-nofocus', noFocusMode);
});
// Номер статьи в памятке — открыть в Protocol (тот же путь, что ссылки Bodycam: окно выходит вперёд)
ipcMain.on('memo-ref', (e, ref) => {
  if (!memoWin || e.sender !== memoWin.webContents) return;
  if (mainWindow && !mainWindow.isDestroyed() && typeof ref === 'string' && ref.length <= 200) {
    mainWindow.webContents.send('scene-action', { type: 'ref', ref });
  }
});
// Перенос и размер — своими руками (окно нефокусируемое), как у окна Bodycam
let memoGesture = null;
function memoGestureStart(p) { if (p.begin || !memoGesture) memoGesture = memoWin.getBounds(); return memoGesture; }
ipcMain.on('memo-move', (e, p) => {
  if (memoHud || !memoWin || memoWin.isDestroyed() || e.sender !== memoWin.webContents || !p) return;
  const dx = Math.round(Number(p.dx)), dy = Math.round(Number(p.dy));
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
  const g = memoGestureStart(p);
  memoWin.setPosition(g.x + dx, g.y + dy);
});
ipcMain.on('memo-resize', (e, p) => {
  if (memoHud || !memoWin || memoWin.isDestroyed() || e.sender !== memoWin.webContents || !p) return;
  const dw = Math.round(Number(p.dw)), dh = Math.round(Number(p.dh));
  if (!Number.isFinite(dw) || !Number.isFinite(dh)) return;
  const g = memoGestureStart(p);
  const area = screen.getDisplayMatching(memoWin.getBounds()).workAreaSize;
  memoWin.setSize(Math.max(300, Math.min(g.width + dw, area.width)), Math.max(200, Math.min(g.height + dh, area.height)));
});
// Своя заметка в памятке: печатать можно только в окне с фокусом — берём его на время
// правки (как поле Alt+Q) и сразу отдаём игре (giveFocusBack; настройка выключена —
// окно просто снова нефокусируемое)
ipcMain.on('memo-want-focus', (e) => {
  if (!memoWin || memoWin.isDestroyed() || e.sender !== memoWin.webContents) return;
  try { memoWin.setFocusable(true); memoWin.setSkipTaskbar(true); memoWin.show(); memoWin.focus(); } catch (err) {}
});
ipcMain.on('memo-release-focus', (e) => {
  if (!memoWin || memoWin.isDestroyed() || e.sender !== memoWin.webContents) return;
  try { if (memoWin.isFocused()) leave(memoWin); else GF.calm(memoWin); } catch (err) {}
});
// ✕ у своей статьи в окне — убрать её из памятки: список хранит главное окно
ipcMain.on('memo-act', (e, a) => {
  if (!memoWin || e.sender !== memoWin.webContents || !a || typeof a !== 'object') return;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('memo-action', a);
});
// Копирование из памятки — через главный процесс: окно без фокуса navigator.clipboard не пускает
// (так же «Копировать» в Alt+Q молча не работала, 03.12.2026)
ipcMain.on('memo-copy', (e, t) => {
  if (!memoWin || e.sender !== memoWin.webContents || typeof t !== 'string') return;
  try { require('electron').clipboard.writeText(t.slice(0, 20000)); } catch (err) {}
});

// Мост: оверлей просит ответ ИИ у главного окна (там база законов и вся логика askAI).
// Оверлей шлёт 'overlay-ask' → пересылаем в главное окно → ответ 'overlay-ask-result' → назад в оверлей.
// ═══════════════ ОБНОВЛЕНИЕ БАЗЫ ЗАКОНОВ (через воркер-прокси) ═══════════════
// Каркас: скачивает manifest.json и {server}.json с воркера базы, кладёт в userData/data/.
// TODO(дома): подставить реальный адрес воркера и APP_SECRET (лучше из ai_config, не хардкодить).
const DATA_WORKER_URL = ''   /* сервер автора убран из открытой версии — поднимите свой, см. app/README.md */; // адрес воркера базы
const DATA_APP_SECRET = ''   /* сервер автора убран из открытой версии — поднимите свой, см. app/README.md */;                          // APP_SECRET воркера базы

function userDataDir() {
  const d = path.join(app.getPath('userData'), 'data');
  try { fs.mkdirSync(d, { recursive: true }); } catch (e) {}
  return d;
}

// Скачать один файл (manifest.json или {server}.json) с воркера базы.
function fetchDataFile(file, v) {
  return new Promise((resolve, reject) => {
    // Пустой адрес — сборка из открытых исходников без своего сервера базы:
    // встроенная база работает, обновлять её неоткуда (см. app/README.md)
    if (!DATA_WORKER_URL) { reject(new Error('сервер базы не настроен — встроенная база работает, обновлений не будет')); return; }
    // v — отпечаток набора из манифеста: воркер держит копию по нему, и старая копия
    // не подменит новую (worker-data/worker.js, 29.11.2026)
    const url = DATA_WORKER_URL + '/?file=' + encodeURIComponent(file) + (v ? '&v=' + encodeURIComponent(v) : '');
    const req = https.get(url, { headers: { 'x-app-secret': DATA_APP_SECRET } }, (res) => {
      if (res.statusCode !== 200) { reject(new Error('HTTP ' + res.statusCode)); res.resume(); return; }
      // Байтами, текст — в конце. До 4.2.0 здесь было «data += c»: каждый
      // кусок ответа превращался в текст отдельно, и русская буква (два байта
      // в UTF-8), разрезанная на границе кусков, становилась «�». Скачанная
      // база выходила с испорченными словами — «у��азанных», «20 дн��й»: у
      // автора ~1800 таких мест на 19 серверов (в Protocol-Data их ноль).
      // Чинит уже скачанное repairDownloadedData() при запуске.
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      // обрыв посреди ответа: без этого промис не завершался, а скачивания базы
      // идут по очереди — зависший держал бы и все следующие (30.11.2026)
      res.on('error', reject);
      res.on('close', () => { if (!res.complete) reject(new Error('связь оборвалась')); });
    });
    req.on('error', reject);
    req.setTimeout(20000, () => { req.destroy(new Error('timeout')); });
  });
}

// ── Какие наборы устарели (29.11.2026) — логика в data_sets.js ──
const DS = require('./system/data_sets.js');
function readJsonSafe(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } }
function bundledManifest() {
  try {
    const br = path.join(__dirname, 'data', 'manifest.json.br');
    if (fs.existsSync(br)) return JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(br)).toString('utf8'));
  } catch (e) {}
  return readJsonSafe(path.join(__dirname, 'data', 'manifest.json'));   // npm start до pack-data
}
function localManifest() { return readJsonSafe(path.join(userDataDir(), 'manifest.json')); }
function haveDownloaded(s) { return fs.existsSync(path.join(userDataDir(), s + '.json')); }
const staleServers = (remote, local, bundled) => DS.staleServers(remote, local, bundled, haveDownloaded);
const effectiveDate = (servers, local, bundled) => DS.effectiveDate(servers, local, bundled, haveDownloaded);

// При запуске: скачанный набор, который старше встроенного в этой версии
// приложения, убирается — берётся встроенный (он свежее).
function retireOlderDownloads() {
  try {
    const b = bundledManifest();
    if (!b || !b.updated) return;
    const dir = userDataDir();
    const local = localManifest();
    if (!local) return;
    const downloaded = fs.readdirSync(dir).filter((f) => /\.json$/i.test(f) && f !== 'manifest.json')
      .map((f) => f.replace(/\.json$/i, ''));
    const gone = [];
    DS.olderThanBundled(downloaded, local, b).forEach((s) => {
      try { fs.unlinkSync(path.join(dir, s + '.json')); gone.push(s); } catch (e) {}
    });
    if (!gone.length) return;
    gone.forEach((s) => { if (local.fetched) delete local.fetched[s]; if (local.fetchedSha) delete local.fetchedSha[s]; });
    const all = Object.keys(Object.assign({}, local.servers || {}, b.servers || {}));
    local.updated = effectiveDate(all, local, b);
    local.date = String(local.updated || '').slice(0, 10);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(local));
    console.log('база: скачанные наборы старше встроенных убраны — ' + gone.join(', '));
  } catch (e) {}
}

// Проверить, есть ли обновление.
ipcMain.handle('data-check-update', async () => {
  try {
    const remote = JSON.parse(await fetchDataFile('manifest.json'));
    const local = localManifest();
    const bundled = bundledManifest();
    const remoteServers = remote.servers || {};
    // Манифест без наборов обновлением не считаем — качать всё равно нечего,
    // а зелёная кнопка «база устарела» увела бы в тупик (см. data-download).
    const usable = Object.keys(remoteServers).length > 0;
    const stale = usable ? staleServers(remote, local, bundled) : [];
    const remoteDay = remote.date || String(remote.updated || '').slice(0, 10);
    const localDay = String(effectiveDate(Object.keys(remoteServers), local, bundled) || '').slice(0, 10)
      || (local && local.date) || '';
    return { ok: true, remoteDate: remoteDay, localDate: localDay,
             hasUpdate: stale.length > 0, servers: remoteServers,
             stale: stale, staleCount: stale.length };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
});

// Скачать базу: только устаревшие наборы (по умолчанию), все (opts.all), один
// сервер или выбранные. Сохраняет в userData/data/.
// По очереди (30.11.2026): фоновое скачивание и кнопка не качают одно и то же
// дважды — второй вызов ждёт первого и находит, что устаревших уже нет.
let dataDlQueue = Promise.resolve();
ipcMain.handle('data-download', (e, opts) => {
  const run = dataDlQueue.then(() => dataDownload(opts));
  dataDlQueue = run.catch(() => {});
  return run;
});
async function dataDownload(opts) {
  opts = opts || {};
  try {
    const remote = JSON.parse(await fetchDataFile('manifest.json'));
    // Пустой манифест — признак сорванной сборки на стороне данных.
    // Записывать его нельзя: список серверов обнулится, а локальная дата
    // сравняется с удалённой, и приложение больше НИКОГДА не предложит
    // обновиться — пользователь останется с пустой базой без выхода.
    if (!remote.servers || !Object.keys(remote.servers).length) {
      return { ok: false, error: 'на сервере пустой манифест — база не обновлена' };
    }
    const bundled = bundledManifest();
    let servers;
    if (Array.isArray(opts.servers) && opts.servers.length) servers = opts.servers; // выбранные
    else if (opts.server) servers = [opts.server];                                // только текущий
    else if (opts.all) servers = Object.keys(remote.servers);                     // все, даже свежие
    else servers = staleServers(remote, localManifest(), bundled);                // только устаревшие
    if (!servers.length) return { ok: true, downloaded: 0, total: 0, upToDate: true };
    let done = 0;
    const fetched = [];
    for (const srv of servers) {
      try {
        // имя набора — только буквы, цифры и «_-»: оно идёт в путь файла
        if (typeof srv !== 'string' || !/^[a-z0-9_-]+$/i.test(srv)) continue;
        const want = ((remote.servers[srv] || {}).sha) || '';
        const content = await fetchDataFile(srv + '.json', want);
        // Отпечаток скачанного должен совпасть с манифестом: иначе кэш (GitHub,
        // Cloudflare) отдал старую копию при новом манифесте, и набор записался бы
        // «свежим» со старым текстом — до следующей правки закона (29.11.2026).
        if (want && DS.fingerprint(content) !== want) throw new Error('набор ' + srv + ': отпечаток не совпал — попробуем позже');
        // Скачанный файл важнее встроенного, поэтому мусор (обрезанный ответ,
        // страница ошибки) оставил бы сервер без законов до следующей удачной
        // загрузки. Пишем только разобранный JSON с непустыми наборами, и через
        // временный файл: оборванная запись не заменит рабочий.
        const doc = JSON.parse(content);
        if (!doc || typeof doc !== 'object' || !Object.keys(doc).length || content.indexOf('�') !== -1) {
          throw new Error('набор ' + srv + ' пришёл повреждённым');
        }
        const dst = path.join(userDataDir(), srv + '.json');
        fs.writeFileSync(dst + '.part', content);
        fs.renameSync(dst + '.part', dst);
        done++; fetched.push(srv);
        // сообщаем прогресс в окно
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('data-download-progress', { done, total: servers.length, server: srv });
        }
      } catch (err) {
        // один сервер не скачался — продолжаем остальные
      }
    }
    // Манифест сохраняем ТОЛЬКО после удачной загрузки: иначе локальная дата
    // догонит удалённую при сорванном скачивании и обновление «потеряется».
    if (done) {
      const local = localManifest() || {};
      // Отметка «когда и какой этот набор скачан» — по ней видно, что свежее.
      const have = Object.assign({}, local.fetched || {});
      const haveSha = Object.assign({}, local.fetchedSha || {});
      fetched.forEach((srv) => {
        have[srv] = remote.updated || '';
        haveSha[srv] = ((remote.servers[srv] || {}).sha) || '';
      });
      const merged = {
        updated: local.updated || '', date: local.date || '',
        // servers берём удалённый целиком: это список ДОСТУПНОСТИ, а не свежести.
        // Урезать его нельзя — иначе не скачанные серверы пропадут из интерфейса,
        // хотя их данные лежат встроенными в самом приложении.
        servers: remote.servers,
        fetched: have, fetchedSha: haveSha,
      };
      // Дату базы поднимаем до удалённой, ТОЛЬКО когда устаревших не осталось.
      // Раньше сюда писался полный манифест после любой загрузки: качаешь один
      // сервер — локальная дата догоняет удалённую, и остальные остаются старыми
      // навсегда, без единого намёка.
      if (!staleServers(remote, merged, bundled).length) {
        merged.updated = remote.updated || '';
        merged.date = remote.date || String(remote.updated || '').slice(0, 10);
      }
      fs.writeFileSync(path.join(userDataDir(), 'manifest.json'), JSON.stringify(merged));
    }
    return { ok: done > 0, downloaded: done, total: servers.length };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

// Прочитать локальный (скачанный) файл базы из userData/data/. Вернёт текст или null.
ipcMain.handle('data-read-local', async (e, file) => {
  try {
    if (typeof file !== 'string' || !/^[a-z0-9_.-]+$/i.test(file)) return null;
    const p = path.join(app.getPath('userData'), 'data', file);
    if (!fs.existsSync(p)) return null;
    return fs.readFileSync(p, 'utf8');
  } catch (e) {
    return null;
  }
});

// Встроенная база: data/{file}.br рядом с приложением, сжатая brotli.
//
// Зачем сжатие. Полная база 19 серверов — 33 МБ несжатого JSON, и всё это
// раньше ехало в .exe как есть. Выкинуть её нельзя: приложение обязано
// работать офлайн с первого запуска, даже если человек никогда не включит
// сеть. Brotli решает обе задачи разом — 33 МБ → 3.6 МБ, а распаковка
// самого большого сервера занимает ~2.5 мс, меньше чем JSON.parse после неё.
const zlib = require('zlib');
ipcMain.handle('data-read-bundled', async (e, file) => {
  try {
    if (typeof file !== 'string' || !/^[a-z0-9_.-]+$/i.test(file)) return null;
    const p = path.join(__dirname, 'data', file + '.br');
    if (!fs.existsSync(p)) return null;
    return zlib.brotliDecompressSync(fs.readFileSync(p)).toString('utf8');
  } catch (e) {
    return null;
  }
});

ipcMain.on('overlay-ask', (e, question) => {
  if (aiOverlayWin && !aiOverlayWin.isDestroyed() && e.sender === aiOverlayWin.webContents) aiOverlayAsked = true;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('ai-overlay-query', question);
  } else if (aiOverlayWin && !aiOverlayWin.isDestroyed()) {
    aiOverlayWin.webContents.send('overlay-ask-result', { error: 'Главное окно закрыто. Открой Protocol.' });
  }
});
// Мгновенный поиск в окне Alt+Q (13.11.2026): окно спрашивает, главное окно
// ищет по базе (тот же поиск, что у ИИ, но без ИИ) и отвечает списком статей
ipcMain.on('overlay-search', (e, q) => {
  if (!aiOverlayWin || aiOverlayWin.isDestroyed() || e.sender !== aiOverlayWin.webContents) return;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('ai-overlay-search', q);
  else aiOverlayWin.webContents.send('overlay-search-result', { id: q && q.id, items: [], error: 'Главное окно закрыто. Откройте Protocol.' });
});
ipcMain.on('overlay-search-answer', (e, r) => {
  if (aiOverlayWin && !aiOverlayWin.isDestroyed() && mainWindow && e.sender === mainWindow.webContents) aiOverlayWin.webContents.send('overlay-search-result', r || {});
});
// «Плохой ответ» в окне Alt+Q: просьба — в главное окно, итог — обратно (01.12.2026)
ipcMain.on('overlay-feedback', (e) => {
  if (!aiOverlayWin || aiOverlayWin.isDestroyed() || e.sender !== aiOverlayWin.webContents) return;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('ai-overlay-feedback');
});
ipcMain.on('overlay-feedback-done', (e, r) => {
  if (!mainWindow || e.sender !== mainWindow.webContents) return;
  if (aiOverlayWin && !aiOverlayWin.isDestroyed()) aiOverlayWin.webContents.send('overlay-feedback-done', r || {});
});
ipcMain.on('overlay-ask-answer', (e, result) => {
  if (aiOverlayWin && !aiOverlayWin.isDestroyed()) {
    aiOverlayWin.webContents.send('overlay-ask-result', result || {});
  }
});
ipcMain.on('ai-overlay-close', () => { if (aiOverlayWin && !aiOverlayWin.isDestroyed()) aiOverlayWin.close(); });
ipcMain.on('ai-overlay-opacity', (e, v) => {
  if (aiOverlayWin && !aiOverlayWin.isDestroyed()) {
    var a = Math.max(0.2, Math.min(1, (Number(v) || 100) / 100));
    try { aiOverlayWin.setOpacity(a); } catch (err) {}
  }
});

ipcMain.on('create-sticker', (e, payload) => {
  spawnSticker({ text: payload || '' });
  persistStickers();
});

// Создать заметку с сохранёнными настройками (из избранного)
ipcMain.on('create-sticker-with', (e, arg) => {
  const o = arg || {};
  spawnSticker({ text: o.text || '', html: typeof o.html === 'string' ? o.html : '', title: o.title || '',
    titleHtml: typeof o.titleHtml === 'string' ? o.titleHtml : '', titleAlign: o.titleAlign, fontSize: o.fontSize,
    opacity: (o.opacity != null ? o.opacity : 95), dark: o.dark });
  persistStickers();
});

ipcMain.on('sticker-update', (e, patch) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return;
  if (patch.text !== undefined) w._stickerText = patch.text;
  if (typeof patch.html === 'string') w._stickerHtml = patch.html;
  if (patch.title !== undefined) w._stickerTitle = patch.title;
  if (typeof patch.titleHtml === 'string') w._stickerTitleHtml = patch.titleHtml;
  if (patch.titleAlign !== undefined) w._stickerTitleAlign = patch.titleAlign === 'center' ? 'center' : '';
  if (patch.opacity !== undefined) w._stickerOpacity = patch.opacity;
  if (patch.dark !== undefined) w._stickerDark = patch.dark;
  if (patch.fontSize !== undefined) w._stickerFontSize = patch.fontSize;
  w._saveT && clearTimeout(w._saveT);
  w._saveT = setTimeout(persistStickers, 400);
});

// Перенос заметки за полоску между заголовком и текстом (30.11.2026). Своими руками,
// как у окна Bodycam: над системной областью перетаскивания Windows не присылает
// окну движения мыши, и полоска не могла бы расширяться при наведении. Окно шлёт
// сдвиг от начала жеста, начальное место берётся у самого окна.
ipcMain.on('sticker-move', (e, p) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || w.isDestroyed() || !stickers.has(w) || !p) return;
  const dx = Math.round(Number(p.dx)), dy = Math.round(Number(p.dy));
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
  if (p.begin || !w._dragStart) w._dragStart = w.getPosition();
  w.setPosition(w._dragStart[0] + dx, w._dragStart[1] + dy);
});

// Стикер просит добавить свой текст в избранное приложения
ipcMain.on('sticker-favorite', (e, payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    // payload может быть строкой (старое) или объектом {title, text}
    const data = (typeof payload === 'string') ? { title: '', text: payload } : (payload || {});
    mainWindow.webContents.send('add-favorite-note', data);
  }
});

// Стикер сам себя закрывает
ipcMain.on('sticker-close', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w && !w.isDestroyed()) w.close();
});

// ── Распознавание речи: связь со служебным процессом ──────────────────────
//
// Распознавание живёт в отдельном процессе на Python (voice/protocol_voice.py):
// модель работает на видеокарте, и втащить её внутрь Electron нечем. Обмен —
// по локальному адресу, наружу ничего не слушает и не отправляет.
//
// Это же и есть ограничение доступа. Ни папка voice/, ни окружение Python в
// сборку не попадают (build.files берёт только js/html/css и данные), поэтому
// у всех остальных функция просто не включится: приложение не найдёт службу
// и не покажет раздел. Отдельного «замка» не нужно — нечего взламывать.
const http = require('http');
// PROTOCOL_VOICE_PORT — для проверок рядом с работающей службой пользователя
const VOICE_PORT = Number(process.env.PROTOCOL_VOICE_PORT) || 8777;
// Код службы — обычными файлами: Python не читает из app.asar. В собранном
// Protocol.exe он лежит в resources/voice (build.extraResources), из исходников —
// рядом, в app/voice. Сама среда (Python, пакеты, модели) — отдельно, её
// скачивает приложение (bodycam_install.js).
const voiceDir = () => {
  const packed = path.join(process.resourcesPath || '', 'voice');
  return app.isPackaged && fs.existsSync(path.join(packed, 'protocol_voice.py')) ? packed : path.join(__dirname, 'voice');
};

let voiceProc = null;
let voicePoll = null;
let voiceSeq = 0;

// ── установленный Bodycam (4.0) ──
// Среда распознавания скачивается приложением (bodycam_install.js) в
// %LOCALAPPDATA%\Protocol\Bodycam: встраиваемый Python с пакетами и модели.
// Есть установка — служба запускается из неё и берёт модели из её папки.
// Нет — как раньше: voice-env рядом с проектом и кэш huggingface (запуск из
// исходников у разработчика). PROTOCOL_BODYCAM_DIR — другая папка (проверки).
const BI = require('./bodycam/bodycam_install');
function bodycamDefaultRoot() {
  const local = process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local');
  return path.join(local, 'Protocol', 'Bodycam');
}
// Папку можно выбрать (на системном диске у игроков часто мало места, а это
// ~4 ГБ) — выбор хранится в userData/bodycam.json.
const bodycamChoiceFile = () => path.join(app.getPath('userData'), 'bodycam.json');
function bodycamRoot() {
  if (process.env.PROTOCOL_BODYCAM_DIR) return process.env.PROTOCOL_BODYCAM_DIR;
  try {
    const r = JSON.parse(fs.readFileSync(bodycamChoiceFile(), 'utf8')).root;
    if (r) return r;
  } catch (e) {}
  return bodycamDefaultRoot();
}
let bodycamManifestCache = null;
function bodycamManifest() {
  if (!bodycamManifestCache) {
    // PROTOCOL_BODYCAM_MANIFEST — маленький список для проверок (без гигабайтов)
    const f = process.env.PROTOCOL_BODYCAM_MANIFEST || path.join(__dirname, 'bodycam', 'bodycam-manifest.json');
    try { bodycamManifestCache = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; }
  }
  return bodycamManifestCache;
}
// Только два файла: зовётся часто, а status() ещё и обходит всю папку ради размера.
function bodycamReady() {
  const r = bodycamRoot();
  return fs.existsSync(path.join(r, BI.MARK)) && fs.existsSync(BI.pythonExe(r));
}

// voice-env разработчика — только по явному флагу PROTOCOL_VOICE_ENV=1.
// Иначе запуск из исходников вёл бы себя не как Protocol.exe у людей: при
// неустановленном Bodycam молча брал бы voice-env, и карточку установки не
// увидел бы никто, включая разработчика.
const voiceDevEnv = () => process.env.PROTOCOL_VOICE_ENV === '1';

/** Python с установленной моделью. Рядом с проектом, а не системный. */
function voicePython() {
  if (bodycamReady()) return BI.pythonExe(bodycamRoot());
  if (!voiceDevEnv()) return '';
  const named = path.join(voiceDir(), 'python.txt');
  try {
    const p = fs.readFileSync(named, 'utf8').trim();
    if (p && fs.existsSync(p)) return p;
  } catch (e) {}
  const local = path.join(__dirname, '..', 'voice-env', 'Scripts', 'python.exe');
  return fs.existsSync(local) ? local : '';
}

// supported — код службы есть в приложении (вкладка видна в меню);
// ok — ещё и среда установлена, можно записывать.
function voiceAvailable() {
  const script = path.join(voiceDir(), 'protocol_voice.py');
  if (!fs.existsSync(script)) return { ok: false, supported: false, reason: 'служба распознавания не входит в эту сборку' };
  const py = voicePython();
  if (!py) return { ok: false, supported: true, reason: 'Bodycam не скачан' };
  return { ok: true, supported: true, python: py, script };
}

function voiceReq(method, route, body) {
  return new Promise((resolve) => {
    const payload = body ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const req = http.request({
      host: '127.0.0.1', port: VOICE_PORT, path: route, method,
      headers: payload
        ? { 'Content-Type': 'application/json', 'Content-Length': payload.length }
        : {},
      // /start может скачивать модель (до 3 ГБ) — один раз, но долго:
      // обрывать его через две минуты значило бы «не запустилось» на ровном месте
      timeout: route.indexOf('/events') === 0 ? 20000 : route === '/start' ? 3600000 : 120000,
    }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { buf += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(buf)); } catch (e) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    if (payload) req.write(payload);
    req.end();
  });
}

// ── Служба не нужна — закрыть (12.12.2026, у игроков слабые ПК) ──
// Раньше, поднятая одним Alt+V, она держала модель речи до выхода из Protocol: 400–800 МБ
// памяти, а с Whisper — ещё и видеопамять у игры. Теперь простояла VOICE_IDLE без записи,
// субтитров и вопросов — закрывается; следующий раз поднимет её за пару секунд (у Alt+V —
// пока человек ещё говорит).
// voicesKept — голоса последней сцены (числа, без звука), взятые у службы при «Стоп»:
// «Напарника» отмечают и позже, а служба к тому времени закрыта или занята субтитрами, и
// её «S1» — уже другой человек.
const VOICE_IDLE = Number(process.env.PROTOCOL_VOICE_IDLE) || 3 * 60000;
let voiceIdleT = null, voiceQuitting = null, voicesKept = {};
function voiceIdleTouch() {
  clearTimeout(voiceIdleT);
  voiceIdleT = setTimeout(voiceIdleCheck, VOICE_IDLE);
  if (voiceIdleT.unref) voiceIdleT.unref();
}
const voiceBusy = () => !!(voiceStarting || voicePoll || bodycamJob || voiceDictating || SUBS.on());
async function voiceIdleCheck() {
  const p = voiceProc;
  if (!p || voiceQuitting) return;                 // поднятую вручную службу не трогаем
  if (voiceBusy()) return voiceIdleTouch();
  const h = await voiceReq('GET', '/health');
  // пока спрашивали, службу могли позвать — тогда не закрываем
  if ((h && h.running) || voiceBusy() || voiceProc !== p) return voiceIdleTouch();
  voiceQuitting = (async () => {
    voiceProc = null;
    await voiceReq('POST', '/quit');
    await new Promise((resolve) => {
      if (p.exitCode !== null || p.signalCode !== null) return resolve();
      const t = setTimeout(() => { try { p.kill(); } catch (e) {} resolve(); }, 3000);
      p.once('exit', () => { clearTimeout(t); resolve(); });
    });
  })();
  try { await voiceQuitting; } finally { voiceQuitting = null; }
  diagSvc.add('служба', 'закрыта после простоя — память свободна');
}

/** Закрыть службу сейчас же: её файлы меняют или удаляют. Поднимет следующий, кому нужна. */
async function voiceServiceDown() {
  if (voiceQuitting) await voiceQuitting;
  const h = await voiceReq('GET', '/health');
  if (h && h.ok) await voiceReq('POST', '/quit');
  const p = voiceProc;
  if (!p) return;
  voiceProc = null;
  if (p.exitCode !== null || p.signalCode !== null) return;
  await new Promise((resolve) => { p.once('exit', resolve); setTimeout(resolve, 3000); try { p.kill(); } catch (err) { resolve(); } });
}

/** Поднимает службу, если её ещё нет, и ждёт, пока она отзовётся. */
async function ensureVoiceProc() {
  voiceIdleTouch();
  if (voiceQuitting) await voiceQuitting;          // закрывается — дождаться, а не достучаться до уходящей
  const health = await voiceReq('GET', '/health');
  if (health && health.ok) return health;
  const av = voiceAvailable();
  if (!av.ok) return null;
  let exited = false;
  try {
    // Из установленного Bodycam — модели и кэш huggingface в его папке:
    // всё, что служба скачает, удаляется вместе с ним.
    const root = bodycamRoot();
    const env = bodycamReady() ? Object.assign({}, process.env, {
      PROTOCOL_MODELS_DIR: path.join(root, 'models'),
      PROTOCOL_SPK_MODEL: path.join(root, 'models', 'speaker', bodycamManifest() ? bodycamManifest().speaker.file : 'speaker.onnx'),
      HF_HOME: path.join(root, 'hf'),
    }) : process.env;
    const p = spawn(av.python, [av.script, '--port', String(VOICE_PORT)],
      { cwd: voiceDir(), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env });
    voiceProc = p;
    // stderr — только хвост, для отчёта о проблеме: упавшая служба оставляет
    // трассировку Python, а без неё «Bodycam не запускается» не понять.
    // Читать обязательно: заполненная труба остановила бы службу.
    if (p.stderr) p.stderr.on('data', (c) => { diagSvcErr = (diagSvcErr + String(c)).slice(-3000); });
    // Приоритет ниже обычного (07.11.2026): когда процессор нужен и игре, и
    // распознаванию, первой его получает игра — FPS не проседает, реплика
    // распознаётся на долю секунды позже. В простое разницы нет никакой.
    // Потоки распознавания (GigaAM, голоса) наследуют приоритет процесса.
    try { require('os').setPriority(p.pid, require('os').constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {}
    // ссылку обнуляет только СВОЙ выход: процесс, убитый отменой запуска,
    // может завершиться уже после того, как поднят новый
    p.on('exit', (code) => {
      exited = true; if (voiceProc === p) voiceProc = null;
      // своё закрытие — код 0 (/quit) или без кода (kill); иное — служба упала
      if (typeof code === 'number' && code !== 0) diagLog.add('служба Bodycam', 'завершилась с кодом ' + code);
    });
  } catch (e) {
    return null;
  }
  // Первый запуск холодный: Python поднимает библиотеки, и это секунды,
  // а после перезагрузки ПК с холодного диска — и за полминуты. Раньше ожидание
  // обрывалось через 30 с с ошибкой, а служба тем временем всё-таки вставала,
  // и второе нажатие «срабатывало». Ждём дольше, но если процесс умер — сразу.
  // Сама модель грузится позже, уже внутри /start.
  for (let i = 0; i < 180 && !exited; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const h = await voiceReq('GET', '/health');
    if (h && h.ok) return h;
  }
  return null;
}

/**
 * Забирает реплики и отдаёт их окну.
 *
 * Служба держит запрос открытым, пока не появится новое, поэтому это не
 * опрос вхолостую: цикл почти всё время спит внутри одного запроса.
 */
//
// У каждого запуска насоса свой флаг. Остановленный насос ещё до восьми секунд
// висит в долгом запросе; раньше, вернувшись, он обнулял общую ссылку — уже
// на НОВЫЙ насос, и следующую сцену было нечем остановить.
function voicePumpStart() {
  voicePumpStop();
  const me = { alive: true };
  voicePoll = me;
  (async function pump() {
    while (me.alive) {
      const res = await voiceReq('GET', '/events?since=' + voiceSeq);
      if (!me.alive) break;
      if (!res) { await new Promise((r) => setTimeout(r, 500)); continue; }
      if (res.seq) voiceSeq = res.seq;
      SUBS.feed(res.items || []);
      sceneItems(res.items || []);
      // субтитры без записи Bodycam — в главное окно не идут: там сцены нет
      if (!SUBS.own() && mainWindow && !mainWindow.isDestroyed()) {
        const items = (res.items || []).filter((x) => x && x.kind !== 'part' && x.kind !== 'partend');
        mainWindow.webContents.send('voice-event', { items, running: !!res.running });
      }
      // в отчёт о проблеме — служебные сообщения и сбои, реплики (utt) — никогда
      for (const it of res.items || []) {
        if (!it) continue;
        if (it.kind === 'note') diagSvc.add('служба', it.text);
        else if (it.kind === 'fault') diagLog.add('Bodycam: ' + (it.source || 'сбой'), it.text);
        else if (it.kind === 'warn' && it.on) diagLog.add('Bodycam: не слышу (' + (it.track || '') + ')', it.text);
      }
      if (!res.running && !(res.items || []).length) break;
    }
    if (voicePoll === me) { voicePoll = null; SUBS.ended(); }
  })();
}

function voicePumpStop() {
  if (voicePoll) { voicePoll.alive = false; voicePoll = null; }
}

// Модели речи: пользователь выбирает сам, скачиваются по запросу (служба
// качает выбранную при первом запуске). Здесь — только где они лежат после
// скачивания, чтобы окно честно писало «скачана» или «скачается ~N ГБ».
const VOICE_MODELS = {
  'large-v3': 'Systran/faster-whisper-large-v3',
  'large-v3-turbo': 'mobiuslabsgmbh/faster-whisper-large-v3-turbo',
  'medium': 'Systran/faster-whisper-medium',
  'small': 'Systran/faster-whisper-small',
  // GigaAM-v3 (только русский, на процессоре) — см. MODELS в protocol_voice.py
  'gigaam-v3': 'istupakov/gigaam-v3-onnx',
};
// Файл, по которому видно, что модель в кэше huggingface скачана: у Whisper —
// model.bin, у GigaAM — кодировщик (служба ищет тот же, `mark` в MODELS).
const VOICE_MARK = { 'istupakov/gigaam-v3-onnx': 'v3_e2e_rnnt_encoder.int8.onnx' };
const voiceMarkOf = (repo) => VOICE_MARK[repo] || 'model.bin';
// Кэш huggingface — туда же качает служба (то же окружение, те же переменные).
// У установленного Bodycam — свой, внутри его папки (HF_HOME при запуске службы).
function voiceHubDir() {
  if (bodycamReady()) return path.join(bodycamRoot(), 'hf', 'hub');
  return process.env.HF_HUB_CACHE ||
    path.join(process.env.HF_HOME || path.join(require('os').homedir(), '.cache', 'huggingface'), 'hub');
}
function voiceModelCached(repo) {
  const snaps = path.join(voiceHubDir(), 'models--' + repo.replace('/', '--'), 'snapshots');
  try {
    return fs.readdirSync(snaps).some((s) => fs.existsSync(path.join(snaps, s, voiceMarkOf(repo))));
  } catch (e) { return false; }
}
// Модель готова к работе: в папке установленного Bodycam или в кэше huggingface.
function voiceModelReady(id) {
  if (bodycamReady() && BI.modelReady(bodycamRoot(), bodycamManifest(), id)) return true;
  // GigaAM установленной среды живёт только в её папке: из кэша huggingface её достал бы
  // лишь загрузчик Whisper, а он стоит не у всех
  if (bodycamReady() && id === 'gigaam-v3') return false;
  return !!VOICE_MODELS[id] && voiceModelCached(VOICE_MODELS[id]);
}

// ── скачанные модели: размер и удаление ──
// Модели весят от 0,5 до 3 ГБ, и человек должен иметь возможность их убрать.
// Трогаем ТОЛЬКО папки моделей распознавания (models--*--faster-whisper-* и
// GigaAM): в общем кэше huggingface могут лежать модели других программ.
const VOICE_DIR_RE = /^models--(?:[\w.-]+--faster-whisper-[\w.-]+|istupakov--gigaam-v3-onnx)$/;
function dirSize(p) {
  let n = 0;
  let list = [];
  try { list = fs.readdirSync(p, { withFileTypes: true }); } catch (e) { return 0; }
  for (const d of list) {
    const f = path.join(p, d.name);
    if (d.isSymbolicLink()) continue;          // ссылки в кэше указывают на blobs — не считать дважды
    if (d.isDirectory()) n += dirSize(f);
    else { try { n += fs.statSync(f).size; } catch (e) {} }
  }
  return n;
}
function voiceModelsOnDisk() {
  const hub = voiceHubDir();
  const byDir = {};
  Object.keys(VOICE_MODELS).forEach((k) => { byDir['models--' + VOICE_MODELS[k].replace('/', '--')] = k; });
  let names = [];
  try { names = fs.readdirSync(hub).filter((n) => VOICE_DIR_RE.test(n)); } catch (e) {}
  const out = names.map((dir) => ({
    dir,
    id: byDir[dir] || '',                                         // '' — модель не из списка приложения
    name: byDir[dir] || dir.replace(/^models--[\w.-]+--(?:faster-whisper-)?/, ''),
    bytes: dirSize(path.join(hub, dir)),
    // нет готового model.bin — скачивание было прервано
    partial: !voiceModelCached(dir.replace(/^models--/, '').replace('--', '/')),
  }));
  // модели установленного Bodycam — его папка models/<id> (speaker — модель голосов, не речи)
  if (bodycamReady()) {
    const mdir = path.join(bodycamRoot(), 'models');
    let ids = [];
    try { ids = fs.readdirSync(mdir, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'speaker').map((d) => d.name); } catch (e) {}
    for (const id of ids) {
      out.push({ dir: 'bodycam:' + id, id: VOICE_MODELS[id] ? id : '', name: id,
        bytes: dirSize(path.join(mdir, id)), partial: !BI.modelReady(bodycamRoot(), bodycamManifest(), id) });
    }
  }
  return out;
}
ipcMain.handle('voice-models', () => voiceModelsOnDisk());

// Прерванное скачивание НЕ докачивается: загрузчик huggingface (hf_xet) при
// повторе заводит новый файл `<хеш>.<случайное>.incomplete` с нуля, а старый
// бросает (проверено 31.10.2026: после отмены и повтора на диске лежали оба,
// по 256 МБ). Поэтому брошенные куски модели удаляем сами — при отмене и
// перед каждым новым запуском (в это время эту модель никто не качает).
// Файл только что закрытой службы Windows отпускает не сразу — удаляем с
// повторами (до ~3 с), асинхронно, чтобы окно не подвисало.
async function voiceDropPartial(model) {
  const repo = VOICE_MODELS[model];
  if (!repo) return 0;
  const found = [];
  const walk = (p) => {
    let list = [];
    try { list = fs.readdirSync(p, { withFileTypes: true }); } catch (e) { return; }
    for (const d of list) {
      const f = path.join(p, d.name);
      if (d.isDirectory()) walk(f);
      else if (d.name.endsWith('.incomplete')) found.push(f);
    }
  };
  walk(path.join(voiceHubDir(), 'models--' + repo.replace('/', '--')));
  let freed = 0;
  for (const f of found) {
    let n = 0;
    try { n = fs.statSync(f).size; } catch (e) {}
    try { await fs.promises.rm(f, { force: true, maxRetries: 15, retryDelay: 200 }); freed += n; } catch (e) {}
  }
  return freed;
}

// what — имя папки модели или 'all'. Во время записи и запуска — нельзя:
// модель в работе. Служба без записи закрывается, чтобы отпустить файлы;
// следующий запуск поднимет её сама.
ipcMain.handle('voice-model-delete', async (e, what) => {
  if (voiceStarting) return { ok: false, error: 'идёт запуск Bodycam — сначала остановите его' };
  if (bodycamJob) return { ok: false, error: 'идёт скачивание — сначала отмените его' };
  // субтитрам нужна только GigaAM: удаляют её — выключаются, другую — продолжают
  if (what === 'all' || /gigaam/.test(String(what))) await SUBS.off(); else await SUBS.yield();
  try { return await voiceModelDelete(what); } finally { SUBS.resume(); }
});
async function voiceModelDelete(what) {
  if (voiceQuitting) await voiceQuitting;
  const h = await voiceReq('GET', '/health');
  if (h && h.running) return { ok: false, error: 'идёт запись — удалить модель можно после «Стоп»' };
  const hub = voiceHubDir();
  const all = voiceModelsOnDisk();
  const targets = what === 'all' ? all : all.filter((m) => m.dir === what);
  if (!targets.length) return { ok: false, error: 'такой модели на диске нет' };
  await voiceServiceDown();
  let freed = 0;
  const failed = [];
  for (const m of targets) {
    if (m.dir.startsWith('bodycam:')) {         // модель установленного Bodycam
      try { BI.removeModel(bodycamRoot(), m.dir.slice(8)); freed += m.bytes; } catch (err) { failed.push(m.name); }
      continue;
    }
    if (!VOICE_DIR_RE.test(m.dir)) continue;   // путь только из проверенного имени, внутри кэша
    try {
      fs.rmSync(path.join(hub, m.dir), { recursive: true, force: true, maxRetries: 3 });
      try { fs.rmSync(path.join(hub, '.locks', m.dir), { recursive: true, force: true }); } catch (err) {}
      freed += m.bytes;
    } catch (err) { failed.push(m.name); }
  }
  return { ok: !failed.length, freed, failed, error: failed.length ? 'не удалось удалить: ' + failed.join(', ') : '' };
}
// Видеокарта — чтобы подсказать модель по видеопамяти. Нет nvidia-smi —
// значит, нет NVIDIA: распознавание пойдёт на процессоре.
function voiceGpu() {
  return new Promise((resolve) => {
    try {
      require('child_process').execFile('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
        { timeout: 4000, windowsHide: true }, (err, out) => {
          if (err || !out) return resolve(null);
          const [name, mb] = String(out).split('\n')[0].split(',').map((x) => x.trim());
          resolve(name ? { name, vramMB: Number(mb) || 0 } : null);
        });
    } catch (e) { resolve(null); }
  });
}
ipcMain.handle('voice-info', async () => {
  const cached = {};
  Object.keys(VOICE_MODELS).forEach((k) => { cached[k] = voiceModelReady(k); });
  return { gpu: await voiceGpu(), cached };
});

// Языковая модель Bodycam (voice_meaning.js): окно само файлы не читает. Нет файла — Bodycam работает без неё
ipcMain.handle('voice-meaning', async (e) => {
  if (!mainWindow || e.sender !== mainWindow.webContents) return null;
  return fs.promises.readFile(path.join(__dirname, 'bodycam', 'voice_meaning.bin')).catch(() => null);
});
// Поиск по смыслу (search_meaning.js): числа фраз игроков к статьям. Окно просит при первом поиске или вопросе ИИ
ipcMain.handle('search-meaning', async (e) => {
  if (!mainWindow || e.sender !== mainWindow.webContents) return null;
  return fs.promises.readFile(path.join(__dirname, 'search', 'search_meaning.bin')).catch(() => null);
});

ipcMain.handle('voice-available', () => {
  const av = voiceAvailable();
  return { ok: av.ok, supported: !!av.supported, installed: bodycamReady(), reason: av.reason || '' };
});

// ── установка Bodycam из вкладки ──
// Одна работа за раз: установка или докачка модели. Отмена — сразу; наша
// загрузка докачивается, поэтому повторное нажатие продолжит с места.
//
// Среда одна на троих — Bodycam, «Субтитры игры», голосовой вопрос (12.12.2026): кто бы ни
// поставил первым, остальным качать нечего. Подробно — bodycam_install.js.
let bodycamJob = null;
let bodycamSentAt = 0, bodycamSentPhase = '';
// прогресс приходит на каждый кусок сети — окнам хватает семи раз в секунду
const bodycamSend = (p) => {
  const now = Date.now(), phase = p ? p.phase + '|' + p.name : '';
  if (p && phase === bodycamSentPhase && now - bodycamSentAt < 150 && p.done < p.total) return;
  bodycamSentAt = now; bodycamSentPhase = phase;
  if (bodycamJob) bodycamJob.p = p;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('bodycam-progress', p);
  SUBS.progress(p);
};

function bodycamSizes(m) {
  const sum = (a) => a.reduce((s, x) => s + x.size, 0);
  const models = {};
  Object.keys(m.models).forEach((id) => { models[id] = sum(m.models[id].files); });
  return { base: m.python.size + m.pip.size + sum(m.wheels.base), whisper: sum(m.wheels.whisper || []), cuda: sum(m.wheels.cuda), speaker: m.speaker.size, models };
}

// Чего не хватает, чтобы слушать игру (GigaAM): null — всё есть; иначе сколько скачать.
// На диске пакеты занимают ~2,9 от скачанного, модели — как есть.
function voiceLightNeed() {
  const m = bodycamManifest();
  if (!bodycamReady() && voicePython()) return voiceModelReady('gigaam-v3') ? null : { dl: 0, disk: 0, free: null, dev: true };   // voice-env разработчика
  const root = bodycamRoot();
  if (!m || !BI.lacks(root, m, 'gigaam-v3')) return null;
  const p = BI.planFor(root, m, { models: ['gigaam-v3'] });
  const pk = p.items.filter((x) => x.kind !== 'model' && x.kind !== 'speaker').reduce((a, x) => a + x.size, 0);
  return { dl: p.dl, disk: Math.round(p.bytes + pk * 1.9), free: BI.freeSpace(root) };
}

ipcMain.handle('bodycam-status', async () => {
  const m = bodycamManifest();
  const root = bodycamRoot();
  const installed = bodycamReady();
  const st = installed ? BI.status(root, m) : { version: 0, cuda: false, models: [], bytes: 0, needsUpdate: false, whisper: 0, leftover: 0 };
  return {
    supported: fs.existsSync(path.join(voiceDir(), 'protocol_voice.py')) && !!m,
    installed, root, defaultRoot: bodycamDefaultRoot(), custom: root !== bodycamDefaultRoot(),
    version: st.version, manifestVersion: m ? m.version : 0, needsUpdate: !!st.needsUpdate, whisper: st.whisper, leftover: bodycamJob ? 0 : st.leftover,
    cuda: st.cuda, models: st.models, bytes: st.bytes,
    free: BI.freeSpace(root), gpu: await voiceGpu(), sizes: m ? bodycamSizes(m) : null,
    // состав — для «Подробнее о Bodycam» в карточке установки: что именно и откуда
    details: m ? {
      python: m.python.version, made: m.made,
      base: m.wheels.base.map((w) => ({ name: w.name, version: w.version })),
      whisper: (m.wheels.whisper || []).map((w) => ({ name: w.name, version: w.version })),
      cuda: m.wheels.cuda.map((w) => ({ name: w.name, version: w.version })),
      speaker: m.speaker.file,
      models: Object.keys(m.models).reduce((o, id) => { o[id] = m.models[id].repo; return o; }, {}),
    } : null,
    busy: bodycamJob ? bodycamJob.kind : '', dev: !installed && voiceDevEnv(),
  };
});

// Самопроверка после установки: модули грузятся, видеокарта и микрофон видны.
// Микрофон при этом не открывается — только перечисляется.
function bodycamSelfCheck() {
  const code = [
    'import sys, json',
    'sys.path.insert(0, ' + JSON.stringify(voiceDir()) + ')',
    'import protocol_voice, onnx_asr, onnxruntime, sherpa_onnx, sounddevice, soundcard',
    'cuda = 0',
    'try:',
    '    import ctranslate2; cuda = ctranslate2.get_cuda_device_count()',   // есть только вместе с Whisper
    'except ImportError: pass',
    'print(json.dumps({"cuda": cuda, "mics": len(soundcard.all_microphones())}))',
  ].join('\n');
  return new Promise((resolve) => {
    require('child_process').execFile(BI.pythonExe(bodycamRoot()), ['-c', code],
      { cwd: voiceDir(), windowsHide: true, timeout: 120000 }, (err, out, errOut) => {
        // последняя непустая строка — сама ошибка («No module named …»), без стрелочек трассировки
        if (err) return resolve({ ok: false, error: (String(errOut || err.message).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() || 'ошибка').slice(0, 300) });
        let r;
        try { r = JSON.parse(String(out).trim().split('\n').pop()); } catch (e) { return resolve({ ok: false, error: 'непонятный ответ проверки' }); }
        // get_cuda_device_count() видит драйвер и видеокарту, но не библиотеки
        // ускорения: без скачанных cuBLAS/cuDNN он тоже отвечает «1», и окно
        // писало «ускорение NVIDIA работает» тому, кто его не ставил (07.11.2026).
        // Работает — только если видеокарта есть И ускорение поставлено.
        let withCuda = false;
        try { withCuda = !!BI.status(bodycamRoot(), bodycamManifest()).cuda; } catch (e) {}
        resolve({ ok: true, gpu: r.cuda > 0, cuda: r.cuda > 0 && withCuda, mics: r.mics });
      });
  });
}

// Файл Bodycam взят с копии Protocol (исходный адрес отказал) — в журнал «Отчёта о проблеме»
function bodycamNote(t) { try { diagLog.add('bodycam-install', String(t)); } catch (e) {} console.log('bodycam: ' + t); }

// opts: model — модель речи; cuda не задано — как было (установка ради субтитров не должна
// снять ускорение, поставленное для Whisper).
async function bodycamInstall(opts) {
  const m = bodycamManifest();
  if (!m) return { ok: false, error: 'нет списка установки' };
  if (!voiceStarting) await SUBS.yield();   // субтитры держат ту же службу; кончится — продолжат
  if (voiceQuitting) await voiceQuitting;
  const no = bodycamJob ? 'уже идёт ' + (bodycamJob.kind === 'install' ? 'установка' : 'скачивание модели')
    : (voiceStarting || voicePoll) ? 'идёт запись — сначала остановите её' : '';
  if (no) { SUBS.resume(); return { ok: false, error: no }; }
  const model = opts && m.models[opts.model] ? opts.model : 'gigaam-v3';
  const ac = new AbortController();
  bodycamJob = { kind: 'install', ac };
  SUBS.resume();                             // включены — покажут ход установки
  try {
    // служба из старой установки держит файлы Python — закрываем
    await voiceServiceDown();
    await BI.install(bodycamRoot(), m, { cuda: opts && opts.cuda != null ? !!opts.cuda : undefined, models: [model], signal: ac.signal,
      onNote: bodycamNote, onProgress: (p) => bodycamSend(Object.assign({ kind: 'install' }, p)) });
    bodycamSend({ kind: 'install', phase: 'check', name: '', done: 1, total: 1 });
    const check = await bodycamSelfCheck();
    return { ok: true, check };
  } catch (err) {
    return { ok: false, cancelled: !!err.cancelled, error: err.cancelled ? 'отменено' : String(err.message || err) };
  } finally {
    bodycamJob = null;
    bodycamSend(null);
    SUBS.resume();
  }
}
ipcMain.handle('bodycam-install', (e, opts) => bodycamInstall(opts));

ipcMain.handle('bodycam-cancel', () => { if (bodycamJob) bodycamJob.ac.abort(); return { ok: true }; });

// Докачать модель речи к установленному Bodycam — нашим загрузчиком, с докачкой.
// Нужны и пакеты (первая модель Whisper) — ставятся вместе с ней.
async function bodycamAddModel(id, kind, signal) {
  const m = bodycamManifest();
  await BI.addModel(bodycamRoot(), m, id, { signal, onNote: bodycamNote, onProgress: (p) => bodycamSend(Object.assign({ kind, model: id }, p)) });
}
ipcMain.handle('bodycam-add-model', async (e, id) => {
  const m = bodycamManifest();
  if (!bodycamReady() || !m || !m.models[id]) return { ok: false, error: 'нет такой модели или Bodycam не установлен' };
  if (bodycamJob) return { ok: false, error: 'уже идёт скачивание' };
  const ac = new AbortController();
  bodycamJob = { kind: 'model', ac };
  try {
    await bodycamAddModel(id, 'model', ac.signal);
    return { ok: true };
  } catch (err) {
    return { ok: false, cancelled: !!err.cancelled, error: err.cancelled ? 'отменено — скачанное не пропадёт' : String(err.message || err) };
  } finally {
    bodycamJob = null;
    bodycamSend(null);
    SUBS.resume();
  }
});

// Освободить место: 'whisper' — библиотеки Whisper и ускорение NVIDIA (когда моделей Whisper
// нет, они ни для чего не нужны), 'leftover' — недокачанное прошлых попыток.
ipcMain.handle('bodycam-drop', async (e, what) => {
  if (bodycamJob || voiceStarting) return { ok: false, error: 'идёт ' + (bodycamJob ? 'скачивание' : 'запуск') + ' — дождитесь или отмените' };
  if (!bodycamReady()) return { ok: false, error: 'среда не установлена' };
  if (voicePoll && !SUBS.own()) return { ok: false, error: 'идёт запись — сначала остановите её' };
  await SUBS.yield();
  bodycamJob = { kind: 'drop', ac: new AbortController() };   // пока убираем, служба не поднимется
  try {
    if (what === 'leftover') return { ok: true, freed: BI.dropLeftover(bodycamRoot()) };
    await voiceServiceDown();
    return { ok: true, freed: BI.dropWhisper(bodycamRoot(), bodycamManifest()) };
  } catch (err) {
    return { ok: false, error: String(err.message || err).slice(0, 200) };
  } finally { bodycamJob = null; SUBS.resume(); }
});

ipcMain.handle('bodycam-remove', async () => {
  if (bodycamJob) return { ok: false, error: 'идёт скачивание — сначала отмените его' };
  if (voiceStarting) return { ok: false, error: 'идёт запуск Bodycam — сначала остановите его' };
  await SUBS.off();
  if (voiceQuitting) await voiceQuitting;
  const h = await voiceReq('GET', '/health');
  if (h && h.running) return { ok: false, error: 'идёт запись — удалить Bodycam можно после «Стоп»' };
  await voiceServiceDown();
  try {
    const freed = BI.remove(bodycamRoot());
    return { ok: true, freed };
  } catch (err) {
    return { ok: false, error: 'удалилось не всё: ' + String(err.message || err).slice(0, 200) };
  }
});

// Выбрать диск/папку — только пока Bodycam не установлен: переносить
// гигабайты на ходу незачем, проще удалить и поставить заново.
ipcMain.handle('bodycam-choose-dir', async (e, reset) => {
  if (bodycamReady() || bodycamJob) return { ok: false, error: 'сначала удалите Bodycam — папку меняют до установки' };
  // недокачанное на прежнем месте никто бы уже не убрал
  const was = bodycamRoot();
  const tidy = () => { try { if (path.resolve(was) !== path.resolve(bodycamRoot()) && fs.existsSync(was) && !fs.existsSync(path.join(was, BI.MARK))) BI.remove(was); } catch (err) {} };
  if (reset) { try { fs.rmSync(bodycamChoiceFile(), { force: true }); } catch (err) {} tidy(); return { ok: true, root: bodycamRoot() }; }
  const { dialog } = require('electron');
  const r = await dialog.showOpenDialog(mainWindow, { title: 'Куда поставить распознавание речи', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths.length) return { ok: false, cancelled: true };
  const root = path.join(r.filePaths[0], 'Protocol Bodycam');
  fs.writeFileSync(bodycamChoiceFile(), JSON.stringify({ root }));
  tidy();
  return { ok: true, root, free: BI.freeSpace(root) };
});

// Тайм-коды Bodycam: файл видео, чтобы перевести время сцены во время видео.
// Читается только заголовок (длительность) и время изменения; путь окну не
// отдаётся — ему нужно имя, длительность и время. Разбор — video_time.js.
const VT = require('./bodycam/video_time.js');
ipcMain.handle('bodycam-video-pick', async () => {
  const { dialog } = require('electron');
  let dir;
  try { dir = app.getPath('videos'); } catch (err) {}
  const r = await dialog.showOpenDialog(mainWindow, {
    title: 'Видео этой сцены', defaultPath: dir, properties: ['openFile'],
    filters: [{ name: 'Видео', extensions: ['mp4', 'mkv', 'mov', 'webm', 'm4v'] }, { name: 'Все файлы', extensions: ['*'] }]
  });
  if (r.canceled || !r.filePaths.length) return { ok: false, cancelled: true };
  const file = r.filePaths[0];
  let fd = null;
  try {
    const stat = fs.statSync(file);
    fd = fs.openSync(file, 'r');
    const readAt = (pos, len) => {
      len = Math.max(0, Math.min(len, stat.size - pos));
      const b = Buffer.alloc(len);
      const n = fs.readSync(fd, b, 0, len, pos);
      return b.subarray(0, n);
    };
    const head = readAt(0, 1024 * 1024);
    let duration = VT.mkvDuration(head);
    if (duration == null) duration = VT.mp4Duration(readAt, stat.size);
    return { ok: true, name: path.basename(file), size: stat.size, mtimeMs: stat.mtimeMs, duration };
  } catch (err) {
    return { ok: false, error: 'не удалось прочитать файл: ' + (err.code || err.message) };
  } finally {
    if (fd != null) try { fs.closeSync(fd); } catch (err) {}
  }
});

// Идущий запуск. «Стоп» во время него — отмена, и немедленная: модель может
// скачиваться и грузиться минутами, а человек передумал сейчас.
let voiceStarting = null;

ipcMain.handle('voice-start', async (e, opts) => {
  const av = voiceAvailable();
  if (!av.ok) return { ok: false, error: av.reason };
  if (bodycamJob && bodycamJob.kind !== 'model') return { ok: false, error: 'среда распознавания ещё ставится — дождитесь или отмените' };
  const mode = opts && opts.mode === 'pc' ? 'pc' : 'game';
  const model = (opts && VOICE_MODELS[opts.model]) ? opts.model : 'gigaam-v3';
  const me = { cancelled: false, model };
  voiceStarting = me;
  await SUBS.yield();                // субтитры слушали сами — служба одна, сцену ведёт Bodycam
  await voiceDropPartial(model);     // куски прошлой прерванной загрузки — всё равно не пригодятся
  const dl = voiceDownloadWatch(model);
  try {
    // Установленный Bodycam, а выбранной модели нет — качаем своим загрузчиком
    // (с докачкой и проверкой суммы), а не через huggingface внутри службы.
    // Не хватает и пакетов (среду ставили ради субтитров, а выбран Whisper) — вместе с ними.
    const lack = bodycamReady() ? BI.lacks(bodycamRoot(), bodycamManifest(), model) : '';
    if (lack) {
      if (bodycamJob) return { ok: false, error: 'идёт скачивание Bodycam — дождитесь его или отмените' };
      if (lack !== 'model') await voiceServiceDown();
      me.ac = new AbortController();
      const send = (p) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('voice-download', p); };
      try {
        await BI.addModel(bodycamRoot(), bodycamManifest(), model, { signal: me.ac.signal, onNote: bodycamNote,
          onProgress: (p) => send({ model, bytes: p.done, done: false, resumable: true }) });
        send({ model, bytes: 0, done: true, resumable: true });
      } catch (err) {
        send(null);
        if (err.cancelled || me.cancelled) return { ok: false, cancelled: true };
        return { ok: false, error: 'модель не скачалась: ' + String(err.message || err) };
      }
      if (me.cancelled) return { ok: false, cancelled: true };
    }
    const health = await ensureVoiceProc();
    if (me.cancelled) return { ok: false, cancelled: true };
    if (!health) return { ok: false, error: 'служба распознавания не запустилась' };
    // знакомые напарники из прошлых сцен — служба узнает их с первой реплики
    // (настройка «Учиться на поправках»; выключена — ничего не передаём)
    const known = opts && opts.learn === false ? [] : VK.seeds(VK.load(voiceKnownFile()));
    const r = await voiceReq('POST', '/start', { vocab: (opts && opts.vocab) || '', mode, model, split: voiceSplitMode(opts && opts.split), known });
    if (me.cancelled || (r && r.cancelled)) {
      // отмена пришла, когда служба уже успела начать, — останавливаем
      if (r && r.ok) await voiceReq('POST', '/stop');
      return { ok: false, cancelled: true };
    }
    return voiceStarted(r, mode);
  } finally {
    dl.stop();
    if (voiceStarting === me) { voiceStarting = null; SUBS.resume(); }
  }
});

// Модели нет на диске — «Начать запись» сначала её скачивает (до 3 ГБ, минуты).
// Человек должен видеть именно «скачиваю» и сколько уже, а не бесконечное
// «запуск». Сколько скачано — по росту папки модели в кэше (недокачанный
// файл лежит там же, .incomplete), раз в секунду. Скачалась — done: дальше
// модель грузится на видеокарту, это уже обычный «запуск».
function voiceDownloadWatch(model) {
  const repo = VOICE_MODELS[model];
  const send = (p) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('voice-download', p); };
  // у установленного Bodycam модель качает наш загрузчик (voice-start) — со своим прогрессом
  if (!repo || voiceModelReady(model) || bodycamReady()) return { stop() {} };
  const dir = path.join(voiceHubDir(), 'models--' + repo.replace('/', '--'));
  const tick = () => {
    const done = voiceModelCached(repo);
    send({ model, bytes: dirSize(dir), done });
    if (done) clearInterval(t);
  };
  const t = setInterval(tick, 1000);
  tick();
  return { stop() { clearInterval(t); send(null); } };
}

function voiceStarted(r, mode) {
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'не удалось начать слушать' };
  voiceKnownNow = (r.known && typeof r.known === 'object') ? r.known : {};
  voicesKept = {};                   // новая сцена — прежние голоса больше не нужны
  // Читаем журнал службы с начала ЭТОЙ сцены. С нуля сюда приезжали реплики
  // и «остановлено» прошлой сцены: разбор засорялся старым, а кнопка гасла.
  voiceSeq = Number(r.since) || 0;
  voicePumpStart();
  liveSync().catch(() => {});        // окну Bodycam нужен текст по словам — просим сразу
  return { ok: true, device: r.device || '', mode: r.mode || mode, known: voiceKnownNow };
}

// ── Знакомые голоса (24.11.2026, «Bodycam учится на поправках») ──
// Напарник, которого офицер отметил сам, запоминается отпечатком голоса (числа, не
// звук) в userData/bodycam_voices.json — только на этом ПК. Подробно — voice_known.js.
const VK = require('./bodycam/voice_known');
const voiceKnownFile = () => path.join(app.getPath('userData'), 'bodycam_voices.json');
let voiceDictating = 0;      // голосовой вопрос распознаётся
let voiceKnownNow = {};      // голоса этой сцены, узнанные как знакомые: {'S1': 'k…'}
// окно присылает голоса сцены, которые надо запомнить: [{spk, id}] (id — если голос
// был узнан как знакомый: его и уточняем). Центр берётся у службы — после остановки
// записи — из voicesKept.
ipcMain.handle('voice-learn', async (e, list) => {
  if (!mainWindow || e.sender !== mainWindow.webContents || !Array.isArray(list)) return { ok: false };
  const st = VK.load(voiceKnownFile());
  const now = Date.now(), saved = [];
  for (const it of list.slice(0, 8)) {
    const spk = String((it && it.spk) || '');
    if (!/^S\d{1,3}$/.test(spk)) continue;
    const got = voicePoll && !SUBS.own() ? await voiceReq('GET', '/voice?spk=' + spk) : voicesKept[spk];
    if (!got || !got.ok) continue;
    const id = VK.remember(st, got, it.id ? String(it.id) : null, now);
    if (id) saved.push({ spk, id });
  }
  if (saved.length) {
    try { VK.save(voiceKnownFile(), st); } catch (err) { return { ok: false, error: 'не удалось сохранить: ' + err.message }; }
  }
  return { ok: true, saved };
});
ipcMain.handle('voice-known-list', () => ({ ok: true, voices: VK.list(VK.load(voiceKnownFile())) }));
ipcMain.handle('voice-known-forget', (e, id) => {
  if (!mainWindow || e.sender !== mainWindow.webContents) return { ok: false };
  const st = VK.forget(VK.load(voiceKnownFile()), id === 'all' ? 'all' : String(id || ''));
  try {
    if (!st.voices.length) { try { fs.unlinkSync(voiceKnownFile()); } catch (err) {} }
    else VK.save(voiceKnownFile(), st);
  } catch (err) { return { ok: false, error: err.message }; }
  return { ok: true, voices: VK.list(st) };
});

// Клавиша этапа: «сделано то, что в „Сейчас“» и её отмена. Глобальная —
// нажимают её из игры, окно Protocol в этот момент не в фокусе. Ставится,
// только если приложение её прислало, а прислать может лишь окно, где служба
// распознавания есть: у остальных пользователей клавиша у игры не отнимается.
let stageAccels = [];
ipcMain.handle('set-stage-hotkeys', async (e, map) => {
  stageAccels.forEach((a) => { try { globalShortcut.unregister(a); } catch (err) {} });
  stageAccels = [];
  const res = {};
  // stop — остановка записи из игры. В «Фокусе игры» окно Bodycam пропускает
  // мышь насквозь, и до его кнопки «Стоп» не дотянуться; клавиша работает всегда
  // (и во время запуска — отменяет его).
  for (const [k, channel, dir] of [['stage', 'scene-stage', 1], ['back', 'scene-stage', -1], ['stop', 'scene-stop', 0]]) {
    const accel = map && map[k];
    if (!accel) continue;
    const ok = await registerSoon(accel, () => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, dir);
    });
    if (ok) stageAccels.push(accel);
    res[k] = ok;   // false — сочетание занято другой программой
  }
  return res;
});

// «Деление реплик»: off — как дала модель, voice — по смене голоса,
// full — и короткие вставки. Меняется и посреди сцены — служба читает
// режим на каждом куске звука; не запущена — режим уйдёт со следующим /start.
const voiceSplitMode = (v) => (v === 'off' || v === 'voice' || v === 'full') ? v : 'full';
ipcMain.handle('voice-split', async (e, v) => {
  const r = await voiceReq('POST', '/split', { split: voiceSplitMode(v) });
  return { ok: !!(r && r.ok) };
});

ipcMain.handle('voice-stop', async () => {
  voicePumpStop();
  if (voiceStarting) {
    // Запуск ещё идёт: модель качается или грузится на видеокарту, и это
    // минуты. Ждать конца, чтобы потом остановить, — не «немедленно».
    // Службу закрываем целиком: микрофон она ещё не открывала, а следующий
    // запуск поднимет её заново. Недокачанное НЕ докачивается (см.
    // voiceDropPartial) — его удаляем сразу, чтобы не лежали сотни мегабайт.
    const was = voiceStarting;
    voiceStarting.cancelled = true;
    if (was.ac) was.ac.abort();   // качаем модель своим загрузчиком — недокачанное останется и докачается
    voiceStarting = null;
    await voiceReq('POST', '/stop');   // поднятая вручную служба тоже отменит запуск
    const p = voiceProc;
    if (p) {
      voiceProc = null;
      // ждём, пока процесс освободит порт: иначе следующий запуск, нажатый
      // сразу, достучится до умирающей службы
      await new Promise((resolve) => {
        p.once('exit', resolve);
        setTimeout(resolve, 3000);
        try { p.kill(); } catch (e) { resolve(); }
      });
      await voiceDropPartial(was.model);   // служба закрыта — файл больше никем не держится
    }
    return { ok: true, cancelled: true };
  }
  await voiceReq('POST', '/stop');
  const v = await voiceReq('GET', '/voice');
  if (v && v.voices) voicesKept = v.voices;
  voiceIdleTouch();
  SUBS.resume();                     // сцена кончилась, а субтитры включены — слушают дальше сами
  return { ok: true };
});

// ── «Субтитры игры» (12.12.2026, проба к 5.3.0) — subs.js ──
const SUBS = require('./subs/subs.js')({
  BrowserWindow, ipcMain, screen, app, path, fs, dir: __dirname,
  req: voiceReq, ensure: ensureVoiceProc, available: voiceAvailable,
  // чего не хватает и что сейчас качается: без Bodycam субтитры ставят ту же среду сами
  need: voiceLightNeed, job: () => bodycamJob, install: () => bodycamInstall({}), cancel: () => { if (bodycamJob) bodycamJob.ac.abort(); },
  starting: () => !!voiceStarting, scene: () => !!voicePoll,
  openRef: (ref) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('scene-action', { type: 'ref', ref }); },
  live: liveSync,
  pump: (since) => { voiceSeq = Number(since) || 0; voicePumpStart(); }, pumpStop: voicePumpStop,
  noFocus: () => noFocusMode, main: () => mainWindow,
});

// ── Окно разбора сцены поверх игры ────────────────────────────────────────
//
// Основное окно — справочник: в него заходят, когда есть время. Посреди
// задержания времени нет, поэтому всё, что нужно знать прямо сейчас, живёт
// в отдельном маленьком окне поверх игры.
//
// Разбор считается в главном окне (там законы и voice_brain.js), сюда
// приезжает только готовая сводка. Обратно идут решения офицера: «в протокол»,
// «не то», «скрыть вопрос».
let sceneWin = null;
let sceneLast = null;

// «Текст по словам» (15.12.2026): окно Bodycam показывает фразу, пока она звучит. Только для
// чтения: в разбор сцены (главное окно) незаконченное не идёт — выводы по готовым репликам.
// Просят незаконченные двое — окно Bodycam и субтитры; выключаем, только когда не нужны никому.
let sceneLive = false;
const sceneWants = () => sceneLive && !!sceneWin && !sceneWin.isDestroyed();
function liveSync() {
  if (!voicePoll || SUBS.own()) return Promise.resolve();
  return voiceReq('POST', '/live', { on: sceneWants() || SUBS.on() });
}
ipcMain.on('scene-live', (e, on) => {
  if (!sceneWin || sceneWin.isDestroyed() || e.sender !== sceneWin.webContents) return;
  sceneLive = !!on;
  liveSync().catch(() => {});
});
const LIVE_KINDS = { part: 1, utt: 1, partend: 1, spkmerge: 1 };
function sceneItems(items) {
  if (!sceneWants() || SUBS.own()) return;
  const out = items.filter((x) => x && LIVE_KINDS[x.kind]);
  if (out.length) sceneWin.webContents.send('scene-items', out);
}

const sceneFile = () => path.join(app.getPath('userData'), 'scene-overlay.json');
function loadScenePos() {
  try { return JSON.parse(fs.readFileSync(sceneFile(), 'utf8')) || {}; } catch (e) { return {}; }
}
function saveScenePos() {
  if (!sceneWin || sceneWin.isDestroyed()) return;
  try {
    const b = sceneWin.getBounds();
    fs.writeFileSync(sceneFile(), JSON.stringify({ x: b.x, y: b.y, w: b.width, h: b.height }));
  } catch (e) {}
}

function createSceneOverlay() {
  const pos = loadScenePos();
  sceneWin = new BrowserWindow({
    width: pos.w || 340,
    height: pos.h || 320,
    x: (typeof pos.x === 'number') ? pos.x : undefined,
    y: (typeof pos.y === 'number') ? pos.y : undefined,
    minWidth: 260,
    minHeight: 160,
    frame: false,
    show: false,
    // Прозрачное, без системной тени, как заметки и быстрый ИИ: скругление
    // рисует страница — у непрозрачного окна из-за него торчали тёмные углы.
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    // Окно не забирает фокус у игры: подсказка, ради которой пришлось бы
    // выходить из игры, бесполезна.
    focusable: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  sceneWin.setAlwaysOnTop(true, 'screen-saver');
  sceneWin.loadFile(path.join(__dirname, 'windows', 'scene-overlay.html'));
  sceneWin.once('ready-to-show', () => {
    sceneWin.showInactive();
    // Прозрачность — только фона, её задаёт само окно (настройка ⚙, 07.11.2026);
    // всё окно не просвечивает, иначе бледнел бы и текст
    try { sceneWin.setOpacity(1); } catch (e) {}
    applySceneFocus();
    if (sceneLast) sceneWin.webContents.send('scene-data', sceneLast);
  });
  const save = () => {
    sceneWin._t && clearTimeout(sceneWin._t);
    sceneWin._t = setTimeout(saveScenePos, 400);
  };
  sceneWin.on('move', save);
  sceneWin.on('resize', save);
  sceneWin.on('closed', () => { sceneWin = null; sceneLive = false; liveSync().catch(() => {}); });
  return sceneWin;
}

function openSceneOverlay() {
  if (sceneWin && !sceneWin.isDestroyed()) { sceneWin.showInactive(); return sceneWin; }
  return createSceneOverlay();
}

function closeSceneOverlay() {
  if (sceneWin && !sceneWin.isDestroyed()) sceneWin.close();
  sceneWin = null;
}

ipcMain.on('scene-open', () => openSceneOverlay());
// Крестик самого окна Bodycam во время записи останавливает её (30.11.2026, решение
// автора): иначе микрофон оставался включённым без окна, которое об этом говорит.
// Закрытие из главного окна (запуск не удался) запись не трогает — её и нет.
ipcMain.on('scene-close', (e) => {
  const byUser = !!(sceneWin && !sceneWin.isDestroyed() && e.sender === sceneWin.webContents);
  closeSceneOverlay();
  if (byUser && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('scene-action', { type: 'closed' });
});
ipcMain.on('scene-push', (e, data) => {
  sceneLast = data || null;
  if (sceneWin && !sceneWin.isDestroyed()) sceneWin.webContents.send('scene-data', sceneLast);
});
// Решение офицера едет обратно в главное окно: там состояние разбора.
ipcMain.on('scene-action', (e, a) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('scene-action', a || {});
});
// Окно Bodycam и так пропускает мышь в игру, забирая её только под кнопками.
// В «Фокусе игры» не забирает и там: кнопки скрыты, сцену ведёт клавиша.
function applySceneFocus() {
  if (!sceneWin || sceneWin.isDestroyed()) return;
  try { sceneWin.setIgnoreMouseEvents(true, { forward: true }); } catch (e) {}
  try { sceneWin.webContents.send('scene-nofocus', noFocusMode); } catch (e) {}
}
ipcMain.on('scene-mouse-through', (e, on) => {
  if (!sceneWin || sceneWin.isDestroyed()) return;
  if (noFocusMode && !on) return;
  try { sceneWin.setIgnoreMouseEvents(!!on, { forward: true }); } catch (err) {}
});
ipcMain.on('scene-opacity', (e, v) => {
  if (sceneWin && !sceneWin.isDestroyed()) {
    try { sceneWin.setOpacity(Math.max(0.3, Math.min(1, Number(v) || 1))); } catch (err) {}
  }
});
// Перенос и размер окна Bodycam — из самого окна (сквозному окну системные
// края не достаются). Окно присылает только смещение мыши от начала жеста,
// а исходное положение берётся здесь, у самого окна. Страница своё окно
// видит неточно: с Electron 44 у окна без рамки window.screenX на 8 px левее,
// а outerWidth/outerHeight больше на 16×8 (невидимые края изменения размера),
// и окно дёргалось при первом же движении.
let sceneGesture = null;
function sceneGestureStart(p) {
  if (p.begin || !sceneGesture) sceneGesture = sceneWin.getBounds();
  return sceneGesture;
}
ipcMain.on('scene-move', (e, p) => {
  if (!sceneWin || sceneWin.isDestroyed() || !p) return;
  const dx = Math.round(Number(p.dx)), dy = Math.round(Number(p.dy));
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
  const g = sceneGestureStart(p);
  sceneWin.setPosition(g.x + dx, g.y + dy);
});
// Верхний левый угол при изменении размера остаётся на месте.
ipcMain.on('scene-resize', (e, p) => {
  if (!sceneWin || sceneWin.isDestroyed() || !p) return;
  const dw = Math.round(Number(p.dw)), dh = Math.round(Number(p.dh));
  if (!Number.isFinite(dw) || !Number.isFinite(dh)) return;
  const g = sceneGestureStart(p);
  const w = g.width + dw, h = g.height + dh;
  const [minW, minH] = sceneWin.getMinimumSize();
  const area = screen.getDisplayMatching(sceneWin.getBounds()).workAreaSize;
  sceneWin.setSize(Math.max(minW, Math.min(w, area.width)), Math.max(minH, Math.min(h, area.height)));
});
ipcMain.on('scene-ready', (e) => {
  if (sceneLast && sceneWin && !sceneWin.isDestroyed()) sceneWin.webContents.send('scene-data', sceneLast);
});

function voiceShutdown() {
  closeSceneOverlay();
  SUBS.shutdown();
  voicePumpStop();
  // Службу могли поднять и вручную, тогда voiceProc пуст и убивать нечего.
  // Микрофон при этом всё равно надо отпустить — просим её перестать слушать.
  // Ответа не ждём: при выходе ждать некогда, а запрос локальный и мгновенный.
  voiceReq('POST', '/stop').catch(() => {});
  try { if (voiceProc) voiceProc.kill(); } catch (e) {}
  voiceProc = null;
}

// Скачанная до 4.2.0 база могла выйти с испорченными буквами (см.
// fetchDataFile). Такие наборы удаляем — приложение возьмёт встроенные
// (они чистые), — а дату скачанной базы сбрасываем, чтобы «Обновить базу»
// снова предлагалось и скачало уже правильно.
function repairDownloadedData() {
  try {
    const dir = path.join(app.getPath('userData'), 'data');
    if (!fs.existsSync(dir)) return;
    const bad = [];
    fs.readdirSync(dir).forEach((f) => {
      if (!/\.json$/i.test(f) || f === 'manifest.json') return;
      const p = path.join(dir, f);
      let ok = true;
      try { const t = fs.readFileSync(p, 'utf8'); ok = t.indexOf('\ufffd') === -1 && !!JSON.parse(t); } catch (e) { ok = false; }
      if (!ok) { try { fs.unlinkSync(p); bad.push(f.replace(/\.json$/i, '')); } catch (e) {} }
    });
    if (!bad.length) return;
    const mp = path.join(dir, 'manifest.json');
    try {
      const m = JSON.parse(fs.readFileSync(mp, 'utf8'));
      bad.forEach((s) => { if (m.fetched) delete m.fetched[s]; });
      m.updated = ''; m.date = '';
      fs.writeFileSync(mp, JSON.stringify(m));
    } catch (e) {}
    console.log('база: испорченные наборы удалены, будут встроенные — ' + bad.join(', '));
  } catch (e) {}
}

// ── Отчёт о проблеме (13.11.2026) ──
// Сведения о ПК, Bodycam и ошибки этого запуска одним текстом. Сам ничего не
// отправляет: окно показывает отчёт целиком, человек копирует или сохраняет
// файлом. Номер установки счётчика, адреса, пути с именем — не входят.
ipcMain.handle('diag-report', async (e, ui) => {
  if (!mainWindow || e.sender !== mainWindow.webContents) return { ok: false };
  const sys = await DIAG.sysInfo().catch(() => ({}));
  Object.assign(sys, {
    release: os.release(), arch: process.arch,
    cpu: ((os.cpus()[0] || {}).model || '').replace(/\s+/g, ' ').trim(), threads: os.cpus().length,
    mem: os.totalmem(), memFree: os.freemem(),
  });
  let screens = [];
  try {
    const prim = screen.getPrimaryDisplay().id;
    screens = screen.getAllDisplays().map((d) => ({ w: Math.round(d.size.width * d.scaleFactor), h: Math.round(d.size.height * d.scaleFactor), scale: d.scaleFactor, primary: d.id === prim }));
  } catch (err) {}
  let bodycam = null;
  try {
    const m = bodycamManifest();
    const root = bodycamRoot();
    const installed = bodycamReady();
    const st = installed ? BI.status(root, m) : { version: 0, cuda: false, models: [], bytes: 0 };
    let free = null;
    try { free = BI.freeSpace(root); } catch (err) {}
    bodycam = {
      supported: fs.existsSync(path.join(voiceDir(), 'protocol_voice.py')) && !!m, installed,
      custom: root !== bodycamDefaultRoot(), version: st.version, manifestVersion: m ? m.version : 0, needsUpdate: !!st.needsUpdate,
      cuda: st.cuda, models: st.models, bytes: st.bytes, free,
    };
  } catch (err) { diagLog.add('отчёт', 'Bodycam: ' + err.message); }
  // служба: только спросить, если она уже поднята (ради отчёта не запускать)
  const health = voiceProc || voicePoll ? await voiceReq('GET', '/health') : null;
  let updateLog = '';
  try { updateLog = fs.readFileSync(path.join(updateDir(), 'update.log'), 'utf8').split(/\r?\n/).filter(Boolean).slice(-12).join('\n'); } catch (err) {}
  let win = '';
  try { const bnd = mainWindow.getBounds(); win = bnd.width + '×' + bnd.height; } catch (err) {}
  const text = DIAG.format({
    app: { version: app.getVersion(), packed: app.isPackaged, electron: process.versions.electron, chrome: process.versions.chrome, uptime: process.uptime() },
    sys, screens, bodycam, service: health && health.ok ? health : null,
    ui: Object.assign({ 'Окно': win }, ui && typeof ui === 'object' ? ui : {}),
    errors: diagLog.list(), serviceLog: diagSvc.list(), serviceErr: diagSvcErr, updateLog,
  });
  return { ok: true, text };
});
// Сохранить отчёт файлом — для Discord и GitHub, где длинный текст неудобен
ipcMain.handle('diag-save', async (e, text) => {
  if (!mainWindow || e.sender !== mainWindow.webContents) return { ok: false };
  const { dialog } = require('electron');
  const d = new Date();
  const name = 'Protocol-отчёт-' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + '.txt';
  const r = await dialog.showSaveDialog(mainWindow, { title: 'Сохранить отчёт о проблеме', defaultPath: path.join(app.getPath('desktop'), name), filters: [{ name: 'Текст', extensions: ['txt'] }] });
  if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
  try { fs.writeFileSync(r.filePath, String(text || ''), 'utf8'); return { ok: true }; } catch (err) { return { ok: false, error: 'не удалось сохранить: ' + err.message }; }
});
// падения окон и процессов Chromium (GPU, звук) — тоже в журнал
app.on('render-process-gone', (e, wc, d) => {
  let page = '';
  try { page = path.basename(String(wc.getURL()).split('?')[0]); } catch (err) {}
  diagLog.add('окно ' + (page || '?') + ' упало', (d && d.reason) + (d && d.exitCode != null ? ', код ' + d.exitCode : ''));
});
app.on('child-process-gone', (e, d) => {
  if (!d || d.reason === 'clean-exit') return;
  diagLog.add('процесс ' + (d.type || '?') + (d.name ? ' (' + d.name + ')' : ''), d.reason + (d.exitCode != null ? ', код ' + d.exitCode : ''));
});

// Окна приложения не уходят со своей страницы. По умолчанию Electron, если
// бросить на окно файл или ссылку, ПЕРЕХОДИТ на него — интерфейс подменялся
// содержимым файла. Ссылки на сайты — в системный браузер.
app.on('web-contents-created', (e, wc) => {
  wc.on('will-navigate', (ev, url) => { if (url !== wc.getURL()) ev.preventDefault(); });
  // ошибки скриптов окон — в отчёт о проблеме (Electron 35+: поля события).
  // Только ошибки, не предупреждения и не console.log.
  wc.on('console-message', (ev) => {
    if (!ev || ev.level !== 'error') return;
    diagLog.add('ошибка в ' + (path.basename(String(ev.sourceId || '').split('?')[0]) || 'окне') + (ev.lineNumber ? ':' + ev.lineNumber : ''), ev.message);
  });
  wc.setWindowOpenHandler(({ url }) => {
    const u = safeWebUrl(url);
    if (u) { try { shell.openExternal(u); } catch (err) {} }
    return { action: 'deny' };
  });
});

app.whenReady().then(() => {
  if (!firstInstance) return;   // вторая копия: окна и заметки не создаём, она уже выходит
  try { privacy = JSON.parse(fs.readFileSync(privacyFile(), 'utf8')); } catch (e) { privacy = {}; }
  cleanupUpdateDir();
  repairDownloadedData();
  retireOlderDownloads();
  setupMicPermission();
  createWindow();

  // Проверить обновления через несколько секунд после запуска (если не отключено в настройках)
  setTimeout(() => { if (privacy.autoUpdate !== false) checkForUpdate(); }, 4000);
  setTimeout(pingStats, 12000);
  // Брошенные распаковки portable-версии (~330 МБ каждая) — после падения или
  // выключения ПК они остаются в %TEMP% навсегда. Через минуту после запуска,
  // только в собранной portable-версии; правила — в portable_cleanup.js.
  // С 5.0.0 — ещё и кэш распаковки: «Быстрый запуск» выключен — «.drop» (стереть после
  // выхода), включён — снять; через минуту убрать другие версии кэша и брошенные «.part».
  if (app.isPackaged && process.env.PORTABLE_EXECUTABLE_FILE) {
    fastCache = PC.cacheOf(path.dirname(process.execPath), app.getPath('temp'));
    if (fastCache) PC.setDrop(fastCache, privacy.fastStart === false);
    setTimeout(() => {
      try {
        PC.cleanupStale({ tmp: app.getPath('temp'), current: path.dirname(process.execPath), rm: fastRm() });
        if (fastCache) PC.cleanupCache({ root: fastCache.root, current: fastCache.dir, rm: fastRm() });
      } catch (e) {}
    }, 60000);
  }

  // Восстановить сохранённые стикеры на их местах — только если включено в настройках
  // («Открывать последние заметки вместе с Protocol», по умолчанию выключено — решение
  // автора 30.11.2026). Выключено — заметки не выводятся, но и не теряются: ждут в
  // stickers.json (dormantStickers), включили — вернутся со следующего запуска.
  const saved = loadStickerData();
  if (privacy.restoreNotes !== true) dormantStickers = saved;
  else for (const id of Object.keys(saved)) {
    const d = saved[id];
    spawnSticker({ id, x: d.x, y: d.y, w: d.w, h: d.h, text: d.text, html: d.html, titleHtml: d.titleHtml, titleAlign: d.titleAlign,
      title: d.title, opacity: d.opacity, dark: d.dark, fontSize: d.fontSize });
  }

  // Глобальные горячие клавиши — работают даже когда фокус в игре
  const send = (channel) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel); };

  // Принудительно вывести окно вперёд и дать ему фокус для ввода
  // Вызов окна ради ввода снимает «Фокус игры» целиком — со всех окон и с
  // кнопки в интерфейсе. В поле, куда не попадает фокус, не напечатать.
  const bringToFrontForInput = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (hiddenAll) showAllBack();            // позвали Protocol — возвращается всё спрятанное
    try {
      if (noFocusMode || mainWindow._restoreNoFocus) applyFocusMode(false);
      mainWindow.setFocusable(true);
      mainWindow.setSkipTaskbar(false);
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.setAlwaysOnTop(true, 'screen-saver');
      mainWindow.focus();
      mainWindow.webContents.focus();
      // после фокуса вернуть корректное «поверх окон»: только если пользователь сам включил ⇧
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed() && !noFocusMode) {
          pinMain(userAlwaysTop);
        }
      }, 250);
    } catch (e) {}
  };
  // «Приоритетный вызов» — туда и обратно: Protocol уже впереди — фокус в игру (настройка выключена — туда, откуда пришли)
  const summonOrBack = () => {
    const w = mainWindow;
    if (w && !w.isDestroyed() && w.isVisible() && !w.isMinimized() && w.isFocused()) { try { leave(w, true); return; } catch (e) {} }
    bringToFrontForInput();
  };
  // окно просит показать себя: клавиша этапа Bodycam до знакомства с режимом
  // открывает окно о нём — из игры его иначе не увидеть
  ipcMain.removeAllListeners('win-summon');
  ipcMain.on('win-summon', bringToFrontForInput);
  summonMain = bringToFrontForInput;   // второй запуск .exe выводит это окно вперёд

  const tryReg = (accel, channel) => {
    try { return globalShortcut.register(accel, () => send(channel)); }
    catch (e) { return false; }
  };
  // Регистрируем ВСЕ сочетания (в т.ч. Alt+X), чтобы Alt+буква перехватывалась приложением,
  // а не открывала системное меню и не «морозила» окно.
  const regAll = (accels, channel, before) => {
    let any = null;
    for (const a of accels) {
      try {
        const ok = globalShortcut.register(a, () => { if (before) before(); send(channel); });
        if (ok && !any) any = a;
      } catch (e) {}
    }
    return any;
  };
  // Ctrl+F: вытащить окно вперёд с фокусом, затем открыть поиск
  // Ctrl+F отдан ИИ-ассистенту (см. hk-class ниже); отдельного proc-хоткея больше нет
  // Переключение «Фокуса» решает главный процесс сам, а не окно: окно могло
  // считать режим другим (см. applyFocusMode), и тогда клавиша промахивалась.
  for (const a of ['CommandOrControl+D', 'CommandOrControl+Shift+D', 'Alt+D']) {
    try { globalShortcut.register(a, toggleFocusMode); } catch (e) {}
  }
  regAll(['CommandOrControl+B', 'CommandOrControl+Shift+B', 'Alt+B'], 'hk-fav', bringToFrontForInput);
  // Ctrl+R: вытащить окно вперёд и переключить на Классификацию/Юриста с фокусом в поле
  regAll(['CommandOrControl+F', 'CommandOrControl+Shift+F', 'Alt+F'], 'hk-class', bringToFrontForInput);
  // Ctrl+Shift+P: приоритетный вызов Protocol — вытащить окно вперёд поверх игры
  regAll(['CommandOrControl+Shift+P'], 'hk-summon', summonOrBack);

  // Настраиваемые глобальные хоткеи: приложение шлёт свои комбинации, мы перерегистрируем.
  // action → { channel, before }
  const HK_ACTIONS = {
    focus:  { run: toggleFocusMode },
    fav:    { channel: 'hk-fav',     before: bringToFrontForInput },
    class:  { channel: 'hk-class',   before: bringToFrontForInput },
    summon: { channel: 'hk-summon',  before: summonOrBack },
    // памятка офицера (по умолчанию Alt+M; вернули по просьбе пользователя 10.12.2026): открыть / спрятать, фокус у игры не берёт
    memo:   { run: () => { if (memoShown()) memoHide(); else memoShow(); } },
    subs:   { run: () => SUBS.toggle() },
    hideAll: { run: hideAllToggle },
  };
  // Дефолтные акселераторы — чтобы снимать их перед установкой пользовательских
  let userHotkeyAccels = {
    focus:  ['CommandOrControl+D', 'CommandOrControl+Shift+D', 'Alt+D'],
    fav:    ['CommandOrControl+B', 'CommandOrControl+Shift+B', 'Alt+B'],
    class:  ['CommandOrControl+F', 'CommandOrControl+Shift+F', 'Alt+F'],
    summon: ['CommandOrControl+Shift+P', 'Alt+P'],   // Alt+P — запасной аварийного вызова: убрали клавишу — освободить и его
    memo:   [],
    subs:   [],
    hideAll: [],
  };
  ipcMain.on('set-hotkeys', async (e, map) => {
    if (!map || typeof map !== 'object') return;
    for (const action of Object.keys(HK_ACTIONS)) {
      const accel = map[action];
      if (accel == null) continue;
      // снять прежние комбинации этого действия
      (userHotkeyAccels[action] || []).forEach((a) => { try { globalShortcut.unregister(a); } catch (err) {} });
      // '' — клавиша убрана в настройках: действие без клавиши, сочетание свободно (13.11.2026)
      if (accel === '') { userHotkeyAccels[action] = []; continue; }
      // поставить новую
      const cfg = HK_ACTIONS[action];
      const fn = cfg.run || (() => { if (cfg.before) cfg.before(); send(cfg.channel); });
      // register() на занятой комбинации не бросает, а возвращает false: раньше
      // прежняя клавиша уже была снята, новая не встала — у действия не
      // оставалось клавиши, а настройки показывали её назначенной
      const okR = await registerSoon(accel, fn);
      if (okR) userHotkeyAccels[action] = [accel];
      else (userHotkeyAccels[action] || []).forEach((a) => { try { globalShortcut.register(a, fn); } catch (err) {} });
    }
  });
  // Ctrl+Q (по умолчанию) — быстрый ИИ-оверлей. Хоткей настраиваемый из приложения.
  let overlayAccel = 'Alt+Q';
  function registerOverlayHotkey(accel) {
    try { if (overlayAccel) globalShortcut.unregister(overlayAccel); } catch (e) {}
    var wanted = accel || 'Alt+Q';
    // register() возвращает false, если комбинация занята другой программой.
    // Пробуем желаемую, затем запасные, чтобы оверлей гарантированно имел хоткей.
    var candidates = [wanted, 'Alt+Q', 'CommandOrControl+Shift+Q', 'CommandOrControl+Q', 'Alt+Shift+Q'];
    var ok = false;
    for (var i = 0; i < candidates.length; i++) {
      try {
        if (globalShortcut.isRegistered && globalShortcut.isRegistered(candidates[i])) continue;
        if (globalShortcut.register(candidates[i], toggleAiOverlay)) { overlayAccel = candidates[i]; ok = true; break; }
      } catch (e) {}
    }
    if (!ok) { overlayAccel = ''; }
    aiOverlayKey = overlayAccel;
    return overlayAccel;
  }
  registerOverlayHotkey(overlayAccel);
  ipcMain.on('set-overlay-hotkey', async (e, accel) => {
    // '' — клавиша Быстрого ИИ убрана: никакую, даже запасную, не занимаем
    if (accel === '') {
      try { if (overlayAccel) globalShortcut.unregister(overlayAccel); } catch (err) {}
      overlayAccel = ''; aiOverlayKey = '';
      return;
    }
    if (!accel) return;
    // своя клавиша — с повторной попыткой (обмен в настройках), и только потом запасные
    try { if (overlayAccel) globalShortcut.unregister(overlayAccel); } catch (err) {}
    if (await registerSoon(accel, toggleAiOverlay)) { overlayAccel = accel; aiOverlayKey = accel; }
    else registerOverlayHotkey(accel);
  });
  // Приложение может спросить, какой хоткей реально активен
  ipcMain.handle && ipcMain.handle('get-overlay-hotkey', () => overlayAccel);

  // Аварийный вызов окна, если оно вдруг «потерялось» (Ctrl+Shift+P или Alt+P)
  const rescue = () => {
    if (!mainWindow || mainWindow.isDestroyed()) { createWindow(); return; }
    mainWindow.setSkipTaskbar(false);
    mainWindow.setFocusable(true);
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    applyFocusMode(false);
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    pinMain(userAlwaysTop);
    mainWindow.focus();
  };
  try { globalShortcut.register('CommandOrControl+Shift+P', rescue) || globalShortcut.register('Alt+P', rescue); } catch (e) {}

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); });
app.on('before-quit', () => {
  // Подстраховка на случай выхода не через кнопку окна (таскбар, Alt+F4):
  // фиксируем позиции заметок до того, как окна начнут закрываться.
  if (!isQuitting) { isQuitting = true; persistStickers(); }
  for (const s of stickers) rememberPlace(s);
  savePlacesNow();
  if (aiOverlayWin && !aiOverlayWin.isDestroyed()) aiOverlayWin.destroy(); // гарантированно убираем оверлей
  saveMemoPos();
  // Служба распознавания держит микрофон. Оставить её работать после выхода
  // значит оставить включённый микрофон без окна, которое об этом сообщает.
  voiceShutdown();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// для проверки на настоящем main.js (test/focus_test.js): путь клавиши из игры
module.exports = { focusTab: () => TAB.win(), focusTabLevel: () => TAB.level(), toggleFocusMode, hideAllToggle, toggleAiOverlay,   // toggleAiOverlay — для проверки окна быстрого ИИ
  // для test/update_flow_test.js: скачивание обновления без GitHub
  _upd: { setLatest: (u) => { latestUpdate = u; }, download: () => ipcDownloadOnce(), cleanup: cleanupUpdateDir, dir: () => updateDir() } };

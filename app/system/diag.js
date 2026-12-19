// «Отчёт о проблеме» (13.11.2026). Второго ПК у автора нет, и «у меня не
// работает» без подробностей не починить: видеокарта, Windows, состояние
// Bodycam, последние ошибки. Здесь — сбор сведений о системе, чистка текста
// от личного и сборка отчёта. Отчёт никуда не отправляется сам: человек видит
// его целиком и сам копирует или сохраняет файлом.
//
// В отчёт НЕ попадает: звук, реплики, вопросы, чаты, номер установки
// счётчика, адреса воркеров, пути с именем пользователя Windows.
'use strict';
const os = require('os');
const { execFile } = require('child_process');

// ── чистка ──
// Пути профиля («C:\Users\Имя\…») → %USERPROFILE%, адреса → <адрес>
// (среди них адрес ИИ-прокси — он приватный), длинные шестнадцатеричные
// строки (хеши, ключи) → <…>.
function clean(s) {
  let t = String(s == null ? '' : s);
  const home = os.homedir();
  if (home) {
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(esc(home), 'gi'), '%USERPROFILE%');
    t = t.replace(new RegExp(esc(home.replace(/\\/g, '/')), 'gi'), '%USERPROFILE%');
  }
  t = t.replace(/[A-Za-z]:[\\/]+(?:Users|Пользователи|Documents and Settings)[\\/]+[^\\/\s'"<>|]+/gi, '%USERPROFILE%');
  t = t.replace(/\b(?:https?|wss?):\/\/[^\s'"<>)]+/gi, '<адрес>');
  t = t.replace(/\b[0-9a-f]{24,}\b/gi, '<…>');
  t = t.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (ip) => (ip === '127.0.0.1' ? ip : '<ip>'));
  return t;
}

// ── журнал ошибок за этот запуск ──
// Память, а не файл: отчёт описывает то, что случилось сейчас. Подряд
// одинаковые записи складываются («×3»), иначе повтор раз в секунду
// вытеснил бы всё остальное.
function makeLog(max) {
  const items = [];
  return {
    add(src, text) {
      const tx = clean(text).replace(/\s+/g, ' ').trim().slice(0, 300);
      if (!tx) return;
      const last = items[items.length - 1];
      if (last && last.src === src && last.text === tx) { last.n++; last.t = Date.now(); return; }
      items.push({ t: Date.now(), src: String(src), text: tx, n: 1 });
      if (items.length > max) items.shift();
    },
    list() { return items.slice(); },
  };
}

// ── система ──
// Один PowerShell на всё медленное: видеокарты (у AMD и Intel nvidia-smi
// нет), выпуск Windows (24H2) и есть ли русский язык распознавания текста
// для «Статьи с экрана».
const PS = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$o = @{}
$o.gpu = @(Get-CimInstance Win32_VideoController | ForEach-Object { @{ n = [string]$_.Name; d = [string]$_.DriverVersion } })
$cv = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'
$o.dv = [string]$cv.DisplayVersion
$o.ed = [string]$cv.EditionID
try {
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $o.ocr = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { [string]$_.LanguageTag })
} catch { $o.ocr = $null }
ConvertTo-Json -Compress -Depth 4 $o
`;
const PS_ENC = Buffer.from(PS, 'utf16le').toString('base64');

function run(file, args, timeout) {
  return new Promise((resolve) => {
    try {
      execFile(file, args, { windowsHide: true, timeout, maxBuffer: 1024 * 1024, encoding: 'utf8' },
        (err, out) => resolve(err ? null : String(out || '')));
    } catch (e) { resolve(null); }
  });
}

async function sysInfo() {
  const [ps, smi] = await Promise.all([
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', PS_ENC], 15000),
    run('nvidia-smi', ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits'], 5000),
  ]);
  let w = {};
  try { const s = String(ps || '').trim(); w = JSON.parse(s.slice(s.indexOf('{'))) || {}; } catch (e) { w = {}; }
  const nv = String(smi || '').split(/\r?\n/).map((l) => l.split(',').map((x) => x.trim())).filter((a) => a[0])
    .map((a) => ({ name: a[0], vramMB: Number(a[1]) || 0, driver: a[2] || '' }));
  const gpus = (Array.isArray(w.gpu) ? w.gpu : w.gpu ? [w.gpu] : []).filter((g) => g && g.n);
  const ocr = w.ocr == null ? null : (Array.isArray(w.ocr) ? w.ocr : [w.ocr]).map(String);
  return { gpus, nvidia: nv, winDisplay: w.dv || '', winEdition: w.ed || '', ocr };
}

// ── сборка текста ──
const gb = (b) => (b / 1073741824).toFixed(1).replace('.', ',') + ' ГБ';
const two = (n) => String(n).padStart(2, '0');
const hms = (t) => { const d = new Date(t); return two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()); };
const yes = (v) => (v ? 'да' : 'нет');

function winName(release) {
  const build = Number(String(release || '').split('.')[2]) || 0;
  return (build >= 22000 ? 'Windows 11' : build ? 'Windows 10' : 'Windows') + (build ? ' (сборка ' + build + ')' : '');
}

/**
 * d = { app, sys, screens, bodycam, service, ui, errors, serviceLog, serviceErr, updateLog }
 * Каждое поле может отсутствовать — отчёт пишет, что есть.
 */
function format(d) {
  const L = [];
  const a = d.app || {};
  const now = new Date();
  L.push('Protocol ' + (a.version || '?') + ' · отчёт о проблеме · ' + now.toLocaleDateString('ru-RU') + ' ' + hms(now));
  L.push('Сборка: ' + (a.packed ? 'Protocol.exe' : 'из исходников') + ' · Electron ' + (a.electron || '?') + ' · Chromium ' + (a.chrome || '?')
    + ' · работает ' + Math.round((a.uptime || 0) / 60) + ' мин');

  const s = d.sys || {};
  L.push('', '— Система —');
  L.push('Windows: ' + winName(s.release) + (s.winDisplay ? ', ' + s.winDisplay : '') + (s.winEdition ? ', ' + s.winEdition : '') + ', ' + (s.arch || ''));
  if (s.cpu) L.push('Процессор: ' + s.cpu + (s.threads ? ' · ' + s.threads + ' потоков' : ''));
  if (s.mem) L.push('Память: ' + gb(s.mem) + (s.memFree != null ? ', свободно ' + gb(s.memFree) : ''));
  (d.screens || []).forEach((sc, i) => L.push((i ? 'Ещё экран: ' : 'Экран: ') + sc.w + '×' + sc.h + ' · масштаб ' + Math.round(sc.scale * 100) + ' %' + (sc.primary ? ' · основной' : '')));
  const nv = s.nvidia || [];
  nv.forEach((g) => L.push('NVIDIA: ' + g.name + ' · ' + (g.vramMB ? gb(g.vramMB * 1048576) : '? ГБ') + ' видеопамяти · драйвер ' + (g.driver || '?')));
  (s.gpus || []).filter((g) => !nv.some((x) => g.n.indexOf(x.name.replace(/^NVIDIA\s+/i, '')) >= 0))
    .forEach((g) => L.push('Видеокарта: ' + g.n + (g.d ? ' · драйвер ' + g.d : '')));
  if (!nv.length && !(s.gpus || []).length) L.push('Видеокарта: не удалось узнать');
  if (!nv.length) L.push('nvidia-smi: нет (видеокарты NVIDIA нет или драйвер без него)');
  if (s.ocr !== undefined) L.push('Распознавание текста Windows: ' + (s.ocr == null ? 'не удалось проверить' : (s.ocr.length ? s.ocr.join(', ') : 'языков нет')
    + (s.ocr && s.ocr.some((x) => /^ru/i.test(x)) ? '' : ' — русского нет, «Статья с экрана» не распознает текст')));

  const b = d.bodycam;
  L.push('', '— Bodycam —');
  if (!b) L.push('нет сведений');
  else if (!b.supported) L.push('служба распознавания не входит в эту сборку');
  else if (!b.installed) L.push('не установлен' + (b.free != null ? ' · свободно на диске ' + gb(b.free) : '') + (b.custom ? ' · выбрана своя папка' : ''));
  else {
    L.push('Установлен: среда v' + b.version + ((b.needsUpdate != null ? b.needsUpdate : b.manifestVersion && b.manifestVersion !== b.version) ? ' (нужна v' + b.manifestVersion + ' — «Обновить»)' : '')
      + ' · ускорение NVIDIA: ' + yes(b.cuda) + ' · ' + gb(b.bytes || 0) + (b.custom ? ' · своя папка' : ' · папка по умолчанию')
      + (b.free != null ? ' · свободно ' + gb(b.free) : ''));
    L.push('Модели: ' + ((b.models || []).join(', ') || 'нет'));
  }
  const sv = d.service;
  if (b && b.supported) {
    L.push('Служба: ' + (!sv ? 'не запущена' : (sv.running ? 'идёт запись' : 'запущена, не пишет') + (sv.model ? ' · модель ' + sv.model : '') + (sv.device ? ' · ' + sv.device : '')));
  }

  const u = d.ui || {};
  const ui = Object.keys(u).filter((k) => u[k] !== '' && u[k] != null);
  if (ui.length) {
    L.push('', '— Настройки —');
    ui.forEach((k) => L.push(k + ': ' + clean(u[k])));
  }

  const ev = d.errors || [];
  L.push('', '— Ошибки за этот запуск —');
  if (!ev.length) L.push('нет');
  ev.forEach((e) => L.push('[' + hms(e.t) + '] ' + e.src + ': ' + e.text + (e.n > 1 ? ' (×' + e.n + ')' : '')));

  const sl = d.serviceLog || [];
  if (sl.length) {
    L.push('', '— Журнал службы Bodycam —');
    sl.forEach((e) => L.push('[' + hms(e.t) + '] ' + e.text + (e.n > 1 ? ' (×' + e.n + ')' : '')));
  }
  if (d.serviceErr) {
    L.push('', '— Вывод ошибок службы (последнее) —');
    L.push(clean(d.serviceErr).trim());
  }
  if (d.updateLog) {
    L.push('', '— Последнее обновление (update.log) —');
    L.push(clean(d.updateLog).trim());
  }
  return L.join('\n') + '\n';
}

module.exports = { clean, makeLog, sysInfo, format, winName };

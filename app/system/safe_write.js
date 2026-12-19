/**
 * Сохранение, которое переживает зависание компьютера и снятие задачи (19.12.2026).
 *
 * 1. Хранилище окон (localStorage: избранное, чаты, рапорт, памятка, правки). Chromium пишет его на диск не
 *    сразу, а чем больше записано, тем реже: после снимка базы (1,6 млн знаков) изменения не доходили до диска
 *    и через минуту. Окна сообщают о каждой записи (preload.js, «storage-written»), и flusher сбрасывает её на
 *    диск не позже чем через секунду — одним разом за все записи этой секунды.
 * 2. Файлы (заметки, настройки). writeFileSync сначала обнуляет файл: обрыв в этот миг — и заметок нет.
 *    writeSafe пишет рядом («.part»), дожидается диска и переименовывает: на месте всегда целый файл.
 */
'use strict';
const fs = require('fs');

function writeSafe(file, text) {
  const part = file + '.part';
  try {
    const fd = fs.openSync(part, 'w');
    try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(part, file);
  } catch (e) {
    // переименовать не дали (файл держит антивирус) — записать по-старому лучше, чем не записать
    fs.writeFileSync(file, text);
    try { fs.unlinkSync(part); } catch (e2) {}
  }
}

/** flush — сбросить на диск; вернёт функцию «была запись»: первая заводит таймер, остальные ждут его же */
function flusher(flush, ms) {
  let t = null;
  return () => { if (!t) t = setTimeout(() => { t = null; try { flush(); } catch (e) {} }, ms || 1000); };
}

module.exports = { writeSafe, flusher };

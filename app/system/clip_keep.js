'use strict';
// Буфер обмена для макросов «Вставкой»: запомнить, положить строку, вернуть как было.
//
// С Electron 44 он весь с ожиданием, а readImage / writeImage больше нет: макрос падал на «readImage is not a function»
// (24.12.2026, нашёл автор в игре — в проверке буфер был поддельный, по старым правилам). Не вышло запомнить
// (скопированы файлы, картинка слишком большая) — макрос всё равно идёт, а буфер потом очищается.

const SAVE_MS = 700;   // дольше ждать нельзя: человек уже выбрал макрос
const within = (p, ms) => { let t; return Promise.race([p, new Promise((r) => { t = setTimeout(() => r(null), ms); })]).finally(() => clearTimeout(t)); };

/** d — electron: { clipboard, ClipboardItem }. */
module.exports = function clipKeep(d) {
  const c = () => d.clipboard;
  async function read() {
    const text = await c().readText();
    if (text) return { text };
    for (const it of await c().read()) if (it.types.includes('image/png')) return { png: await it.getType('image/png') };
    return null;
  }
  return {
    save: () => within(read().catch(() => null), SAVE_MS),
    text: (t) => c().writeText(t),
    async restore(b) {
      try {
        if (b && b.text) await c().writeText(b.text);
        else if (b && b.png) await c().write([new d.ClipboardItem({ 'image/png': b.png })]);
        else c().clear();
      } catch (e) { try { c().clear(); } catch (x) {} }
    },
  };
};

// Закон целиком — текстом и обратно (laws/law_text.js, 24.12.2026): вся база без потерь, вставка «как с форума», отличия, правки статей.
// Запуск: npm run test:lawtext
'use strict';
const fs = require('fs'), path = require('path');
const LT = require('../laws/law_text.js');
const D = path.join(__dirname, '..', 'data');
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ок      ' : '  ПРОВАЛ  ') + t); };

let docs = 0, arts = 0, lost = [], slow = 0;
for (const f of fs.readdirSync(D).filter((f) => /\.json$/.test(f) && f !== 'manifest.json')) {
  const d = JSON.parse(fs.readFileSync(path.join(D, f), 'utf8'));
  for (const id in d) {
    const l = d[id]; if (!l || !l.parts) continue;
    docs++;
    const t = LT.format(l), t0 = Date.now(), p = LT.parse(t); slow = Math.max(slow, Date.now() - t0); arts += p.stats.articles;
    if (LT.canon(p) !== LT.canon(l)) lost.push(f.replace('.json', '') + '/' + id);
  }
}
ok(docs > 500 && !lost.length, `вся база туда и обратно без потерь: ${docs} документов, ${arts} статей${lost.length ? '; потеряно: ' + lost.slice(0, 5).join(', ') : ''}`);
ok(slow < 60, 'самый длинный документ читается за ' + slow + ' мс');

const F = LT.parse('УГОЛОВНЫЙ КОДЕКС\r\n\r\nГлава I. Общие положения\r\nСтатья 1.1 Задачи кодекса\r\nТекст задачи.\r\n\r\nГлава II. Против жизни\r\nСтатья 6.1. Убийство\r\nч. 1. Простое.\r\nНаказание: 4 года.\r\nч. 2 — Двух лиц, как в статье 6.2\r\nСтатья 6.2 (F) Причинение смерти\r\n1) по неосторожности;\r\n2) в драке.\r\nСтатья 6.1 настоящего кодекса здесь не заголовок.');
const chs = F.parts[0].chapters, a61 = chs[chs.length - 1].articles[0], a62 = chs[chs.length - 1].articles[1];
ok(F.stats.articles === 3 && F.stats.chapters === 3, 'вставка с форума: три статьи, вступление и две главы');
ok(a61.num === '6.1' && a61.title === 'Убийство' && a61.parts.map((p) => p.n).join('|') === 'ч. 1|Наказание|ч. 2', 'части и «Наказание» разобраны');
ok(a62.parts.length === 2 && /настоящего кодекса/.test(a62.parts[1].t), '«Статья 6.1 настоящего кодекса…» в тексте — не новая статья');
ok(LT.parse('1.1 Первое правило\nтекст\n1.2 Второе правило').stats.articles === 2, 'правила без слова «Статья» — по номерам');
ok(LT.parse('').stats.articles === 0 && LT.parse('просто текст').stats.articles === 0, 'пусто и просто текст — статей нет, без падения');
const two = LT.parse('Глава 1. А\nСтатья 1. Раз\nСтатья 1. Два');
ok(two.warn.length >= 1 && /уже есть/.test(two.warn[0].text) && two.warn[0].line === 2, 'повтор номера в главе — предупреждение с местом');
ok(LT.parse('Статья 1. А\n\\Статья 2. просто строка').stats.articles === 1, 'строка с «\\» — просто текст');

const base = { id: 'uk', short: 'УК', parts: [{ title: 'КОДЕКС', chapters: [{ title: 'Глава 1', articles: [{ num: '1', title: 'А', parts: [{ n: 'ч. 1', t: 'x' }] }, { num: '2', title: 'Б', parts: [] }, { num: '3', title: 'В', parts: [] }] }] }] };
const mine = JSON.parse(JSON.stringify(base)); mine.parts[0].chapters[0].articles[0].parts[0].t = 'y'; mine.parts[0].chapters[0].articles.splice(1, 1); mine.parts[0].chapters[0].articles.push({ num: '4', title: 'Г', parts: [] });
const d = LT.diff(base, mine);
ok(d.changed.length === 1 && d.changed[0].num === '1' && d.removed.length === 1 && d.removed[0].num === '2' && d.added.length === 1 && d.added[0].num === '4' && d.same === 1, 'отличия: изменена, убрана, добавлена, без изменений');
ok(LT.mark(base) !== LT.mark(mine) && LT.mark(base) === LT.mark(JSON.parse(JSON.stringify(base))), 'отпечаток меняется только с текстом');
const arr = base.parts[0].chapters[0].articles;
ok(LT.bake(base, () => null) === base, 'правок нет — тот же объект');
const bk = LT.bake(base, (a) => a === arr[0] ? { title: 'Новое', parts: [{ n: '', t: 'z' }] } : a === arr[1] ? { deleted: true } : null).parts[0].chapters[0].articles;
ok(bk.length === 2 && bk[0].title === 'Новое' && bk[0].parts[0].t === 'z' && bk[1].num === '3' && arr[0].title === 'А', 'правки статей: замена и удаление, база не тронута');
console.log(bad ? '\nпровалов: ' + bad : '\nвсё прошло'); process.exit(bad ? 1 : 0);

/**
 * Фразы игроков для поиска (search_hints.js) — дописать к новым статьям УК, дорожного и
 * административного кодексов. У каждого кодекса — свой словарь (SETS).
 *
 *   node tools/gen-hints.js                  сколько статей без фраз (без сети, бесплатно)
 *   node tools/gen-hints.js --run --max=10   спросить модель, не больше 10 запросов
 *
 * Ходит в общий ИИ-прокси и тратит общий баланс: запускать только с согласия автора.
 * Порция — 8 статей на запрос. Уже написанное не переспрашивается: новая статья с похожим
 * названием (Jaccard >= 0.6 — как HINT_SIM в ai_engine.js) берёт готовые фразы.
 * Проверочный набор B (test/search_bench19.js) модели не показывать и под него не подгонять.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..');
const DATA = process.env.PROTOCOL_DATA || path.join(APP, 'data');
const OUT = path.join(APP, 'search', 'search_hints.js');
const BATCH = 8, SIM = 0.6;
const RUN = process.argv.includes('--run');
const MAX = Number((process.argv.find((a) => a.startsWith('--max=')) || '').slice(6)) || 0;

global.window = {};
require(OUT);
require(path.join(APP, 'ai_engine.js'));
// name — переменная в search_hints.js; те же коды и переменные — HINT_SETS в ai_engine.js
const SETS = [
  { key: 'УК', name: 'ProtocolHints', cut: 260, is: (l) => String(l.short).toUpperCase() === 'УК' },
  { key: 'ДК', name: 'ProtocolHintsRoad', cut: 420, is: (l) => /дорожн/i.test(l.title || ''),
    about: 'Статьи — из ДОРОЖНОГО кодекса: что делает водитель, пешеход или машина и что видит патрульный на дороге.' },
  { key: 'АК', name: 'ProtocolHintsAdm', cut: 420, is: (l) => /административн/i.test(l.title || '') && !/процессуальн|уголовн/i.test(l.title || ''),
    about: 'Статьи — из АДМИНИСТРАТИВНОГО кодекса: мелкие нарушения на улице, на работе, в организациях.' },
];
SETS.forEach((S) => { S.hints = global.window[S.name] || {}; S.have = null; S.need = []; });
const words = (t) => [...new Set(global.window.ProtocolAI.tokenize(t).filter(Boolean))];
const jaccard = (a, b) => {
  const n = a.filter((x) => b.includes(x)).length;
  return n / (a.length + b.length - n || 1);
};
const clean = (t) => String(t || '').replace(/[★]+/g, '')
  .replace(/^(\s*(\([^)]{1,30}\)|\[[^\]]{1,40}\]|\*+|[.\/])\s*)+/, '').replace(/\s+/g, ' ').trim();

const SYS = 'Ты помогаешь поиску по законам ролевой игры GTA-RP (сервер Majestic RP). ' +
  'Игроки — полицейские, адвокаты, прокуроры, гражданские — ищут статью, описывая случившееся своими словами: ' +
  'разговорно, со сленгом, глаголами («что он сделал»), через конкретную бытовую ситуацию, а не юридическими терминами.\n' +
  'Для КАЖДОЙ статьи напиши 8 разных коротких фраз (3–8 слов), которыми игрок описал бы такое деяние. ' +
  'Разнообразь: сленг, обычная речь, конкретная сцена (кто, что, где), слова полицейского и слова очевидца. ' +
  'Не повторяй формулировку названия. Если статья не о деянии (общие положения, определения, порядок наказания) — ' +
  'фразы-вопросы, какими игрок спросил бы об этом.\n' +
  'Формат ответа — строго по строке на статью, без пояснений:\nНОМЕР | фраза; фраза; фраза; ...';

SETS.forEach((S) => { S.have = Object.keys(S.hints).map(words); });
const servers = Object.keys(JSON.parse(fs.readFileSync(path.join(DATA, 'manifest.json'), 'utf8')).servers).filter((s) => s !== 'rules');
servers.forEach((s) => {
  const laws = JSON.parse(fs.readFileSync(path.join(DATA, s + '.json'), 'utf8'));
  SETS.forEach((S) => Object.values(laws).filter(S.is).forEach((law) => law.parts.forEach((p) => p.chapters.forEach((c) => c.articles.forEach((a) => {
    const title = clean(a.title);
    if (title.length < 4 || /утратил|исключ[её]н/i.test(title)) return;
    const w = words(title);
    if (!w.length || S.have.some((h) => jaccard(h, w) >= SIM)) return;
    S.have.push(w);
    const text = (a.parts || []).map((x) => x.t).join(' ');
    S.need.push({ title, line: (title + ' — ' + text).replace(/\s+/g, ' ').slice(0, S.cut) });
  })))));
});
const jobs = [];
SETS.forEach((S) => {
  console.log(`${S.key}: статей без фраз ${S.need.length}, это ${Math.ceil(S.need.length / BATCH)} запросов`);
  S.need.slice(0, 8).forEach((a) => console.log('  ' + a.title.slice(0, 90)));
  for (let i = 0; i < S.need.length; i += BATCH) jobs.push({ S, part: S.need.slice(i, i + BATCH) });
});
if (!jobs.length || !RUN) process.exit(0);
if (!MAX) { console.log('Нужен предел: --max=N'); process.exit(1); }

require(path.join(APP, 'ai_config.js'));
const CFG = global.window.AI_CONFIG;
let calls = 0;
async function ask(user, about) {
  for (let i = 0; i < 3; i++) {
    if (calls >= MAX) throw new Error('предел запросов');
    calls++;
    const r = await fetch(CFG.PROXY_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-app-secret': CFG.APP_SECRET || '' },
      body: JSON.stringify({ system: SYS + (about ? '\n' + about : ''), user, model: 'gpt-5.4-mini' }),
    });
    if (r.status === 429) { await new Promise((ok) => setTimeout(ok, 6000 * (i + 1))); continue; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return (await r.json()).text || '';
  }
  throw new Error('HTTP 429');
}
function save() {
  const src = fs.readFileSync(OUT, 'utf8');
  const head = src.slice(0, src.indexOf('window.ProtocolHints'));
  fs.writeFileSync(OUT, head + SETS.map((S) => 'window.' + S.name + ' = {\n' +
    Object.keys(S.hints).map((k) => JSON.stringify(k) + ':' + JSON.stringify(S.hints[k])).join(',\n') + '\n};\n').join(''));
}
(async () => {
  let added = 0, stop = '', next = 0;
  const worker = async () => {
    while (!stop && next < jobs.length) {
      const { S, part } = jobs[next++];
      try {
        (await ask(part.map((a, n) => (n + 1) + ' | ' + a.line).join('\n'), S.about)).split('\n').forEach((l) => {
          const m = l.match(/^\s*(\d+)\.?\s*\|\s*(.+)$/);
          if (m && part[m[1] - 1]) { S.hints[part[m[1] - 1].title.toLowerCase()] = m[2].trim().replace(/\s*;\s*/g, ';'); added++; }
        });
        save();
      } catch (e) { stop = e.message; }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (stop) console.log('Остановлено: ' + stop);
  console.log(`Добавлено: ${added}, запросов: ${calls}. Дальше — node tools/gen-meaning.js (смысл новых фраз, без сети) и npm test.`);
})();

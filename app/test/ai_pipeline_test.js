/**
 * Путь запроса ИИ без сети: ProtocolAI.ask с поддельной моделью.
 *
 *   node test/ai_pipeline_test.js
 *
 * Что проверяется (ai_engine.js → «путь запроса: оглавление → главы → ответ»):
 *   - оглавление каждого из 19 серверов не длиннее TOC_MAX, и НИ ОДИН запрос
 *     к модели (план, ответ, исправление номеров) не длиннее предела воркера:
 *     больше ~24 тыс. символов воркер отвечает 413, и человек видит «ИИ не
 *     отвечает»;
 *   - план с выдуманными метками глав отбрасывает их, мусор вместо JSON —
 *     поиск по словам без плана;
 *   - статьи выбранных глав попадают в подборку, сильное совпадение поиска —
 *     тоже, даже если модель выбрала не ту главу;
 *   - номер, которого нет в базе, помечается; модель получает одну попытку
 *     исправиться; пустой ответ — повтор; «[УК ст. 1]» — без скобок;
 *   - «спасибо» (kind chat) — без статей.
 *
 * Качество самих ответов этим не мерится — для этого живой замер
 * test/ai_eval.js (ходит в модель, стоит денег).
 */
'use strict';
const fs = require('fs');
const path = require('path');

// база: PROTOCOL_DATA → соседний Protocol-Data (хаб автора) → встроенная app/data (клон с GitHub)
const DATA = process.env.PROTOCOL_DATA || [path.join(__dirname, '..', '..', 'Protocol-Data', 'data'), path.join(__dirname, '..', 'data')].find((d) => fs.existsSync(path.join(d, 'manifest.json')));
global.window = {};
require(path.join(__dirname, '..', 'search', 'proc_hints.js'));
require(path.join(__dirname, '..', 'search', 'search_hints.js'));   // фразы игроков — как в приложении
require(path.join(__dirname, '..', 'ai_engine.js'));
require(path.join(__dirname, '..', 'ai_prompts.js'));
const PA = global.window.ProtocolAI, SYS = global.window.AI_SYS;
const LIMIT = 24000;   // замер 03.11.2026: 23 219 проходит, 24 688 — 413

let fails = 0, oks = 0;
function ok(c, m) { if (c) oks++; else { fails++; console.log('  ПРОВАЛ  ' + m); } }

function codesOf(sv) {
  const L = JSON.parse(fs.readFileSync(path.join(DATA, sv + '.json'), 'utf8'));
  const codes = {};
  Object.keys(L).forEach((k) => { codes['law:' + k] = L[k]; });
  const rf = path.join(DATA, 'rules.json');
  if (fs.existsSync(rf)) { const R = JSON.parse(fs.readFileSync(rf, 'utf8')); Object.keys(R).forEach((k) => { codes['rules:' + k] = R[k]; }); }
  return codes;
}
// модель-заглушка: ответы по очереди, каждый запрос проверяется на длину
function fake(answers, log) {
  let i = 0;
  return async (system, user) => {
    log.push({ system, user, len: system.length + user.length });
    const a = answers[Math.min(i++, answers.length - 1)];
    if (a instanceof Error) throw a;
    return typeof a === 'function' ? a(system, user) : a;
  };
}

(async () => {
  const servers = fs.readdirSync(DATA).filter((f) => f.endsWith('.json') && !/manifest|rules/.test(f)).map((f) => f.replace('.json', ''));
  ok(servers.length >= 19, 'серверов с базой: ' + servers.length);

  // ── на каждом сервере: оглавление и длина запросов ──
  let maxLen = 0;
  for (const sv of servers) {
    const idx = new PA.ServerIndex(sv, codesOf(sv));
    const toc = idx.toc();
    ok(toc.text.length <= 15000, sv + ': оглавление ' + toc.text.length + ' символов');
    const labels = Object.keys(toc.refs);
    ok(labels.some((l) => /^УК(\/|$)/.test(l)), sv + ': в оглавлении есть УК');
    // план выбирает пять самых больших глав — самый тяжёлый случай для объёма
    const big = labels.filter((l) => l.indexOf('/') > 0).sort((a, b) => toc.refs[b].length - toc.refs[a].length).slice(0, 5);
    const dialog = 'РАНЕЕ В ДИАЛОГЕ:\n' + ('Игрок: длинная реплика про задержание и права. '.repeat(60)).slice(0, 3000) + '\n\n';
    const log = [];
    const plan = JSON.stringify({ kind: 'procedure', read: big, terms: ['порядок задержания', 'права задержанного'] });
    // ответ с выдуманным номером — заставляем пройти и запрос-исправление
    const res = await PA.ask({ index: idx, llm: fake([plan, 'ОТВЕТ: так.\nОСНОВАНИЕ: УК ст. 999.9 — нет такой', 'ОТВЕТ: так.'], log), sys: SYS,
      question: 'какой порядок задержания и какие права у задержанного, если он молчит и требует адвоката?', dialog });
    log.forEach((c) => { maxLen = Math.max(maxLen, c.len); });
    ok(log.every((c) => c.len <= LIMIT - 500), sv + ': запросы не длиннее предела воркера (самый длинный ' + Math.max.apply(null, log.map((c) => c.len)) + ')');
    ok(log.length === 3, sv + ': план + ответ + исправление номера (' + log.length + ' запроса)');
    ok(res.docs.length >= 5, sv + ': подборка не пустая (' + res.docs.length + ')');
  }
  console.log('  самый длинный запрос на всех серверах: ' + maxLen + ' символов (предел ~' + LIMIT + ')');

  // ── разбор плана, подборка, сверка — на Орландо ──
  const idx = new PA.ServerIndex('orlando', codesOf('orlando'));
  const toc = idx.toc();
  const p1 = PA.parsePlan('```json\n{"kind":"qualify","read":["ук/17","НЕТ/9","УК/17"," ПК/3 "],"terms":["насилие"]}\n```', toc);
  ok(p1 && p1.kind === 'qualify' && p1.read.join() === 'УК/17,ПК/3', 'план: выдуманные метки и повторы отброшены, регистр и пробелы не мешают (' + (p1 && p1.read) + ')');
  ok(PA.parsePlan('я не знаю', toc) === null, 'план: не JSON — null');
  ok(PA.parsePlan('{"kind":"странный","read":[]}', toc).kind === 'qualify', 'план: неизвестный тип — qualify');

  // выбранная глава поднимает свои статьи
  const uk17 = toc.refs['УК/17'].map((di) => idx.docs[di]);
  ok(uk17.some((d) => d.num === '17.2'), 'УК/17 Орландо — глава с 17.2');
  const g1 = idx.gather('напал на сотрудника', { kind: 'qualify', read: ['УК/17'], terms: ['применение насилия в отношении представителя власти'] }, { max: 12, budget: 9000, overlay: true });
  ok(g1.slice(0, 4).some((p) => p.doc.code_short === 'УК' && p.doc.num === '17.2'), 'подборка: УК 17.2 в первой четвёрке при верной главе');
  // модель ошиблась главой — сильное совпадение поиска всё равно в подборке
  const g2 = idx.gather('напал на копа с кулаками', { kind: 'qualify', read: ['ПК/3', 'УК/15'], terms: ['применение насилия в отношении представителя власти', 'нападение на сотрудника правоохранительных органов'] }, { max: 30, budget: 15000 });
  ok(g2.some((p) => p.doc.code_short === 'УК' && p.doc.num === '17.2'), 'подборка: УК 17.2 есть и при неверной главе плана');
  // несколько деяний, план потерял побег (живой план 29.11.2026) — «Уклонение» всё равно в подборке
  const gEsc = idx.gather('угнал тачку у банка и скрылся от копов, а когда догнали — ударил одного', { kind: 'qualify', read: ['УК/10', 'УК/15', 'УК/17'], terms: ['угон автомобиля', 'неподчинение законным требованиям', 'сопротивление при задержании', 'применение насилия к сотруднику'] }, { max: 30, budget: 15000 });
  const esc = gEsc.map((p) => p.doc.code_short + ' ' + p.doc.num);
  ok(esc.includes('УК 16.12'), 'подборка: побег из вопроса → УК 16.12, даже если план его потерял');
  ok(esc.includes('УК 17.2'), 'подборка: при этом насилие к сотруднику на месте');
  // ситуация: наказывающая статья доходит до Alt+Q, даже если план выбрал только профильный закон (02.12.2026)
  {
    const zroo = Object.keys(toc.refs).filter((l) => /^ЗРОО/.test(l));
    const gun = 'У гражданина оружия за спиной';
    const has128 = (g) => g.some((p) => p.doc.code_short === 'УК' && p.doc.num === '12.8');
    ok(has128(idx.gather(gun, { kind: 'qualify', read: zroo, terms: ['открытое ношение оружия', 'скрытое ношение оружия'] }, { max: 12, budget: 9000, overlay: true })), 'Alt+Q: «оружие за спиной», план — только ЗРОО → УК 12.8 в подборке');
    ok(has128(idx.gather(gun, null, { max: 12, budget: 9000, overlay: true, kind: 'qualify' })), 'Alt+Q: «оружие за спиной», плана нет → УК 12.8 в подборке');
    ok(!has128(idx.gather(gun, { kind: 'rules', read: zroo, terms: ['открытое ношение оружия', 'скрытое ношение оружия'] }, { max: 12, budget: 9000, overlay: true, kind: 'rules' })), 'не ситуация (правила, определение) — наказывающие статьи не подмешиваются');
  }
  // один документ — не больше трети подборки
  const per = {};
  g2.forEach((p) => { per[p.doc.code_id] = (per[p.doc.code_id] || 0) + 1; });
  ok(Math.max.apply(null, Object.values(per)) <= Math.max(10, Math.ceil(g2.length / 2)), 'подборка: один документ её не занимает');
  // слова самого вопроса — «порядок задержания» → ПК 17
  const g3 = idx.gather('какой порядок задержания?', { kind: 'procedure', read: ['ПК/3', 'ПК/4', 'ПК/5'], terms: ['меры административного принуждения', 'административное задержание'] }, { max: 12, budget: 9000, overlay: true });
  ok(g3.slice(0, 5).some((p) => p.doc.code_short === 'ПК' && p.doc.num === '17'), 'подборка: ПК 17 «Порядок задержания» в первой пятёрке (' + g3.slice(0, 5).map((p) => p.doc.code_short + ' ' + p.doc.num).join(', ') + ')');

  // сверка номеров
  const c = idx.citeRefs('ГЛАВНОЕ: УК ст. 17.2 — насилие. ТАКЖЕ: УК 12.8.2, ПК ст.17 п.г и ОПП п. 5.1, до 3 лет');
  const m = {}; c.forEach((x) => { m[x.code + ' ' + x.num] = x.ok; });
  ok(m['УК 17.2'] === true && m['ПК 17'] === true && m['ОПП 5.1'] === true, 'сверка: настоящие номера узнаны (' + JSON.stringify(m) + ')');
  ok(m['УК 12.8.2'] === false, 'сверка: «УК 12.8.2» помечен как несуществующий');
  ok(!Object.keys(m).some((k) => /^ДО /.test(k)), 'сверка: «до 3 лет» не принят за ссылку');

  // ── Alt+Q, «что значит слово»: строка ПРОЩЕ просится только там (01.12.2026) ──
  {
    const lg = [];
    await PA.ask({ index: idx, llm: fake(['{"kind":"define","read":["ПК/1"],"terms":["субъект"]}', 'ОТВЕТ: так.\nПРОЩЕ: проще говоря, так.'], lg), sys: SYS, question: 'кто такой субъект', overlay: true });
    ok(/ПРОЩЕ:/.test(lg[1].user) && /вслух/.test(lg[1].user), 'Alt+Q, определение — просит строку ПРОЩЕ (реплика вслух)');
    const lq = [];
    await PA.ask({ index: idx, llm: fake(['{"kind":"qualify","read":["УК/10"],"terms":["угон"]}', 'ГЛАВНОЕ: УК ст. 10.5 — угон'], lq), sys: SYS, question: 'угнал тачку', overlay: true });
    ok(!/ПРОЩЕ/.test(lq[1].user), 'Alt+Q, ситуация — без ПРОЩЕ (ответ не меняется)');
    const lc = [];
    await PA.ask({ index: idx, llm: fake(['{"kind":"define","read":["ПК/1"],"terms":["субъект"]}', 'ОТВЕТ: так.'], lc), sys: SYS, question: 'кто такой субъект' });
    ok(!/ПРОЩЕ/.test(lc[1].user), 'чат, определение — без ПРОЩЕ (просили только для Alt+Q)');
    // план принял описание увиденного за определение (живой план 02.12.2026) — это ситуация
    const lw = [];
    const rw = await PA.ask({ index: idx, llm: fake(['{"kind":"define","read":["ЗРОО/8"],"terms":["скрытое ношение оружия"]}', 'ГЛАВНОЕ: УК ст. 12.8 — ношение'], lw), sys: SYS, question: 'У гражданина оружия за спиной', overlay: true });
    ok(rw.kind === 'qualify' && !/ПРОЩЕ/.test(lw[1].user) && /ТИП ВОПРОСА: ситуац/.test(lw[1].user), '«У гражданина оружия за спиной» с планом define — всё равно ситуация, без ПРОЩЕ (' + rw.kind + ')');
  }

  // ── Alt+Q, «как носит оружие»: правило условия — только к такому вопросу (12.12.2026) ──
  {
    const last = async (q, overlay, plan) => {
      const lg = [];
      await PA.ask({ index: idx, llm: fake([plan || '{"kind":"qualify","read":["УК/12"],"terms":["ношение"]}', 'ОТВЕТ: так.'], lg), sys: SYS, question: q, overlay });
      return /не скрытое ношение/.test(lg[1].user);
    };
    for (const q of ['у гражданина оружие за спиной', 'человек ходит с пистолетом в руке', 'гражданин с лицензией носит пистолет в кобуре под курткой', 'разгуливает с автоматом по городу', 'в автомобиле ствол на виду'])
      ok(await last(q, true), 'Alt+Q, ношение — правило условия: «' + q + '»');
    for (const q of ['гражданин в маске на улице', 'человек в маске ограбил магазин', 'наставил ствол на кассира', 'ходит и продаёт оружие', 'угнал тачку', 'получил лицензию адвоката', 'оружие нашёл в сумке при обыске'])
      ok(!(await last(q, true)), 'Alt+Q, не о ношении — без правила: «' + q + '»');
    ok(!(await last('у гражданина оружие за спиной', false)), 'чат — без правила (его промпт не меняется)');
  }

  // ── часть статьи сверяется с базой (03.12.2026) ──
  {
    const cp = (t) => idx.checkParts(t);
    ok(cp('ГЛАВНОЕ: УК ст. 12.8 ч. 3 — ношение').dropped.length === 0, 'часть: настоящая «УК 12.8 ч. 3» остаётся');
    const r5 = cp('ГЛАВНОЕ: УК ст. 12.8 ч. 5 — ношение');
    ok(r5.text === 'ГЛАВНОЕ: УК ст. 12.8 — ношение' && r5.dropped[0] === 'УК 12.8 ч. 5', 'часть: выдуманная «ч. 5» убрана, статья осталась (' + r5.text + ')');
    ok(cp('УК ст. 12.8 ч. 3.4 — x').text === 'УК ст. 12.8 — x', 'часть: «ч. 3.4» без такой метки убрана целиком, «.4» к номеру не прилипает');
    ok(cp('УК ст. 99.9 ч. 1').dropped.length === 0, 'часть: у несуществующей статьи не трогаем (её пометит citeRefs)');
    ok(cp('ПК ст. 17 п. в — порядок').dropped.length === 0, 'часть: буквенный пункт не трогаем');
    const lp = [];
    const rp = await PA.ask({ index: idx, llm: fake(['{"kind":"qualify","read":["УК/12"],"terms":["ношение оружия"]}', 'ГЛАВНОЕ: УК ст. 12.8 ч. 7 — ношение\nНАКАЗАНИЕ: 4 года'], lp), sys: SYS, question: 'оружие за спиной у гражданина', overlay: true });
    ok(!/ч\. 7/.test(rp.text) && /УК ст\. 12\.8 — ношение/.test(rp.text) && rp.ms.badParts && rp.ms.badParts[0] === 'УК 12.8 ч. 7', 'ask: выдуманная часть убрана из ответа Alt+Q');
  }

  // ── поведение ask ──
  let log = [];
  let r = await PA.ask({ index: idx, llm: fake(['{"kind":"chat","read":[],"terms":[]}', 'Пожалуйста!'], log), sys: SYS, question: 'спасибо' });
  ok(r.docs.length === 0 && /статей к этому вопросу не нашлось/.test(log[1].user), 'chat: без статей');

  log = [];
  r = await PA.ask({ index: idx, llm: fake(['{"kind":"qualify","read":["УК/17"],"terms":["насилие"]}', '', 'ГЛАВНОЕ: [УК ст. 17.2] — насилие'], log), sys: SYS, question: 'ударил копа' });
  ok(log.length === 3 && r.text === 'ГЛАВНОЕ: УК ст. 17.2 — насилие', 'пустой ответ — повтор; скобки вокруг номера сняты (' + JSON.stringify(r.text) + ')');

  log = [];
  r = await PA.ask({ index: idx, llm: fake(['{"kind":"qualify","read":["УК/12"],"terms":["оружие"]}', 'ГЛАВНОЕ: УК ст. 12.8.7 — ношение', 'ГЛАВНОЕ: УК ст. 12.8 — оборот оружия'], log), sys: SYS, question: 'ношение оружия' });
  ok(r.text.indexOf('12.8 —') > 0 && r.cites.every((x) => x.ok), 'чужой номер: модель исправилась — берётся исправленный ответ');
  ok(/Похожие номера, которые в списке есть: УК 12\.8/.test(log[2].user), 'чужой номер: в запросе-исправлении названы похожие настоящие');

  log = [];
  r = await PA.ask({ index: idx, llm: fake(['{"kind":"qualify","read":[],"terms":[]}', 'ГЛАВНОЕ: УК ст. 12.8.7 — ношение', 'ГЛАВНОЕ: УК ст. 12.8.7 — всё равно'], log), sys: SYS, question: 'ношение оружия' });
  ok(r.cites.some((x) => !x.ok), 'чужой номер: не исправилась — номер остаётся помеченным');

  log = [];
  r = await PA.ask({ index: idx, llm: fake([new Error('сеть'), 'ГЛАВНОЕ: УК ст. 10.5 — угон'], log), sys: SYS, question: 'угнал тачку' });
  ok(r.plan === null && r.docs.some((d) => d.num === '10.5'), 'план не пришёл — ответ по поиску слов');

  log = [];
  const cache = {};
  await PA.ask({ index: idx, llm: fake(['{"kind":"qualify","read":["УК/10"],"terms":["угон"]}', 'ГЛАВНОЕ: УК ст. 10.5 — угон'], log), sys: SYS, question: 'Угнал тачку', cache });
  await PA.ask({ index: idx, llm: fake(['ГЛАВНОЕ: УК ст. 10.5 — угон'], log), sys: SYS, question: 'угнал тачку ', cache, overlay: true });
  ok(log.length === 3, 'план из памяти: второй раз (оверлей) без запроса плана');

  // Сложное дело (kind «case», 28.11.2026): свой промпт, до 10 глав, подборка больше.
  {
    const toc = idx.toc();
    const refs = Object.keys(toc.refs).slice(0, 12);
    const longQ = 'RP-дело: LSPD задержали гражданина с оружием и удостоверением FIB, заместитель директора FIB требует освободить, ' +
      'прокурор звонил и потом отрицает, камеры отключены, журнал выдачи оружия изменён. '.repeat(20) + 'Кто виновен?';
    log = [];
    const casePlan = JSON.stringify({ kind: 'case', read: refs, terms: ['превышение полномочий', 'уничтожение доказательств'] });
    let rc = await PA.ask({ index: idx, llm: fake([casePlan, 'ВЕРДИКТ: решать рано.'], log), sys: SYS, question: longQ });
    ok(rc.kind === 'case' && log[1].system === SYS.case, 'дело: ответ по промпту разбора (Ты — старший юрист…)');
    ok(SYS.case.startsWith('Ты — старший юрист ролевого проекта'), 'промпт дела начинается с подписи для воркера');
    ok(rc.plan.read.length === 10, 'дело: план берёт до 10 глав (было 6), взято ' + rc.plan.read.length);
    ok(log[0].user.includes(longQ.slice(-300)), 'шаг плана видит длинное условие целиком, а не первые 600 знаков');
    ok(log[1].len <= 40000 && log[1].len > 23000, 'запрос разбора больше обычного и не больше 40 тыс.: ' + log[1].len);
    ok(rc.docs.length > 30, 'дело: в подборке больше 30 статей: ' + rc.docs.length);

    log = [];
    rc = await PA.ask({ index: idx, llm: fake([casePlan, 'ГЛАВНОЕ: УК ст. 10.5'], log), sys: SYS, question: longQ, overlay: true });
    ok(log[1].system === SYS.overlay && log[1].len <= 24000, 'Alt+Q: дело — обычным быстрым ответом');

    log = [];
    rc = await PA.ask({ index: idx, llm: fake([casePlan, new Error('запрос слишком большой для ИИ (413)'), 'ГЛАВНОЕ: УК ст. 10.5'], log), sys: SYS, question: longQ });
    ok(log.length === 3 && log[2].system === SYS.ai && log[2].len <= 24000 && rc.text.includes('10.5'),
      'старый воркер (413) — разбор ужат до обычного ответа чата');

    log = [];
    rc = await PA.ask({ index: idx, llm: fake([new Error('план не пришёл'), 'ВЕРДИКТ: рано.'], log), sys: SYS, question: longQ });
    ok(log[1].system === SYS.case, 'плана нет, а условие длинное — всё равно разбор дела');
  }

  // Вступление главы (поле intro, база с 28.11.2026): запись без номера.
  {
    const intro = (t) => ({ num: '', title: 'Вступление к главе', parts: [{ n: '', t }] });
    const codes = { 'law:pk': { id: 'pk', short: 'ПК', title: 'Процессуальный кодекс', parts: [{ title: '', chapters: [
      { title: 'Глава I. Допрос', articles: [{ num: '1.1', title: 'Допрос', parts: [{ n: 'ч. 1', t: 'Допрос ведётся под видеозапись.' }] }] },
      { title: 'Глава XII. Терминология', articles: [intro('Освидетельствование — следственное действие для обнаружения особых примет на теле человека.')] },
      { title: 'Глава XIII. Правило 21 фута', articles: [intro('Сотрудник вправе применить оружие к лицу с ножом ближе 21 фута.')] },
    ] }] } };
    const ix = new PA.ServerIndex('test', codes);
    const g1 = ix.gather('что такое освидетельствование', null, {});
    const g2 = ix.gather('нож ближе 21 фута освидетельствование', null, {});
    ok(/Терминология — вступление, без номера\] Освидетельствование/.test(g1.text || g1.context || JSON.stringify(g1)),
      'вступление находится по словам и подписано без «ст.»');
    const s = JSON.stringify(g2);
    ok(/Терминология/.test(s) && /21 фута/.test(s), 'два вступления одного кодекса не слились в одно');
    ok(!/ПК ст\.\s*\]/.test(s) && !/ст\. \]/.test(s), 'у вступления нет пустого «ст.»');
  }

  // Номер повторяется по главам (08.12.2026: ПК Лос-Анджелеса — «Статья 1» в каждой главе):
  // подборка пишет главу, модель повторяет её, сверка и части ищут статью этой главы.
  {
    const art = (num, title, ...ps) => ({ num, title, parts: ps.map((t, i) => ({ n: 'ч. ' + (i + 1), t })) });
    const codes = { 'law:pk': { id: 'pk', short: 'ПК', title: 'Процессуальный кодекс', parts: [{ title: '', chapters: [
      { title: 'Глава I. Общие положения', articles: [art('1', 'Задачи кодекса', 'Кодекс определяет порядок.'), art('2', 'Действие', 'Действует везде.')] },
      { title: 'Глава III. Задержание', articles: [art('1', 'Основания задержания', 'Задержание при подозрении.', 'Задержание по ордеру.', 'Задержание на месте.')] },
      { title: 'Глава ХIV. Обыск', articles: [art('1', 'Обыск', 'Обыск по ордеру.')] },   // «Х» — кириллица
    ] }] }, 'law:uk': { id: 'uk', short: 'УК', title: 'Уголовный кодекс', parts: [{ title: '', chapters: [
      { title: 'Глава 12. Оружие', articles: [art('12.8', 'Незаконный оборот оружия', 'Ношение.')] },
    ] }] } };
    const ix = new PA.ServerIndex('test', codes);
    const d1 = ix.docs.filter((d) => d.code_id === 'law:pk' && d.num === '1');
    ok(d1.map((d) => d.chTag).join(',') === 'гл. I,гл. III,гл. XIV', 'глава: у повторённого номера метка главы (кириллица «Х» → XIV): ' + d1.map((d) => d.chTag));
    ok(!ix.docs.filter((d) => d.num === '2' || d.num === '12.8').some((d) => d.chTag), 'глава: у единственного номера метки нет');
    const g = JSON.stringify(ix.gather('основания задержания по ордеру', null, {}));
    ok(/ПК ст\. 1 \(гл\. III\)\]/.test(g) && !/ПК ст\. 2 \(/.test(g), 'глава: подборка пишет «ПК ст. 1 (гл. III)», у ст. 2 главы нет');
    const cr = ix.citeRefs('ГЛАВНОЕ: ПК ст. 1 (гл. III) — x; ПК ст. 1 (Гл. 14); ПК ст. 1 (гл. VII); ПК ст. 1; УК ст. 12.8 (гл. 99)');
    const by = (l) => cr.filter((c) => c.label === l)[0] || {};
    ok(by('ПК 1 (гл. III)').ok && /Задержание/.test(by('ПК 1 (гл. III)').doc.chapter) && by('ПК 1 (гл. III)').ch === 'гл. III', 'глава: «ПК ст. 1 (гл. III)» — статья главы III');
    ok(by('ПК 1 (Гл. 14)').ok && by('ПК 1 (Гл. 14)').ch === 'гл. XIV', 'глава: «(Гл. 14)» находит «Глава ХIV»');
    ok(by('ПК 1 (гл. VII)').ok === false, 'глава: повторённый номер в несуществующей главе — выдуман');
    ok(by('ПК 1').ok && /Общие/.test(by('ПК 1').doc.chapter), 'глава: без главы — первая статья с номером, как раньше');
    ok(by('УК 12.8 (гл. 99)').ok && by('УК 12.8 (гл. 99)').ch === '', 'глава: у единственного номера лишняя глава не делает его выдуманным');
    const cp = ix.checkParts('ГЛАВНОЕ: ПК ст. 1 (гл. III) ч. 3 — x\nТАКЖЕ: ПК ст. 1 (гл. I) ч. 3 — y');
    ok(/ПК ст\. 1 \(гл\. III\) ч\. 3 — x/.test(cp.text) && /ПК ст\. 1 \(гл\. I\) — y/.test(cp.text) && cp.dropped[0] === 'ПК 1 (гл. I) ч. 3',
      'глава: часть ищется в статье названной главы, глава в ответе остаётся: ' + JSON.stringify(cp));
    const lb = [];
    const rb = await PA.ask({ index: ix, llm: fake(['{"kind":"qualify","read":["ПК/2"],"terms":["задержание"]}', 'ГЛАВНОЕ: [ПК ст. 1 (гл. III)] — задержание'], lb), sys: SYS, question: 'когда можно задержать', overlay: true });
    ok(/ГЛАВНОЕ: ПК ст\. 1 \(гл\. III\) — задержание/.test(rb.text) && rb.cites[0].ok, 'глава: скобки «[ПК ст. 1 (гл. III)]» сняты, ссылка сверена');
    const lf = [];
    await PA.ask({ index: ix, llm: fake(['{"kind":"qualify","read":["ПК/2"],"terms":["задержание"]}', 'ГЛАВНОЕ: ПК ст. 1 (гл. VII) — x', 'ГЛАВНОЕ: ПК ст. 1 (гл. III) — x'], lf), sys: SYS, question: 'когда можно задержать', overlay: true });
    ok(lf.length === 3 && /ПК 1 \(гл\. VII\)/.test(lf[2].user), 'глава: выдуманная глава — повод исправиться, в запросе «ПК 1 (гл. VII)»');
    ok(/\(гл\. III\)/.test(SYS.ai) && /\(гл\. III\)/.test(SYS.overlay) && /\(гл\. III\)/.test(SYS.case), 'глава: все три промпта ответа знают про главу при номере');
  }

  // Разделы (08.12.2026, part.title / part.upper — как на форуме): одной главы мало, метка
  // места — самая короткая, что различает статьи с одним номером.
  {
    const art = (num, title, ...ps) => ({ num, title, parts: ps.map((t, i) => ({ n: 'ч. ' + (i + 1), t })) });
    const codes = {
      // свод законов: «Глава I» у каждого закона, нумерация заново
      'law:svod': { id: 'svod', short: 'СЗ', title: 'Свод законов', parts: [
        { title: 'КОДЕКС', chapters: [{ title: 'Общие положения', articles: [art('1', 'Свод', 'Свод действует.')] }] },
        { title: 'Закон «О деятельности EMS»', intro: 'Закон регулирует работу медиков.', chapters: [
          { title: 'Глава I. Общие положения', articles: [art('1', 'Задачи EMS', 'Спасать жизни.'), art('2', 'Сотрудники EMS', 'Врачи.', 'Фельдшеры.')] },
          { title: 'Глава II. Полномочия', articles: [art('1', 'Права EMS', 'Оказывать помощь.')] }] },
        { title: 'Закон «О деятельности SANG»', chapters: [
          { title: 'Глава I. Общие положения', articles: [art('1', 'Задачи SANG', 'Охранять штат.'), art('2', 'Состав SANG', 'Военные.')] }] },
      ] },
      // УК: «Общая часть → Раздел → Глава»; номера статей сквозные — меток нет
      'law:uk': { id: 'uk', short: 'УК', title: 'Уголовный кодекс', parts: [
        { title: 'Раздел I. Уголовный закон', upper: 'Общая часть', chapters: [{ title: 'Глава 1. Задачи', articles: [art('1.1', 'Задачи', 'Охрана.')] }] },
        { title: 'Раздел V. Преступления против личности', upper: 'Особенная часть', chapters: [{ title: 'Глава 6. Жизнь', articles: [art('6.1', 'Убийство', 'Наказание.')] }] },
      ] },
      // глава с разделами внутри (Чикаго, ЗГТШ) и две «Главы VI» подряд (опечатка форума)
      'law:zg': { id: 'zg', short: 'ЗГ', title: 'Закон о территориях', parts: [{ title: 'КОДЕКС', chapters: [
        { title: 'Глава I. Общая информация — Раздел 1. Основные положения', articles: [art('1', 'Основное', 'Текст.')] },
        { title: 'Глава I. Общая информация — Раздел 2. Уровни допуска', articles: [art('1', 'Допуск', 'Уровни.')] },
        { title: 'Глава VI. Ордера', articles: [art('5', 'Ордер', 'Выдаётся судом.')] },
        { title: 'Глава VI. Положение об актах', articles: [art('5', 'Акт', 'Составляется.')] },
        { title: 'Глава 2.1. Статус судей', articles: [art('7', 'Судья', 'Независим.')] },
        { title: 'Глава 2.2. Суды', articles: [art('7', 'Суд', 'Система судов.')] },
      ] }] },
    };
    const ix = new PA.ServerIndex('test', codes);
    const tags = (cid, num) => ix.docs.filter((d) => d.code_id === cid && d.num === num).map((d) => d.chTag || '').join(' | ');
    ok(tags('law:svod', '1') === ' | «О деятельности EMS», гл. I | гл. II | «О деятельности SANG»',
      'раздел: свод — «Глава I» различается законом (у SANG одна глава — хватит закона), «Глава II» одна, у главы без номера метки нет: ' + tags('law:svod', '1'));
    ok(tags('law:svod', '2') === '«О деятельности EMS» | «О деятельности SANG»', 'раздел: ст. 2 — достаточно закона: ' + tags('law:svod', '2'));
    ok(!ix.docs.filter((d) => d.code_id === 'law:uk').some((d) => d.chTag), 'раздел: сквозная нумерация УК — меток нет');
    ok(tags('law:zg', '1') === 'гл. I, разд. 1 | гл. I, разд. 2', 'раздел: «Глава I — Раздел 2» → «гл. I, разд. 2»: ' + tags('law:zg', '1'));
    ok(tags('law:zg', '5') === 'гл. VI, «Ордера» | гл. VI, «Положение об актах»', 'раздел: две «Главы VI» — по названию: ' + tags('law:zg', '5'));
    ok(tags('law:zg', '7') === 'гл. 2.1 | гл. 2.2', 'раздел: «Глава 2.1» — своя глава, не вторая: ' + tags('law:zg', '7'));
    const ems = ix.docs.filter((d) => d.code_id === 'law:svod' && d.num === '1')[1];
    ok(ems.part === 'Закон «О деятельности EMS»' && ems.loc === 'Закон «О деятельности EMS» › Глава I. Общие положения', 'раздел: у статьи раздел и место главы: ' + ems.loc);
    const g = JSON.stringify(ix.gather('задачи EMS спасать жизни', null, {}));
    ok(/СЗ ст\. 1 \(«О деятельности EMS», гл\. I\)\]/.test(g), 'раздел: подборка пишет «СЗ ст. 1 («О деятельности EMS», гл. I)»');
    const cr = ix.citeRefs('ПК; СЗ ст. 1 («О деятельности SANG», гл. I); СЗ ст. 1 («о деятельности ems», гл. 1); СЗ ст. 1 (гл. I); ' +
      'СЗ ст. 1 («О деятельности SANG», гл. II); ЗГ ст. 1 (гл. I, разд. 2); ЗГ ст. 1 (разд. 2); ЗГ ст. 5 (гл. VI, «Положение об актах»); ЗГ ст. 7 (гл. 2.2); ЗГ ст. 7 (гл. 2)');
    const by = (l) => cr.filter((c) => c.label === l)[0] || {};
    ok(by('СЗ 1 («О деятельности SANG», гл. I)').ok && by('СЗ 1 («О деятельности SANG», гл. I)').doc.title === 'Задачи SANG', 'раздел: ссылка с законом и главой — своя статья');
    ok(by('СЗ 1 («о деятельности ems», гл. 1)').ok && by('СЗ 1 («о деятельности ems», гл. 1)').doc.title === 'Задачи EMS' &&
      by('СЗ 1 («о деятельности ems», гл. 1)').ch === '«О деятельности EMS», гл. I', 'раздел: регистр и «гл. 1» = «гл. I», метка — как в базе');
    ok(by('СЗ 1 (гл. I)').ok, 'раздел: «(гл. I)» без закона — не выдумана (такая глава есть), открывается первая подходящая');
    ok(by('СЗ 1 («О деятельности SANG», гл. II)').ok === false, 'раздел: глава, которой у этого закона нет, — выдуманная ссылка');
    ok(by('ЗГ 1 (гл. I, разд. 2)').doc.title === 'Допуск' && by('ЗГ 1 (разд. 2)').doc.title === 'Допуск', 'раздел: «(гл. I, разд. 2)» и «(разд. 2)»');
    ok(by('ЗГ 5 (гл. VI, «Положение об актах»)').doc.title === 'Акт', 'раздел: по названию главы');
    ok(by('ЗГ 7 (гл. 2.2)').doc.title === 'Суд' && by('ЗГ 7 (гл. 2)').ok === false, 'раздел: «гл. 2.2» — своя, «гл. 2» такой нет');
    const cp = ix.checkParts('ГЛАВНОЕ: СЗ ст. 2 («О деятельности EMS») ч. 2 — x\nТАКЖЕ: СЗ ст. 2 («О деятельности SANG») ч. 2 — y');
    ok(/СЗ ст\. 2 \(«О деятельности EMS»\) ч\. 2 — x/.test(cp.text) && /SANG»\) — y/.test(cp.text) && cp.dropped.length === 1,
      'раздел: часть ищется в статье названного закона: ' + JSON.stringify(cp));
    const rb = await PA.ask({ index: ix, llm: fake(['{"kind":"qualify","read":[],"terms":["EMS"]}', 'ГЛАВНОЕ: [СЗ ст. 1 («О деятельности EMS», гл. I)] — x'], []), sys: SYS, question: 'задачи EMS', overlay: true });
    ok(/ГЛАВНОЕ: СЗ ст\. 1 \(«О деятельности EMS», гл\. I\) — x/.test(rb.text) && rb.cites[0].ok, 'раздел: скобки сняты, ссылка с законом сверена: ' + rb.text);
    const toc = ix.toc().text;
    ok(/О деятельности EMS › Глава I\. Общие положения/.test(toc) && /О деятельности SANG › Глава I/.test(toc) && /; 3 Полномочия/.test(toc), 'раздел: в оглавлении повторённая глава — с разделом, неповторённая — как была: ' + toc.split('\n')[1]);
    // окно и движок — одна метка: lawLocs на исходном законе
    const L = PA.lawLocs(codes['law:zg']);
    const a5 = codes['law:zg'].parts[0].chapters[3].articles[0];
    ok(L.byArt.get(a5).tag === 'гл. VI, «Положение об актах»' && PA.locMatch(L.byArt.get(a5).comps, 'гл. 6, «положение об актах.»'), 'раздел: lawLocs = метка индекса, сверка без регистра и точки');
    ok(PA.tagIn('ПК ст.1 (разд. II, гл. I)').tag === 'разд. II, гл. I' && !PA.tagIn('УК ст. 1 (см. ниже)'), 'раздел: метка в скобках узнаётся, чужие скобки — нет');
    ok(/\(разд\. II, гл\. I\)/.test(SYS.ai) && /\(разд\. II, гл\. I\)/.test(SYS.overlay) && /\(разд\. II, гл\. I\)/.test(SYS.case), 'раздел: промпты знают метку с разделом');
  }

  // ── ответ потоком (04.12.2026): onPartial получает растущий текст основного ответа ──
  {
    const sv0 = servers.includes('orlando') ? 'orlando' : servers[0];
    const ix = new PA.ServerIndex(sv0, codesOf(sv0));
    const calls = [], parts = [];
    let lateDelta = null;
    // модель: план — без потока; ответ — тремя кусками; поздний кусок после конца вызова
    const llm = async (system, user, opts) => {
      calls.push({ system, opts: !!(opts && opts.onDelta) });
      if (calls.length === 1) return '{"kind":"qualify","read":["УК/10"],"terms":["угон"]}';
      if (calls.length === 2) {
        opts.onDelta('ГЛАВНОЕ: [УК ст. 10.5] — угон\n');
        opts.onDelta('ГЛАВНОЕ: [УК ст. 10.5] — угон\nНАКАЗАНИЕ: до 3 лет');
        lateDelta = opts.onDelta;
        return 'ГЛАВНОЕ: [УК ст. 10.5] — угон\nНАКАЗАНИЕ: до 3 лет';
      }
      return 'ОТВЕТ: так.';
    };
    const r = await PA.ask({ index: ix, llm, sys: SYS, question: 'угнал тачку у банка', onPartial: (t) => parts.push(t) });
    ok(!calls[0].opts && calls[1].opts, 'поток: у плана его нет, у ответа — есть');
    ok(parts.length === 2 && parts[1].indexOf('НАКАЗАНИЕ') > 0, 'поток: окно получило растущий текст (' + parts.length + ')');
    ok(parts.every((p) => p.indexOf('[УК') < 0), 'поток: квадратные скобки у номеров сняты и в кусках');
    ok(typeof r.ms.first === 'number', 'поток: замерено, когда пришли первые слова');
    lateDelta('ПОЗДНИЙ кусок');
    ok(parts.length === 2, 'поток: кусок после конца вызова не показан');
    // без onPartial — ни одного вызова с opts (Alt+Q и прочее)
    const calls2 = [];
    await PA.ask({ index: ix, llm: async (s, u, o) => { calls2.push(!!o); return calls2.length === 1 ? '{"kind":"qualify"}' : 'ОТВЕТ: так.'; }, sys: SYS, question: 'угон', overlay: true });
    ok(calls2.every((x) => !x), 'без onPartial (Alt+Q) — без потока');
  }

  // «…ордеров штата San-Andreas» теряло последнюю «в» (16.12.2026): у каждого слова короткого названия — пара в полном
  {
    ok(PA.cleanTitle('Закон "О системе ордеров штата San-Andreas"') === 'Закон О системе ордеров' && PA.cleanTitle('Закон «Об охоте в штате Сан-Андреас»') === 'Закон Об охоте', 'короткое название: «штата San-Andreas» снято, слово перед ним целое');
    const dir = path.join(__dirname, '..', 'data'), bad = [];
    for (const f of fs.readdirSync(dir).filter((x) => /\.json$/.test(x) && x !== 'manifest.json')) {
      const laws = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      for (const k of Object.keys(laws)) {
        const t = String(laws[k].title || ''), words = new Set(t.toLowerCase().split(/[^а-яёa-z0-9№]+/i));
        if (PA.cleanTitle(t).toLowerCase().split(/[^а-яёa-z0-9№]+/i).some((w) => w && !words.has(w))) bad.push(f + ': ' + t);
      }
    }
    ok(!bad.length, 'короткие названия всей базы — ни одного обрезанного слова' + (bad.length ? ': ' + bad.slice(0, 3).join('; ') : ''));
  }

  let err = null;
  try { await PA.ask({ index: idx, llm: fake(['{"kind":"qualify"}', '', ''], []), sys: SYS, question: 'x' }); } catch (e) { err = e; }
  ok(err && /пустой ответ/.test(err.message), 'дважды пусто — понятная ошибка');

  console.log('\n' + (fails ? 'ПРОВАЛ: ' + fails + ' из ' + (fails + oks) : 'OK: ' + oks + ' проверок'));
  process.exit(fails ? 1 : 0);
})();

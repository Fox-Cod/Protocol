'use strict';
// События игры с экрана (bodycam/game_events.js) и их отметка в разборе сцены (gameEvent в voice_brain.js).
// Имена и номера придуманы; ошибки чтения — такие, какие делает распознавание на настоящих кадрах.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const G = require('../bodycam/game_events.js'), VB = require('../bodycam/voice_brain.js');
let n = 0, bad = 0;
const ok = (c, t, got) => { n++; if (!c) bad++; console.log((c ? '  ✓ ' : '  ✗ ') + t + (c || got === undefined ? '' : ' — вышло: ' + JSON.stringify(got))); };

// ── фраза узнаётся с ошибками чтения, похожая — нет ──
const id = (k, l) => { const h = G._best(k, l); return h && h.id; };
[
  ['C', '[16:53:01] John Carter снял с пояса наручники и надел их на #55210', 'cuffs'],
  ['C', 'Jоhп СагТег•cHqn с п0яса наручники и надёлих на ±5521О', 'cuffs'],
  ['C', 'John Carter снял с поясанаручникииуЩ их на', 'cuffs'],
  ['C', '[16:56:45] John Carter заломал:рузувадержанному 455210 и потащил за гобои', 'drag'],
  ['C', "John Carter открыл дверь«звтомобиля'ивапихнчп #55210", 'putcar'],
  ['C', 'John Carter открыл дверь автомобиля и вытащил #55210', 'outcar'],
  ['C', 'John Carter пристегнул к окружению #55210', 'attach'],
  ['C', 'John Carter прощупал.верхнюю)и нижнюю чаг-*и тела у #55210', 'search'],
  ['C', '#55210 достал ID каргу из кармана у #33', 'ident'],
  ['C', "М5gis4)ipkin достал.люч от КПЗ и завёл #55210 внутрь", 'cell'],
  ['C', '[13:56:15] John Carter сверил фоторобот с #55210', 'photo'],
  ['C', 'Jоhп СагТег сверил ф0торобот c #5521О', 'photo'],
  ['C', 'John Carter использовал мегафон из автомобиля SHPD 130', 'megaphone'],
  ['C', 'John Carter сказал что-то по мегафону', 'megaphone'],
  ['C', 'Mia Wong #10 посадил игрока #54321 в тюрьму. Причина: Амнистия', null],
  ['C', 'John Carter пристегнул ремень безопасности', null],
  ['C', 'John Carter отстегнул от окружения #55210', null],
  ['C', 'John Carter отпустил человека #55210', null],
  ['C', 'John Carter достал бинт и начал перевязывать рану', null],
  ['C', 'John Carter снял маску с #55210', 'mask'],
  ['C', '[30.01.2025 15:42:34] John Carter достал ключ от КПЗ и завел #55210', 'cell'],
  ['N', 'вы сняли маску с #55210', 'mask'],
  ['N', 'Вы забрали у #55210 лицензию на оружие', 'license'],
  ['N', 'у #55210 лицензию на оружие', 'license'],
  ['N', 'Вы выдали #55210 лицензию на оружие', null],
  ['N', 'О Вы успешно обновили игроку #55210 уровень розыска. текущий уровень 5', 'level'],
  ['N', 'Текущий розыск игрока:', 'base'],
  ['N', 'Если вас никто не спасет, через некоторое время Вы', 'down'],
  ['N', '0 Если вас никт0 не спасёт, через некот0рое время Вы окажетесь в больнице!', 'down'],
  ['N', 'окажетесь в больнице!', null],
  ['N', 'Через некоторое время вы сможете повторить', null],
  ['C', '#11 говорит: Скуп | Выкуп | 11', null],
  ['C', 'Все Фракция Департамент', null],
  ['N', 'Вы изъяли 12да Rif1edy#5521О!', 'search'],
  ['N', '• Вы пристегнули игрока *55210', 'attach'],
  ['N', 'Вы отстегнули игрока #55210', null],
  ['N', 'Вы предложили Nick Stone взять телефон!', 'call'],
  ['N', 'Nick Stone взял телефон', null],
  ['N', 'Вы успешно оставили заявку по причине “Адвокат"!', 'lawyerCalled'],
  ['N', 'Вызов по причине “Адвокат", был принят! Не', null],
  ['N', 'Вы реанимировали #55210', null],
  ['N', 'Задание Ищейка выполнено!', null],
  ['N', 'Вы успешно обновили игроку Nick Stone уровень', null],
].forEach(([k, l, want]) => ok(id(k, l) === want, (want || 'не наше') + ': ' + l, id(k, l)));
ok(G._number('±5521О') === '55210' && G._number(' #55210 и потащил') === '55210', 'номер читается и с буквой вместо нуля');
ok(G._same('455210', '55210') && G._same('55210', '55211') && !G._same('55210', '918') && !G._same('186', '187'), 'номер, прочитанный с ошибкой, — тот же; другой — другой');

// ── сцена ──
const T0 = new Date(2026, 11, 26, 16, 53, 0).getTime();
const at = (s) => { const d = new Date(T0 + s * 1000); return '[' + [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => ('0' + x).slice(-2)).join(':') + '] '; };
function scene(name, reads) {   // reads: [[секунда, 'C'|'N', строки]]
  const g = G.create({ name }); g.reset(T0);
  const out = [];
  reads.forEach(([s, k, l]) => g.read(k, l, T0 + s * 1000).forEach((e) => out.push(e.id)));
  return out.join(' ');
}
const C = 'John Carter ', X = '#7001 ', idle = ['Mia Wong надевает бронежилет', 'Mia Wong достал бинт и начал перевязывать рану', C + 'пристегнул ремень безопасности'];
const cuffs = 'снял с пояса наручники и надел их на ';
const warm = (l) => [[1, 'C', l], [3, 'C', l], [5, 'C', l]];
let r;
r = scene('John Carter', [...warm(idle), [9, 'C', [...idle, C + cuffs + '#55210']], [11, 'C', [...idle, C + cuffs + '#55210']]]);
ok(r === 'cuffs', 'наручники отмечены один раз', r);
{ // имя: подчёркивание, буквы, прочитанные похожими русскими, и похожие чужие имена
  const who = (mine, seen) => scene(mine, [...warm(idle), [9, 'C', [...idle, seen + ' ' + cuffs + '#55210']]]);
  const yes = ['John Carter', 'Jоhп СагТег', 'J0hn Carler', at(9) + 'John Carter'].filter((s) => who('John_Carter', s) !== 'cuffs');
  const no = ['Joan Castle', 'Tom Hunter', 'Nora Kent', 'Peter Orton', 'Ethan Moore'].filter((s) => who('John_Carter', s) !== '');
  ok(!yes.length, 'своё имя узнаётся с «_» и с ошибками чтения', yes); ok(!no.length, 'чужое похожее имя — не своё', no);
}
r = scene('John Carter', [...warm([...idle, C + cuffs + '#55210']), [9, 'C', [...idle, C + cuffs + '#55210']]]);
ok(r === '', 'висели в чате до записи — не новое', r);
r = scene('John Carter', [...warm([...idle, 'мусор', idle[2]]), [9, 'C', [...idle, C + cuffs + '#55210', idle[2]]]]);
ok(r === '', 'старая строка прочиталась только позже — она выше старых, значит, не новая', r);
r = scene('John Carter', [...warm(idle), [9, 'C', [idle[1], idle[2], C + cuffs + '#55210', idle[0]]], [11, 'C', [idle[1], idle[2], C + cuffs + '#55210', idle[0]]]]);
ok(r === 'cuffs', 'повторилась обычная строка — новое над ней не потеряно', r);
r = scene('John Carter', [[1, 'C', [at(-40) + C + cuffs + '#55210']]]);
ok(r === 'cuffs', 'время в чате: наручники за 40 с до записи — та же сцена', r);
r = scene('John Carter', [[1, 'C', [at(-400) + C + cuffs + '#55210']], [9, 'C', [at(-400) + C + cuffs + '#55210']]]);
ok(r === '', 'за 6 минут до записи — уже нет', r);
r = scene('John Carter', [...warm(idle), [9, 'C', [...idle, X + cuffs + '#81']], [11, 'C', [...idle, X + 'заломал руку задержанному #81 и потащил за собой']]]);
ok(r === '', 'чужое задержание рядом не считается', r);
r = scene('John Carter', [...warm(idle), [9, 'C', [...idle, X + cuffs + '#55210']], [15, 'N', ['Вы изъяли 12ga Rifled у #55210!']], [17, 'C', idle]]);
ok(r === 'search cuffs', 'наручники надел напарник — отмечены, когда этим задержанным занялись вы', r);
r = scene('', [...warm(idle), [9, 'C', [...idle, C + cuffs + '#55210']], [11, 'C', [C + cuffs + '#55210', X + cuffs + '#81', X + 'прощупал верхнюю и нижнюю части тела у #81']]]);
ok(r === 'cuffs', 'без имени: первый задержанный — ваш, следующий чужой — нет', r);
r = scene('John Carter', [...warm(idle), [9, 'C', [...idle, C + 'заломал руку задержанному #55210 и потащил за собой']]]);
ok(r === 'cuffs', 'ведёт задержанного — значит, наручники уже надеты', r);
{ // время: по «повёл под руку» оно не время наручников; надел напарник — его строка и есть время
  const run = (reads) => { const g = G.create({ name: 'John Carter' }), o = []; g.reset(T0); [...warm(idle), ...reads].forEach(([s, k, l]) => g.read(k, l, T0 + s * 1000).forEach((e) => o.push(e))); return o; };
  let e = run([[20, 'C', [...idle, C + 'заломал руку задержанному #55210 и потащил за собой']]])[0];
  ok(e.late && /уже в наручниках/.test(e.t), 'наручники по «повёл под руку» — «уже в наручниках»', e);
  e = run([[9, 'C', [...idle, X + cuffs + '#55210']], [40, 'C', [...idle, C + 'заломал руку задержанному #55210 и потащил за собой']]])[0];
  ok(!e.late && e.at === T0 + 9000, 'надел напарник — время его строки, а не вашей', e);
  const put = C + 'открыл дверь автомобиля и запихнул #55210', out = C + 'открыл дверь автомобиля и вытащил #55210';
  const ids = (reads) => run([[9, 'C', [...idle, C + cuffs + '#55210']], ...reads]).map((x) => x.id + (x.at ? '@' + (x.at - T0) / 1000 : '')).join(' ');
  ok(ids([[20, 'C', [put]], [22, 'C', [out]], [24, 'C', [put]]]) === 'cuffs', 'один раз прочиталось «вытащил» — ещё не доставка', ids([[20, 'C', [put]], [22, 'C', [out]], [24, 'C', [put]]]));
  ok(ids([[20, 'C', [put]], [90, 'C', [out]], [92, 'C', [out]]]) === 'cuffs deliver@90', 'прочиталось дважды — доставка, время первого раза', ids([[20, 'C', [put]], [90, 'C', [out]], [92, 'C', [out]]]));
}
['запихнчл', 'запuхнул', 'залихнчл', '3апихнуп', 'завихнил', 'эапнхнул', 'вапихчул'].forEach((w) => ok(id('C', 'John Carter открыл дверь автомобиля и ' + w + ' #55210') !== 'outcar', '«' + w + '» — не «вытащил»', id('C', 'John Carter открыл дверь автомобиля и ' + w + ' #55210')));
['вытащнл', 'выташил', 'вьтащил', 'в ытащил'].forEach((w) => ok(id('C', 'John Carter открыл дверь автомобиля и ' + w + ' #55210') === 'outcar', '«' + w + '» — «вытащил»', id('C', 'John Carter открыл дверь автомобиля и ' + w + ' #55210')));
r = scene('John Carter', [...warm(idle), [9, 'C', ['Mia Wong говорит: John Carter ' + cuffs + '#55210', '[Фракция] John Carter: ' + cuffs + '#55210']]]);
ok(r === '', 'слова в чате — не действие', r);
r = scene('John Carter', [...warm(idle), [8, 'C', [C + 'открыл дверь автомобиля и вытащил #55210']]]);
ok(r === '', 'вытащил из машины, но не сажал — это ещё не доставка', r);
r = scene('John Carter', [...warm(idle), [8, 'C', [C + 'открыл дверь автомобиля и запихнул #55210']], [90, 'C', [C + 'открыл дверь автомобиля и вытащил #55210']], [95, 'C', [C + 'достал ключ от КПЗ и завёл #55210 внутрь']]]);
ok(r === 'cuffs deliver', 'посадил и привёз — доставлен, один раз', r);
r = scene('John Carter', [[1, 'N', ['Вы изъяли 12ga Rifled у #55210!']], [3, 'N', ['вы изъяли 12да Rifled у #55210!']], [60, 'N', ['Вы предложили #55210 посмотреть ваше', 'удостоверение']], [70, 'N', ['Вы предложили Nick Stone взять телефон!']], [80, 'N', ['Вы успешно оставили заявку по причине “Адвокат"!', 'Ответ поступит в течение З минут. Не уходите']]]);
ok(r === 'badge call lawyerCalled', 'уведомления: висевшее до записи — мимо, удостоверение в две строки, телефон, адвокат', r);

{ // видео: часы чужие — по ним строка «свежая», хотя висела до записи
  const old = '[16:40:00] John Carter снял с пояса наручники и надел их на #55210', t = new Date(2026, 0, 1, 12, 40, 1).getTime(), go = (video) => { const g = G.create({ video }), o = []; g.reset(t); for (let i = 0; i < 8; i++) o.push(...g.read('C', [old], t + i * 1500)); return o.map((x) => x.id).join(); };
  ok(go(false) === 'cuffs' && go(true) === '', 'проверка на видео: часы чата не наши — висевшее до записи этапом не становится', go(true));
}
r = scene('John Carter', [...warm(idle), [9, 'C', [...idle, 'Mia Wong использовал мегафон из автомобиля SHPD 130']], [15, 'C', [...idle, C + 'использовал мегафон из автомобиля LSPD 12', C + 'сказал что-то по мегафону']]]);
ok(r === 'megaphone', 'мегафон — только свой и один раз', r);
r = scene('John Carter', [...warm(idle), [9, 'N', ['Если вас никто не спасет, через некоторое время Вы', 'окажетесь в больнице!']], [11, 'N', ['Если вас никто не спасет, через некоторое время Вы', 'окажетесь в больнице!']]]); ok(r === 'down', 'ранение — один раз, пока уведомление висит', r);
{ // маска, лицензия, уровень розыска — только у своего задержанного; номер другого игрока — мимо
  const say = (n) => [[20, 'N', ['Вы сняли маску с #' + n, 'Текущий розыск игрока:']], [30, 'N', ['Вы забрали у #' + n + ' лицензию на оружие']], [40, 'N', ['О Вы успешно обновили игроку #' + n + ' уровень', 'розыска. текущий уровень 5']], [42, 'N', ['О Вы успешно обновили игроку #' + n + ' уровень', 'розыска. текущий уровень 5']]];
  const taken = [...warm(idle), [9, 'C', [...idle, C + cuffs + '#55210']]];
  r = scene('John Carter', [...taken, ...say('55210')]); ok(r === 'cuffs mask base license level', 'маска, розыск, лицензия, уровень — по разу', r);
  r = scene('John Carter', [...taken, ...say('81')]); ok(r === 'cuffs base', 'то же с другим игроком — мимо', r);
  r = scene('John Carter', [...warm(idle), ...say('55210')]); ok(r === '', 'до задержания — мимо', r);
  const g = G.create({ name: 'John Carter' }), o = []; g.reset(T0); [...taken, ...say('55210')].forEach(([s, k, l]) => g.read(k, l, T0 + s * 1000).forEach((e) => o.push(e.t))); ok(o.includes('уровень розыска обновлён: 5'), 'уровень назван', o);
}
{ // «[30.01.2025 15:42:34]»: дата — не время. За 40 с до записи — своя сцена, за 6 минут — нет
  const day = (s) => at(s).replace('[', '[12.01.2027 '), cell = (s) => day(s) + C + 'достал ключ от КПЗ и завёл #55210';
  r = scene('John Carter', [[1, 'C', [day(-40) + C + cuffs + '#55210']]]); ok(r === 'cuffs', 'дата перед временем: наручники за 40 с до записи засчитаны', r);
  r = scene('John Carter', [[1, 'C', [day(-400) + C + cuffs + '#55210']], [9, 'C', [day(-400) + C + cuffs + '#55210']]]); ok(r === '', 'дата перед временем: за 6 минут — нет', r);
  r = scene('John Carter', [...warm(idle), [9, 'C', [day(9) + C + cuffs + '#55210']], [60, 'C', [cell(60), 'внутрь']]]); ok(r === 'cuffs deliver', 'завёл в КПЗ — доставлен', r);
}
r = scene('John Carter', [...warm(idle), [9, 'C', [...idle, X + 'сверил фоторобот с #81']], [15, 'C', [...idle, C + 'сверил фоторобот с #55210']]]);
ok(r === 'photo', 'фоторобот — только свой', r);
{ // статья из объявления в розыск: своя строка, прочитанная одинаково дважды
  const W = (who, why) => '[Фракция] ' + who + ' объявил Mia Wong в розыск (Уровень: 4). Причина: ' + why;
  const go = (name, reads) => { const g = G.create({ name }), o = []; g.reset(T0); [[1, idle], [3, idle], [5, idle], ...reads].forEach(([s, l]) => g.read('C', l, T0 + s * 1000).forEach((e) => o.push(e.id === 'wanted' ? e.code + ' ' + e.arts.join(' ') : e.id))); return o.join('|'); };
  const two = (name, l) => go(name, [[9, [...idle, ...l]], [11, [...idle, ...l]], [13, [...idle, ...l]]]);
  ok(two('John Carter', [W('John Carter', '15.6ч1'), 'ук']) === 'uk 15.6', 'розыск: статья взята один раз', two('John Carter', [W('John Carter', '15.6ч1'), 'ук']));
  ok(two('John Carter', ['(Фракция) Jоhп СагТег ОбЬЯВИЛ 01eq Wong врозыскАУровень: 4): ПричинагЪ15.бч1', 'ук']) === 'uk 15.6', 'с ошибками чтения — та же', two('John Carter', ['(Фракция) Jоhп СагТег ОбЬЯВИЛ 01eq Wong врозыскАУровень: 4): ПричинагЪ15.бч1', 'ук']));
  ok(two('John Carter', [W('John Carter', '17.1 12.8.1 УК')]) === 'uk 17.1 12.8.1' && two('John Carter', [W('John Carter', '5.1 АК')]) === 'ak 5.1', 'несколько статей и АК', two('John Carter', [W('John Carter', '17.1 12.8.1 УК')]));
  ok(two('John Carter', [W('Tom Hunter', '15.6 ук')]) === '' && two('', [W('John Carter', '15.6 ук')]) === '', 'чужое объявление и без имени — нет');
  ok(two('John Carter', [W('John Carter', 'угон')]) === '' && two('John Carter', ['[Фракция] John Carter: объявил бы в розыск, причина 15.6']) === '', 'без номера и просто разговор — нет');
  ok(go('John Carter', [[9, [...idle, W('John Carter', '15.6 ук')]], [11, [...idle, W('John Carter', '15.8 ук')]]]) === '', 'прочиталось по-разному — не берём');
  ok(go('John Carter', [[3, [...idle, W('John Carter', '15.6 ук')]], [9, [...idle, W('John Carter', '15.6 ук')]], [11, [...idle, W('John Carter', '15.6 ук')]]]) === '', 'висело до записи — не новое');
}
// ── отметка в разборе ──
const raw = path.join(__dirname, '..', 'data');
function laws(s) { const j = path.join(raw, s + '.json'), d = JSON.parse(fs.existsSync(j) ? fs.readFileSync(j, 'utf8') : zlib.brotliDecompressSync(fs.readFileSync(j + '.br'))); const x = d.sets || d; return Object.keys(x).map((k) => Object.assign({ id: k }, x[k])).filter((l) => l && l.parts); }
{ const b = VB.create({ server: 'orlando', laws: laws('orlando') }); b.gameEvent('cuffs', 40, 'уже', true);
  const t = b.timecodes(); ok(t.some((x) => x.label === 'Задержанный уже в наручниках') && !t.some((x) => x.label === 'Надеты наручники') && b.state().startAt === 40, 'тайм-код — «уже в наручниках», этап отмечен', t); }
const servers = fs.readdirSync(raw).map((f) => f.replace(/\.json(\.br)?$/, '')).filter((s) => !/manifest|rules|pravila/i.test(s)).filter((s, i, a) => a.indexOf(s) === i);
let took = 0, broke = [];
servers.forEach((s) => {
  let L; try { L = laws(s); } catch (e) { return; }
  if (!L.length) return;
  const b = VB.create({ server: s, laws: L });
  const done = () => b.stages().filter((x) => x.status === 'done' || x.status === 'manual').length;
  const seen0 = JSON.stringify([b.state().startAt, b.steps().map((x) => x.done)]);
  if (!b.gameEvent('cuffs', 4, 'наручники надеты') || b.state().startAt !== 4 || !b.steps().some((x) => x.done && /экрана игры/.test(x.src || b.state().steps.filter((y) => y.key === x.key)[0].src))) broke.push(s + ': наручники');
  const d1 = done();
  if (b.gameEvent('cuffs', 9, 'наручники надеты') || done() !== d1) broke.push(s + ': второй раз');
  if (!b.missed || b.missed().length) broke.push(s + ': тревога на ровном месте');
  b.stageBack();
  if (JSON.stringify([b.state().startAt, b.steps().map((x) => x.done)]) !== seen0) broke.push(s + ': отмена');
  b.gameEvent('cuffs', 4, 'наручники надеты'); b.gameEvent('lawyerCalled', 60, 'адвокат вызван'); b.gameEvent('call', 70, 'телефон предоставлен');
  if (b.state().seen.lawyerCalled !== 60 || b.state().seen.call !== 70) broke.push(s + ': адвокат или звонок');
  took++;
});
ok(took >= 19 && !broke.length, 'на ' + took + ' серверах: наручники начинают задержание, повтор не считается, «назад» снимает, адвокат и звонок записаны', broke);
{ // время маски и лицензии — в тайм-кодах и справке для ИИ; этап «Личность» маской не закрывается; «обновить приоритет розыска» — отдельный пункт
  const mk = (s) => VB.create({ server: s, laws: laws(s) }), b = mk('detroit');
  ok(!b.gameEvent('mask', 3, 'маска снята'), 'до задержания маска не записывается');
  { const x = mk('orlando'); ok(x.gameEvent('down', 3, 'вас тяжело ранили') && !x.gameEvent('down', 5, 'вас тяжело ранили') && x.state().startAt == null && !x.steps().some((y) => y.done) && /Офицер тяжело ранен/.test(JSON.stringify(x.timecodes())), 'ранение — время записано и до задержания, этапы не тронуты'); }
  b.gameEvent('cuffs', 4, 'н'); const left = () => b.stages().filter((x) => x.status !== 'done').length, was = left();
  ok(b.gameEvent('mask', 20, 'маска снята') && b.gameEvent('license', 30, 'л') && left() === was && !b.gameEvent('mask', 25, 'маска снята'), 'Детройт: маска и лицензия — только время');
  ok(/Снята маска/.test(JSON.stringify(b.timecodes())) && /Изъята лицензия/.test(JSON.stringify(b.timecodes())), 'они в тайм-кодах');
  const bad3 = ['detroit', 'lasvegas', 'phoenix'].filter((s) => { const x = mk(s); x.gameEvent('cuffs', 4, 'н'); const n0 = x.steps().filter((y) => y.done).length; x.gameEvent('level', 50, 'у: 3'); const n1 = x.steps().filter((y) => y.done).length; x.gameEvent('level', 60, 'у: 5'); x.stageBack(); x.stageBack(); return n1 !== n0 + 1 || x.steps().filter((y) => y.done).length !== n0; });
  ok(!bad3.length, 'уровень розыска закрывает свой пункт там, где он есть, и снимается «назад»', bad3);
}
{
  const b = VB.create({ server: 'orlando', laws: laws('orlando') });
  b.feed({ n: 1, track: 'you', t0: 5, t1: 7, text: 'Надеваю на вас наручники, вы задержаны.', sure: true });
  const before = JSON.stringify(b.steps().map((x) => [x.key, x.done, x.at]));
  b.gameEvent('cuffs', 8, 'наручники надеты');
  ok(JSON.stringify(b.steps().map((x) => [x.key, x.done, x.at])) === before, 'уже прозвучало вслух — экран ничего не добавляет');
  b.gameEvent('deliver', 300, 'задержанный доставлен');
  ok(b.missed().every((m) => /./.test(m.title || m.text || 'x')) && b.steps().filter((x) => x.need && x.need.indexOf('deliver') !== -1).every((x) => x.done) , 'доставка закрывает все свои пункты');
}
{ // фоторобот: отдельный пункт порядка — свой, остальное — установление личности
  const go = (s, ids) => { const b = VB.create({ server: s, laws: laws(s) }); b.gameEvent('cuffs', 2, 'наручники'); const r = ids.map((id, i) => b.gameEvent(id, 5 + i, id)); return { r, left: b.state().steps.filter((x) => x.need.includes('ident') && !x.done).length, b }; };
  let x = go('lasvegas', ['photo', 'ident']); ok(x.r[0] && x.r[1] && !x.left, 'Лас-Вегас: сначала фоторобот, потом ID-карта — закрыты оба пункта', [x.r, x.left]);
  x = go('seattle', ['ident', 'photo']); ok(!x.left, 'Сиэтл: в обратном порядке — тоже', [x.r, x.left]);
  x = go('orlando', ['photo', 'ident']); ok(x.r[0] && !x.r[1] && !x.left, 'Орландо: пункт один — отмечен один раз', [x.r, x.left]);
  x = go('orlando', ['megaphone', 'megaphone']); ok(x.r[0] && !x.r[1] && x.b.state().seen.megaphone === 5, 'мегафон — время записано, этап не тронут', x.r);
  x.b.stageBack(); ok(x.b.state().seen.megaphone == null, '«назад» снимает и мегафон');
}
{
  const L = laws('orlando'), mk = () => VB.create({ server: 'orlando', laws: L }), w = { arts: ['12.8', '99.9'], code: 'uk' };
  let b = mk();
  ok(b.gameWanted(w, 3) === '' && !b.state().fabula, 'задержания ещё нет — статья из розыска не берётся');
  b.gameEvent('cuffs', 4, 'наручники надеты');
  ok(b.gameWanted({ arts: ['99.9'], code: 'uk' }, 5) === '', 'статьи нет в кодексе — не берётся');
  const t = b.gameWanted(w, 6), f = b.state().fabula;
  ok(/12\.8/.test(t) && f.named.length === 1 && f.named[0].num === '12.8' && f.named[0].title, 'статья обвинения взята из розыска: ' + t, f);
  b.stageBack(); ok(!b.state().fabula && b.state().startAt === 4, '«назад» снимает её, а не наручники');
  b.gameWanted(w, 7);
  b.feed({ n: 1, track: 'you', t0: 9, t1: 11, text: 'Вы задержаны за угон автомобиля.', sure: true });
  ok(/угон/.test(b.state().fabula.text) && b.state().fabula.named[0].num === '12.8', 'основание вслух заменяет текст, статья остаётся', b.state().fabula);
  b = mk(); b.feed({ n: 1, track: 'you', t0: 5, t1: 7, text: 'Вы задержаны по статье 10.5.', sure: true });
  ok(b.gameWanted(w, 9) === '' && b.state().fabula.named[0].num === '10.5', 'названная вслух статья главнее');
  b = mk(); [[1, 'Вы задержаны за угон, пройдёмте.'], [2, 'Встаньте сюда, пожалуйста.']].forEach(([n, x]) => b.feed({ n, track: 'mix', spk: 'S1', t0: n * 5, t1: n * 5 + 2, text: x, sure: true }));
  b.setVoiceRole('S1', 'officer');
  ok(b.voices()[0].label === 'Офицер' && b.who({ track: 'mix', spk: 'S1' }).label === 'Офицер', 'запись с ПК: в «Голосах» тоже «Офицер», а не «Напарник»', b.voices()[0]);
}
console.log(bad ? '\nПРОВАЛОВ: ' + bad + ' из ' + n : '\nВсе ' + n + ' проверок прошли');
process.exit(bad ? 1 : 0);

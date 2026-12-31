/**
 * ai_engine.js — движок ИИ-ассистента внутри Protocol.
 *
 * Порт Python-логики (retrieve.py + assistant.py) на браузерный JS.
 * Работает на данных, УЖЕ загруженных в приложение (LAW_CACHE), поэтому
 * поиск локальный и мгновенный. Через прокси идут только два маленьких
 * запроса к модели: перевод бытовой речи в термины и финальный разбор.
 *
 * Подключается как <script src="ai_engine.js"> перед основным кодом.
 * Настройки прокси — в ai_config.js (его правите вы, он не в git).
 */

(function () {
  "use strict";

  // ─── стеммер: русский Портер (Snowball) ───
  //
  // Прежний вариант просто резал самый длинный суффикс из списка и потому
  // разводил формы одного слова: «наркотиков» → «наркотик», а «наркотических»
  // → «наркотическ»; «человека» и «человеку» сходились, а «скорости» и
  // «скоростного» — нет. Из-за этого BM25 ранжировал по половине запроса.
  // Портер работает по областям слова (RV/R2) и сводит формы согласованно.
  var RU_V = "аеиоуыэюя";

  function regions(w) {
    // RV — после первой гласной; R1 — после первой пары «гласная+согласная»;
    // R2 — то же внутри R1. Портер удаляет суффиксы только внутри этих зон,
    // поэтому короткие корни не съедаются.
    var rv = -1, r1 = -1, r2 = -1, i;
    for (i = 0; i < w.length; i++) {
      if (RU_V.indexOf(w[i]) >= 0) { rv = i + 1; break; }
    }
    for (i = 1; i < w.length; i++) {
      if (RU_V.indexOf(w[i]) < 0 && RU_V.indexOf(w[i - 1]) >= 0) { r1 = i + 1; break; }
    }
    if (r1 >= 0) for (i = r1 + 1; i < w.length; i++) {
      if (RU_V.indexOf(w[i]) < 0 && RU_V.indexOf(w[i - 1]) >= 0) { r2 = i + 1; break; }
    }
    return { rv: rv < 0 ? w.length : rv, r1: r1 < 0 ? w.length : r1, r2: r2 < 0 ? w.length : r2 };
  }

  var PERF_G1 = /(в|вши|вшись)$/,      PERF_G2 = /(ив|ивши|ившись|ыв|ывши|ывшись)$/;
  var REFLEX  = /(ся|сь)$/;
  var ADJ     = /(ее|ие|ые|ое|ими|ыми|ей|ий|ый|ой|ем|им|ым|ом|его|ого|ему|ому|их|ых|ую|юю|ая|яя|ою|ею)$/;
  var PART1   = /(ем|нн|вш|ющ|щ)$/,    PART2 = /(ивш|ывш|ующ)$/;
  var VERB1   = /(ла|на|ете|йте|ли|й|л|ем|н|ло|но|ет|ют|ны|ть|ешь|нно)$/;
  var VERB2   = /(ила|ыла|ена|ейте|уйте|ите|или|ыли|ей|уй|ил|ыл|им|ым|ен|ило|ыло|ено|ят|ует|уют|ит|ыт|ены|ить|ыть|ишь|ую|ю)$/;
  var NOUN    = /(а|ев|ов|ие|ье|е|иями|ями|ами|еи|ии|и|ией|ей|ой|ий|й|иям|ям|ием|ем|ам|ом|о|у|ах|иях|ях|ы|ь|ию|ью|ю|ия|ья|я)$/;
  var SUPER   = /(ейш|ейше)$/,         DERIV = /(ост|ость)$/;

  // Суффикс из группы 1 снимается, только если перед ним «а» или «я».
  function cut(rvPart, re1, re2) {
    var m = re2.exec(rvPart);
    if (m) return rvPart.slice(0, m.index);
    m = re1 && re1.exec(rvPart);
    if (m && m.index > 0 && (rvPart[m.index - 1] === "а" || rvPart[m.index - 1] === "я"))
      return rvPart.slice(0, m.index);
    return null;
  }

  // Разобранные слова помним: в законах сервера одно слово встречается сотни раз, и подготовка поиска
  // тратила на повторы большую часть времени (26.12.2026). Предел — чтобы память не росла без конца.
  var STEMS = new Map(), STEMS_MAX = 60000;
  function stem(w) {
    w = String(w == null ? "" : w);
    var known = STEMS.get(w);
    if (known === undefined) {
      if (STEMS.size >= STEMS_MAX) STEMS.clear();
      STEMS.set(w, known = stemNew(w));
    }
    return known;
  }
  function stemNew(w) {
    w = w.toLowerCase().replace(/ё/g, "е");
    if (!/[а-я]/.test(w)) return w;          // латиница и цифры — как есть
    if (w.length <= 3) return w;
    var reg = regions(w), pre = w.slice(0, reg.rv), rv = w.slice(reg.rv), t;

    // Шаг 1: деепричастие, иначе возвратность + (прилаг./причастие | глагол | сущ.)
    t = cut(rv, PERF_G1, PERF_G2);
    if (t === null) {
      rv = rv.replace(REFLEX, "");
      t = cut(rv, null, ADJ);
      if (t !== null) {
        rv = t;
        var p = cut(rv, PART1, PART2);
        if (p !== null) rv = p;
      } else {
        t = cut(rv, VERB1, VERB2);
        if (t !== null) rv = t;
        else { t = cut(rv, null, NOUN); if (t !== null) rv = t; }
      }
    } else rv = t;

    // Шаг 2: конечная «и»
    rv = rv.replace(/и$/, "");
    // Шаг 3: словообразовательный суффикс — только в R2
    var word = pre + rv;
    if (reg.r2 < word.length && DERIV.test(word.slice(reg.r2))) {
      word = word.replace(DERIV, "");
      pre = word.slice(0, Math.min(reg.rv, word.length)); rv = word.slice(Math.min(reg.rv, word.length));
    }
    // Шаг 4: «нн» → «н», превосходная степень, мягкий знак
    if (/нн$/.test(rv)) rv = rv.slice(0, -1);
    else {
      var s = SUPER.exec(rv);
      if (s) { rv = rv.slice(0, s.index); if (/нн$/.test(rv)) rv = rv.slice(0, -1); }
    }
    rv = rv.replace(/ь$/, "");
    return pre + rv;
  }

  function tokenize(text, doStem) {
    var toks = (text || "").toLowerCase().match(/[а-яёa-z0-9]+/g) || [];
    return doStem === false ? toks : toks.map(stem);
  }

  // ─── синонимы: сленг и обиходные глаголы → язык закона ───
  //
  // Стеммер сводит формы одного слова, но не разные слова. Игрок пишет «убил»,
  // «отобрал силой», «дурь», а статья называется «Причинение смерти»,
  // «Грабеж», «наркотические средства». Без этого моста BM25 ранжирует
  // по случайному общему слову. Группы перенесены из GovHelper.html 2.7.0,
  // где они собирались по живым запросам игроков.
  var SYNONYMS = [
    ['убийство','убил','убить','лишил жизни','завалил','грохнул','застрелил','зарезал','труп','смерть','мокруха','причинение смерти'],
    ['тяжкое убийство','массовое убийство','убил нескольких','расстрел','резня','убил копа','убил сотрудника'],
    ['телесные','побил','избил','покалечил','ранил','ранение','ножевое','порезал','повреждения','драка','напал','побои','вред здоровью'],
    ['кража','украл','спёр','стащил','своровал','тайно взял','обнёс','карманник','вытащил кошелёк','хищение','похитил имущество'],
    ['взлом','со взломом','вскрыл сейф','вскрыл замок','проник в помещение','залез в дом'],
    ['грабёж','грабеж','ограбил','отнял','отобрал','забрал силой','вырвал','открыто похитил','гоп-стоп'],
    ['разбой','напал с оружием','напал с пушкой','напал с ножом','вооружённое нападение','вооруженное нападение','ограбил с пушкой','нападение ради денег','налёт','ствол к голове'],
    ['мошенничество','обман','развод','кинул','аферист','мошенник','обманул','обманом'],
    ['вымогательство','вымогал','крышевал','требовал деньги','шантаж'],
    ['оружие','пушка','ствол','пистолет','автомат','незаконное оружие','хранение оружия','нелегальный ствол','носил оружие','огнестрельное','ношение','со стволом'],
    ['спецсредства','бронежилет','тазер','дубинка','гос оружие'],
    ['взрывчатка','бомба','взрыв','взрыва','взорвал','взорвать','подорвал','динамит','граната','взрывное устройство'],
    ['стрельба','стрелял','открыл огонь','палил','выстрелы'],
    ['наркотики','нарко','дурь','вещества','трава','закладка','травка','барыга','сбыт','каннабис','марихуана','наркотических','наркотические','продавал наркотики','наркота','наркоту','наркотой','торгует наркотой','торговал наркотой'],
    ['терроризм','теракт','террорист','взорвал'],
    ['экстремизм','экстремист','разжигание','ненависть','вражда'],
    ['беспорядки','бунт','митинг','массовые беспорядки','погром','восстание','поджог','демонстрация'],
    ['угроза','угрожал','пригрозил','запугивал','грозился убить','угрожал убийством','что убьёт','что убьет','обещал убить'],
    ['похищение','похитил','украл человека','взял в заложники','заложник','удержание','лишение свободы','увёз','взаперти','запер','держал взаперти','удерживал'],
    ['изнасилование','изнасиловал','насилие половое','домогательство','домогался'],
    ['угон','угнал','тачка','завладение','автомобиль','автомобилем','завладел машиной','украл тачку','украл авто','неправомерное завладение','завладение автомобилем','транспортным средством','транспортное средство','уехал на чужой машине','уехал на чужой тачке'],
    ['порча','сломал','разбил','уничтожил имущество','повредил','уничтожение','повреждение'],
    ['взятка','взятку','подкуп','дал денег копу','коррупция','откат','откуп','сунул','сунул деньги','подкупил','откупился','заплатил копу'],
    ['превышение','превысил полномочия','коп беспредел','коп нарушает','злоупотребление'],
    ['оскорбление','оскорбил','обозвал','послал','нахамил копу','унизил'],
    ['неповиновение','не подчинился','отказался выполнять','игнорирует копа','сопротивление','препятствовал','не выполнил','не выполнил требование','законное требование','не подчинился требованию'],
    // Насилие к сотруднику — своя статья («Применение насилия в отношении представителя
    // власти»); со словом «задержании» поиск уводил в порядок задержания ПК (04.12.2026).
    ['применение насилия','ударил полицейского','ударил копа','ударил офицера','ударил сотрудника','напал на копа','напал на полицейского','избил копа','насилие к сотруднику','представитель власти'],
    ['посягательство на жизнь сотрудника','застрелил копа','застрелил полицейского','застрелил сотрудника','убил полицейского','покушение на копа'],
    ['присвоение полномочий','выдавал себя за','прикинулся','притворился','самозванец','фальшивый коп'],
    ['улики','сокрытие улик','уничтожение улик','выкинул','выбросил','избавился от','замёл следы','замел следы','спрятал оружие'],
    // Побег от полиции — своё деяние («Уклонение от задержания»), не неповиновение:
    // в одной группе с ним «скрылся от копов» уводил поиск к неподчинению (29.11.2026).
    ['уклонение от задержания','уклонился от задержания','скрылся от копов','скрылся от полиции','убегал от копов','убежал от копов','убежал от полиции','сбежал от копов','сбежал от полиции','ушёл от погони','ушел от погони','уехал от копов','погоня','скрылся','убежал','сбежал','убегал','убегал от полиции','удирал','удрал'],
    ['клевета','оклеветал','ложь обо мне','распространил ложь'],
    ['самоуправство','самовольно','без разрешения сделал'],
    ['проникновение','залез на объект','незаконно проник','зашёл на охраняемую','закрытую территорию','закрытая территория','охраняемую территорию','залез на территорию','проник на территорию'],
    ['налоги','уклонение от налогов','не платил налоги','скрыл доход'],
    ['поддельные','подделка','фальшивые документы','липовые','поддельное удостоверение'],
    ['опьянение','пьяный','бухой','нетрезвый','алкоголь','под наркотиками','обдолбанный'],
    ['ложный вызов','ложно сообщил'],
    ['браконьерство','незаконная охота','незаконный улов'],
    ['животные','жестокость к животным','избил собаку','мучил животное'],
    ['убытки','возмещение','ущерб','компенсация','взыскать убытки','упущенная выгода'],
    ['моральный вред','моральная компенсация','нравственные страдания'],
    ['сделка','договор','соглашение','контракт','расписка'],
    ['репутация','честь','достоинство','опровержение','порочащие сведения','деловая репутация'],
    ['собственность','имущество','владение','право собственности','чужого имущества'],
    ['юрлицо','организация','компания','регистрация бизнеса','предприниматель'],
    ['неосторожность','случайно','по неосторожности','нечаянно','не хотел','сбил насмерть','непреднамеренно'],
    ['самозащита','защита прав','самозащита прав','оборона','необходимая оборона','защищался','отбивался'],
    ['дресс-код','внешний вид','причёска','татуировки','макияж'],
    ['этика','этический','поведение служащего','госслужащий'],
    ['задержание','задержали','арест','наручники','кпз','процессуальный час','задержать'],
    ['миранда','права задержанного','зачитать права','право на адвоката','право на звонок'],
    ['обыск','досмотр','личный обыск','шмон','выверни карманы','проверка карманов'],
    ['применение силы','стадии силы','эскалация','шокер'],
    ['боло','боло-розыск','розыск','звёзды розыска','уровень розыска'],
    ['залог','выйти под залог','выкуп'],
    ['реабилитация','снять судимость','юридическая реабилитация','судимость'],
    ['допрос','допросить','повестка'],
    ['освидетельствование','проверка на опьянение','тест на алкоголь'],
    ['компетенция','юрисдикция','федеральная','региональная','финансовая','военная'],
    ['штраф','тикет','выписал штраф','оплата штрафа'],
    ['изъятие','конфискация','изъяли','забрали вещи','отобрали'],
    ['неприкосновенность','иммунитет'],
    ['обыск машины','осмотр тс','досмотр авто','багажник'],
    ['адвокат','звонок','право на адвоката','телефонный звонок'],
    ['видеозапись','видеофиксация','боди камера','боди-камера','экшн камера','запись задержания'],
    ['кпз срок','срок кпз','сколько кпз','время кпз','звёзды кпз','сколько сидеть'],
    ['медик','ems','врач','парамедик','дефибриллятор'],
    ['жалоба','обжалование','пожаловаться','иск на копа'],
    ['правила сервера','админ','деморган','demorgan','бан','наказание админа'],
    ['незаконный','незаконное','нелегальный','нелегально','без разрешения','без лицензии','неправомерный'],
    ['смягчающие','смягчающие обстоятельства','смягчение'],
    ['отягчающие','отягчающие обстоятельства','отягчение'],
    ['рецидив','повторно','снова совершил','рецидивист','второй раз','повторное преступление','опять совершил'],
    ['соучастие','группой лиц','сговор','подельник','пособник'],
  ];

  // Побег от полиции в вопросе игрока (см. страховку в gather).
  var ESCAPE_RE = /(скрыл|убежа|убега|сбежа|удра|смыл)\S*\s+(от\s+)?(коп|полиц|сотрудник|патрул|офицер|погон)|(уш[её]л|уехал|оторвал\S*)\s+от\s+(погон|коп|полиц|преследов)|погон[яюе]|уклон\S*\s+от\s+задерж/i;

  // stem одиночного слова → индексы групп; многословные — ищутся подстрокой.
  var SYN_WORD = {}, SYN_PHRASE = [], SYN_GROUP_STEMS = [];
  (function buildSyn() {
    SYNONYMS.forEach(function (group, gi) {
      var stems = {};
      group.forEach(function (entry) {
        var words = entry.trim().split(/\s+/);
        if (words.length > 1) SYN_PHRASE.push([entry.toLowerCase(), gi]);
        words.forEach(function (w) {
          var st = stem(w);
          if (st.length >= 3) stems[st] = 1;
        });
        if (words.length === 1) {
          var s1 = stem(entry);
          if (s1.length >= 3) (SYN_WORD[s1] = SYN_WORD[s1] || []).push(gi);
        }
      });
      SYN_GROUP_STEMS.push(Object.keys(stems));
    });
  })();

  // Настройки ранжирования. Подобраны перебором по эталонному набору
  // из 25 типичных запросов игрока (см. комментарий к expandTerms).
  var SYN_WEIGHT = 0.45;   // синоним весит меньше, чем слово самого запроса
  var SYN_NORM = 0.15;      // степень нормировки вклада группы по её размеру

  // Деяние названо почти словами закона, но не ими (31.12.2026): «нападение на сотрудника полиции» в законах —
  // «применение насилия в отношении представителя власти», а поиск по словам шёл за «магазином» в закон об оружии и
  // за «арестом» в порядок ареста. [оборот вопроса, слова закона, какие слова вопроса только мешают]. Срабатывает на
  // целый оборот, поэтому прочие запросы не меняются. Замер — test/search_bench19.js («почти словами закона»).
  // Только косвенный падеж: в «напал на гражданина сотрудник» сотрудник — не жертва.
  var COP = "(?:сотрудник(?:а|у|ов|ам)|сотрудниц[а-я]+|полицейск(?:ого|ому|их)|полиции|полицию|офицер(?:а|у|ов|ам)|коп(?:а|у|ов|ам)|представител(?:я|ю|ей|ям) власти|шериф(?:а|у|ов)|агент(?:а|у|ов))";
  var GAP = "(?:\\s+[а-яё]+){0,2}\\s+", B0 = "(?:^|[^а-яё])", B1 = "(?![а-яё])";
  var DEEDS = [
    [new RegExp(B0 + "(?:нападени[а-я]+|напал[а-я]*|избиени[а-я]+|насили[а-я]+)" + GAP + COP + B1), "применение насилия в отношении представителя власти"],
    [new RegExp(B0 + "(?:убийств[а-я]+|убил[а-я]*|застрелил[а-я]*|покушени[а-я]+)" + GAP + COP + B1), "посягательство на жизнь сотрудника представителя власти"],
    [new RegExp(B0 + "сопротивл[а-я]+" + GAP + "(?:арест[а-я]*|задержани[а-я]+|" + COP + ")" + B1), "неповиновение неподчинение законному требованию представителя власти", /^(арест|задержан)/],
    [new RegExp(B0 + "(?:вооруж[её]нн[а-я]+\\s+)?(?:ограблени[а-я]+|ограбил[а-я]*)" + B1), "разбой грабеж открытое хищение чужого имущества", /^(магазин|банк|заправк)/],
    [new RegExp(B0 + "(?:взятк[аи]" + GAP + "(?:сотруднику|полицейскому|офицеру|копу|судье|прокурору)|(?:предлож[а-я]+|предлаг[а-я]+)" + GAP.replace("{0,2}", "{0,1}") + "взятк[а-я]+)" + B1), "дача взятки"],
    [new RegExp(B0 + "причинени[а-я]+\\s+(?:[а-яё]+\\s+)?вреда\\s+здоровью"), "телесных повреждений побои"],
    [new RegExp(B0 + "(?:угон[а-я]*|угнал[а-я]*|краж[а-я]+)\\s+(?:служебн|полицейск|государственн|патрульн)[а-я]+"), "неправомерное завладение государственным служебным транспортным средством"],
    [new RegExp(B0 + "(?:порч[а-я]+|уничтожени[а-я]+|повреждени[а-я]+)\\s+(?:государственн|служебн|полицейск)[а-я]+"), "умышленное уничтожение повреждение государственного имущества"]
  ];
  var DEED_W = 0.9, DEED_DROP = 0.2;

  // Запрос → карта «основа → вес». Слова запроса весят 1, синонимы — меньше,
  // чтобы дополняли ранжирование, а не перебивали исходный смысл.
  //
  // Вклад группы нормируется по её размеру. Иначе одна побочная деталь топит
  // запрос: в «убил человека из пистолета» слово «пистолета» поднимает группу
  // «оружие» на 16 основ, и статьи о хранении оружия перебивают убийство —
  // проверено, статья 6.2 уезжала с 1-го места на 22-е. Делитель √n уравнивает
  // крупные и мелкие группы: смысл добавляют все, но массой не давит никто.
  function expandTerms(query) {
    var q = String(query || "").toLowerCase();
    var terms = {}, groups = {};
    tokenize(q).forEach(function (t) {
      if (!t) return;
      terms[t] = Math.max(terms[t] || 0, 1);
      (SYN_WORD[t] || []).forEach(function (gi) { groups[gi] = (groups[gi] || 0) + 1; });
    });
    SYN_PHRASE.forEach(function (p) {
      if (q.indexOf(p[0]) >= 0) groups[p[1]] = (groups[p[1]] || 0) + 2;  // фраза — сигнал сильнее слова
    });
    Object.keys(groups).forEach(function (gi) {
      var stems = SYN_GROUP_STEMS[gi];
      var per = SYN_WEIGHT * Math.min(2, groups[gi]) / Math.pow(stems.length || 1, SYN_NORM);
      stems.forEach(function (st) {
        if (!terms[st]) terms[st] = per;
        else if (terms[st] < 1) terms[st] = Math.max(terms[st], per);
      });
    });
    DEEDS.forEach(function (d) {
      if (!d[0].test(q)) return;
      if (d[2]) Object.keys(terms).forEach(function (t) { if (d[2].test(t)) terms[t] = Math.min(terms[t], DEED_DROP); });
      tokenize(d[1]).forEach(function (t) { if (t) terms[t] = Math.max(terms[t] || 0, DEED_W); });
    });
    return terms;
  }

  // ─── индекс одного сервера ───
  // Номер статьи повторяется по главам (конституции, ПК Лос-Анджелеса — каждая глава
  // с «Статьи 1», 08.12.2026): ссылка «ПК ст. 1» неоднозначна. Таким статьям — метка
  // места «гл. III» / «разд. 2»; модель пишет её в ссылке («ПК ст. 1 (гл. III)»),
  // сверка и окно открывают статью этого места.
  // С разделами (поле part базы, 08.12.2026: «Общая часть → Раздел II → Глава I», как
  // на форуме) одной главы мало: в своде законов Майами «Глава I» у каждого закона, у
  // Чикаго «Глава I — Раздел 2» с нумерацией заново. Метка — самая короткая, что
  // различает: «гл. III», иначе «разд. II, гл. I», «гл. I, разд. 2», «Особенная часть,
  // разд. V, гл. 12» (lawLocs).
  var ROMAN = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  function romanInt(s) {
    s = String(s || "").toUpperCase();
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    if (!/^[IVXLCDM]+$/.test(s)) return 0;
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var v = ROMAN[s[i]], nx = ROMAN[s[i + 1]] || 0;
      n += v < nx ? -v : v;
    }
    return n;
  }
  // номер главы бывает набран кириллицей-двойником («Глава ХII», «Глава І»)
  var LOOK = { "Х": "X", "х": "X", "І": "I", "і": "I", "С": "C", "с": "C", "М": "M", "м": "M" };
  // номер места: «III», «12», «2.1» (Глава 2.1 — между второй и третьей), «I.1»
  var NUM = "[0-9IVXLCDMivxlcdmХхІіСсМм]+(?:\\.\\d+)*";
  function numTok(tok) { return String(tok || "").replace(/[ХхІіСсМм]/g, function (c) { return LOOK[c]; }).toUpperCase(); }
  // «III» → 3, «2.1» → "2.1", «I.1» → "1.1"; не номер — 0
  function numVal(tok) {
    var m = /^([0-9IVXLCDM]+)((?:\.\d+)*)$/.exec(numTok(tok));
    if (!m) return 0;
    var head = romanInt(m[1]);
    if (!head) return 0;
    return m[2] ? head + m[2] : head;
  }
  var CH_HEAD = new RegExp("^\\s*(глава|раздел|chapter|section)\\s+(" + NUM + ")(?![0-9A-Za-zА-ЯЁа-яё])", "i");
  // «Глава III. Задержание» → {kind: "гл", n: 3, tag: "гл. III"}; без номера — null
  function chapId(title) {
    var m = CH_HEAD.exec(String(title || ""));
    if (!m) return null;
    var tok = numTok(m[2]), n = numVal(tok);
    var kind = /^(глава|chapter)$/i.test(m[1]) ? "гл" : "разд";
    return n ? { kind: kind, n: n, tag: kind + ". " + tok } : null;
  }
  // Подраздел в названии главы: парсер склеивает уровни через « — »
  // («Глава VI. Ордера — 2. Типы ордеров», «Глава I. Общая информация — Раздел 2. …»)
  var SUB_HEAD = new RegExp("\\s[—–]\\s+(?:(раздел|подраздел|часть)\\s+(" + NUM + ")|(\\d+)\\.\\s)", "i");
  function subId(title) {
    var m = SUB_HEAD.exec(String(title || ""));
    if (!m) return null;
    if (m[3]) return { kind: "подразд", n: +m[3], tag: "подразд. " + m[3] };
    var tok = numTok(m[2]), n = numVal(tok);
    if (!n) return null;
    var kind = /^раздел$/i.test(m[1]) ? "разд" : /^подраздел$/i.test(m[1]) ? "подразд" : "часть";
    return { kind: kind, n: n, tag: (kind === "часть" ? "часть " : kind + ". ") + tok };
  }
  // Раздел (часть документа в базе): «Раздел II. Преступление» → «разд. II»,
  // «Подраздел 3. …» → «подразд. 3», «Часть 2. Судопроизводство» → «часть 2»,
  // «Общая часть» → «Общая часть», «Закон «О деятельности EMS»» (свод) → «О деятельности EMS».
  // «КОДЕКС» — часть по умолчанию (документ без разделов), не раздел.
  var SEC_HEAD = new RegExp("^\\s*(раздел|подраздел|часть|part)\\s+(" + NUM + ")(?![0-9A-Za-zА-ЯЁа-яё])", "i");
  function secId(title) {
    var t = String(title || "").replace(/\s+/g, " ").trim();
    if (!t || /^кодекс$/i.test(t)) return null;
    var m = SEC_HEAD.exec(t);
    if (m) {
      var tok = numTok(m[2]), n = numVal(tok);
      if (!n) return null;
      var w = m[1].toLowerCase(), kind = w === "раздел" ? "разд" : w === "подраздел" ? "подразд" : "часть";
      return { kind: kind, n: n, tag: (kind === "часть" ? "часть " : kind + ". ") + tok };
    }
    m = /^(общая|особенная)\s+часть/i.exec(t);
    if (m) { var o = m[1].toLowerCase(); return { kind: "часть", n: o, tag: (o === "общая" ? "Общая" : "Особенная") + " часть" }; }
    m = /[«"“„]([^«»"“”„]{2,80})[»"”“]/.exec(t);
    if (m) return nameId(m[1]);
    return null;
  }
  // Название в кавычках — закон свода или, в крайнем случае, глава: на форуме бывают две
  // «Глава VI» подряд (опечатка), и различает их только название. Сравнивается без
  // регистра, «ё», точки в конце и дальше 60 знаков.
  // кавычки и скобки из названия убираются: метка стоит в скобках, название — в «»
  function nameShown(t) { return String(t || "").replace(/[«»"“”„()\[\]]/g, "").replace(/\s+/g, " ").trim().replace(/[.,;:\s]+$/, "").slice(0, 60).replace(/[.,;:\s]+$/, ""); }
  function nameKey(t) { return nameShown(t).toLowerCase().replace(/ё/g, "е"); }
  function nameId(t) {
    var k = nameKey(t);
    if (k.length < 2) return null;
    var shown = nameShown(t);
    return { kind: "имя", n: k, tag: "«" + shown + "»" };
  }
  // название главы без «Глава N.»: «Глава VI. Положение об актах» → «Положение об актах»
  function chapName(title) {
    var t = String(title || "").replace(CH_HEAD, "").replace(/^[\s.:—–-]+/, "");
    return t ? nameId(t) : null;
  }
  // Метка из ссылки: «гл. III», «глава 3», «разд. II, гл. I», «Общая часть, разд. 2»,
  // ««О деятельности EMS», гл. I» → список {kind, n}; не метка — null
  var COMP = "(?:(?:[Гг]л|[Гг]лава|[Рр]азд|[Рр]аздел|[Пп]одразд|[Пп]одраздел)\\.?\\s*" + NUM +
    "|[Чч]асть\\s*" + NUM + "|(?:[Оо]бщая|[Оо]собенная|ОБЩАЯ|ОСОБЕННАЯ)\\s+(?:[Чч]асть|ЧАСТЬ)|«[^«»()\\n]{2,80}»)";
  var COMP_RE = new RegExp(COMP, "g");
  function locRef(tag) {
    var s = String(tag || "").trim(), out = [], m, last = 0;
    if (!s) return null;
    COMP_RE.lastIndex = 0;
    while ((m = COMP_RE.exec(s))) {
      if (!/^[\s,;]*$/.test(s.slice(last, m.index))) return null;   // между частями метки — только запятая
      last = m.index + m[0].length;
      var c = m[0], x;
      if ((x = /^«(.+)»$/.exec(c))) { out.push({ kind: "имя", n: nameKey(x[1]) }); continue; }
      if ((x = /^(общая|особенная)/i.exec(c))) { out.push({ kind: "часть", n: x[1].toLowerCase() }); continue; }
      x = new RegExp("^([А-Яа-яЁё]+)\\.?\\s*(" + NUM + ")$").exec(c);
      if (!x) return null;
      var w = x[1].toLowerCase(), n = numVal(x[2]);
      if (!n) return null;
      out.push({ kind: /^гл/.test(w) ? "гл" : /^подразд/.test(w) ? "подразд" : /^разд/.test(w) ? "разд" : "часть", n: n });
    }
    if (!out.length || !/^[\s,;]*$/.test(s.slice(last))) return null;
    return out;
  }
  // старое имя: метка из одной части
  function chapRef(tag) { var r = locRef(tag); return r && r.length === 1 ? r[0] : null; }
  // место (список частей) подходит под метку: каждая часть метки есть в месте
  function locMatch(comps, tag) {
    var want = typeof tag === "string" ? locRef(tag) : tag;
    if (!want || !comps) return false;
    return want.every(function (w) {
      return comps.some(function (c) { return c && c.kind === w.kind && String(c.n) === String(w.n); });
    });
  }
  // глава с таким названием — та, на которую указывает метка ссылки (без разделов)
  function chapMatch(title, tag) { return locMatch([chapId(title), subId(title), chapName(title)], tag); }
  function tagKey(tag) { var r = locRef(tag); return r ? r.map(function (c) { return c.kind + ":" + c.n; }).join(",") : ""; }

  // Места статей документа. Для каждой главы: key — название главы (если оно в
  // документе одно; иначе «Раздел › Глава», при полном повторе ещё « #2») — ключ правок,
  // избранного и поиска; comps — [часть, раздел, глава, подраздел]. Для статьи с
  // повторённым номером — метка tag. Вызывается и приложением (карточки, поиск), и
  // индексом ИИ — метки совпадают.
  var LOC_ORDER = ["C", "S", "CB", "SC", "B", "UC", "SCB", "USC", "USCB", "U", "US", "SB", "USB", "UB", "UCB",
    "CN", "SCN", "CBN", "SCBN", "USCBN", "N", "SN"];
  var _locs = typeof WeakMap === "function" ? new WeakMap() : null;
  function lawLocs(law) {
    if (!law) return null;
    var got = _locs && _locs.get(law);
    if (got) return got;
    var chs = [], tcnt = {};
    (law.parts || []).forEach(function (p) {
      var S = secId(p.title), U = secId(p.upper);
      (p.chapters || []).forEach(function (ch) {
        var t = ch.title || "";
        tcnt[t] = (tcnt[t] || 0) + 1;
        chs.push({ ch: ch, title: t, part: S ? String(p.title || "") : "", upper: U ? String(p.upper || "") : "",
          U: U, S: S, C: chapId(t), B: subId(t), N: chapName(t), partTitle: String(p.title || "") });
      });
    });
    var used = {}, byArt = typeof Map === "function" ? new Map() : null, nums = {};
    chs.forEach(function (c, ci) {
      var k = c.title;
      if (tcnt[k] > 1) k = (c.upper ? c.upper + " › " : "") + (c.partTitle || "") + " › " + c.title;
      if (used[k]) { used[k]++; k = k + " #" + used[k]; } else used[k] = 1;
      c.key = k; c.i = ci;
      c.comps = [c.U, c.S, c.C, c.B, c.N];
      var inCh = {};
      (c.ch.articles || []).forEach(function (a) {
        var n = String(a.num == null ? "" : a.num);
        // номер дважды в одной главе (опечатка форума: «10.2 Регламент допроса», «10.2
        // Продолжительность…») — у второй своё место « #2», иначе поиск и правки их сливали
        inCh[n] = (inCh[n] || 0) + 1;
        var e = { loc: n && inCh[n] > 1 ? k + " #" + inCh[n] : k, chapter: c.title, part: c.part, upper: c.upper, comps: c.comps, ci: ci, tag: "" };
        if (byArt) byArt.set(a, e);
        if (n) (nums[n] = nums[n] || []).push(e);
      });
    });
    Object.keys(nums).forEach(function (n) {
      var g = nums[n];
      if (g.length < 2) return;
      g.forEach(function (e) {
        var c = chs[e.ci], have = { U: c.U, S: c.S, C: c.C, B: c.B, N: c.N }, pick = null, full = null;
        for (var i = 0; i < LOC_ORDER.length && !pick; i++) {
          var keys = LOC_ORDER[i].split("");
          if (!keys.every(function (x) { return have[x]; })) continue;
          var comps = ["U", "S", "C", "B", "N"].filter(function (x) { return keys.indexOf(x) >= 0; }).map(function (x) { return have[x]; });
          if (!full && keys.indexOf("N") < 0 || full && keys.indexOf("N") < 0 && comps.length > full.length) full = comps;
          var clash = g.some(function (o) { return o.ci !== e.ci && locMatch(o.comps, comps); });
          if (!clash) pick = comps;
        }
        var use = pick || full;
        e.tag = use ? use.map(function (x) { return x.tag; }).join(", ") : "";
        e.dup = true;
        e.sure = !!pick;
      });
    });
    var res = { chapters: chs, byArt: byArt, count: {} };
    Object.keys(nums).forEach(function (n) { res.count[n] = nums[n].length; });
    if (_locs) _locs.set(law, res);
    return res;
  }
  function artLoc(law, a) { var L = lawLocs(law); return (L && L.byArt) ? L.byArt.get(a) || null : null; }

  // кусок ссылки «(гл. III)», «(разд. II, гл. I)» после номера — общий у сверки, частей и скобок
  var CH_TAG = COMP + "(?:\\s*,?\\s*" + COMP + "){0,3}";
  var CH_SRC = "\\(\\s*(" + CH_TAG + ")\\s*\\)";      // с группой — метка места
  var CH_NC = "\\(\\s*" + CH_TAG + "\\s*\\)";         // без группы
  // «[УК ст. 17.2]», «[ПК ст. 1 (гл. III)]» — модель копирует вид подборки; ссылка — без скобок
  var UNBR = new RegExp("\\[\\s*([А-ЯЁA-Z][А-ЯЁA-Za-z]{0,5}\\s*(?:ст\\.?|п\\.?)\\s*\\d+(?:\\.\\d+)*(?:\\s*" + CH_NC + ")?(?:\\s*(?:ч\\.|п\\.)\\s*[\\dа-я]+)?)\\s*\\]", "g");
  // метка в скобках в строке ссылки: «ПК ст.1 (разд. II, гл. I)» → {all: «(…)», tag}
  var TAG_IN = new RegExp(CH_SRC);
  function tagIn(s) { var m = TAG_IN.exec(String(s || "")); return m ? { all: m[0], tag: m[1].replace(/\s+/g, " ").trim() } : null; }

  function ServerIndex(server, codes) {
    this.server = server;
    this.docs = [];
    this.df = {};
    this.postings = {};
    this.byNum = {};
    this._build(codes);
  }

  ServerIndex.prototype._build = function (codes) {
    var self = this;
    // Главы запоминаем отдельно: по ним строится оглавление (toc), из
    // которого модель сама выбирает, что читать.
    this.codes = [];
    Object.keys(codes || {}).forEach(function (cid) {
      var code = codes[cid];
      var ce = { cid: cid, short: code.short || "", title: code.title || "", chapters: [] };
      var abbr = String(code.abbr || "").toUpperCase().replace(/\s+/g, "");   // прежнее сокращение (law_shorts.js)
      self.codes.push(ce);
      var L = lawLocs(code);
      (L ? L.chapters : []).forEach(function (c) {
        var ch = c.ch;
        // раздел — к названию главы в оглавлении, если такое название в документе не одно
        var che = { title: ch.title || "", docs: [], sec: c.key !== c.title && c.S ? c.S.tag : "" };
        ce.chapters.push(che);
        (ch.articles || []).forEach(function (art) {
          che.docs.push(self.docs.length);
          var d = self._add(cid, code.short || "", code.title || "", ch.title || "", art);
          var e = L.byArt ? L.byArt.get(art) : null;
          d.loc = e ? e.loc : c.key;
          d.lc = c.comps;
          if (c.part) d.part = c.part;
          if (abbr) d.code_abbr = abbr;
          if (e && e.dup && d.num) { d.dup = true; if (e.tag) d.chTag = e.tag; }
        });
      });
    });
    var n = this.docs.length;
    var total = 0;
    this.docs.forEach(function (d) { total += d._len; });
    this.avgLen = n ? total / n : 0;
    this.N = n;
    // номер повторяется в документе — метка места (d.chTag), см. lawLocs
  };

  ServerIndex.prototype._add = function (cid, short, ctitle, chap, art) {
    var num = String(art.num == null ? "" : art.num);
    var parts = art.parts || [];
    var body = parts.map(function (p) { return p.t || ""; }).join(" ");
    var full = ((art.title || "") + " " + body).trim();
    var di = this.docs.length;
    // _title — основы слов заголовка статьи, для надбавки в bm25.
    var titleStems = {};
    tokenize(art.title || "").forEach(function (t) { if (t) titleStems[t] = 1; });
    var doc = {
      code_id: cid, code_short: short, code_title: ctitle,
      chapter: chap, num: num, title: art.title || "",
      text: full, parts: parts, _len: 0, _title: titleStems, _i: di,
    };
    this.docs.push(doc);
    if (num) (this.byNum[num] = this.byNum[num] || []).push(di);

    var tf = {};
    var toks = tokenize(full);
    toks.forEach(function (t) { tf[t] = (tf[t] || 0) + 1; });
    var len = 0;
    for (var t in tf) {
      (this.postings[t] = this.postings[t] || []).push([di, tf[t]]);
      this.df[t] = (this.df[t] || 0) + 1;
      len += tf[t];
    }
    doc._len = len;
    return doc;
  };

  // exact-сигналы
  ServerIndex.prototype.exact = function (query) {
    var hits = [];
    var m = query.match(/(?:ст\.?|стать[яеи])?\s*(\d+\.\d+(?:\.\d+)?)/i);
    if (m && this.byNum[m[1]]) {
      this.byNum[m[1]].forEach(function (di) { hits.push([di, 100]); });
    }
    var money = query.match(/(\d[\d\s.,]{2,})\s*(?:\$|долл|usd|руб)/i);
    if (money) {
      var digits = money[1].replace(/\D/g, "");
      this.docs.forEach(function (d, di) {
        if (d.text.replace(/\D/g, "").indexOf(digits) >= 0) hits.push([di, 40]);
      });
    }
    return hits;
  };

  // BM25 с весами синонимов и надбавкой за попадание в заголовок статьи.
  // Заголовок — самое информативное поле: «Грабеж, то есть открытое хищение»
  // говорит о статье больше, чем абзац санкции, поэтому совпадение там
  // ценится отдельно (TITLE_BOOST).
  var TITLE_BOOST = 1.1;

  // Основа слова игрока, которой в законах сервера нет вовсе («вымога» от «вымогал»,
  // в законе «вымогательств»), — ищутся основы, которые с неё начинаются. Стеммер сводит
  // формы одного слова, а глагол и существительное у него разные: «вымогал» не находил
  // «Вымогательство», и статью перебивало бытовое «деньги» (ГК «Деньги»). Замер по
  // 19 серверам — scratchpad gold_run.js сессии 04.12.2026.
  var PREFIX_MIN = 5, PREFIX_W = 0.8, PREFIX_MAX = 6;
  ServerIndex.prototype._prefixTerms = function (st) {
    var v = this._vocab || (this._vocab = Object.keys(this.df).sort());
    var lo = 0, hi = v.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (v[mid] < st) lo = mid + 1; else hi = mid; }
    var out = [];
    for (var i = lo; i < v.length && v[i].indexOf(st) === 0; i++) out.push(v[i]);
    // слишком общее начало («прав…») — не расширять
    return out.length <= PREFIX_MAX ? out : [];
  };

  ServerIndex.prototype.bm25 = function (query, top) {
    top = top || 50;
    var weights = expandTerms(query), self0 = this;
    Object.keys(weights).forEach(function (t) {
      if (weights[t] < 1 || t.length < PREFIX_MIN || self0.df[t]) return;
      self0._prefixTerms(t).forEach(function (p) { weights[p] = Math.max(weights[p] || 0, PREFIX_W); });
    });
    var termList = Object.keys(weights);
    if (!termList.length) return [];
    var scores = {}, k1 = 1.5, b = 0.75, self = this;
    termList.forEach(function (term) {
      var df = self.df[term] || 0;
      if (!df) return;
      var w = weights[term];
      var idf = Math.log(1 + (self.N - df + 0.5) / (df + 0.5));
      (self.postings[term] || []).forEach(function (pair) {
        var di = pair[0], tf = pair[1], d = self.docs[di], dl = d._len;
        var denom = tf + k1 * (1 - b + b * dl / (self.avgLen || 1));
        var s = idf * (tf * (k1 + 1)) / (denom || 1);
        if (d._title && d._title[term]) s += idf * TITLE_BOOST;
        scores[di] = (scores[di] || 0) + w * s;
      });
    });
    return Object.keys(scores)
      .map(function (di) { return [+di, scores[di]]; })
      .sort(function (a, b) { return b[1] - a[1]; })
      .slice(0, top);
  };

  // ─── фразы игроков (search_hints.js, 12.12.2026) ───
  // «Наставил ствол на кассира» и «Разбой» не имеют ни одного общего слова, и поиск по
  // словам такую статью не находил (набор B: 21 % в восьмёрке). К каждому названию статьи УК
  // заранее написано по 8 фраз, какими это говорят в игре (с 12.12.2026 — и к дорожному и административному); они ищутся отдельным BM25, и
  // его место складывается с местом обычного поиска. Название сверяется похожестью
  // (Жаккар ≥ 0.6): у серверов одни и те же статьи названы чуть по-разному. Новой статьи в
  // словаре нет — она ищется по-старому.
  var HINT_W = 0.8, HINT_KEEP = 2, HINT_SIM = 0.6, HINT_TOP = 30, HINT_FADE = 1.6, HINT_EDGE = 1, HINT_POW = 2, HINT_HEAD = 10, HINT_MORE = 1.6;
  // У каждого кодекса свой словарь (те же — SETS в tools/gen-hints.js): названия «Оскорбление» и
  // «Клевета» есть и в УК, и в административном, а говорят о них по-разному. Третье — вес: на
  // равных дорожные фразы («газанул», «подрезал») задвигали УК; 0.7 выбран по наборам A и C.
  var HINT_SETS = [
    ["ProtocolHints", function (d) { return String(d.code_short || "").toUpperCase() === "УК"; }, 1],
    ["ProtocolHintsRoad", function (d) { return /дорожн/i.test(d.code_title || ""); }, 0.7],
    ["ProtocolHintsAdm", function (d) { return /административн/i.test(d.code_title || "") && !/процессуальн|уголовн/i.test(d.code_title || ""); }, 0.7],
    ["ProtocolHintsProc", function (d) { return /процессуальн/i.test(d.code_title || ""); }, 0.7]   // темы, proc_hints.js
  ];
  var _hintDicts = {};
  function hintTitle(t) {
    return String(t || "").replace(/[★]+/g, "").replace(/^(\s*(\([^)]{1,30}\)|\[[^\]]{1,40}\]|\*+|[.\/])\s*)+/, "").replace(/\s+/g, " ").trim().toLowerCase();
  }
  function uniqStems(t) { var o = {}; tokenize(t).forEach(function (x) { if (x) o[x] = 1; }); return Object.keys(o); }
  function hintDict(name) {
    var src = typeof window !== "undefined" && window[name];
    if (_hintDicts[name] && _hintDicts[name].src === src) return _hintDicts[name];
    var d = { src: src, by: {}, list: [], inv: {}, memo: {} };
    if (Array.isArray(src)) d.list = d.themes = src.map(function (x) { return { re: x[0], text: x[1], tf: null, key: x[0].source }; });
    else
    Object.keys(src || {}).forEach(function (t, i) {
      var e = { n: 0, tf: null, text: src[t], i: i, key: t }, st = uniqStems(t);
      e.n = st.length; d.by[t] = e; d.list.push(e);
      st.forEach(function (x) { (d.inv[x] = d.inv[x] || []).push(i); });
    });
    _hintDicts[name] = d;
    return d;
  }
  function hintFor(d, title) {
    var t = hintTitle(title);
    if (d.by[t]) return d.by[t];
    if (t in d.memo) return d.memo[t];
    if (d.themes) return (d.memo[t] = d.themes.filter(function (x) { return x.re.test(t.slice(0, 200)); })[0] || null);
    var st = uniqStems(t), common = {}, best = null, bs = 0;
    st.forEach(function (x) { (d.inv[x] || []).forEach(function (i) { common[i] = (common[i] || 0) + 1; }); });
    Object.keys(common).forEach(function (i) {
      var e = d.list[i], j = common[i] / (st.length + e.n - common[i]);
      if (j > bs) { bs = j; best = e; }
    });
    return (d.memo[t] = bs >= HINT_SIM ? best : null);
  }
  ServerIndex.prototype._hints = function () {
    if (this._hintIdx) return this._hintIdx;
    var docs = [], df = {}, total = 0;
    this.docs.forEach(function (d) {
      if (!d.num || String(d.code_id || "").indexOf("rules:") === 0) return;
      var set = HINT_SETS.filter(function (x) { return x[1](d); })[0];
      var D = set && hintDict(set[0]), e = D && D.list.length ? hintFor(D, d.title) : null;
      if (!e) return;
      if (!e.tf) { e.tf = {}; e.len = 0; tokenize(e.text).forEach(function (x) { if (x) { e.tf[x] = (e.tf[x] || 0) + 1; e.len++; } }); }
      docs.push({ di: d._i, w: set[2], tf: e.tf, len: e.len }); total += e.len;
      Object.keys(e.tf).forEach(function (x) { df[x] = (df[x] || 0) + 1; });
    });
    return (this._hintIdx = { docs: docs, df: df, avg: docs.length ? total / docs.length : 1 });
  };
  // Запрос словами закона («порядок задержания», «применение огнестрельного оружия») и так
  // совпал с названием — фразы игроков его только сбивают. Какая доля запроса (по редкости
  // слов) стоит в названии одной из первых статей обычного поиска: 1 — весь запрос.
  ServerIndex.prototype._titleCover = function (query, first) {
    var self = this, total = 0, best = 0, qs = uniqStems(query).map(function (t) {
      var df = self.df[t] || 0, w = Math.log(1 + (self.N - df + 0.5) / (df + 0.5));
      total += w; return [t, w];
    });
    first.forEach(function (o) {
      var ti = self.docs[o[0]]._title || {}, c = 0;
      qs.forEach(function (x) { if (ti[x[0]]) c += x[1]; });
      if (c > best) best = c;
    });
    return total ? best / total : 0;
  };
  // Кто точнее знает слова вопроса — фраза игрока или сам текст закона. Фразы написаны только
  // к УК: «припарковался на тротуаре» зацепило в них одно «тротуаре», а статья дорожного кодекса
  // содержит оба слова — и уходила из пятёрки (12.12.2026). 1 — фраза не хуже текста, меньше — слабее.
  // Фраза знает слов больше, чем текст, — вес выше, до HINT_MORE: «матерится на всю улицу»
  // цепляло в законах «всю» и «улицу», и случайные статьи стояли выше верной.
  ServerIndex.prototype._hintTrust = function (query, first, hintDi) {
    var self = this, H = this._hints(), tf = {}, hc = 0, pc = 0;
    H.docs.forEach(function (d) { if (d.di === hintDi) tf = d.tf; });
    var qs = uniqStems(query).map(function (t) {
      var df = self.df[t] || 0;
      return [t, Math.log(1 + (self.N - df + 0.5) / (df + 0.5))];
    });
    qs.forEach(function (x) { if (tf[x[0]]) hc += x[1]; });
    var by = {};
    first.forEach(function (o) { by[o[0]] = 0; });
    qs.forEach(function (x) {
      (self.postings[x[0]] || []).forEach(function (p) { if (p[0] in by) by[p[0]] += x[1]; });
    });
    Object.keys(by).forEach(function (di) { if (by[di] > pc) pc = by[di]; });
    if (hc > pc) return pc ? Math.min(HINT_MORE, hc / pc) : HINT_MORE;
    if (!pc || hc >= pc * HINT_EDGE) return 1;
    return Math.pow(hc / (pc * HINT_EDGE), HINT_POW);
  };
  // [[номер статьи в индексе, сила]], сильные первыми
  ServerIndex.prototype.hintSearch = function (query) {
    var H = this._hints(), N = H.docs.length, qs = uniqStems(query), k1 = 1.2, b = 0.5;
    if (!N) return [];
    return H.docs.map(function (d) {
      var s = 0;
      qs.forEach(function (t) {
        var f = d.tf[t];
        if (f) s += Math.log(1 + (N - H.df[t] + 0.5) / (H.df[t] + 0.5)) * f * (k1 + 1) / (f + k1 * (1 - b + b * d.len / H.avg));
      });
      return [d.di, s * d.w];
    }).filter(function (x) { return x[1] > 0; }).sort(function (a, b) { return b[1] - a[1] || a[0] - b[0]; }).slice(0, HINT_TOP);
  };

  // ─── фразы игроков по смыслу (search_meaning.js, 19.12.2026) ───
  // Фразы выше ищутся по словам: «наставил ствол на кассира» с ними общих слов не имеет. Здесь вопрос сравнивается с
  // теми же фразами (УК, ДК, АК и темы ПК) языковой моделью voice_meaning.js: близость статьи — среднее MEAN_PAIR самых
  // близких её фраз, MEAN_TOP лучших статей сливаются с обычным поиском местами: 1/(MEAN_K + место) от каждого.
  // Все кодексы — одним списком и с равным голосом: смысл одного УК задвигал вопросы о ДК, АК и ПК (набор C 91 → 40 %
  // в пятёрке), вес УК выше — то же, слабее. Подобрано по A, F1, C, G (test/search_bench*.js); отложенные B, F2, D, E —
  // B 72 → 92 %, E 86 → 94 % в восьмёрке. Нет модели или файла — поиск как раньше (с ними запрос +~20 мс: перевод
  // вопроса в числа). Только в searchBalanced от MEAN_MIN законов: там, где выдачу видит человек или ИИ.
  var MEAN_W = 1, MEAN_K = 20, MEAN_TOP = 40, MEAN_PAIR = 2, MEAN_MIN = 6;
  function meaningApi() { var m = typeof window !== "undefined" && window.SearchMeaning; return m && m.ready() ? m : null; }
  ServerIndex.prototype._meanIdx = function (SM) {
    if (this._meanFor === SM && this._meanList) return this._meanList;
    var list = [];
    this.docs.forEach(function (d) {
      if (!d.num || String(d.code_id || "").indexOf("rules:") === 0) return;
      var set = HINT_SETS.filter(function (x) { return x[1](d); })[0];
      var D = set && hintDict(set[0]), e = D && D.list.length ? hintFor(D, d.title) : null;
      var r = e && SM.rows(set[0], e.key, e.text);
      if (r) list.push({ di: d._i, at: r[0], n: r[1] });
    });
    this._meanFor = SM;
    return (this._meanList = list);
  };
  // [[номер статьи в индексе, близость]], близкие первыми; [] — нет модели
  ServerIndex.prototype.meaningSearch = function (query) {
    var SM = meaningApi(), v = SM && SM.vector(query);
    if (!v) return [];
    return this._meanIdx(SM).map(function (x) {
      var best = [];
      for (var i = 0; i < x.n; i++) best.push(SM.dot(x.at + i, v));
      best.sort(function (a, b) { return b - a; });
      var k = Math.min(MEAN_PAIR, best.length), s = 0;
      for (i = 0; i < k; i++) s += best[i];
      return [x.di, s / k];
    }).sort(function (a, b) { return b[1] - a[1] || a[0] - b[0]; }).slice(0, MEAN_TOP);
  };
  // Законы обычного поиска (уже по порядку) + смысл → новый порядок. Статья, которую нашёл только смысл, — в layers.meaning
  ServerIndex.prototype._meanFuse = function (query, laws) {
    var mean = this.meaningSearch(query);
    if (!mean.length) return laws;
    var self = this, by = {}, out = [];
    laws.forEach(function (h, i) { var e = { h: h, s: 1 / (MEAN_K + i + 1), i: i }; by[h.doc._i] = e; out.push(e); });
    mean.forEach(function (m, r) {
      var e = by[m[0]], near = Math.round(m[1] * 1e3) / 1e3;
      if (!e) { e = by[m[0]] = { h: { doc: self.docs[m[0]], score: 0, layers: { meaning: near } }, s: 0, i: 1e9 }; out.push(e); }
      else e.h.layers = Object.assign({}, e.h.layers, { meaning: near });
      e.s += MEAN_W / (MEAN_K + r + 1);
    });
    return out.sort(function (a, b) { return b.s - a.s || a.i - b.i; }).map(function (e) { return e.h; });
  };

  // слияние (exact доминирует, bm25 доранжирует по силе)
  // opts.hints === false — без фраз игроков (вопрос о порядке, определении, правилах)
  ServerIndex.prototype.search = function (query, top, opts) {
    top = top || 10;
    var exactHits = this.exact(query);
    var bmHits = this.bm25(query);
    var sig = query.match(/(?:ст\.?|стать[яеи])?\s*(\d+\.\d+(?:\.\d+)?)/i);

    var order = [], seen = {};
    if (sig) {
      exactHits.filter(function (h) { return h[1] >= 100; })
        .sort(function (a, b) { return b[1] - a[1]; })
        .forEach(function (h) {
          if (!seen[h[0]]) { seen[h[0]] = 1; order.push([h[0], { exact: 100 }, 1.0]); }
        });
    }
    var fused = {}, raw = {};
    var otherExact = exactHits.filter(function (h) { return !seen[h[0]] && h[1] < 100; });
    otherExact.sort(function (a, b) { return b[1] - a[1]; })
      .forEach(function (h, r) {
        fused[h[0]] = (fused[h[0]] || 0) + 1.5 / (60 + r);
        (raw[h[0]] = raw[h[0]] || {}).exact = h[1];
      });
    var maxBm = bmHits.length ? bmHits[0][1] : 1;
    bmHits.forEach(function (h, r) {
      fused[h[0]] = (fused[h[0]] || 0) + 1.0 / (60 + r) + 0.02 * (h[1] / (maxBm || 1));
      (raw[h[0]] = raw[h[0]] || {}).bm25 = Math.round(h[1] * 100) / 100;
    });
    Object.keys(fused).map(function (di) { return [+di, fused[di]]; })
      .sort(function (a, b) { return b[1] - a[1]; })
      .forEach(function (p) {
        if (!seen[p[0]]) { seen[p[0]] = 1; order.push([p[0], raw[p[0]], p[1]]); }
      });

    var out = [], self = this;
    // фразы игроков — только к словам: назван номер статьи — он и нужен
    var hints = (opts && opts.hints === false) || /\d\.\d/.test(query) ? [] : this.hintSearch(query);
    if (hints.length) {
      order = order.slice(0, top);
      var at = {};
      order.forEach(function (o, i) { at[o[0]] = i; o[3] = i; });   // o[3] — место в обычном поиске
      var w = HINT_W * Math.min(1, HINT_FADE * (1 - this._titleCover(query, order.slice(0, 5))));
      var trust = this._hintTrust(query, order.slice(0, 5), hints[0][0]);
      hints.forEach(function (h, r) {
        var add = w * (1 / (60 + r) + 0.02 * h[1] / hints[0][1]);
        var o = at[h[0]] != null ? order[at[h[0]]] : null;
        if (!o) order.push(o = [h[0], { hint: 1 }, 0]);
        o[4] = o[2] + add * Math.max(1, trust);          // с полным весом фраз — для хвоста
        o[2] += add * trust;
      });
      // Верх — с оглядкой на то, кто точнее (_hintTrust); хвост, который читает ИИ, — с полным
      // весом: с осторожным и там набор B терял в тридцатке 6 пунктов.
      order.sort(function (a, b) { return b[2] - a[2]; });
      if (trust < 1) order = order.slice(0, HINT_HEAD).concat(order.slice(HINT_HEAD).sort(function (a, b) {
        return (b[4] || b[2]) - (a[4] || a[2]);
      }));
    }
    order.slice(0, top).forEach(function (o) {
      var d = self.docs[o[0]], hit = { doc: d, score: Math.round(o[2] * 1e4) / 1e4, layers: o[1] };
      if (o[3] != null) hit.was = o[3];
      out.push(hit);
    });
    return out;
  };

  // Поиск с раздельными квотами для законов и правил проекта.
  //
  // Зачем. Приложение держит в одном индексе и кодексы, и правила проекта
  // (ПОП, ОПП и прочие). Правила короткие и написаны бытовым языком, поэтому
  // на живом запросе вроде «угон» они уверенно перебивают кодекс: в контекст
  // уходили пять пунктов про ограбление авто и погоню, а Уголовный кодекс
  // не попадал вовсе — модель честно отвечала «точной статьи в базе нет»,
  // хотя статья есть.
  //
  // Квоты решают это без подкрутки весов: законам гарантирована своя доля,
  // правилам — своя. Ключи наборов приложение задаёт как 'law:{id}' и
  // 'rules:{id}'; всё, что не помечено rules:, считается законом.
  // Разнообразие верха выдачи. Закон об оружии пишет «хранение, ношение»
  // почти в каждой статье, и на запрос «ношение оружия без лицензии» его
  // разрешительные статьи занимали всю восьмёрку (Орландо: УК 12.8 — 24-е
  // место, Даллас: «нелегальный ствол» → УК 12.8 — 13-е). Восьмёрка — это
  // всё, что видит оверлей, поэтому в ней не больше DOC_CAP статей одного
  // документа; остальные сдвигаются ниже, но не пропадают. Точное попадание
  // по номеру («ст. 10.3») ограничение не трогает. Предел подобран наборами
  // (31.10.2026): 4 — 100 %/100 % на Орландо и Далласе; 3 выбивает «разбил
  // чужую машину» — самому УК в восьмёрке нужны четыре места; 2 — хуже обоих.
  var DOC_CAP = 4, DOC_CAP_TOP = 8;
  function diversify(hits) {
    var top = [], later = [], per = {};
    hits.forEach(function (h) {
      var id = h.doc.code_id || "";
      var exact = h.layers && h.layers.exact >= 100;
      if (top.length < DOC_CAP_TOP && (exact || (per[id] || 0) < DOC_CAP)) {
        top.push(h); per[id] = (per[id] || 0) + 1;
      } else later.push(h);
    });
    return top.concat(later);
  }

  // Два первых закона обычного поиска остаются в восьмёрке (и в квоте), даже если фразы
  // игроков подняли выше другие статьи: «повторное преступление» → «Рецидив преступлений».
  function keepFirst(hits, quota) {
    var lim = Math.min(8, quota);
    if (lim < 6) return hits;
    var first = hits.filter(function (h) { return h.was != null; }).sort(function (a, b) { return a.was - b.was; }).slice(0, HINT_KEEP);
    first.reverse().forEach(function (h) {
      var i = hits.indexOf(h);
      if (i >= lim) { hits.splice(i, 1); hits.splice(lim - 1, 0, h); }
    });
    return hits;
  }

  ServerIndex.prototype.searchBalanced = function (query, quotaLaws, quotaRules, opts) {
    quotaLaws = quotaLaws || 24; quotaRules = quotaRules || 6;
    var pool = this.search(query, (quotaLaws + quotaRules) * 3, opts);
    var laws = [], rules = [];
    var lawPool = keepFirst(diversify(pool.filter(function (h) {
      return String(h.doc.code_id || "").indexOf("rules:") !== 0;
    })), quotaLaws);
    // по смыслу — к словам; назван номер статьи или вопрос о порядке и правилах (hints: false) — нет
    if (quotaLaws >= MEAN_MIN && !(opts && (opts.hints === false || opts.meaning === false)) && !/\d\.\d/.test(query)) lawPool = this._meanFuse(query, lawPool);
    lawPool.concat(pool.filter(function (h) {
      return String(h.doc.code_id || "").indexOf("rules:") === 0;
    })).forEach(function (h) {
      var isRule = String(h.doc.code_id || "").indexOf("rules:") === 0;
      if (isRule) { if (rules.length < quotaRules) rules.push(h); }
      else if (laws.length < quotaLaws) laws.push(h);
    });
    // Недобор в одной корзине отдаём другой — пустых мест не оставляем.
    if (laws.length < quotaLaws) {
      pool.forEach(function (h) {
        if (laws.length + rules.length >= quotaLaws + quotaRules) return;
        if (String(h.doc.code_id || "").indexOf("rules:") === 0 && rules.indexOf(h) < 0) rules.push(h);
      });
    }
    return laws.concat(rules);
  };

  // ─── оркестратор: перевод → поиск → разбор ───
  var EXPAND_SYSTEM =
    "Ты помогаешь искать статьи в законах ролевого проекта. Игрок описывает " +
    "ситуацию бытовыми словами. Преврати это в набор ЮРИДИЧЕСКИХ терминов для " +
    "поиска, ничего не додумывая о наказании.\n" +
    'Верни ТОЛЬКО JSON: {"terms":["термин1",...],"offenses":["деяние1",...]}\n' +
    "termы — формулировки из кодексов (например «неповиновение сотруднику " +
    "полиции», «оставление места ДТП»). Не придумывай статьи и сроки.";

  var ANALYZE_SYSTEM =
    "Ты — помощник по законам ролевого проекта. Тебе дают ситуацию и НАБОР " +
    "НАЙДЕННЫХ СТАТЕЙ. Отвечай СТРОГО по ним.\n" +
    "ПРАВИЛА:\n" +
    "1. Используй ТОЛЬКО статьи из списка. Если подходящей нет — так и скажи.\n" +
    "2. Каждый вывод — со ссылкой на номер статьи из списка.\n" +
    "3. Не выдумывай сроки и суммы — бери из текста статей.\n" +
    "4. Не хватает факта — задай уточняющий вопрос, если ответ от него зависит.\n" +
    "Структура: применимые статьи и почему; наказание по каждой; что " +
    "смягчает/отягчает; чего не хватает.";

  function parseJSON(raw) {
    var s = String(raw).trim().replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
    var i = s.indexOf("{"), j = s.lastIndexOf("}");
    if (i < 0 || j < 0) throw new Error("нет JSON");
    return JSON.parse(s.slice(i, j + 1));
  }

  function formatArticles(found) {
    return found.map(function (r) {
      var d = r.doc;
      var head = d.num ? "[" + d.code_short + " ст." + d.num + (d.chTag ? " (" + d.chTag + ")" : "") + "] " + d.title
        : "[" + d.code_short + ", " + (d.loc || d.chapter || "") + " — вступление, без номера]";
      var body = (d.parts || []).map(function (p) {
        return p.t ? "    " + (p.n || "") + ": " + p.t : "";
      }).filter(Boolean).join("\n");
      return body ? head + "\n" + body : head;
    }).join("\n");
  }

  function Assistant(index, llm) {
    this.index = index;
    this.llm = llm;         // async (system, user) -> text
  }

  Assistant.prototype.expandQuery = async function (query) {
    if (!this.llm) return { terms: [query], offenses: [], raw: query };
    try {
      var out = await this.llm(EXPAND_SYSTEM, query);
      var data = parseJSON(out);
      return { terms: (data.terms && data.terms.length ? data.terms : [query]),
               offenses: data.offenses || [], raw: query };
    } catch (e) {
      return { terms: [query], offenses: [], raw: query };
    }
  };

  Assistant.prototype.retrieve = function (expanded, top) {
    top = top || 8;
    var acc = {}, self = this;
    function add(r, weight) {
      // у вступления главы (поле intro) номера нет — различаем по главе
      // у вступления номера нет, а номер бывает повторён по главам — различаем по главе
      var key = r.doc.code_id + ":" + (r.doc.num || "intro") + "@" + (r.doc.loc || r.doc.chapter);
      var bm = r.layers.bm25 || 0, ex = r.layers.exact || 0;
      var s = r.score + 0.001 * bm + 0.01 * ex;
      if (acc[key]) {
        acc[key].score += s;
        if (bm > (acc[key].r.layers.bm25 || 0)) acc[key].r = r;
      } else acc[key] = { r: r, score: s };
    }
    self.index.search(expanded.raw, top).forEach(function (r) { add(r); });
    (expanded.terms || []).forEach(function (term) {
      self.index.search(term, top).forEach(function (r) { add(r); });
    });
    return Object.keys(acc).map(function (k) { return acc[k]; })
      .sort(function (a, b) { return b.score - a.score; })
      .slice(0, top)
      .map(function (it) {
        var r = it.r; r.score = Math.round(it.score * 1e4) / 1e4; return r;
      });
  };

  Assistant.prototype.analyze = async function (query, found) {
    if (!this.llm) return { answer: null, found: found };
    var context = formatArticles(found);
    var user = "СИТУАЦИЯ:\n" + query + "\n\nНАЙДЕННЫЕ СТАТЬИ:\n" + context;
    var answer = await this.llm(ANALYZE_SYSTEM, user);
    var cited = {};
    (answer.match(/ст\.?\s*(\d+(?:\.\d+)*)/gi) || []).forEach(function (m) {
      var n = m.replace(/[^\d.]/g, ""); if (n) cited[n] = 1;
    });
    var avail = {};
    found.forEach(function (r) { avail[r.doc.num] = 1; });
    var invented = Object.keys(cited).filter(function (c) { return !avail[c]; });
    return { answer: answer, cited: Object.keys(cited), invented: invented,
             found: found };
  };

  Assistant.prototype.ask = async function (query, top) {
    var expanded = await this.expandQuery(query);
    var found = this.retrieve(expanded, top);
    var result = await this.analyze(query, found);
    result.expanded = expanded;
    return result;
  };

  // ─── путь запроса: оглавление → главы → ответ (03.11.2026) ───
  //
  // Раньше модель видела только то, что подобрал поиск по словам: 30 статей
  // (8 у оверлея) из 1300–1700. Поиск слов не понимает, и промахивался он
  // именно на живых вопросах: «напал на сотрудника» уводил в закон о ФРБ, где
  // слово «сотрудник» в каждой статье; «что такое субъект» и «порядок
  // задержания» не находились вовсе. Модель могла бы ответить, но до нужной
  // статьи её не допускали. Замер по 19 серверам: 83 % у оверлея, 89 % у чата.
  //
  // Теперь как человек с книгой: сначала оглавление. Модель получает список
  // законов с главами, говорит, что это за вопрос (статья, определение,
  // порядок, правила, общий) и какие главы читать, — и уже из этих глав
  // берутся статьи. Поиск по словам остаётся страховкой: если план не пришёл
  // или указал мимо, сильные совпадения всё равно попадают в подборку.
  //
  // Предел воркера — около 24 тыс. символов на запрос (system + user, больше —
  // HTTP 413), поэтому оглавление само ужимается до TOC_MAX.

  function cleanTitle(t, max) {
    var s = String(t || "").replace(/★+/g, "").replace(/\((?:F|M|R|N\/S|F\/R)\)/g, "")
      .replace(/\[[^\]]*\]/g, "").replace(/[«»"“”„]/g, "")
      .replace(/^\s*(?:глава|раздел|часть)\s+[IVXLCDM\d]+\.?\s*[-–—.:]?\s*/i, "")
      // пробел перед «в» обязателен: без него «в» бралась от «ордеров штата…» — «О системе ордеро» (16.12.2026)
      .replace(/(?:\s+(?:в|на\s+территории))?\s+штат[аеу]?\s+(?:San[\s-]*Andreas|Сан[\s-]*Андреас)/gi, "")
      .replace(/\s+/g, " ").trim();
    // ЗАГЛАВНЫЕ ЦЕЛИКОМ — в обычные: короче для модели и не кричит
    if (s && s === s.toUpperCase() && /[А-ЯЁA-Z]{4}/.test(s)) s = s.charAt(0) + s.slice(1).toLowerCase();
    if (max && s.length > max) s = s.slice(0, max - 1).replace(/[\s,;:.—-]+\S*$/, "") + "…";
    return s;
  }
  function isRuleCode(cid) { return String(cid || "").indexOf("rules:") === 0; }

  // Документ из 1–3 глав выбирается целиком, по своей метке («ЗСОШ»); у
  // больших — метки глав «УК/17». Метки — короткие коды документов, к ним
  // модель привыкла по ответам; повтор кода получает цифру («ПОБ2»).
  var TOC_CHAP_MIN = 4, TOC_MAX = 15000;
  ServerIndex.prototype.toc = function () {
    if (this._toc) return this._toc;
    var self = this, refs = {}, used = {}, lines = [];
    this.codes.forEach(function (c) {
      var chs = c.chapters.filter(function (ch) { return ch.docs.length; });
      if (!chs.length) return;
      var base = String(c.short || "?").toUpperCase().replace(/\s+/g, ""), label = base, k = 2;
      while (used[label]) label = base + (k++);
      used[label] = 1;
      var all = [];
      chs.forEach(function (ch) { all = all.concat(ch.docs); });
      refs[label] = all;
      var item = { label: label, rule: isRuleCode(c.cid), title: c.title, chs: [] };
      if (chs.length >= TOC_CHAP_MIN) chs.forEach(function (ch, i) {
        refs[label + "/" + (i + 1)] = ch.docs;
        // глава без названия — по первой статье; название повторяется в документе
        // (свод законов: «Глава I. Общие положения» у каждого) — с разделом впереди
        item.chs.push((ch.sec ? ch.sec + " › " : "") + (ch.title || (self.docs[ch.docs[0]] || {}).title || ""));
      });
      lines.push(item);
    });
    function render(chLen) {
      var laws = [], rules = [];
      lines.forEach(function (it) {
        var s = it.label + " — " + cleanTitle(it.title, 64);
        if (it.chs.length) s += ": " + it.chs.map(function (t, i) { return (i + 1) + " " + cleanTitle(t, chLen); }).join("; ");
        (it.rule ? rules : laws).push(s);
      });
      return "ЗАКОНЫ СЕРВЕРА:\n" + laws.join("\n") +
        (rules.length ? "\n\nПРАВИЛА ПРОЕКТА (общие для всех серверов):\n" + rules.join("\n") : "");
    }
    var chLen = 48, text = render(chLen);
    while (text.length > TOC_MAX && chLen > 16) { chLen -= 4; text = render(chLen); }
    this._toc = { text: text, refs: refs };
    return this._toc;
  };

  var KINDS = { qualify: 1, "case": 1, define: 1, procedure: 1, rules: 1, general: 1, chat: 1 };
  var KIND_RU = {
    qualify: "ситуация — какая статья и наказание",
    "case": "сложное дело — разбор по участникам, законность, доказательства",
    define: "определение понятия",
    procedure: "порядок действий, права и обязанности",
    rules: "правила проекта",
    general: "общий вопрос",
    chat: "разговор, не вопрос",
  };
  function parsePlan(raw, toc) {
    var d;
    try { d = parseJSON(raw); } catch (e) { return null; }
    if (!d || typeof d !== "object") return null;
    var kind = KINDS[d.kind] ? d.kind : "qualify";
    var seen = {};
    var read = [].concat(d.read || d.chapters || []).map(function (s) {
      return String(s || "").toUpperCase().replace(/[\s\[\]]/g, "");
    }).filter(function (r) {
      if (!toc.refs[r] || seen[r]) return false;
      seen[r] = 1; return true;
    }).slice(0, kind === "case" ? 10 : 6);
    var terms = [].concat(d.terms || []).filter(function (x) { return typeof x === "string" && x.trim(); })
      .map(function (x) { return x.trim(); }).slice(0, 10);
    return { kind: kind, read: read, terms: terms };
  }

  // Подборка статей для ответа: выбранные моделью главы + поиск по словам.
  // Статьи выбранных глав получают надбавку и идут вперёд; внутри — по силе
  // совпадения с вопросом и терминами. Огромный «документ целиком» (правила
  // на сотню пунктов) надбавку даёт только статьям, где совпало хоть слово,
  // иначе он забил бы подборку пунктами по порядку.
  var CH_BONUS = 0.6, BIG_REF = 30;
  // кодексы с наказанием (для страховки «наказывающая статья в подборке»)
  var PENAL_RE = /уголовн|административн|правонарушен|дорожн/i, PEN_MIN = 0.3;
  // вопрос о значении слова (см. ask: define без этих слов — ситуация)
  // Alt+Q: вопрос о том, КАК носят оружие («за спиной», «в руке», «с лицензией в кобуре»).
  // Только к нему дописывается AI_SYS.carryRule: в общем промпте правило «сверь с условием»
  // приписывало оружие человеку в маске, а его смягчение теряло ограбление (замер 12.12.2026).
  // Назван другой поступок (наставил, ограбил, стрелял, продал) — правило не нужно.
  var CARRY_GUN = /(^|[^а-яё])(оружи|пистолет|ствол|пушк|автомат(а|ом|ы|ами)?(?![а-яё])|винтовк|дробовик|револьвер|ружь|карабин)/i;
  var CARRY_HOW = /за спин|на спин|в рук|на виду|на пояс|за пояс|на плеч|кобур|в сумк|под (курт|одежд|пиджак)|открыт|скрыт|(^|[^а-яё])(нос[ия]|ношу|ношен|ход[ия]|гуля|разгулива|держит|лиценз)/i;
  var CARRY_ACT = /настав|направ|навел|навёл|угрож|напа[лд]|стрел|выстр|ограб|граб|отобр|отня|забрал|уби[лтв]|рани|удар|(?<!мо)бил|прода|купи|торгу|укра|стащ|наш[ёе]л|обыск|изъя|потер/i;
  function carryQuestion(q) {
    q = String(q || "");
    return CARRY_GUN.test(q) && CARRY_HOW.test(q) && !CARRY_ACT.test(q);
  }
  var DEFINE_CUE = /что\s+(так|значит|означа|это|за\s)|кто\s+(так|это|он|она|они)|(это|значит)\s+кто|значени|определени|понят(ие|ия|и[ея])|термин|расшифр|смысл|слов[оа](?![а-яё])/i;
  ServerIndex.prototype.gather = function (question, plan, opts) {
    opts = opts || {};
    var self = this, toc = this.toc();
    var q = String(question || "") + (plan && plan.terms && plan.terms.length ? " " + plan.terms.join(" ") : "");
    var score = {};
    function add(di, s) { score[di] = (score[di] || 0) + s; }
    var bm = this.bm25(q, 600), bmMax = bm.length ? bm[0][1] : 1, bmS = {};
    bm.forEach(function (h) { bmS[h[0]] = h[1] / (bmMax || 1); });
    (plan && plan.read || []).forEach(function (r, ri) {
      var docs = toc.refs[r] || [], big = docs.length > BIG_REF;
      docs.forEach(function (di) {
        if (big && !bmS[di]) return;
        add(di, CH_BONUS - ri * 0.02 + (bmS[di] || 0));
      });
    });
    // фразы игроков — о деяниях: вопросу о порядке, определении или правилах они мешают
    var kind0 = opts.kind || (plan && plan.kind) || "qualify";
    var so = { hints: opts.isCase || kind0 === "qualify" };
    var glob = this.searchBalanced(q, opts.overlay ? 10 : 24, plan && plan.kind === "rules" ? 10 : 5, so);
    // Самые сильные совпадения поиска попадают в подборку всегда, какую бы
    // главу ни выбрала модель: она видит только названия глав и может
    // ошибиться (нападение на полицейского — «против власти» вместо «против
    // порядка управления»). Без этой страховки длинные статьи выбранной главы
    // съедали весь объём, и верная статья со второго места поиска не доходила.
    var sure = opts.overlay ? 4 : 6;
    glob.forEach(function (h, r) {
      var di = h.doc._i;
      var ex = h.layers && h.layers.exact >= 100 ? 3 : 0;
      if (score[di] == null) add(di, (bmS[di] || 0) * 0.9);
      add(di, ex + (r < sure ? 0.8 - r * 0.06 : 0.25 * (1 - r / glob.length)));
    });
    // Сложное дело: условие на тысячи знаков размывает поиск по словам — каждое
    // слово весит мало. Поэтому каждое возможное деяние из плана («уничтожение
    // доказательств», «превышение полномочий»…) ищется отдельно, и его лучшие
    // статьи идут в подборку обязательно; плюс общие нормы любого разбора.
    // (28.11.2026: без этого в дело «Предатель в системе» не попал ни УК, ни
    // презумпция невиновности — модель честно писала «нормы в перечне нет».)
    // Ситуация в чате (qualify) — каждое действие тоже ищется отдельно, лучшая статья по
    // нему — с надбавкой: «угнал, скрылся от копов, ударил одного» — общий поиск отдавал
    // места угону и насилию, и «Уклонение от задержания» не доходило (29.11.2026).
    // Мягче, чем у дела: +1.2 не обходит предел на документ. Alt+Q не трогаем — там 12 мест.
    // Модель-планировщик и сама теряет побег среди других действий (живой план 29.11:
    // «неподчинение», «сопротивление при задержании» — и ни слова об уклонении), поэтому
    // побег, названный в вопросе, добавляется в действия без её участия.
    var acts = plan && plan.kind === "qualify" && plan.terms ? plan.terms.slice() : [];
    if (acts.length && ESCAPE_RE.test(String(question || "")) && !acts.some(function (t) { return /уклон/i.test(t); })) acts.push("уклонение от задержания");
    if (!opts.isCase && !opts.overlay && acts.length > 1) {
      acts.forEach(function (t, ti) {
        var top = self.searchBalanced(t, 2, 0);
        if (top[0]) add(top[0].doc._i, 1.2 - ti * 0.02);
        if (top[1]) add(top[1].doc._i, 0.5 - ti * 0.02);
      });
    }
    if (opts.isCase) {
      var issues = (plan && plan.terms || []).concat(["презумпция невиновности", "недопустимые доказательства"]);
      issues.forEach(function (t, ti) {
        self.searchBalanced(t, 3, 0).forEach(function (h, r) {
          // лучшая статья по деянию — обязательна: +3 обходит и предел на документ
          // (ПК занимал свою треть главами о задержании, и «Презумпция
          // невиновности» ст. 6 не доходила)
          add(h.doc._i, (r === 0 ? 3 : 1.0 - r * 0.15) - ti * 0.01 + (h.layers && h.layers.exact >= 100 ? 3 : 0));
        });
      });
    }
    // Слова самого вопроса — отдельно: термины плана их разбавляют, а в них
    // бывает самое точное («что такое субъект» → «Субъекты задержания»).
    if (plan && plan.terms && plan.terms.length) {
      var own = this.searchBalanced(String(question || ""), 6, 2, so);
      // Верх этого поиска весит как верх основного: слова игрока, совпавшие с
      // названием статьи, — самый надёжный сигнал из всех («порядок
      // задержания» → «Порядок задержания правомочным лицом»).
      own.forEach(function (h, r) { add(h.doc._i, (r < 3 ? 0.8 - r * 0.1 : 0.3 * (1 - r / own.length)) + (h.layers && h.layers.exact >= 100 ? 3 : 0)); });
    }
    // Слова вопроса целиком в названии статьи — надбавка. BM25 штрафует
    // длинные статьи, и «Порядок задержания правомочным лицом» (7 тыс.
    // символов, ПК 17 Орландо) на «какой порядок задержания?» уступала
    // коротким «Порядку ареста». Служебные короткие слова («как», «что»,
    // «такое») не считаются.
    var qs = tokenize(String(question || "")).filter(function (t) { return t.length >= 4; });
    if (qs.length) Object.keys(bmS).forEach(function (k) {
      var d = self.docs[k], hit = 0;
      qs.forEach(function (t) { if (d._title && d._title[t]) hit++; });
      if (hit && (hit === qs.length || hit >= 2)) add(+k, 0.6 * hit / qs.length);
    });
    var ranked = Object.keys(score).map(Number).sort(function (a, b) { return score[b] - score[a] || a - b; });
    var budget = opts.budget || 14000, max = opts.max || 30, out = [], len = 0;
    // Ситуация: статья, которая НАКАЗЫВАЕТ, доходит до модели всегда (02.12.2026).
    // «У гражданина оружие за спиной» — профильный закон (ЗРОО: «разрешается только
    // скрытое ношение», наказания нет) занимал почти всю дюжину Alt+Q, а УК 12.8
    // («Незаконный оборот оружия», ношение — только в тексте части) до неё не доходил:
    // Alt+Q отвечал ЗРОО 25 «наказание не указано». Две лучшие статьи кодексов с
    // наказанием (уголовный, административный, дорожный — по названию, сокращения у
    // серверов разные) по словам игрока и две — по словам вместе с терминами плана
    // ставятся в первую половину подборки; предел на документ их не держит.
    var must = {};
    if (!opts.isCase && (opts.kind || (plan && plan.kind) || "qualify") === "qualify") {
      [String(question || ""), q].forEach(function (text, ti) {
        if (ti && text === String(question || "")) return;
        var hits = ti ? bm : self.bm25(text, 600), top = hits.length ? hits[0][1] : 0, n = 0;
        for (var i = 0; i < hits.length && n < 2; i++) {
          if (hits[i][1] < top * PEN_MIN) break;
          if (!PENAL_RE.test(self.docs[hits[i][0]].code_title || "")) continue;
          must[hits[i][0]] = 1; n++;
        }
      });
      Object.keys(must).map(Number).forEach(function (di, j) {
        var at = ranked.indexOf(di), lim = Math.floor(max / 2) + j;
        if (at >= 0 && at <= lim) return;
        if (at >= 0) ranked.splice(at, 1);
        ranked.splice(Math.min(lim, ranked.length), 0, di);
      });
    }
    var line = opts.ctxLine || defaultCtxLine;
    // Один документ — не больше трети подборки (как DOC_CAP у поиска):
    // профильный закон («об обороте оружия» — «ношение» в каждой статье)
    // иначе занимал её целиком, и УК с наказанием не попадал. Лишние
    // статьи не пропадают, а идут вторым кругом, если останется место.
    var perCap = Math.max(3, Math.ceil(max / 3)), per = {}, later = [];
    var self2 = this;
    function take(d) {
      var s = line(d);
      if (!s) return;
      // длинная статья не вытесняет остальные: первым двум — больше места
      var cap = out.length < 2 ? 4000 : 1800;
      if (s.length > cap) s = s.slice(0, cap) + "…";
      if (len + s.length > budget) return;
      out.push({ doc: d, line: s }); len += s.length + 2;
    }
    ranked.forEach(function (di) {
      if (out.length >= max) return;
      var d = self2.docs[di], id = d.code_id || "";
      if ((per[id] || 0) >= perCap && score[di] < 3 && !must[di]) { later.push(d); return; }
      per[id] = (per[id] || 0) + 1;
      take(d);
    });
    later.forEach(function (d) { if (out.length < max) take(d); });
    return out;
  };
  function defaultCtxLine(d) {
    // вступление главы — без «ст.»: номера нет, и модель не должна его придумать
    if (!d.num) return "[" + String(d.code_short || "").toUpperCase() + ", " + (d.loc || d.chapter || "") +
      " — вступление, без номера] " + (d.parts || []).map(function (p) { return p.t || ""; }).join("\n");
    var kind = isRuleCode(d.code_id) ? "п." : "ст.";
    var body = (d.parts || []).map(function (p) { return (p.n || "") + ": " + (p.t || ""); }).join("\n");
    return "[" + String(d.code_short || "").toUpperCase() + " " + kind + " " + d.num + (d.chTag ? " (" + d.chTag + ")" : "") + "] " + d.title + (body ? "\n" + body : "");
  }

  // Сверка ссылок ответа с базой. Модель могут подвести и память, и спешка:
  // номер, которого в базе нет, не должен выглядеть как настоящий — его
  // применят в сцене не глядя. Проверяются только коды, которые у сервера
  // есть: «УК 10.5», «ПК ст. 17», «ОПП п. 2.1».
  // статьи с номером, стоящие в месте из метки ссылки; точная метка — первой
  // («гл. VII» подходит и к «Глава VII», и к «Глава VII — 2. …» — первая точнее)
  function docsAt(docs, tag) {
    var want = locRef(tag);
    if (!want) return [];
    var k = tagKey(tag), hit = docs.filter(function (d) { return locMatch(d.lc || [chapId(d.chapter), subId(d.chapter), chapName(d.chapter)], want); });
    var exact = hit.filter(function (d) { return d.chTag && tagKey(d.chTag) === k; });
    return exact.concat(hit.filter(function (d) { return exact.indexOf(d) < 0; }));
  }

  ServerIndex.prototype.citeRefs = function (text) {
    var self = this;
    if (!this._shorts) {
      this._shorts = {};
      this.docs.forEach(function (d) {
        var c = String(d.code_short || "").toUpperCase().replace(/\s+/g, "");
        // все статьи с номером: номер бывает повторён по главам (08.12.2026)
        if (c) { var m0 = self._shorts[c] = self._shorts[c] || {}, n0 = String(d.num); (m0[n0] = m0[n0] || []).push(d); }
      });
      // Прежнее сокращение, общее у нескольких документов («КШСА», law_shorts.js): модель
      // берёт его из истории чата, игрок — по привычке. Номер сверяется со всеми тёзками.
      var old = {};
      this.docs.forEach(function (d) {
        if (!d.code_abbr || self._shorts[d.code_abbr]) return;
        var m1 = old[d.code_abbr] = old[d.code_abbr] || {}, n1 = String(d.num); (m1[n1] = m1[n1] || []).push(d);
      });
      Object.keys(old).forEach(function (c) { self._shorts[c] = old[c]; });
    }
    // «ПК ст. 1 (гл. III)» — глава после номера необязательна
    var re = new RegExp("(^|[^А-ЯЁA-Za-zа-яё])([А-ЯЁA-Z][А-ЯЁA-Za-z]{0,5})\\s*(?:ст\\.?|стать[яиюеё]|п\\.?|пункт)?\\s*(\\d+(?:\\.\\d+)*)(?:\\s*" + CH_SRC + ")?", "g");
    var out = [], seen = {}, m;
    var s = String(text || "");
    while ((m = re.exec(s))) {
      var code = m[2].toUpperCase(), num = m[3].replace(/\.$/, ""), chIn = m[4] ? m[4].replace(/\s+/g, " ").trim() : "";
      var nums = self._shorts[code];
      if (!nums) continue;
      var docs = nums[num] || [], doc = docs[0] || null, ok = !!docs.length, ch = "";
      if (chIn && docs.length) {
        var hit = docsAt(docs, chIn)[0];
        if (hit) { doc = hit; ch = hit.chTag || chIn; }
        // номер повторяется, а такого места с ним нет — выдуманная ссылка;
        // номер единственный — статья однозначна, глава лишняя
        else if (docs.length > 1) ok = false;
      }
      var label = code + " " + num + (chIn ? " (" + chIn + ")" : "");
      var key = code + " " + num + "|" + (chIn ? tagKey(chIn) || chIn : "");
      if (seen[key]) continue;
      seen[key] = 1;
      // ch — глава, сверенная с базой (метка «гл. III»); chIn — как написала модель
      out.push({ code: code, num: num, ch: ch, chIn: chIn, label: label, ok: ok, doc: ok ? doc : null });
    }
    return out;
  };

  // Часть статьи после номера («УК ст. 12.8 ч. 3») сверяется с базой (03.12.2026):
  // Alt+Q и чат называют часть, а сверка номеров её не видела — «ч. 5» у статьи из
  // трёх частей выглядела бы правдой. Такой части нет — она убирается из ответа,
  // статья остаётся (лучше без части, чем с выдуманной). У статьи без меток частей
  // («ч. 1» в базе нет) любая названная часть — тоже убирается. Номер повторяется по
  // главам — часть ищется во всех статьях с этим номером.
  ServerIndex.prototype.checkParts = function (text) {
    var self = this;
    if (!this._byNum2) {
      this._byNum2 = {};
      var own = {};
      this.docs.forEach(function (d) { own[String(d.code_short || "").toUpperCase().replace(/\s+/g, "")] = 1; });
      this.docs.forEach(function (d) {
        var c = String(d.code_short || "").toUpperCase().replace(/\s+/g, "");
        [c, d.code_abbr && !own[d.code_abbr] ? d.code_abbr : ""].forEach(function (x) { if (x && d.num) (self._byNum2[x + " " + d.num] = self._byNum2[x + " " + d.num] || []).push(d); });
      });
    }
    var dropped = [];
    // часть — целиком, с точками («ч. 1.2»): иначе из «ч. 3.4» осталось бы «.4» у номера статьи
    // «ПК ст. 1 (гл. III) ч. 2» — глава между номером и частью (08.12.2026)
    var re = new RegExp("(^|[^А-ЯЁA-Za-zа-яё])([А-ЯЁA-Z][А-ЯЁA-Za-z]{0,5})(\\s*(?:ст\\.?|стать[яиюеё]|п\\.?|пункт)?\\s*)(\\d+(?:\\.\\d+)*)((?:\\s*" + CH_NC + ")?)(\\s*,?\\s*(?:ч\\.?|часть)\\s*)(\\d+(?:\\.\\d+)*)(?![\\d.]*\\d)", "g");
    var out = String(text || "").replace(re, function (all, pre, code, mid, num, chg, sep, part) {
      var docs = self._byNum2[code.toUpperCase() + " " + num.replace(/\.$/, "")];
      if (!docs) return all;                   // статьи нет — это дело citeRefs (пометка «нет в базе»)
      // глава названа — часть ищется в статье этой главы
      var chIn = chg ? chg.replace(/^\s*\(\s*|\s*\)\s*$/g, "") : "";
      var inCh = chIn ? docsAt(docs, chIn) : [];
      if (inCh.length) docs = inCh;
      // «ч. 1» есть, если есть метка «ч. 1» или «ч. 1.2»; «ч. 1.2» — только точная метка
      var has = docs.some(function (d) {
        return (d.parts || []).some(function (p) {
          var m = String(p.n || "").match(/^\s*(?:ч\.?|часть)\s*(\d+(?:\.\d+)*)/i);
          if (!m) return false;
          return m[1] === part || m[1].indexOf(part + ".") === 0;
        });
      });
      if (has) return all;
      dropped.push(code.toUpperCase() + " " + num + (chIn ? " (" + chIn + ")" : "") + " ч. " + part);
      return pre + code + mid + num + chg;
    });
    return { text: out, dropped: dropped };
  };

  // «[УК ст. 17.2]» — модель копирует вид подборки; ссылка — без скобок
  function unbracket(text) {
    return String(text || "").replace(UNBR, "$1");
  }

  function withTimeout(p, ms, what) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { rej(new Error(what || "timeout")); }, ms);
      Promise.resolve(p).then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
    });
  }

  // Один вопрос целиком. o: index, llm (system, user) → text, planLlm —
  // модель для плана (по умолчанию та же), sys — промпты {plan, ai, overlay},
  // question, dialog (блок «РАНЕЕ В ДИАЛОГЕ» или ''), prevQ — прошлая
  // реплика игрока для поиска, overlay, ctxLine, cache — память планов.
  var LIMIT = 23000;
  // Сложное дело (kind «case», 28.11.2026): подборка больше, ответ длиннее —
  // воркер пускает такой запрос до 42 тыс. символов (CASE_SIG в server.js).
  // Старый воркер ответит 413 — тогда разбор ужимается до обычного ответа.
  var CASE_LIMIT = 40000;
  async function ask(o) {
    var idx = o.index, toc = idx.toc(), ms = {}, plan = null, t0 = Date.now();
    var dialog = o.dialog || "";
    // Смысл фраз (search_meaning.js) окно берёт при первом вопросе: файл и модель грузятся, пока думает план
    var SMl = typeof window !== "undefined" && window.SearchMeaning, meanWait = SMl && SMl.load ? SMl.load() : null;
    var key = dialog ? null : String(o.question || "").toLowerCase().trim();
    if (key && o.cache && o.cache[key]) plan = o.cache[key];
    else if (o.sys.plan) {
      try {
        // Сложное дело описывают на тысячи знаков — план должен видеть его целиком,
        // а не первые 600 (иначе участники из конца условия не получат своих глав).
        var free = LIMIT - toc.text.length - o.sys.plan.length - 1200;
        var qMax = Math.max(600, Math.min(3000, free));
        var dRoom = Math.max(0, free - qMax);
        var pu = "ОГЛАВЛЕНИЕ\n" + toc.text + "\n\n" + (dRoom ? dialog.slice(-dRoom) : "") +
          "ВОПРОС: " + String(o.question).slice(0, qMax);
        plan = parsePlan(await withTimeout((o.planLlm || o.llm)(o.sys.plan, pu), o.planTimeout || 12000, "план не пришёл"), toc);
        if (plan && key && o.cache) o.cache[key] = plan;
      } catch (e) { plan = null; ms.planErr = String(e && e.message || e); }
    }
    ms.plan = Date.now() - t0;
    if (meanWait) { try { await withTimeout(meanWait, 1500, "смысл не загрузился"); } catch (e) {} }
    var kind = plan ? plan.kind : "qualify";
    // «Определение» — только если о значении слова и спрашивают (02.12.2026): план
    // (5.4 mini) принял «У гражданина оружия за спиной» за define, и Alt+Q ответил
    // справкой «это скрытое ношение, разрешено» вместо статьи с наказанием. Одно-два
    // слова («субъект?», «инициатор задержания») — по-прежнему определение.
    if (kind === "define" && !DEFINE_CUE.test(String(o.question || "")) &&
        String(o.question || "").trim().split(/\s+/).length >= 3) kind = "qualify";
    // плана нет, а условие на полторы тысячи знаков — это дело, а не вопрос
    if (!plan && !o.overlay && String(o.question || "").length > 1500) kind = "case";
    var isCase = kind === "case" && !o.overlay && !!o.sys["case"];
    if (kind === "case" && !isCase) kind = "qualify";   // Alt+Q: дело — как ситуация, коротко
    // окно чата показывает, что идёт долгий разбор дела, а не зависание
    if (o.onKind) { try { o.onKind(isCase ? "case" : kind); } catch (e) {} }
    var picked, user, sys, head;
    function build() {
      sys = o.overlay ? o.sys.overlay : isCase ? o.sys["case"] : o.sys.ai;
      head = dialog + "ТИП ВОПРОСА: " + KIND_RU[kind] + "\nВопрос игрока: " + o.question + "\n\nДоступные статьи:\n";
      // запас — под повторный запрос с исправлением номеров (он длиннее: в нём и ответ)
      var room = Math.max(3000, (isCase ? CASE_LIMIT : LIMIT) - sys.length - head.length - (isCase ? 9000 : 2700));
      picked = kind === "chat" ? [] : idx.gather(o.question + (o.prevQ ? " " + o.prevQ : ""), plan, {
        overlay: !!o.overlay, ctxLine: o.ctxLine, isCase: isCase, kind: kind,
        budget: Math.min(o.overlay ? 9000 : isCase ? 26000 : 15000, room), max: o.overlay ? 12 : isCase ? 45 : 30,
      });
      user = head + (picked.length ? picked.map(function (p) { return p.line; }).join("\n\n")
        : "(статей к этому вопросу не нашлось — ответь по сути; номеров статей не называй)");
      // Alt+Q, «что значит слово»: строка простыми словами в конце (AI_SYS.plainSay)
      if (o.overlay && kind === "define" && o.sys.plainSay) user += "\n\n" + o.sys.plainSay;
      // Alt+Q, «как носит оружие»: сверить с условием разрешающей статьи (AI_SYS.carryRule)
      if (o.overlay && kind === "qualify" && o.sys.carryRule && carryQuestion(o.question)) user += "\n\n" + o.sys.carryRule;
    }
    build();
    var t1 = Date.now(), text = "", err = null;
    var tmo = isCase ? (o.caseTimeout || 120000) : (o.answerTimeout || 45000);
    // Пустой ответ — повтор один раз: у моделей, которые сперва «думают»,
    // такое бывает, и человеку это выглядит как «ИИ не отвечает».
    // Потоком (o.onPartial, чат с 04.12.2026) — только этот ответ: план короткий, а
    // исправление номеров заменит текст целиком. Куски после конца этого вызова (тайм-аут
    // не отменяет запрос) — не показывать: live выключается сразу по выходе из вызова.
    var live = false;
    var stream = o.onPartial ? { onDelta: function (t) {
      if (!live) return;
      if (t && ms.first == null) ms.first = Date.now() - t0;   // первые слова — через столько от вопроса
      try { o.onPartial(unbracket(String(t || ""))); } catch (e) {}
    } } : undefined;
    for (var att = 0; att < 2 && !text; att++) {
      live = !!stream;
      try { text = String(await withTimeout(o.llm(sys, user, stream), tmo, "ИИ не ответил за " + Math.round(tmo / 1000) + " с") || "").trim(); }
      catch (e) {
        // старый воркер не пускает длинный разбор — обычный ответ чата
        if (isCase && /413/.test(String(e && e.message || e))) {
          isCase = false; kind = "qualify"; build(); tmo = o.answerTimeout || 45000; ms.caseShrunk = true; att--; continue;
        }
        err = e; break;
      } finally { live = false; }
    }
    ms.answer = Date.now() - t1;
    if (!text) throw (err || new Error("ИИ вернул пустой ответ"));
    text = unbracket(text);
    // Номер, которого в базе нет («УК 12.8.2» вместо 12.8 ч. 2 или 12.8.1), —
    // одна попытка исправиться: модель видит свой ответ и чужие номера.
    // Не исправилась — номер останется, но с пометкой «нет в базе».
    var cites = idx.citeRefs(text);
    var bad = cites.filter(function (c) { return !c.ok; });
    // исправление повторяет подборку и весь ответ — длинный разбор дела может не влезть
    var fitsFix = sys.length + user.length + text.length + 600 <= (isCase ? CASE_LIMIT + 2000 : LIMIT + 1000);
    if (bad.length && o.fixRefs !== false && fitsFix) {
      var t2 = Date.now();
      try {
        // ближайшие настоящие номера того же кода: «12.8.2» → 12.8, 12.8.1
        var near = [];
        bad.forEach(function (c) {
          picked.forEach(function (p) {
            var d = p.doc, cs = String(d.code_short || "").toUpperCase().replace(/\s+/g, ""), n = String(d.num);
            var stem = c.num.split(".").slice(0, -1).join(".");
            if (cs === c.code && stem && (n === stem || n.indexOf(stem + ".") === 0)) near.push(cs + " " + n + " — " + cleanTitle(d.title, 70));
          });
        });
        var fixed = String(await withTimeout(o.llm(sys, user + "\n\nТВОЙ ОТВЕТ:\n" + text + "\n\nВ ответе номера, которых в списке нет: " +
          bad.map(function (c) { return c.label || (c.code + " " + c.num); }).join(", ") + "." +
          (near.length ? " Похожие номера, которые в списке есть: " + near.slice(0, 6).join("; ") + "." : "") +
          " Часть статьи («ч. 2») — не отдельный номер. Перепиши ответ целиком в том же формате, бери номера только из списка. Подходящей нет — так и скажи."),
          o.answerTimeout || 45000, "исправление не пришло") || "").trim();
        if (fixed) {
          fixed = unbracket(fixed);
          var c2 = idx.citeRefs(fixed);
          if (c2.filter(function (c) { return !c.ok; }).length < bad.length) { text = fixed; cites = c2; }
        }
      } catch (e) {}
      ms.fix = Date.now() - t2;
    }
    var pc = idx.checkParts(text);
    text = pc.text;
    if (pc.dropped.length) ms.badParts = pc.dropped;
    return { text: text, plan: plan, kind: kind, docs: picked.map(function (p) { return p.doc; }),
      cites: cites, ms: ms, user: user };
  }

  // экспорт в глобальную область
  window.ProtocolAI = {
    expandTerms: expandTerms,   // для проверок
    ServerIndex: ServerIndex,
    Assistant: Assistant,
    tokenize: tokenize,
    stem: stem,
    ask: ask,
    parsePlan: parsePlan,
    cleanTitle: cleanTitle,
    KIND_RU: KIND_RU,
    chapId: chapId,
    chapRef: chapRef,
    chapMatch: chapMatch,
    subId: subId,
    secId: secId,
    locRef: locRef,
    locMatch: locMatch,
    tagKey: tagKey,
    tagIn: tagIn,
    lawLocs: lawLocs,
    artLoc: artLoc,
    CH_TAG: CH_TAG,
    defaultCtxLine: defaultCtxLine,
  };
})();

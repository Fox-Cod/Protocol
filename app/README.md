# Protocol — исходный код приложения

Справочник законов серверов Majestic RP с ИИ-помощником и Bodycam — разбором
задержания по звуку. Это код настольного приложения для Windows (Electron).
Готовая программа — на [странице выпусков](https://github.com/Fox-Cod/Protocol/releases);
собирать её самому не нужно, если вы просто играете.

Лицензия — [GPL-3.0](../LICENSE): код можно брать, менять и распространять,
но собранная на его основе программа тоже должна быть открытой под GPL-3.0.

> ⚠️ **Это урезанная версия: серверов автора в ней нет.** Адреса раздачи
> базы, счётчика запусков, прокси ИИ и комнат «Сцены на двоих» пустые, и
> пользоваться серверами автора из своих сборок нельзя. Без своих серверов
> работают законы, поиск, заметки и Bodycam — база встроена. Нет обновления
> базы, ИИ-помощника, «Сцены на двоих» и отправки отчётов автору. Как поднять
> свои — [servers/README.md](../servers/README.md), образцы воркеров там же.

## Что нужно

- Windows 10/11 x64;
- [Node.js](https://nodejs.org) 20 или новее (проверено на 24);
- для Bodycam из исходников — Python 3.14 (см. ниже). Остальное приложение без него работает.

## Запуск и сборка

```bash
cd app
npm install
npm start          # запустить из исходников
npm run dist       # собрать dist/Protocol.exe (portable, один файл, без установщика)
```

Перед `npm run dist` удалите старую папку `dist`. Сборка сама сжимает базу
(`npm run pack-data` → `data/*.br`) и кладёт службу распознавания в
`resources/voice`. electron-builder собирает папку `dist/win-unpacked`, а
`Protocol.exe` из неё делает `tools/build-portable.js` по `tools/portable.nsi`:
распаковка один раз в `%TEMP%\Protocol\<версия>`, дальше запуск за доли секунды.

### ИИ-помощник

Без настройки ИИ выключен, остальное работает. Чтобы включить, нужен **свой**
прокси ИИ — образец и пошаговая инструкция в [servers/README.md](../servers/README.md).
Потом:

1. Скопируйте `ai_config.example.js` в `ai_config.js`.
2. Впишите адрес своего прокси и пароль к нему.

Прокси принимает `POST` с JSON `{system, user, model}` и возвращает
`{text}`. Ключ модели хранится на прокси, в приложение он не попадает.
`ai_config.js` в репозиторий не коммитится.

## Как устроено

| Файл | Что это |
|---|---|
| `main.js` | главный процесс: окна, горячие клавиши, скачивание базы, автообновление, стикеры, окна поверх игры |
| `preload.js` | единственный мост между окнами и главным процессом |
| `lumen.html` | весь интерфейс одним файлом: React 18 + `htm`, без сборщика (не JSX, а шаблонные строки, стиль ES5) |
| `ai_engine.js`, `ai_prompts.js`, `ai_client.js` | путь вопроса к ИИ: оглавление законов → нужные главы + поиск BM25 → ответ → сверка номеров статей с базой |
| `law_loader.js` | загрузка законов: скачанная база из профиля, иначе встроенная `data/` |
| `windows/ai-overlay.html` | быстрый ИИ поверх игры (Alt+Q) |
| `windows/selector.html`, `windows/selector_views.js`, `ui/selector_look.js`, `system/selector.js` | Селектор поверх игры: окно, шесть видов, действия и оформление, поведение |
| `mouse/`, `system/mouse_hold.js`, `system/ptt.js` | помощники на C#: колёсико мыши для Селектора (`protocol_mouse.cs`) и рация, макросы, отпускание клавиши (`protocol_ptt.cs`). `.exe` собираются сами компилятором .NET Framework, который есть в Windows (`tools/build-mouse.js`) |
| `mouse/protocol_eyes.cs`, `system/game_eyes.js`, `bodycam/game_events.js` | «Очевидец» в Bodycam: чат и уведомления игры читает распознавание текста Windows на этом ПК, только во время записи и если включён |
| `windows/selector_pad.js`, `windows/selector_notes.js` | ввод имени и статика прямо в Селекторе (Tab) и «Мои заметки» |
| `system/net_gate.js` | «Полная приватность»: ни одного соединения наружу |
| `system/soft_show.js` | окна поверх игры появляются без мигания |
| `system/macro.js`, `system/clip_keep.js` | макросы: строки в чат игры; буфер обмена возвращается как был |
| `windows/scene-overlay.html`, `windows/scene-cue.html`, `ui/scene_cue.js` | Bodycam поверх игры: окно (по настройке) и строка-подсказка |
| `bodycam/voice_brain.js`, `bodycam/voice_procedure.js` | разбор сцены задержания: этапы, права, сроки, вопросы адвоката — по процессуальному кодексу сервера |
| `bodycam/voice_speech.js`, `bodycam/voice_others.js`, `bodycam/voice_model.js`, `bodycam/voice_meaning.js` | речь своими словами: правила, чужие реплики, обученная модель, близость по смыслу |
| `bodycam/voice_charges.js` | статьи обвинения, названные вслух |
| `bodycam/voice_learn.js` | «научить своей фразе»: фразы хранятся только на этом ПК |
| `bodycam/voice_demo.js` | пример сцены в знакомстве для новичка |
| `voice/` | служба распознавания речи на Python (GigaAM / Whisper, различение голосов) |
| `bodycam/bodycam_install.js`, `bodycam/bodycam-manifest.json` | установка среды распознавания и голосов Voice по кнопке, перенос на другой диск |
| `bodycam/bodycam_rm.js` | удаление моделей в отдельном потоке, чтобы окно не замирало |
| `system/mic_bridge.js`, `windows/mic-bridge.html`, `windows/ptt.html` | Voice: голос персонажа в виртуальный микрофон (VB-Cable) и подсказка о рации |
| `ui/voices/` | образцы готовых голосов Voice |
| `system/update_apply.js` | подмена `Protocol.exe` при автообновлении (с проверкой SHA-256) |
| `windows/sticker.html`, `ui/note_format.js` | заметки поверх экрана и их оформление (очистка HTML) |
| `windows/screen-pick.html`, `system/screen_ocr.js` | «Статья с экрана» (Alt+X): выделить текст на экране → OCR Windows → статьи |
| `bodycam/video_time.js` | тайм-коды Bodycam во времени видео: длительность mp4/mkv из заголовка файла |
| `bodycam/voice_known.js` | знакомые голоса напарников (отпечатки голоса, только на этом ПК) |
| `windows/memo.html`, `laws/memo_data.js`, `laws/common_arts.js` | памятка офицера поверх игры и карточки частых статей |
| `ui/law_edits.js`, `laws/law_text.js` | «Мои правки»: закон одним текстом и обратно в статьи |
| `windows/subs.html`, `subs/` | субтитры игры (Alt+Y) |
| `laws/report_calc.js`, `laws/server_diff.js` | подсчёт срока, залога и штрафа в рапорте; отличия законов двух серверов |
| `search/` | поиск живыми словами: фразы игроков и поиск по смыслу |
| `system/data_sets.js` | какие наборы базы устарели — по отпечаткам SHA-256 |
| `system/safe_write.js` | запись файлов, которая переживает обрыв |
| `system/diag.js` | «Отчёт о проблеме»: сбор сведений и вычистка путей и адресов |
| `ui/color_pick.js` | своё окно выбора цвета |
| `ui/live_bg.js`, `ui/appear.js` | живой фон (WebGL 2, эксперимент) и плавное появление элементов |
| `system/portable_cleanup.js` | уборка старых распаковок быстрого запуска |
| `data/` | встроенная база законов всех серверов (`{server}.json` + `manifest.json`) |
| `vendor/` | React, ReactDOM, htm — подключаются без сборщика |
| `test/` | проверки (см. ниже) |
| `tools/` | сжатие базы, список установки Bodycam и Voice, помощники на C#, сборка portable-`Protocol.exe`, запуск проверок на невидимом рабочем столе (`quiet.js`) |

**Схема базы** — общий контракт приложения и парсера: `parts → chapters →
articles`, статья `{num, title, parts:[{n, t}]}`, `num` — строка.

**Главное правило ИИ:** «статьи нет» лучше правдоподобной выдумки. Каждый номер
статьи в ответе сверяется с базой сервера: чужой номер модель исправляет, а если
не смогла — он зачёркивается.

**Звук Bodycam не покидает компьютер.** Распознавание работает на этом ПК —
на второй дорожке звучат голоса других игроков. В ИИ уходит только текст фактов
сцены, без расшифровки чужой речи.

## Bodycam из исходников

Готовая программа ставит среду распознавания сама, по кнопке во вкладке
Bodycam: встраиваемый Python, пакеты и модели, в
`%LOCALAPPDATA%\Protocol\Voice` или в папку, которую выбрали. Из исходников можно использовать её же
(поставьте Bodycam один раз из собранного `.exe`) или своё окружение:

```bash
py -3.14 -m venv ..\voice-env
..\voice-env\Scripts\python.exe -m pip install -r voice\requirements.txt
set PROTOCOL_VOICE_ENV=1
npm start
```

После правки пакетов окружения пересоберите список установки:
`npm run bodycam-manifest`.

## Проверки

```bash
npm run test:ai          # путь вопроса к ИИ, без сети
npm run test:voice       # разбор сцены задержания
npm run test:update      # подмена exe при автообновлении
npm run test:install     # установка Bodycam
npm run test:overlay     # окно Bodycam поверх игры (Electron)
npm run test:focus       # режим «Фокус игры» (Electron)
npm run test:focusback   # возврат фокуса в игру (Electron)
npm run test:video       # тайм-коды для видео
npm run test:speech      # речь своими словами и фразы-ловушки
npm run test:eyes        # «Очевидец»: чат, уведомления и настройки (Electron)
npm run test:guide       # знакомство с Bodycam (Electron); test:simplepage — вкладка, test:learn — своя фраза
npm run test:subs        # субтитры игры: строки, сетка, статьи в речи
npm run test:memo        # памятка офицера (Electron)
npm run test:report      # срок, залог и штраф в рапорте
npm run test:save        # сохранённое переживает обрыв программы (Electron)
npm run test:data        # свежесть наборов базы
npm run test:portable    # обёртка Protocol.exe и кэш распаковки
npm run test:selector    # Селектор (Electron); test:selviews — шесть видов, test:selset — настройки
npm run test:mouse       # помощник колёсика мыши
npm run test:macro       # макросы в чат
npm run test:lawtext     # закон ↔ текст; test:lawedits — раздел «Мои правки» (Electron)
npm run test:wipe        # копия данных и оба сброса (Electron)
npm run test:privacy     # «Полная приватность» и выключатели сети (Electron)
npm run test:pad         # ввод текста в Селекторе; test:selnotes — «Мои заметки» (Electron)
npm run test:persona     # Voice (Electron); test:persona-mic, test:persona-lines, test:ptt — микрофон, разговор, рация
npm run test:voicesetup  # папка моделей, скачивание, перенос (Electron)
npm test                 # качество поиска статей: эталонные наборы и все 19 серверов
```

Остальные — в `scripts` файла `package.json`. Сначала один раз `npm run pack-data`:
часть проверок читает сжатую базу. Проверки с окнами идут на невидимом
рабочем столе Windows; посмотреть глазами — `SHOW=1`. Настоящих нажатий клавиш и
мыши проверки не посылают.

`test/ai_eval.js` гоняет живые запросы к ИИ: он тратит деньги на прокси и
без `ai_config.js` не запустится. `test:service` проверяет службу
распознавания и ждёт окружение в `..\voice-env`.

## Если делаете свою сборку

GPL это разрешает. Чтобы ваша сборка не путалась с официальной, поменяйте в
`main.js` адрес обновлений `REPO` и адреса своих серверов, а в `package.json` —
`productName`, `appId` и `name`. Подробно, со всеми «почему», — в
[servers/README.md](../servers/README.md), раздел «Своя сборка».

## Чужие материалы

| Что | Лицензия |
|---|---|
| Шрифты Manrope и Unbounded (`windows/fonts/`) | SIL OFL 1.1, тексты рядом |
| Silero TTS — «Быстрый» голос Voice (скачивается по кнопке; образцы `ui/voices/fast_*.ogg`) | CC BY-NC-SA 4.0: **только некоммерческое использование** |
| Qwen3-TTS — «Живой» голос Voice (скачивается по кнопке; образцы `ui/voices/live_*.ogg`) | Apache-2.0 |
| qwentts.cpp — программа, на которой работает «Живой» (скачивается вместе с ним) | MIT |

Модели в репозитории не лежат. Если ваша сборка коммерческая, уберите «Быстрый» голос.

## Автор

Lee Meller · Discord `foxwer_fw`. Ошибки и неточности в законах — в
[Issues](https://github.com/Fox-Cod/Protocol/issues) или в Discord.

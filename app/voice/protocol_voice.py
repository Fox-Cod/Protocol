# -*- coding: utf-8 -*-
"""Служба распознавания речи для «Протокола».

Что это и почему отдельный процесс
----------------------------------
Приложение — Electron, распознавание — Python с моделью на видеокарте.
Связывать их внутри одного процесса нечем, поэтому служба поднимает
крошечный HTTP-сервер на 127.0.0.1 и отдаёт готовые реплики. Наружу
не слушает и без запроса от приложения ничего не делает.

Звук никуда не уходит. Модель работает на этой машине, на диск ничего
не пишется, в сеть не отправляется ни байта. Это не побочный плюс, а
условие: на второй дорожке звучат голоса других игроков, и отправлять
их на чужой сервис было бы нечестно по отношению к ним.

Две дорожки, а не одна
----------------------
  ВЫ      — микрофон. Голос офицера идёт мимо игры и остаётся чистым.
  ВОКРУГ  — то, что звучит в игре: гражданин, адвокат, прокурор.

Разделение не косметическое. Проверка показала, что машинные помехи
(двигатель, сирена, шипение) распознаванию почти не мешают, а ломает
его только чужая речь. На отдельной микрофонной дорожке её нет, поэтому
процедура разбирается надёжно даже посреди галдежа.

Служба НЕ знает законов и ничего не решает. Она отдаёт текст с временем
и оценкой уверенности; кто что нарушил — решает приложение, у которого
есть база текущего сервера. Так логика остаётся там, где её видно.

Запуск вручную (обычно её запускает само приложение):
    python protocol_voice.py --port 8777
"""

import sys
import os
import io
import json
import glob
import time
import queue
import ctypes
import threading
import argparse

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')

# Память (12.12.2026, у игроков слабые ПК). OpenBLAS внутри numpy заранее выделяет буфер
# на каждый поток процессора — почти 500 МБ впустую: тяжёлую математику считает
# onnxruntime, а здесь — пара умножений. Ставить до первого import numpy.
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
# «Полная приватность» Protocol: службе в сеть нельзя (скачать недостающую модель). Меняется и на ходу — POST /net
NET_OFF = [os.environ.get('PROTOCOL_NET_OFF') == '1']


def net_off(on):
    NET_OFF[0] = bool(on)
    os.environ['HF_HUB_OFFLINE'] = '1' if on else '0'
    hc = sys.modules.get('huggingface_hub.constants')   # читает окружение один раз, при загрузке
    if hc is not None:
        hc.HF_HUB_OFFLINE = bool(on)


def ort_quiet(rt):
    """Сборка onnxruntime от Microsoft для Windows пишет телеметрию в журнал Windows — выключить."""
    try:
        rt.disable_telemetry_events()
    except Exception:
        pass



SR = 16000
HERE = os.path.dirname(os.path.abspath(__file__))
# Встраиваемый Python установленного Bodycam (pythonXY._pth) НЕ кладёт папку
# скрипта в sys.path — соседний proc_loopback не находился, и «звук только
# игры» молча откатывался на весь звук ПК (найдено 31.10.2026 на настоящей
# установке). Добавляем сами.
if HERE not in sys.path:
    sys.path.insert(0, HERE)


# ── библиотеки CUDA ─────────────────────────────────────────────────────────
# Ставятся колёсами nvidia-*, но Windows не ищет DLL внутри site-packages сам.
# Мало объявить каталог: CTranslate2 зовёт LoadLibrary из своего кода по одному
# имени, а это в обход объявленных каталогов. Поэтому библиотеки затягиваются
# заранее и по полному пути — тогда поиск по имени находит уже загруженный
# модуль. Порядок важен: cublas зависит от cublasLt.
def _preload_cuda():
    base = None
    for cand in (os.path.join(sys.prefix, 'Lib', 'site-packages', 'nvidia'),
                 os.path.join(sys.prefix, 'lib', 'site-packages', 'nvidia')):
        if os.path.isdir(cand):
            base = cand
            break
    if not base:
        return
    dirs = glob.glob(os.path.join(base, '*', 'bin'))
    for d in dirs:
        try:
            os.add_dll_directory(d)
        except (OSError, AttributeError):
            pass
    os.environ['PATH'] = os.pathsep.join(dirs) + os.pathsep + os.environ.get('PATH', '')
    for pat in ('cublasLt64_*.dll', 'cublas64_*.dll', 'cudnn_ops*.dll', 'cudnn*64_*.dll'):
        for d in dirs:
            for f in sorted(glob.glob(os.path.join(d, pat))):
                try:
                    ctypes.WinDLL(f)
                except OSError:
                    pass


import numpy as np                                    # noqa: E402

_whisper = None


def whisper_class():
    """Whisper и библиотеки CUDA — только когда выбран он: GigaAM считает на процессоре,
    а вместе они занимали ещё 200 МБ памяти и грузились при каждом запуске службы."""
    global _whisper
    if _whisper is None:
        _preload_cuda()
        from faster_whisper import WhisperModel
        _whisper = WhisperModel
    return _whisper


# ── приведение частоты ──────────────────────────────────────────────────────
def _lowpass(x, sr, cut):
    n = 101
    t = np.arange(n) - (n - 1) / 2.0
    h = np.sinc(2 * cut / sr * t) * np.hamming(n)
    return np.convolve(x, h / h.sum(), mode='same').astype(np.float32)


def resample(x, src, dst):
    if src == dst:
        return x.astype(np.float32)
    if dst < src:
        x = _lowpass(x, src, dst * 0.45)
    n = int(round(len(x) * dst / float(src)))
    return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)


# ── нарезка на реплики ──────────────────────────────────────────────────────
class Segmenter:
    """Режет поток на реплики по паузам.

    Модель разбирает законченную фразу заметно лучше, чем кусок, обрезанный
    по таймеру посередине слова. Поэтому границу даёт тишина, а не часы:
    speech → пауза длиннее полусекунды → реплика готова.

    Когда тишины нет (на звуке игры почти всегда: мотор, музыка, сирены, говорят
    без пауз), резать приходится принудительно. Раньше — ровно на десятой секунде,
    посреди слова: на живых записях 55 кусков из 123 кончались так, и зачитывание
    прав выходило двумя обрывками. Теперь (10.11.2026) после SOFT_LEN секунд реплика закрывается на
    первой же заминке — 150 мс заметно тише самой речи, — а без заминок
    на MAX_LEN режется в самом тихом месте последних секунд. Остаток уходит в
    начало следующей реплики, звук не теряется. На тех же записях: обрывов посреди
    фразы 15 → 8, и все оставшиеся — между словами.

    Порог громкости подстраивается под фон сам. Фиксированный порог означал бы,
    что на тихом микрофоне не слышно ничего, а на громком всё подряд считается
    речью, — а настраивать его руками посреди сцены никто не станет.
    """

    FRAME = 480                      # 30 мс
    SILENCE_TAIL = 0.55              # столько тишины закрывает реплику
    MIN_SPEECH = 0.35                # короче — это щелчок, а не слово
    SOFT_LEN = 6.0                   # дольше — закрываем на первой заминке
    MAX_LEN = 13.0                   # дольше нельзя: режем в самом тихом месте
    DIP = 0.35                       # заминка: тише обычного уровня реплики во столько раз
    DIP_FRAMES = 5                   # и не короче 150 мс: короче — смычка согласной внутри слова
    LOOK_BACK = 5.0                  # где искать тихое место для жёсткого разреза
    LIVE_K = 3.0                     # речь — громче фона во столько раз
    LIVE_MIN = 0.006                 # и не тише этого (иначе шорох тишины — «речь»)
    KEEP_K = None                    # уже идёт речь — продолжать, пока громче фона во столько раз
    KEEP_SOFT = None                 # …и только у тихой фразы: её громкие кадры не громче фона во столько раз
    PRE_ROLL = 0.0                   # столько звука до первого громкого кадра — в начало фразы

    def __init__(self):
        self.tail = np.zeros(0, dtype=np.float32)
        self.cur = []
        self.lv = []                 # громкость кадров реплики — для заминок
        self.silence = 0.0
        self.speaking = False
        self.floor = 0.004
        self.t = 0.0
        self.start_t = 0.0
        self.pre = []                # тишина перед фразой: (кадр, громкость)

    def _soft(self):
        """Фраза сама тихая? Громкой держаться дольше незачем: она тянулась бы до чужого ответа."""
        if not self.KEEP_SOFT:
            return True
        lv = sorted(self.lv[-100:])
        return lv[int(0.9 * len(lv))] < self.floor * self.KEEP_SOFT if lv else True

    def push(self, chunk):
        """Отдаёт список готовых реплик (начало, конец, звук)."""
        out = []
        buf = np.concatenate([self.tail, chunk]) if len(self.tail) else chunk
        n = (len(buf) // self.FRAME) * self.FRAME
        self.tail = buf[n:].copy()
        for i in range(0, n, self.FRAME):
            fr = buf[i:i + self.FRAME]
            lvl = float(np.sqrt(np.mean(fr * fr)) + 1e-9)
            dur = self.FRAME / float(SR)
            self.t += dur
            # фон запоминаем медленно и только по тишине
            if not self.speaking:
                self.floor = 0.995 * self.floor + 0.005 * lvl
            k = self.KEEP_K if (self.speaking and self.KEEP_K and self._soft()) else self.LIVE_K
            live = lvl > max(self.floor * k, self.LIVE_MIN)
            if live:
                if not self.speaking:
                    self.speaking = True
                    self.cur = [f for f, _ in self.pre]
                    self.lv = [v for _, v in self.pre]
                    self.start_t = self.t - dur * (len(self.pre) + 1)
                    self.pre = []
                self.silence = 0.0
                self.cur.append(fr)
                self.lv.append(lvl)
            elif self.speaking:
                self.silence += dur
                self.cur.append(fr)
                self.lv.append(lvl)
                if self.silence >= self.SILENCE_TAIL:
                    out.append(self._close())
                    continue
            if not self.speaking:
                if self.PRE_ROLL > 0:
                    self.pre.append((fr, lvl))
                    if len(self.pre) > int(self.PRE_ROLL * SR / self.FRAME):
                        self.pre.pop(0)
                continue
            length = self.t - self.start_t
            if length >= self.SOFT_LEN and len(self.lv) > 40:
                usual = float(np.median(self.lv[-200:]))
                if max(self.lv[-self.DIP_FRAMES:]) < usual * self.DIP:
                    # закрываем целиком: если это начало тишины, её хвост не уйдёт
                    # в модель отдельным пустым куском; если речь продолжится —
                    # следующий громкий кадр начнёт новую реплику
                    out.append(self._close())
                    continue
            if length >= self.MAX_LEN:
                out.append(self._close(self._quietest()))
        return [o for o in out if o]

    def cut(self, at):
        """Закрыть фразу на секунде at от её начала — там сменился голос (субтитры):
        в самом тихом месте рядом, чтобы не разрезать слово. Остальное — новая фраза."""
        if not self.speaking or len(self.lv) < 20:
            return None
        per = self.FRAME / float(SR)
        k, w = int(at / per), int(0.3 / per)
        lo, hi = max(10, k - w), min(len(self.lv) - 5, k + w)
        if hi <= lo:
            return None
        lv = np.convolve(np.asarray(self.lv, dtype=np.float32), np.ones(3, dtype=np.float32) / 3, mode='same')
        return self._close(lo + int(np.argmin(lv[lo:hi])) + 1)

    def _quietest(self):
        """Номер кадра, на котором резать: самое тихое место (150 мс) за LOOK_BACK секунд."""
        lv = np.asarray(self.lv, dtype=np.float32)
        lo = max(1, len(lv) - int(self.LOOK_BACK * SR / self.FRAME))
        smooth = np.convolve(lv, np.ones(5, dtype=np.float32) / 5, mode='same')
        return lo + int(np.argmin(smooth[lo:len(lv) - 2])) + 1

    def _close(self, upto=None):
        """Закрывает реплику. upto — резать посреди речи на этом кадре: остальное
        становится началом следующей реплики."""
        dur = self.FRAME / float(SR)
        frames = self.cur if upto is None else self.cur[:upto]
        rest = [] if upto is None else self.cur[upto:]
        aud = np.concatenate(frames) if frames else np.zeros(0, dtype=np.float32)
        st = self.start_t
        en = self.t if upto is None else st + len(frames) * dur
        if rest:
            self.cur, self.lv = rest, self.lv[upto:]
            self.start_t = en
            self.silence = min(self.silence, len(rest) * dur)
        else:
            self.speaking = False
            self.silence = 0.0
            self.cur, self.lv = [], []
        if (en - st) < self.MIN_SPEECH:
            return None
        return (st, en, aud)


# ── мусор распознавания ─────────────────────────────────────────────────────
# Модель училась в том числе на видео с субтитрами и на тишине, музыке и шуме
# «дописывает» титры: «Субтитры создавал DimaTorzok», «Продолжение следует…».
# Это не речь, и в разбор оно попадать не должно. Список — только то, что
# в живой сцене не говорят; обычное «спасибо» сюда не входит.
import re as _re                                                      # noqa: E402
HALLU = _re.compile(
    r'субтитр|dimatorzok|торзок|редактор[а-я]* субтитр|корректор[а-я]* [а-я]\.|'
    r'продолжение следует|спасибо за просмотр|подпис[а-я]+ на (?:наш )?канал|'
    r'ставьте лайк|amara\.org|^\W*(?:музыка|аплодисменты|смех)\W*$', _re.I)


def is_hallucination(text, seg):
    if HALLU.search(text or ''):
        return True
    # тишина, принятая за речь: модель сама считает, что речи нет,
    # и не уверена в тексте
    try:
        return float(seg.no_speech_prob) > 0.6 and float(seg.avg_logprob) < -1.0
    except Exception:
        return False


# ── кто говорит ─────────────────────────────────────────────────────────────
# На дорожке игры звучат все сразу: задержанный, адвокат, прокурор, напарник.
# Каждой реплике ставится метка голоса (S1, S2…) по «отпечатку голоса» —
# вектору, который модель выдаёт по звуку. Похожий на уже знакомый — тот же
# человек, непохожий — новый. Кто есть кто (адвокат, задержанный) решает
# приложение по смыслу сказанного; служба знает только «голос №2».
#
# Модель — ERes2Net (3D-Speaker, обучена на 200 тыс. голосов), ~40 МБ, на
# процессоре: ~40 мс на фразу, видеокарту у распознавания речи не отнимает.
#
# Выбрана по живой записи задержания (29.10): по фразам, где ясно, кто
# говорит, офицера от задержанного она отличает в 84% пар. Прежняя
# wespeaker ResNet34 на том же звуке давала 50% — наугад: голосовой чат игры
# сжимает звук, и её отпечатки у всех получались одинаковыми, все сливались
# в «Неизвестного 1». TitaNet — 81%, ERes2NetV2 — 85% при вдвое большем весе.
# Установленный Bodycam (4.0) передаёт свой путь — модель лежит в его папке.
SPK_MODEL = os.environ.get('PROTOCOL_SPK_MODEL') or os.path.join(
    HERE, 'models', '3dspeaker_speech_eres2net_base_200k_sv_zh-cn_16k-common.onnx')


class Speakers:
    """Кто говорит: отпечаток голоса реплики → номер голоса сцены.

    Раскладка переделана 14.11.2026 по трём живым записям (29.10, 06.11, 14.11;
    девять человек, реплики с ясным по смыслу говорящим). Что показали замеры:
    - модель сильнее, чем из неё брали: с верными центрами отрезок относится к
      своему человеку в 95–99 % случаев даже при 0.8 с. Терялось в раскладке;
    - один порог 0.40 на всё был главной ошибкой: трёхсекундная реплика НОВОГО
      человека отвергала ближайший чужой голос только в 35 % случаев — и
      вливалась в него, портя центр. Верный порог растёт с длиной реплики
      (0.48 при 0.8 с … 0.60 от 3 с) и ниже для молодого голоса (центр из одной
      реплики шумит: скидка 0.13, из двух — 0.07);
    - длинная реплика сверяется целиком, а не голосованием окон по 1.5 с: целый
      отпечаток в 3 с ошибается в 3 %, окно в 1.5 с при пороге 0.40 — в 35 %;
    - осколки одного человека склеиваются по центрам гораздо раньше, чем при
      прежних 0.76 и «по три уверенных реплики»: центры двух осколков по три
      реплики — 0.82 (худшие 0.73), у разных людей — до 0.62;
    - почти все оставшиеся потери — строки, где говорят двое (см. runs()).
    Мерка — сцены из размеченных отрезков, 22 % строк — склейки двух людей:
    чистота голосов 82.5 → 92.5 %, цельность 82.5 → 90.2 % (утро 14.11 → вечер);
    без склеек — 98 % и 94 %. Скрипты — scratchpad/spk2 сессии (bench.py и др.),
    звук и текст записей удалены.
    """
    # Порог «тот же человек» для реплики 0.8 с и зрелого голоса; всё остальное
    # отсчитывается от него (синтезированные голоса в проверке похожи сильнее
    # живых — там он свой). Подстраивается флагом --spk-thr.
    THR = 0.48
    BASE = 0.48
    THR_LEN = ((0.8, 0.0), (1.5, 0.03), (2.0, 0.06), (3.0, 0.12))   # прибавка по длине звучащей речи, с
    THR_YOUNG = (0.13, 0.07, 0.03, 0.015)                           # скидка голосу из 1, 2, 3, 4 реплик
    MIN_SEC = 1.0          # короче — своего голоса реплика не заводит
    NEW_MIN = 1.0          # с этой длины речи реплика может завести новый голос
    # Не дотянул до порога, но один зрелый голос заметно ближе остальных — это
    # он (шумная реплика знакомого). Центр таким отпечатком не пополняется.
    SOFT_MIN = 0.42
    SOFT_GAP = 0.20
    # Склейка голосов: порог по числу реплик меньшего из двух — одна (и у
    # большего ≥ 3), две, три и больше. Младший вливается в старший, служба
    # сообщает об этом (spkmerge), приложение переподписывает реплики.
    MERGE_AT = (0.60, 0.62, 0.66)
    # Реплика короче секунды (0.6–1 с): свой отпечаток, только среди знакомых и
    # только однозначный (ближе второго на SHORT_GAP); иначе — голос куска.
    # Раньше брала голос всего куска между паузами, а там обычно другой человек.
    SHORT_MIN = 0.6
    SHORT_GAP = 0.08
    # Длинная реплика пополняет центр голоса, только если она однородна: половины
    # похожи друг на друга. Строка с двумя людьми, которую не удалось разрезать,
    # иначе вливалась в центр целиком — и голос становился «похож на всех».
    HOMO = 0.40
    WIN, HOP, WIN_MIN = 1.5, 0.75, 3.0
    # Знакомые голоса (24.11.2026, «Bodycam учится на поправках»): напарник, которого
    # офицер отметил в прошлых сценах, приходит в новую сцену готовым центром и
    # узнаётся с первой реплики. Порог к нему строже на KNOWN_ADD: отпечаток из
    # прошлых сцен снят при другом звуке, а ошибка «незнакомец — напарник» дороже,
    # чем «напарник — неизвестный». Вес — как у голоса из KNOWN_N реплик.
    # Замер на трёх записях (отпечаток — по половине реплик человека, сцена — из
    # другой половины): знакомый узнаётся в 79–96 % его речи; чужая речь подписана
    # знакомым в 0.1–7 % (почти всё — строки, где говорят двое, они целиком уходят
    # одному голосу); знакомый, которого в сцене нет, «появляется» в 0–2.7 %.
    # +0.04 давал до 9 % ложных, +0.10 — узнавание одного человека падало до 52 %.
    KNOWN_ADD = 0.07
    KNOWN_N = 6

    def __init__(self, log, known=None):
        self.ex = None
        self.cent = []     # [сумма векторов, сколько реплик]; влитый в другой голос — None
        self.into = {}     # номер влитого голоса → куда влит
        self.merged = []   # [(кто, в кого)] — ещё не сообщённые приложению
        self.seeds = {}    # номер голоса → id знакомого голоса (из прошлых сцен)
        for k in known or []:
            try:
                v = np.asarray(k.get('vec') or [], dtype=np.float32)
                if v.ndim != 1 or v.size < 16 or not np.isfinite(v).all():
                    continue
                v = v / (np.linalg.norm(v) + 1e-9)
                self.cent.append([v * self.KNOWN_N, self.KNOWN_N])
                self.seeds[len(self.cent) - 1] = str(k.get('id') or '')[:40]
            except Exception:
                continue
        if not os.path.exists(SPK_MODEL):
            log('голоса не различаются: нет модели %s' % os.path.basename(SPK_MODEL))
            return
        try:
            import sherpa_onnx as so
            cfg = so.SpeakerEmbeddingExtractorConfig(model=SPK_MODEL, num_threads=1, provider='cpu')
            self.ex = so.SpeakerEmbeddingExtractor(cfg)
        except Exception as e:
            log('голоса не различаются: %s' % str(e)[:120])

    def embed(self, aud):
        st = self.ex.create_stream()
        st.accept_waveform(SR, aud)
        st.input_finished()
        e = np.asarray(self.ex.compute(st), dtype=np.float32)
        return e / (np.linalg.norm(e) + 1e-9)

    def _sh(self):
        """Сдвиг всех порогов вместе с THR."""
        return self.THR - self.BASE

    def strict(self):
        """«Субтитры игры»: два человека одним цветом хуже, чем один — двумя. Замер на семи
        живых голосах (2–6 в сцене, с шумом): свой голос у 96 % речи против 94 %."""
        self.THR, self.BASE = self.THR + 0.03, self.BASE + 0.03
        self.MERGE_AT = tuple(x + 0.05 for x in self.MERGE_AT)
        return self

    def _thr(self, dur, n):
        """Порог «тот же человек»: dur — секунд речи в реплике, n — реплик в голосе."""
        pts = self.THR_LEN
        if dur <= pts[0][0]:
            t = pts[0][1]
        elif dur >= pts[-1][0]:
            t = pts[-1][1]
        else:
            t = pts[-1][1]
            for (d0, t0), (d1, t1) in zip(pts, pts[1:]):
                if d0 <= dur <= d1:
                    t = t0 + (t1 - t0) * (dur - d0) / (d1 - d0)
                    break
        y = self.THR_YOUNG[n - 1] if 1 <= n <= len(self.THR_YOUNG) else 0.0
        return self.THR + t - y

    def _speech(self, aud):
        """Сколько в куске звучащей речи, с. Пороги рассчитаны на речь без пауз, а
        кусок в 3.5 с с тремя словами и шумом игры — реплика на секунду-полторы:
        по длине куска такие заводили человеку голос-осколок."""
        n = int(0.02 * SR)
        k = len(aud) // n
        if k < 5:
            return len(aud) / SR
        rms = np.sqrt((aud[:k * n].reshape(k, n) ** 2).mean(axis=1) + 1e-12)
        voiced = float((rms > 0.3 * np.percentile(rms, 90)).sum()) * 0.02
        return min(len(aud) / SR, voiced / 0.8)

    def _pure(self, aud):
        """Один ли человек в длинной реплике: первая половина похожа на вторую."""
        if len(aud) < SR * self.WIN_MIN:
            return True
        h = len(aud) // 2
        try:
            return float(self.embed(aud[:h]) @ self.embed(aud[h:])) >= self.HOMO + self._sh()
        except Exception:
            return True

    def _near(self, e, excl=None):
        """Ближайший голос без всяких порогов (или None, если голосов нет)."""
        best, sim = None, -1.0
        ex = self.root(excl) if excl is not None else None
        for i, c in enumerate(self.cent):
            if c is None or i == ex:
                continue
            v = float((c[0] / (np.linalg.norm(c[0]) + 1e-9)) @ e)
            if v > sim:
                best, sim = i, v
        return best, sim

    def _match(self, e, dur=1.5, can_new=True, upd=True, excl=None):
        """Номер голоса для отпечатка и сходство с ним; (None, сходство) — никто
        не подошёл, а новый голос заводить нельзя (can_new) или не из чего
        (dur < NEW_MIN). dur — секунд речи; excl — голос, которым это быть не
        может (сосед по разрезу). Подошедший голос пополняется (upd)."""
        best, bm, bs = -1, -9.0, -1.0
        ex = self.root(excl) if excl is not None else None
        sims = []
        for i, c in enumerate(self.cent):
            if c is None or i == ex:
                continue
            v = float((c[0] / (np.linalg.norm(c[0]) + 1e-9)) @ e)
            sims.append((v, i))
            m = v - self._thr(dur, c[1]) - (self.KNOWN_ADD if i in self.seeds else 0.0)   # свой порог — по зрелости
            if m > bm:
                best, bm, bs = i, m, v
        if best >= 0 and bm >= 0:
            if upd:
                self.cent[best][0] = self.cent[best][0] + e
                self.cent[best][1] += 1
                best = self._merge(best)
            return best, bs
        if len(sims) >= 2:
            sims.sort(reverse=True)
            v1, i1 = sims[0]
            own1 = self.cent[i1][1] - (self.KNOWN_N if i1 in self.seeds else 0)   # знакомый — только строгим порогом
            if own1 >= 3 and v1 >= self.SOFT_MIN + self._sh() and v1 - sims[1][0] >= self.SOFT_GAP:
                return i1, v1
        if can_new and dur >= self.NEW_MIN:
            self.cent.append([e.copy(), 1])
            return len(self.cent) - 1, bs
        return None, bs

    def root(self, i):
        while i in self.into:
            i = self.into[i]
        return i

    def _merge(self, i):
        """Голос i только что пополнился: не тот же ли это человек, что другой
        голос? Возвращает номер, под которым голос живёт дальше."""
        ci = self.cent[i][0] / (np.linalg.norm(self.cent[i][0]) + 1e-9)
        ni = self.cent[i][1]
        for j, c in enumerate(self.cent):
            if c is None or j == i:
                continue
            k, m = min(ni, c[1]), max(ni, c[1])
            if k >= 3:
                thr = self.MERGE_AT[2]
            elif k == 2:
                thr = self.MERGE_AT[1]
            elif m >= 3:
                thr = self.MERGE_AT[0]
            else:
                continue                        # два голоса по одной реплике: центры слишком шумят
            if i in self.seeds or j in self.seeds:
                thr += self.KNOWN_ADD                 # к знакомому голосу — строже, как и при узнавании
            if float(ci @ (c[0] / (np.linalg.norm(c[0]) + 1e-9))) >= thr + self._sh():
                keep, drop = min(i, j), max(i, j)        # остаётся тот, что появился раньше
                self.cent[keep] = [self.cent[keep][0] + self.cent[drop][0], self.cent[keep][1] + self.cent[drop][1]]
                self.cent[drop] = None
                self.into[drop] = keep
                self.merged.append((drop, keep))
                return self._merge(keep)
        return i

    def known_map(self):
        """Какие голоса сцены — знакомые: {'S1': 'k3'} (номер голоса → id)."""
        return {'S%d' % (i + 1): kid for i, kid in self.seeds.items() if kid and self.cent[i] is not None}

    def voice_of(self, label):
        """Центр голоса ('S3' или его влитого осколка) для запоминания: (вектор, реплик)
        или None. Знакомый голос без новых реплик этой сцены — None: нечего уточнять."""
        try:
            i = self.root(int(str(label).lstrip('S')) - 1)
        except Exception:
            return None
        if i < 0 or i >= len(self.cent) or self.cent[i] is None:
            return None
        s, n = self.cent[i]
        own = n - (self.KNOWN_N if i in self.seeds else 0)
        if own < 1:
            return None
        return (s / (np.linalg.norm(s) + 1e-9)).astype(np.float32), int(own)

    def pop_merged(self):
        """Склейки с прошлого вызова: [('S6', 'S1')] — «S6 оказался тем же, что S1»."""
        out, self.merged = self.merged, []
        return [('S%d' % (a + 1), 'S%d' % (self.root(b) + 1)) for a, b in out]

    # ── двое в одной строке ──
    # GigaAM ставит тире на смене говорящего не всегда, и двое без паузы выходят
    # одной строкой. Строка, не разрезанная надвое, целиком идёт одному человеку
    # и портит центр его голоса — это главный источник оставшихся ошибок.
    SUP_P = 0.7            # по знакомым голосам: штраф за смену голоса на пути по окнам
    SUP_MIN = 0.42         # отрезок должен быть похож на свой голос хотя бы так
    SUP_GAP = 0.10         # и лучше соседнего голоса хотя бы на столько
    KNOWN_MIN = 2          # знакомый голос — от двух реплик
    CP_THR = 0.40          # «вслепую», окна 1.5 с: сходство «до» и «после» точки ниже — смена
    SEG_MIN = 1.5          # часть короче (с) — не отдельная реплика
    INS_THR = 0.30         # короткая вставка: оба провала окон по 1 с ниже этого
    INS_GAP = (1.0, 2.6)   # и между ними столько секунд
    ONE_CUT = True         # одна смена по окнам 1 с (чужой хвост, начало, короткая строка)
    CP1_THR = 0.25         # самое непохожее место ниже этого
    SIDE_THR = 0.45        # и стороны целиком (всё до против всего после) непохожи
    RUN_MIN = 2.25         # с этой длины строку можно разрезать надвое

    def _by_known(self, E1, dur):
        """Части строки по ЗНАКОМЫМ голосам (14.11.2026). Каждое окно в 1 с (шаг
        0.25) сверяется с центрами голосов; лучший путь по окнам, где смена
        голоса стоит SUP_P, даёт отрезки. Видит хвост и начало от секунды,
        вставку и несколько смен. Возвращает [(начало, конец, голос, сходство)]
        при ≥ 2 частях, иначе None — тогда ищут «вслепую»: второй человек может
        быть ещё не знаком. Способы находят разное, вместе — 115 склеек из 152
        (вслепую — 99), лишних разрезов на цельных строках — 5 из 182."""
        ids = [i for i, c in enumerate(self.cent) if c is not None and c[1] >= self.KNOWN_MIN]
        if len(ids) < 2:
            return None
        C = np.stack([self.cent[i][0] / (np.linalg.norm(self.cent[i][0]) + 1e-9) for i in ids])
        M = np.stack(E1) @ C.T                       # окна × голоса
        nw, nv = M.shape
        score = M[0].copy()
        back = np.zeros((nw, nv), dtype=int)
        for k in range(1, nw):
            jmp = score.max() - self.SUP_P
            jb = int(score.argmax())
            stay = score >= jmp
            back[k] = np.where(stay, np.arange(nv), jb)
            score = np.where(stay, score, jmp) + M[k]
        path = [int(score.argmax())]
        for k in range(nw - 1, 0, -1):
            path.append(int(back[k][path[-1]]))
        path.reverse()
        segs = []                                     # [голос, первое окно, последнее окно]
        for k, v in enumerate(path):
            if segs and segs[-1][0] == v:
                segs[-1][2] = k
            else:
                segs.append([v, k, k])
        if len(segs) < 2:
            return None
        out = []
        for si, (v, k0, k1) in enumerate(segs):
            mean = M[k0:k1 + 1].mean(axis=0)
            # отрезок должен уверенно быть своим голосом — и заметно лучше, чем голосами соседей
            if mean[v] < self.SUP_MIN + self._sh():
                return None
            for nb in ([segs[si - 1][0]] if si else []) + ([segs[si + 1][0]] if si + 1 < len(segs) else []):
                if mean[v] - mean[nb] < self.SUP_GAP:
                    return None
            a0 = 0.0 if si == 0 else (k0 - 0.5) * 0.25 + 0.5      # стык — между серединами соседних окон
            b0 = dur if si == len(segs) - 1 else (k1 + 0.5) * 0.25 + 0.5
            out.append((a0, b0, ids[v], float(mean[v])))
        if any(b0 - a0 < 0.6 for a0, b0, _, _ in out):
            return None
        return [(a0, b0, self.root(j), sim) for a0, b0, j, sim in out]

    def runs(self, aud, short=True):
        """Части одной реплики по говорящим: [(начало, конец, номер голоса,
        сходство)] в секундах от начала куска. Одна часть — голос всей реплики.
        None — различать нечем или строка коротка и без смены (решит who()).

        Смена ищется тремя способами. По знакомым голосам (_by_known) — когда оба
        говорящих уже звучали. «Вслепую» окнами по 1.5 с (06.11.2026): отпечаток
        двух окон до точки против двух после, непохожи (< CP_THR) и это самое
        непохожее место вокруг. И окнами по 1 с: вставка «вошёл — вышел» (два
        провала < INS_THR) и одна смена (ONE_CUT) — хвост, начало, короткая
        строка. short=False («Деление реплик: по голосам») — только окна 1.5 с."""
        got = self.changes(aud, short)
        if got is None:
            return None
        sup, cuts = got
        if sup:
            return sup
        dur = len(aud) / SR
        if not cuts and dur < self.WIN_MIN:
            return None                     # без смены короткая строка — через who()
        if not cuts:
            try:
                j, sim = self._match(self.embed(aud), self._speech(aud), upd=self._pure(aud))
            except Exception:
                return None
            return [(0.0, dur, self.root(j), sim)] if j is not None else None
        # Соседи по разрезу — заведомо разные люди: часть не может получить голос
        # предыдущей (иначе обе половины узнавались одним широким центром и строка
        # склеивалась обратно, запись 06.11)
        out, prev = [], None
        for a, b in zip([0.0] + cuts, cuts + [dur]):
            part = aud[int(a * SR):int(b * SR)]
            try:
                e = self.embed(part)
            except Exception:
                return None
            j, sim = self._match(e, self._speech(part), excl=prev)
            if j is None:                   # коротка для нового голоса — ближайший, но не сосед
                j, sim = self._near(e, excl=prev)
                if j is None:
                    self.cent.append([e.copy(), 1])
                    j = len(self.cent) - 1
            out.append((a, b, j, sim))
            prev = j
        return [(a, b, self.root(j), sim) for a, b, j, sim in out]

    def changes(self, aud, short=True, cache=None):
        """Где в куске сменился голос: (части по знакомым голосам или None, [секунды
        разрезов]). Центры не трогает. None — различать нечем или кусок короток.
        cache — отпечатки окон растущего куска (субтитры): начало у него одно, и
        уже посчитанные окна не считаются снова."""
        low_len = self.RUN_MIN if (short and self.ONE_CUT) else self.WIN_MIN
        if self.ex is None or aud is None or len(aud) < SR * low_len:
            return None

        def win(k, ln):
            if cache is None:
                return self.embed(aud[k:k + ln])
            if (k, ln) not in cache:
                cache[(k, ln)] = self.embed(aud[k:k + ln])
            return cache[(k, ln)]

        n, h = int(self.WIN * SR), int(self.HOP * SR)
        try:
            E = [win(k, n) for k in range(0, len(aud) - n + 1, h)]
        except Exception:
            return None
        if not E:
            return None
        dur = len(aud) / SR
        cps = []
        for i in range(1, len(E) - 3):
            left, right = E[i - 1] + E[i], E[i + 2] + E[i + 3]
            d = float((left / (np.linalg.norm(left) + 1e-9)) @ (right / (np.linalg.norm(right) + 1e-9)))
            cps.append((i * self.HOP + self.WIN, d))       # конец окна i = начало окна i+2
        cuts = []
        for k, (t, d) in enumerate(cps):
            if d >= self.CP_THR:
                continue
            if (k > 0 and cps[k - 1][1] < d) or (k + 1 < len(cps) and cps[k + 1][1] <= d):
                continue                                    # не самое непохожее место вокруг
            if t < self.SEG_MIN or dur - t < self.SEG_MIN or (cuts and t - cuts[-1] < self.SEG_MIN):
                continue
            cuts.append(t)
        # Окна по 1 с, шаг 0.25 (с шагом 0.5 провал то находился, то нет —
        # смотря где GigaAM начал фразу внутри куска)
        try:
            n1, h1 = int(1.0 * SR), int(0.25 * SR)
            E1 = [win(k, n1) for k in range(0, len(aud) - n1 + 1, h1)] if short else []
        except Exception:
            E1 = []
        if len(E1) >= 3:
            sup = self._by_known(E1, dur)
            if sup:
                return sup, []
        dips = []
        for k in range(4, len(E1) - 1):          # точка t = k·0.25: окна до кончаются в t, после — начинаются
            left = E1[k - 4] + (E1[k - 5] if k >= 5 else 0)
            right = E1[k] + E1[k + 1]
            d = float((left / (np.linalg.norm(left) + 1e-9)) @ (right / (np.linalg.norm(right) + 1e-9)))
            dips.append((k * 0.25, d))
        # Короткая вставка чужим голосом (1–2.5 с, запись 06.11): нужны ДВА глубоких
        # провала подряд — одиночный провал коротких окон бывает и без смены голоса
        low = [t for k, (t, d) in enumerate(dips) if d < self.INS_THR
               and d <= min(x[1] for x in dips[max(0, k - 2):k + 3])]
        for x, y in zip(low, low[1:]):
            if self.INS_GAP[0] <= y - x <= self.INS_GAP[1] and x >= 0.8 and dur - y >= 0.8 \
                    and all(abs(x - c) > 0.8 and abs(y - c) > 0.8 for c in cuts):
                cuts += [x, y]
        # Одна смена, которую окна по 1.5 с не видят (им нужно ~2 с с каждой стороны):
        # самое непохожее место по окнам 1 с — и только если стороны целиком тоже
        # непохожи и это не один и тот же знакомый голос (иначе разрез ложный, а
        # запрет соседу по разрезу завёл бы половине строки новый голос)
        if self.ONE_CUT and short and not cuts and dips:
            t, d = min(dips, key=lambda td: td[1])
            if d < self.CP1_THR and t >= 0.9 and dur - t >= 0.9:
                try:
                    k = int(t * SR)
                    if cache is None:
                        L, R = self.embed(aud[:k]), self.embed(aud[k:])
                    else:           # растущая фраза: стороны — ближние 3 с, чтобы проход не дорожал с длиной
                        a = max(0, k - 3 * SR)
                        L, R = win(a, k - a), win(k, min(len(aud) - k, 3 * SR))
                    jl, _ = self._match(L, t, can_new=False, upd=False)
                    jr, _ = self._match(R, dur - t, can_new=False, upd=False)
                    if float(L @ R) < self.SIDE_THR and not (jl is not None and jl == jr):
                        cuts = [t]
                except Exception:
                    pass
        cuts.sort()
        return None, cuts

    def who(self, aud, fallback=False, excl=None):
        """Метка голоса ('S1', 'S2'…) и сходство — или (None, 0).

        fallback=True — отпечаток всего куска между паузами для реплики, у
        которой своего голоса не вышло: там бывают несколько человек, поэтому
        он только ищет ближайший известный голос — не пополняет его и нового
        не заводит (кроме самого начала сцены, когда голосов ещё нет).

        excl — метка голоса, которым это быть не может: сосед по разрезу (Turns)."""
        if self.ex is None or aud is None:
            return None, 0.0
        ex = self.root(int(excl[1:]) - 1) if excl else None
        if len(aud) < SR * self.MIN_SEC:
            if fallback or len(aud) < SR * self.SHORT_MIN or not self.cent:
                return None, 0.0
            try:
                e = self.embed(aud)
            except Exception:
                return None, 0.0
            sims = sorted(((float((c[0] / (np.linalg.norm(c[0]) + 1e-9)) @ e), i)
                           for i, c in enumerate(self.cent) if c is not None and i != ex), reverse=True)
            if not sims:
                return None, 0.0
            v, i = sims[0]
            v2 = sims[1][0] if len(sims) > 1 else -1.0
            # короткий отпечаток шумит: голос — только уверенный и с отрывом от второго
            ok = v >= self._thr(len(aud) / SR, self.cent[i][1]) and v - v2 >= self.SHORT_GAP
            return ('S%d' % (i + 1), v) if ok else (None, 0.0)
        try:
            e = self.embed(aud)
            if fallback:
                i, sim = self._near(e)
                if i is None:
                    self.cent.append([e.copy(), 1])
                    i = len(self.cent) - 1
            else:
                i, sim = self._match(e, self._speech(aud), upd=self._pure(aud), excl=ex)
        except Exception:
            return None, 0.0
        return ('S%d' % (self.root(i) + 1), sim) if i is not None else (None, 0.0)


    LIKE_MIN, LIKE_GAP = 0.36, 0.05

    def likely(self, aud, excl=None):
        """Короткий ответ, до порога не дотянул: самый похожий из знакомых, если он ближе
        второго, — иначе без голоса. Ничего не пополняет (субтитры)."""
        if self.ex is None or len(aud) < SR * 0.4:
            return None, 0.0
        ex = self.root(int(excl[1:]) - 1) if excl else None
        e = self.embed(aud)
        sims = sorted(((float((c[0] / (np.linalg.norm(c[0]) + 1e-9)) @ e), i)
                       for i, c in enumerate(self.cent) if c is not None and i != ex), reverse=True)
        if not sims or sims[0][0] < self.LIKE_MIN or (len(sims) > 1 and sims[0][0] - sims[1][0] < self.LIKE_GAP):
            return None, 0.0
        return 'S%d' % (sims[0][1] + 1), sims[0][0]

    def guess(self, aud):
        """Голос фразы, которая ещё звучит (субтитры): только среди знакомых, ничего
        не пополняет и нового голоса не заводит. Метка или None."""
        if self.ex is None or aud is None or len(aud) < SR * self.MIN_SEC:
            return None
        try:
            i, _ = self._match(self.embed(aud), self._speech(aud), can_new=False, upd=False)
        except Exception:
            return None
        return 'S%d' % (self.root(i) + 1) if i is not None else None


# ── захват звука ────────────────────────────────────────────────────────────
# Две библиотеки не от хорошей жизни: петлю системного звука Windows отдаёт
# только первой, а микрофон некоторых гарнитур объявляет формат, который
# первая не принимает и падает на проверке.
#
# COM — в КАЖДОМ потоке захвата. Звук Windows (WASAPI) работает через COM, а
# он инициализируется на поток. Библиотеки делают это один раз — при первой
# загрузке, в первом потоке. Каждая следующая сцена открывает звук из нового
# потока, и там COM нет: «Error 0x800401f0» у звука игры и ошибка запуска
# потока у микрофона. Служба при этом отвечала «слушаю» — отсюда «Bodycam
# работает через раз»: первая сцена после запуска слышит, следующие — нет.
COINIT_MULTITHREADED = 0x0


def _com_init():
    try:
        return ctypes.windll.ole32.CoInitializeEx(None, COINIT_MULTITHREADED) in (0, 1)   # S_OK, S_FALSE
    except Exception:
        return False


def _com_done(ok):
    if ok:
        try:
            ctypes.windll.ole32.CoUninitialize()
        except Exception:
            pass


# Устройство может быть занято долю секунды (прошлая сцена его ещё
# отпускает) — открываем с несколькими попытками, а не сдаёмся с первой.
OPEN_TRIES = 4
OPEN_PAUSE = 0.4


def capture_game(stop, on_chunk, log, what='звук игры', fault=None, only_game=False, info=None):
    """Звук игры. only_game — только процесс GTA5 (и дочерние): без Discord,
    музыки и роликов. Не нашли игру — весь звук ПК, с честной заметкой.
    info — сюда пишется, что слушаем на самом деле ('game' или 'pc'): от
    этого зависит, что сказать, если звук пропадёт."""
    info = info if info is not None else {}
    try:
        import soundcard as sc
    except Exception as e:
        log('%s: библиотека не поставлена (%s)' % (what, e))
        if fault:
            fault(what, 'библиотека не поставлена')
        return
    com = _com_init()
    try:
        if only_game:
            try:
                import proc_loopback
                pid = proc_loopback.find_pid()
            except Exception as e:
                pid = None
                log('%s: захват только игры недоступен (%s)' % (what, str(e)[:80]))
            if pid:
                err = None
                for attempt in range(OPEN_TRIES):
                    if stop.is_set():
                        return
                    try:
                        log('%s ← только GTA5 (процесс %d): Discord и музыка не слышны' % (what, pid))
                        info['source'] = 'game'
                        proc_loopback.capture(pid, stop, on_chunk)
                        return
                    except Exception as e:
                        err = e
                        time.sleep(OPEN_PAUSE)
                log('%s: звук игры отдельно не открылся (%s) — слушаю весь звук ПК' % (what, err))
            else:
                log('%s: GTA5 не запущена — слушаю весь звук ПК (Discord и музыка тоже попадут)' % what)
        # Весь звук ПК, но без Spotify (05.12.2026, просьба автора): Windows слушает всё,
        # кроме дерева процессов Spotify. Spotify не запущен или так не открылось — как раньше.
        try:
            import proc_loopback
            skip, skip_name = proc_loopback.find_skip()
        except Exception:
            skip = None
        if skip:
            for attempt in range(OPEN_TRIES):
                if stop.is_set():
                    return
                try:
                    log('%s ← весь звук ПК, кроме %s (процесс %d)' % (what, skip_name.replace('.exe', ''), skip))
                    info['source'] = 'pc'
                    proc_loopback.capture(skip, stop, on_chunk, exclude=True)
                    return
                except Exception as e:
                    err = e
                    time.sleep(OPEN_PAUSE)
            log('%s: без %s не открылось (%s) — слушаю весь звук ПК' % (what, skip_name.replace('.exe', ''), err))
        err = None
        for attempt in range(OPEN_TRIES):
            if stop.is_set():
                return
            try:
                spk = sc.default_speaker()
                dev = sc.get_microphone(id=str(spk.name), include_loopback=True)
                with dev.recorder(samplerate=SR, channels=1, blocksize=1024) as r:
                    log('%s ← %s' % (what, spk.name))
                    info['source'] = 'pc'
                    while not stop.is_set():
                        on_chunk(np.asarray(r.record(numframes=2048), dtype=np.float32).reshape(-1))
                return
            except Exception as e:
                err = e
                time.sleep(OPEN_PAUSE)
        log('%s: сбой захвата — %s' % (what, err or type(err).__name__))
        if fault:
            fault(what, str(err or type(err).__name__))
    finally:
        _com_done(com)


def capture_voice(stop, on_chunk, log, fault=None, info=None):
    try:
        import sounddevice as sd
    except Exception as e:
        log('микрофон: библиотека не поставлена (%s)' % e)
        if fault:
            fault('микрофон', 'библиотека не поставлена')
        return
    com = _com_init()
    try:
        err = None
        for attempt in range(OPEN_TRIES):
            if stop.is_set():
                return
            try:
                api = [i for i, h in enumerate(sd.query_hostapis()) if 'WASAPI' in h['name']]
                api = api[0] if api else sd.default.hostapi
                idx = sd.query_hostapis(api)['default_input_device']
                dev = sd.query_devices()[idx]
                rate, ch = int(dev['default_samplerate']), max(1, dev['max_input_channels'])
                q = queue.Queue()

                def cb(data, frames, tinfo, status):
                    q.put(data.copy())

                with sd.InputStream(device=idx, channels=ch, samplerate=rate, dtype='float32',
                                    blocksize=2048, callback=cb):
                    log('микрофон ← %s' % dev['name'])
                    if info is not None:
                        info['mic'] = str(dev['name'])
                    while not stop.is_set():
                        try:
                            d = q.get(timeout=0.2)
                        except queue.Empty:
                            continue
                        x = d.mean(axis=1) if d.ndim > 1 else d
                        on_chunk(resample(x.astype(np.float32), rate, SR))
                return
            except Exception as e:
                err = e
                time.sleep(OPEN_PAUSE)
        log('микрофон: сбой захвата — %s' % (err or type(err).__name__))
        if fault:
            fault('микрофон', str(err or type(err).__name__))
    finally:
        _com_done(com)


# ── модели речи: выбирает пользователь, скачиваются по запросу ──────────────
# Ни одна модель не едет с приложением: качается та, которую выбрали, при
# первом запуске с ней. Размеры — для сообщения «скачиваю ~N ГБ».
MODELS = {
    'large-v3':       {'repo': 'Systran/faster-whisper-large-v3', 'dl': 3.0},
    'large-v3-turbo': {'repo': 'mobiuslabsgmbh/faster-whisper-large-v3-turbo', 'dl': 1.6},
    'medium':         {'repo': 'Systran/faster-whisper-medium', 'dl': 1.5},
    'small':          {'repo': 'Systran/faster-whisper-small', 'dl': 0.5},
    # GigaAM-v3 (Сбер, MIT): только русский, e2e — с пунктуацией. RNN-T в int8
    # через onnxruntime, на процессоре. Замер на живой записи задержания
    # (03.11.2026): точнее Whisper large-v3 на голосовом чате игры («Полицейский
    # департамент…, прижмитесь к обочине» против «Чудо и болезнь. Салют
    # Лосатеса»), 184 с речи — за 5 с на процессоре; видеокарту не трогает
    # вовсе, поэтому и фризов в игре от неё нет. Подсказки словарём (vocab)
    # у неё нет — сленг понимает сама лучше, чем Whisper с подсказкой.
    'gigaam-v3':      {'repo': 'istupakov/gigaam-v3-onnx', 'dl': 0.23, 'engine': 'gigaam',
                       'mark': 'v3_e2e_rnnt_encoder.int8.onnx'},
}
# Сколько потоков процессора отдать GigaAM. Один (15.12.2026; было два): второй ускорял
# трёхсекундный кусок на 17 мс (94 против 111), а процессора уходило 278 мс вместо 111 —
# потоки onnxruntime ждут друг друга вхолостую. Игре процессор нужнее.
GIGAAM_THREADS = 1


# Установленный Bodycam (4.0): модели речи — в его папке, по одной на
# подпапку (model.bin, config.json…), скачанные установщиком приложения.
# Без неё (запуск из исходников) — имя модели и кэш huggingface, как раньше.
MODELS_DIR = os.environ.get('PROTOCOL_MODELS_DIR') or ''


def model_mark(size):
    """Файл, по которому видно, что модель скачана целиком: у Whisper —
    model.bin, у GigaAM — кодировщик (самый большой, качается последним)."""
    return MODELS.get(size, {}).get('mark', 'model.bin')


def model_path(size):
    p = os.path.join(MODELS_DIR, size) if MODELS_DIR else ''
    return p if p and os.path.exists(os.path.join(p, model_mark(size))) else None


def model_cached(size):
    if model_path(size):
        return True
    try:
        from huggingface_hub import try_to_load_from_cache
        p = try_to_load_from_cache(MODELS[size]['repo'], model_mark(size))
        return isinstance(p, str) and os.path.exists(p)
    except Exception:
        return False


def load_gigaam(path):
    """GigaAM-v3 e2e RNN-T на процессоре. path — папка установки; без неё
    (запуск из исходников) onnx_asr скачает модель в кэш huggingface сам."""
    import onnx_asr
    import onnxruntime as rt
    ort_quiet(rt)
    so = rt.SessionOptions()
    so.intra_op_num_threads = GIGAAM_THREADS
    so.inter_op_num_threads = 1
    so.add_session_config_entry('session.intra_op.allow_spinning', '0')
    so.enable_cpu_mem_arena = False      # память после длинной фразы возвращается; медленнее на 3 %
    return onnx_asr.load_model('gigaam-v3-e2e-rnnt', path, quantization='int8',
                               providers=['CPUExecutionProvider'], sess_options=so).with_timestamps()


_gigaam, _gigaam_lock = None, threading.Lock()


def shared_gigaam():
    """Одна GigaAM на всю службу: Bodycam, субтитры и голосовой вопрос держали каждый
    свою, по 270 МБ. Вызовы из разных потоков onnxruntime допускает."""
    global _gigaam
    with _gigaam_lock:
        if _gigaam is None:
            _gigaam = load_gigaam(model_path('gigaam-v3'))
        return _gigaam


def drop_gigaam():
    global _gigaam
    with _gigaam_lock:
        _gigaam = None


# Уверенность GigaAM — средний логарифм вероятности токенов. На записи
# задержания ниже -0,5 — обрывки («Шак.», «Д.») на щелчках и вздохах.
GIGAAM_SURE = -0.5


def gigaam_pieces(res, dur, want_tokens=False):
    """Реплики из одного куска звука.

    GigaAM e2e сама ставит тире на смене говорящего: «— Так чё, сколько
    даёшь?— Я тебе не нужен.» По этому тире кусок делится на реплики, у
    каждой — своё время (по времени токенов) и своя уверенность. Голос потом
    определяется по каждой реплике отдельно — так, как Whisper отдавал свои
    отрезки. Возвращает [(начало, конец, текст, уверенность)] от начала куска."""
    import re
    toks = list(res.tokens or [])
    ts = list(res.timestamps or [])
    lps = list(res.logprobs or [])
    if not toks:
        t = (res.text or '').strip().lstrip('—').strip()
        return [(0.0, dur, t, -1.0)] if t else []
    groups, cur = [], []
    for i, tk in enumerate(toks):
        if tk.strip() == '—':
            if cur:
                groups.append(cur)
            cur = []
            continue
        cur.append(i)
    if cur:
        groups.append(cur)
    out = []
    for gi, g in enumerate(groups):
        text = ''.join(toks[i] for i in g).strip()
        # обрывок без слов («.», «Д.») — щелчок, а не речь
        if len(re.findall(r'[а-яёa-z]', text, re.I)) < 2:
            continue
        a = float(ts[g[0]]) if g[0] < len(ts) else 0.0
        b = float(ts[groups[gi + 1][0]]) if gi + 1 < len(groups) and groups[gi + 1][0] < len(ts) else dur
        conf = float(np.mean([lps[i] for i in g if i < len(lps)])) if lps else -1.0
        out.append((max(0.0, a), min(dur, max(b, a + 0.1)), text, conf))
        if want_tokens:
            out[-1] = out[-1] + ([(float(ts[i]) if i < len(ts) else a, toks[i], lps[i] if i < len(lps) else -1.0) for i in g],)
    return out


def gigaam_words(toks):
    """Целые слова: GigaAM отдаёт кусочки («кро» + «ме»), и разрез по кусочкам рвал
    слово пополам. Слово — от кусочка с пробелом впереди."""
    words = []
    for t, tk, lp in toks:
        if not words or tk[:1].isspace() or not tk.strip():
            words.append([(t, tk, lp)])
        else:
            words[-1].append((t, tk, lp))
    return words


class Turns:
    """Чужой короткий ответ, прилипший к краю строки (субтитры, 12.12.2026).

    Speakers сравнивает куски от секунды, а в игре отвечают за полсекунды: на сценах,
    похожих на игру (короткие ответы, перебивания, разная громкость, сжатие голосового
    чата), двое сходились в каждой седьмой строке. Здесь каждый стык слов получает
    вероятность «тут сменился человек»: сеть pyannote/segmentation-3.0 (MIT, 1.5 МБ,
    ~2 мс на секунду звука) говорит, кто звучит слева и справа, а у лучших стыков
    сверяются и отпечатки голосов. Веса — логистическая регрессия по 88 придуманным
    сценам из семи живых голосов; на отложенных — находит 65 % склеек, зря режет 2 % строк."""
    FILE = os.path.join(HERE, 'turns.int8.onnx')
    SETS = ((), (0,), (1,), (2,), (0, 1), (0, 2), (1, 2))     # классы сети: кто звучит
    STEP, OFF = 270.0 / SR, 495.5 / SR                        # кадр сети и середина первого
    MIN_SIDE = 0.4         # часть короче — не реплика
    TOP = 3                # у скольких стыков считать голос (настоящая смена среди них в 98 %)
    P = 0.3                # субтитры
    P_CAM = 0.5            # Bodycam: лишний разрез рвёт фразу, по которой ищутся статьи и права
    W = (-2.807, -6.714, 1.127, 1.485, -1.701, 4.906, 3.868, 3.969, 1.495, -1.889)

    def __init__(self, log):
        self.net = None
        try:
            import onnxruntime as ort
            ort_quiet(ort)
            o = ort.SessionOptions()
            o.intra_op_num_threads = 1
            self.net = ort.InferenceSession(self.FILE, o, providers=['CPUExecutionProvider'])
        except Exception as e:
            log('короткие ответы в одной строке не разделяются: %s' % str(e)[:120])

    def active(self, aud):
        """Кто звучит по кадрам: [кадры × 3 говорящих], 0…1."""
        x = np.pad(aud, (0, max(0, SR - len(aud)))).astype(np.float32)
        p = np.exp(self.net.run(None, {self.net.get_inputs()[0].name: x[None, None]})[0][0])
        A = np.zeros((len(p), 3), dtype=np.float32)
        for k, who in enumerate(self.SETS):
            for j in who:
                A[:, j] += p[:, k]
        return A

    def best(self, aud, a, b, words, A, rms, speakers, emb=None, top=None):
        """Самый вероятный стык: (вероятность, номер слова после него, секунда) или None."""
        ref = np.percentile(rms[int(a / 0.02):max(int(a / 0.02) + 5, int(b / 0.02))], 90) + 1e-9
        cand = []
        for i in range(1, len(words)):
            # место — самое тихое между концом прошлого слова и началом этого
            lo = int((words[i - 1][-1][0] + 0.04) / 0.02)
            q = rms[lo:max(lo + 1, int((words[i][0][0] + 0.06) / 0.02) + 1)]
            if not len(q):
                continue
            t = (lo + int(q.argmin()) + 0.5) * 0.02
            if t - a < self.MIN_SIDE or b - t < self.MIN_SIDE:
                continue
            f = int((t - self.OFF) / self.STEP)

            def swap(n):          # слева один, справа другой — на n кадрах
                L, R = A[max(0, f - n):max(1, f - 2)], A[f + 2:f + n]
                if not len(R):
                    return 0.0
                d = L.mean(axis=0) - R.mean(axis=0)
                return float(max(d.max(), 0) * max(-d.min(), 0)) ** 0.5
            end = float(''.join(x[1] for x in words[i - 1]).rstrip()[-1:] in tuple('.?!…'))
            s1, s2, dip = swap(22), swap(60), min(float(q.min() / ref), 1.0)
            cand.append((s1 + s2 + 0.3 * end - 0.3 * dip, i, t, s1, s2, end, dip))
        cand.sort(reverse=True)
        C = [c[0] / (np.linalg.norm(c[0]) + 1e-9) for c in speakers.cent if c is not None]
        got = None
        for _, i, t, s1, s2, end, dip in cand[:top or self.TOP]:
            # ближние к стыку 2 с: вставка в середине видна по очереди с двух сторон
            L, R = aud[int(max(a, t - 2) * SR):int(t * SR)], aud[int(t * SR):int(min(b, t + 2) * SR)]
            eL, eR = emb(max(a, t - 2), t) if emb else speakers.embed(L), emb(t, min(b, t + 2)) if emb else speakers.embed(R)
            d, lL, lR, gmin = float(eL @ eR), len(L) / SR, len(R) / SR, 0.0
            if len(C) >= 2:       # лучшая пара разных знакомых голосов: насколько каждый ближе к своей стороне
                sL, sR = np.stack(C) @ eL, np.stack(C) @ eR
                P = lL * sL[:, None] + lR * sR[None]
                np.fill_diagonal(P, -9)
                x, y = np.unravel_index(int(P.argmax()), P.shape)
                gmin = min(float(sL[x] - sL[y]), float(sR[y] - sR[x]))
            v = (1.0, d, min(lL, 1.5), min(lR, 1.5), d * min(1.5, lL, lR), gmin, s1, s2, end, dip)
            p = 1 / (1 + np.exp(-sum(w * x for w, x in zip(self.W, v))))
            if got is None or p > got[0]:
                got = (p, i, t)
        return got

    def levels(self, aud):
        n = int(0.02 * SR)
        k = len(aud) // n
        return np.sqrt((aud[:k * n].reshape(k, n) ** 2).mean(axis=1) + 1e-12)

    TOP_LIVE = 2           # пока фраза звучит — дешевле: ошибку поправит законченная
    LIVE_P = 0.6           # фразу, которая ещё звучит, режем только уверенно: назад не склеить

    def live(self, aud, pieces, speakers, cache, off=0.0):
        """Самый вероятный стык двух людей в звучащей фразе: (вероятность, слово, секунда) или
        None. cache — отпечатки сторон по секундам фразы: у растущей фразы они повторяются."""
        try:
            toks = [t for p in pieces for t in p[4]]
            dur = len(aud) / SR
            if self.net is None or speakers.ex is None or not toks or dur < 1.0:
                return None

            def emb(a, b):
                k = (round(off + a, 1), round(off + b, 1))
                if k not in cache:
                    cache[k] = speakers.embed(aud[int(a * SR):int(b * SR)])
                return cache[k]
            return self.best(aud, 0.0, dur, gigaam_words(toks), self.active(aud), self.levels(aud), speakers, emb, self.TOP_LIVE)
        except Exception:
            return None

    def split(self, aud, piece, speakers, p=None):
        """Реплика GigaAM (с токенами) → [реплика, …] по людям; одна — смены нет."""
        if self.net is None or speakers.ex is None or piece[1] - piece[0] < 1.0:
            return [piece]
        try:
            A, rms = self.active(aud), self.levels(aud)
            todo, out = [piece], []
            while todo:
                a, b, text, conf, toks = pc = todo.pop(0)
                words = gigaam_words(toks)
                g = self.best(aud, a, b, words, A, rms, speakers) if b - a >= 2 * self.MIN_SIDE and len(out) < 6 else None
                if not g or g[0] < (p or self.P):
                    out.append(pc)
                    continue
                parts = []
                for x, y, ws in ((a, g[2], words[:g[1]]), (g[2], b, words[g[1]:])):
                    tk = [q for w in ws for q in w]
                    parts.append((x, y, ''.join(q[1] for q in tk).strip(), float(np.mean([q[2] for q in tk])), tk))
                if any(sum(c.isalpha() for c in q[2]) < 2 for q in parts):
                    out.append(pc)
                    continue
                todo = parts + todo
            return out
        except Exception:
            return [piece]


def split_by_voice(piece, runs):
    """Реплика (начало, конец, текст, уверенность, токены) → части по отрезкам
    голоса (Speakers.runs, время — от начала реплики). Граница — середина
    стыка соседних окон; часть без букв приклеивается к соседней.
    Возвращает [(начало, конец, текст, уверенность, номер голоса, сходство)]
    от начала куска."""
    import re
    a, b, text, conf, toks = piece
    if not runs or len(runs) < 2:
        return None
    # граница между отрезками: конец окна одного и начало окна другого — посередине
    cuts = [a + (runs[k][1] + runs[k + 1][0]) / 2 for k in range(len(runs) - 1)]
    parts = [[] for _ in runs]
    words = gigaam_words(toks)
    # Разрез — к ближайшему стыку слов, где люди и сменяют друг друга: после
    # конца предложения или на самой большой паузе (±0.9 с). Окна в 1.5 с
    # знают место смены лишь с точностью до окна, и разрез вставал между
    # двумя словами одной фразы, а не на конце предложения (запись 06.11).
    def snap(c):
        best, bs = c, None
        for i in range(1, len(words)):
            t = words[i][0][0]
            if abs(t - c) > 0.9:
                continue
            prev = words[i - 1]
            gap = t - prev[-1][0]
            end = ''.join(x[1] for x in prev).rstrip()
            sc = (1.0 if end[-1:] in '.?!…' else 0.0) + min(gap, 1.0) - 0.4 * abs(t - c)
            if bs is None or sc > bs:
                best, bs = t, sc
        return best
    cuts = [snap(c) for c in cuts]
    groups = [[] for _ in runs]                     # слова по частям
    for w in words:
        k = sum(1 for c in cuts if w[0][0] >= c)
        groups[k].append(w)
    # части: [начало, конец, слова, голос, сходство]
    segs = []
    for k, g in enumerate(groups):
        segs.append([a if k == 0 else cuts[k - 1], cuts[k] if k < len(cuts) else b, g, runs[k][2], runs[k][3]])
    # Обрывок (меньше двух слов или короче 0.8 с) — не отдельная реплика, а
    # хвост соседней: «Семнадцать» в 0.1 с иначе получал свой голос.
    def small(sg):
        txt = ''.join(x[1] for w in sg[2] for x in w)
        return len(sg[2]) < 2 or len(re.findall(r'[а-яёa-z]', txt, re.I)) < 4 or (sg[2][-1][-1][0] - sg[2][0][0][0]) < 0.8
    changed = True
    while changed and len(segs) > 1:
        changed = False
        for i, sg in enumerate(segs):
            if sg[2] and not small(sg):
                continue
            j = i - 1 if i > 0 else i + 1
            o = segs[j]
            o[0], o[1] = min(o[0], sg[0]), max(o[1], sg[1])
            o[2] = (o[2] + sg[2]) if j < i else (sg[2] + o[2])
            del segs[i]
            changed = True
            break
    # соседние части одного голоса — одна строка
    k = 0
    while k < len(segs) - 1:
        if segs[k][3] == segs[k + 1][3]:
            segs[k][1] = segs[k + 1][1]; segs[k][2] += segs[k + 1][2]; del segs[k + 1]
        else:
            k += 1
    if len(segs) < 2:
        return None
    out = []
    for sg in segs:
        toks_ = [x for w in sg[2] for x in w]
        txt = ''.join(x[1] for x in toks_).strip()
        t0 = max(a, min(sg[0], toks_[0][0]) if out else a)
        out.append((t0, min(b, max(sg[1], t0 + 0.1)), txt, float(np.mean([x[2] for x in toks_])), sg[3], sg[4]))
    return out


# Отпечаток голоса — тоже по запросу: нет файла — скачиваем при старте сцены.
SPK_URL = ('https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/'
           '3dspeaker_speech_eres2net_base_200k_sv_zh-cn_16k-common.onnx')


def ensure_spk_model(log):
    if os.path.exists(SPK_MODEL):
        return True
    if NET_OFF[0]:
        log('модели голосов нет, а скачать её не даёт «Приватность и сеть» — голоса различаться не будут')
        return False
    try:
        import urllib.request
        os.makedirs(os.path.dirname(SPK_MODEL), exist_ok=True)
        log('скачиваю модель голосов (~40 МБ) — один раз')
        tmp = SPK_MODEL + '.part'
        urllib.request.urlretrieve(SPK_URL, tmp)
        os.replace(tmp, SPK_MODEL)
        return True
    except Exception as e:
        log('модель голосов не скачалась (%s) — голоса различаться не будут' % str(e)[:100])
        return False


# ── состояние службы ────────────────────────────────────────────────────────
class StartCancelled(Exception):
    """«Стоп» пришёл, пока сцена запускалась."""


class Quiet:
    """Доходит ли звук игры вообще.

    Цифровая тишина (одни нули) дольше LIMIT секунд — не «в сцене молчат»:
    у игры всегда есть фон. Это «звук не доходит»: слушаем не тот процесс
    (голосовой чат идёт мимо игры) или игра без звука. Без этого Bodycam
    молча «слушал» бы тишину, и снаружи это выглядело бы как «не работает».

    Микрофон так не проверяется: гарнитуры с шумоподавлением в паузе отдают
    ровные нули (замерено на Razer Kaira 31.10: 78 блоков из 79 — нули), и
    обычная пауза выглядела бы как «микрофон молчит». Закрытый доступ к
    микрофону служба узнаёт прямо из настроек Windows — mic_blocked().
    """
    LIMIT = 60.0
    FLOOR = 1e-4

    def __init__(self, now):
        self.last = now        # последний живой звук; старт считаем живым
        self.alarm = False

    def feed(self, chunk, now):
        if chunk.size and float(np.max(np.abs(chunk))) > self.FLOOR:
            self.last = now

    def check(self, now):
        """'on' — поднять тревогу, 'off' — снять, None — без изменений."""
        quiet = now - self.last > self.LIMIT
        if quiet == self.alarm:
            return None
        self.alarm = quiet
        return 'on' if quiet else 'off'


QUIET_TEXT = {
    'pc': 'звук ПК молчит уже %d с — GTA5 не найдена, слушаю весь звук ПК, а на нём тишина',
    'around': 'звук игры молчит уже %d с — от GTA5 не приходит ни звука. Частая причина: '
              'игра глушит себя без фокуса — в GTA: Аудио → «Выкл. звук (потеря фокуса)» → «Выкл.». '
              'Если голосовой чат идёт мимо игры, другие игроки не слышны',
    'mix': 'звук ПК молчит уже %d с — запустите видео',
}

MIC_FIX = ('Включите в Windows: Параметры → Конфиденциальность и защита → Микрофон → '
           '«Доступ к микрофону» и «Разрешить классическим приложениям доступ к микрофону». '
           'Потом остановите и запустите запись снова.')


def mic_blocked():
    """Закрыт ли микрофон настройками приватности Windows. Тогда программа
    получает тишину без всякой ошибки — снаружи это «Bodycam меня не
    слышит». Возвращает причину или None (в том числе если не прочитать)."""
    try:
        import winreg
    except Exception:
        return None
    base = r'Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone'
    checks = [(winreg.HKEY_LOCAL_MACHINE, base, 'доступ к микрофону запрещён для всего компьютера'),
              (winreg.HKEY_CURRENT_USER, base, 'выключен «Доступ к микрофону»'),
              (winreg.HKEY_CURRENT_USER, base + r'\NonPackaged',
               'выключено «Разрешить классическим приложениям доступ к микрофону»')]
    for root, path, why in checks:
        try:
            with winreg.OpenKey(root, path) as k:
                if str(winreg.QueryValueEx(k, 'Value')[0]).lower() == 'deny':
                    return why
        except OSError:
            continue
    return None


SPLIT_MODES = ('off', 'voice', 'full')
PROBE_MAX = 120   # «Проверка звука» дольше не длится


class Session:
    def __init__(self, model_size):
        self.model = None
        self.model_size = model_size
        self.engine = MODELS.get(model_size, {}).get('engine', 'whisper')
        self.device = '—'
        self.lock = threading.Lock()
        self.events = []
        self.seq = 0
        self.stop = threading.Event()
        self.running = False
        self.vocab = ''
        self.t0 = 0.0
        self.scene_from = 0
        self.speakers = None   # голоса текущей (или последней) сцены — для запоминания напарников
        self.mode = 'game'
        self.turns = None      # разделение коротких ответов (Turns)
        # «Деление реплик» (настройка Bodycam): off — строка как её дал
        # GigaAM (как в 4.3.0); voice — режется по смене голоса; full — ещё
        # и короткие вставки чужим голосом. Меняется и посреди сцены (/split).
        self.split = 'full'
        # «Субтитры игры»: отдавать и ещё не законченную фразу (событие part) —
        # текст идёт вслед за речью, а не после паузы. Меняется на ходу (/live).
        self.live = False
        self.trims = {}        # фраза → что из неё уже показано прошлой (said_before)
        self.notes = []
        # Модель грузится внутри /start десятки секунд. Без замка второй
        # запрос, пришедший за это время, начал бы грузить вторую копию.
        self.start_lock = threading.Lock()
        # «Стоп», нажатый, пока модель грузится: запуск надо отменить, а не
        # молча довести до конца и открыть микрофон, которого уже не ждут.
        self.starting = False
        self.cancelled = False

    # ── журнал, который видно в приложении ──
    def log(self, msg):
        self.emit({'kind': 'note', 'text': msg})
        try:
            print(msg, flush=True)
        except Exception:
            pass

    def emit(self, obj):
        with self.lock:
            self.seq += 1
            obj = dict(obj)
            obj['n'] = self.seq
            obj['at'] = round(time.time() - self.t0, 2) if self.t0 else 0
            self.events.append(obj)
            if len(self.events) > 4000:
                del self.events[:1000]

    def since(self, n):
        with self.lock:
            return [e for e in self.events if e['n'] > n], self.seq

    # ── модель ──
    def ensure_model(self, size=None):
        """Модель речи, которую выбрал пользователь. Другая уже загружена —
        выгружаем её (видеопамять не резиновая). Нет на диске — скачивается
        здесь же, один раз (в кэш huggingface), и об этом сказано в журнале."""
        size = size if size in MODELS else self.model_size
        if self.model is not None and size == self.model_size:
            return
        if self.model is not None:
            self.log('меняю модель: %s → %s' % (self.model_size, size))
            self.model = None
            if self.engine == 'gigaam':
                drop_gigaam()
            import gc
            gc.collect()
        self.model_size = size
        self.engine = MODELS[size].get('engine', 'whisper')
        self.notes = []
        if not model_cached(size):
            self.log('скачиваю модель %s (~%s ГБ) — один раз, дальше запуск за секунды'
                     % (size, MODELS[size]['dl']))
        probe = np.zeros(SR, dtype=np.float32)
        if self.engine == 'gigaam':
            try:
                t = time.time()
                m = shared_gigaam()
                m.recognize(probe, sample_rate=SR)
                self.model, self.device = m, 'cpu'
                self.log('модель GigaAM-v3 на процессоре (потоков: %d), готова за %.0f с — видеокарту не занимает'
                         % (GIGAAM_THREADS, time.time() - t))
                return
            except ImportError:
                # среда Bodycam старше этой версии Protocol: пакета onnx_asr в ней нет
                raise RuntimeError('для GigaAM нужна обновлённая среда Bodycam — нажмите «Обновить» во вкладке Bodycam '
                                   '(модели скачивать заново не нужно)')
            except Exception as e:
                raise RuntimeError('модель GigaAM не запустилась: ' + str(e)[:200])
        if LIVE.model is not None:
            LIVE.drop()       # видеопамять — записи: «Живой» голос держит ~4 ГБ и загрузится со следующей фразой
        for dev, ct in (('cuda', 'float16'), ('cpu', 'int8')):
            try:
                t = time.time()
                m = whisper_class()(model_path(self.model_size) or self.model_size, device=dev, compute_type=ct)
                list(m.transcribe(probe, language='ru')[0])
                self.model, self.device = m, dev
                self.log('модель %s на %s, готова за %.0f с'
                         % (self.model_size, 'видеокарте' if dev == 'cuda' else 'процессоре',
                            time.time() - t))
                return
            except Exception as e:
                self.notes.append('%s: %s' % (dev, str(e)[:160]))
        raise RuntimeError('модель не запустилась: ' + '; '.join(self.notes))

    # Незаконченная фраза — по словам (15.12.2026, отзыв автора из игры: «целая фраза сразу
    # или по 2–3 слова», «слово показалось верно и пропало»). Раньше каждый проход читал фразу
    # целиком: 5 с речи стоили ~0,4 с работы, следующий проход ждал втрое дольше, а окно каждый
    # раз меняло весь текст. Теперь:
    # - читается только конец фразы (LIVE_WIN): проход стоит одинаково, какой бы длинной она ни была;
    # - слово уходит на экран, когда два прохода подряд прочли его одинаково, и больше не меняется;
    # - слова после стыка, где, возможно, сменился человек, придерживаются, пока не ясно, чьи они.
    LIVE_FROM = 0.6                  # короче не показываем: модель ещё молчит или врёт
    LIVE_EVERY = 0.25
    LIVE_BUSY = 1.5                  # отдых после прохода — во столько раз дольше самого прохода
    LIVE_WIN = 3.2                   # с: длиннее — начало окна переезжает на стык уже показанных слов
    LIVE_TAIL = 1.4                  # с: столько перед концом в окне остаётся всегда
    LIVE_AGE = 0.5                   # с: слово старше не ждёт второго прохода
    LIVE_NEAR = 0.25                 # с: и слово вплотную перед стыком — тоже: оно часто уже чужое
    LIVE_HOLD = 0.15                 # вероятность смены голоса, с которой слова после стыка ждут

    def live_feed(self, track, sg, jobs, slot):
        """После каждого куска звука: пора ли показать фразу, которая ещё звучит.
        В очередь идёт только метка, звук — в slot: отстали — возьмём свежий."""
        if not self.live or self.engine != 'gigaam' or not sg.speaking or track == 'you':
            return
        dur = sg.t - sg.start_t
        if dur < self.LIVE_FROM or sg.silence > 0.3:
            return
        if slot.get('seg') == sg.start_t and sg.t - slot.get('at', 0) < max(self.LIVE_EVERY, slot.get('cost', 0) * self.LIVE_BUSY):
            return
        slot.update(seg=sg.start_t, at=sg.t)
        waiting = slot.get('aud') is not None
        slot['aud'] = np.concatenate(sg.cur)
        if not waiting:
            jobs.put((track, None, None, slot))

    @staticmethod
    def live_cut(sg, slot):
        """Разборщик нашёл смену голоса (slot['cut']) — закрыть фразу на ней. Здесь, в
        потоке звука: фразу ведёт он."""
        c = slot.pop('cut', None)
        if not c or not sg.speaking or c[0] != sg.start_t:
            return []
        out = sg.cut(c[1])
        return [out] if out else []

    said = None                      # последнее показанное слово: (фраза, секунда от её начала, слово)

    def said_before(self, seg):
        """Смену голоса иногда слышно позже, чем слово ушло на экран: фраза режется перед ним, и
        следующая начинается с него же. Второй раз его не пишем. → (секунда от начала этой фразы,
        до которой всё показано, само слово)."""
        if seg not in self.trims:
            q = self.said
            t = q[0] + q[1] - seg if q and q[0] < seg else -1.0
            if len(self.trims) > 20:
                self.trims.clear()
            self.trims[seg] = (t, q[2]) if t > -0.1 else (-1.0, '')
        return self.trims[seg]

    @staticmethod
    def both(f, g):
        """f здесь, g — рядом в своём потоке; сбой любого — сбой прохода."""
        box = {}

        def run():
            try:
                box['r'] = g()
            except Exception as e:
                box['e'] = e
        th = threading.Thread(target=run, daemon=True)
        th.start()
        try:
            r = f()
        finally:
            th.join()
        if 'e' in box:
            raise box['e']
        return r, box['r']

    @staticmethod
    def _norm(w):
        return ''.join(c for c in w.lower().replace('ё', 'е') if c.isalnum())

    def live_piece(self, track, slot, jobs, speakers):
        aud, seg = slot.get('aud'), slot.get('seg')
        slot['aud'] = None
        if aud is None or not self.live or self.engine != 'gigaam' or not jobs.empty() or slot.get('done') == seg:
            return
        t = time.time()
        W = slot.get('W')
        if not W or W['seg'] != seg:
            # carry — слова, услышанные после разреза: второй раз их ждать не нужно
            at, was, ws = slot.pop('carry', None) or (None, 0.0, [])
            near = at is not None and abs(at - seg) < 0.5
            W = slot['W'] = {'seg': seg, 'off': 0.0, 'ok': [], 'wins': {}, 'emb': {}, 'spk': None, 'was': None,
                             'prev': [(w, k + was - seg, br) for w, k, br in ws if k + was > seg - 0.05] if near else []}
        dur = len(aud) / SR
        # Сменился голос — фраза кончается здесь, дальше новая строка (12.12.2026):
        # под мотор и музыку пауз нет, и в одной строке сходились все, кто говорил.
        # Второму нужно прозвучать около секунды — короче голоса не различить.
        cut, hold = None, dur + 1
        # Голоса сверяются, пока модель читает: оба — по одному потоку.
        off = W['off']
        win = aud[int(off * SR):]
        res, got = self.both(lambda: self.model.recognize(win, sample_rate=SR),
                             lambda: speakers.changes(aud, cache=W['wins']))
        at = ([p[0] for p in got[0][1:]] if got[0] else got[1]) if got else None
        # «Деление реплик: выключено» у Bodycam — фразу не режем и на ходу
        whole = self.mode != 'subs' and self.split == 'off'
        if whole:
            at = None
        if at and at[0] >= 0.6:
            if dur - at[0] >= 0.9:
                cut = at[0]
            else:
                hold = at[0]
        pieces = gigaam_pieces(res, dur - off, want_tokens=True)
        pieces = [p for p in pieces if p[3] > -1.0 and len(p) > 4 and not HALLU.search(p[2])]
        # слова: (текст, секунда от начала фразы, начало новой реплики — модель поставила тире)
        new = [(''.join(x[1] for x in w), off + w[0][0], i == 0 and k > 0)
               for k, p in enumerate(pieces) for i, w in enumerate(gigaam_words(p[4]))]
        if not cut and self.turns and (self.mode == 'subs' or self.split == 'full'):       # короткий чужой ответ — тоже конец фразы
            g = self.turns.live(win, pieces, speakers, W['emb'], off)
            if g:
                a, side = off + g[2], dur - off - g[2]
                if g[0] >= self.turns.LIVE_P and a >= 0.5 and side >= 0.6:
                    cut = a
                elif g[0] >= self.LIVE_HOLD:
                    hold = min(hold, a)
        if cut:
            slot['cut'] = (seg, cut)
            hold = cut
        ok = W['ok']
        last, word = (ok[-1][1], self._norm(ok[-1][0])) if ok else self.said_before(seg)

        def tail(ws):                # слова после уже показанных
            ws = [w for w in ws if w[1] > last + 0.06]
            if ws and ws[0][1] - last < 0.3 and self._norm(ws[0][0]) == word:
                ws = ws[1:]
            return ws
        new = tail(new)
        was, same = tail(W['prev']), True
        for i, x in enumerate(new):
            same = same and i < len(was) and self._norm(x[0]) == self._norm(was[i][0])
            # прозвучало давно — модель его уже не перепишет, второго прохода не ждём
            old = i + 1 < len(new) and dur - new[i + 1][1] >= self.LIVE_AGE
            if not (same or old) or x[1] >= hold - self.LIVE_NEAR:
                break
            ok.append(x)
        if ok:
            self.said = (seg, ok[-1][1], self._norm(ok[-1][0]))
        W['prev'] = new
        if cut:
            slot['carry'] = (seg + cut, seg, [w for w in new if w[1] >= cut - 0.15])
        elif dur - off > self.LIVE_WIN:
            # окно — вперёд, на самый тихий стык показанных слов; одно показанное слово остаётся в нём
            lv = self.turns.levels(aud) if self.turns else None
            c = [(float(lv[max(0, int(w[1] / 0.02) - 4):int(w[1] / 0.02) + 2].min()) if lv is not None else -w[1], w[1])
                 for w in ok[1:] if off + 0.8 < w[1] <= dur - self.LIVE_TAIL]
            if c:
                W['off'] = max(0.0, min(c)[1] - 0.06)
        # голос незаконченной: дважды один и тот же ответ — цвет; дальше 3 с не уточняется
        if not cut and dur >= 1.0 and W.get('spkd', 0) < 3.0 and not any(w[2] for w in ok):
            g = speakers.guess(aud[:int(3 * SR)])
            if g and g == W['was']:
                W['spk'] = g
            W['was'], W['spkd'] = g, dur
        slot['cost'] = time.time() - t
        if ok:
            lines = ['']
            for w, _, br in ok:
                if br and lines[-1]:
                    lines.append('')
                lines[-1] += (' ' if lines[-1] else '') + w.strip()
            self.emit({'kind': 'part', 'track': track, 'seg': round(seg, 2), 'lines': lines, 'spk': W['spk'] if len(lines) == 1 else None})

    def worker(self, stop, jobs, speakers):
        """Один поток на обе дорожки: видеокарта всё равно считает по очереди,
        а общая очередь сохраняет порядок реплик."""
        while not stop.is_set():
            try:
                track, st, en, aud = jobs.get(timeout=0.2)
            except queue.Empty:
                continue
            try:
                if st is None:       # метка «фраза ещё звучит», aud — slot
                    self.live_piece(track, aud, jobs, speakers)
                    continue
                if self.engine == 'gigaam':
                    self.utter_gigaam(track, st, en, aud, speakers)
                    self.emit_merged(speakers)
                    if self.live:
                        self.emit({'kind': 'partend', 'track': track, 'seg': round(st, 2)})
                    continue
                segs, _ = self.model.transcribe(
                    aud, language='ru', beam_size=5,
                    initial_prompt=self.vocab or None,
                    condition_on_previous_text=False,
                    vad_filter=True, vad_parameters={'min_silence_duration_ms': 300})
                # Каждая фраза — отдельное событие, а не весь кусок целиком.
                # Приложение показывает, ПО КАКОЙ фразе оно сделало вывод;
                # четырнадцатисекундный ком на эту роль не годится, а границы
                # фраз модель и так размечает вместе со временем.
                # Микрофон — всегда офицер; голоса различаем только на звуке ПК.
                diar = track != 'you'
                chunk_spk = None
                for s in segs:
                    txt = s.text.strip()
                    if not txt or is_hallucination(txt, s):
                        continue
                    lp = float(s.avg_logprob)
                    ev = {'kind': 'utt', 'track': track,
                          't0': round(st + float(s.start), 2),
                          't1': round(min(en, st + float(s.end)), 2),
                          'text': txt,
                          'conf': round(lp, 3), 'sure': bool(lp > -0.8)}
                    if diar:
                        piece = aud[int(float(s.start) * SR):int(float(s.end) * SR)]
                        spk, sim = speakers.who(piece)
                        if spk is None:
                            # фраза короче секунды — берём голос всего куска
                            # между паузами: обычно это один человек
                            if chunk_spk is None:
                                chunk_spk = speakers.who(aud, fallback=True)
                            spk, sim = chunk_spk
                        if spk:
                            ev['spk'] = spk
                            ev['spkSim'] = round(sim, 2)
                    self.emit(ev)
                self.emit_merged(speakers)
            except Exception as e:
                self.log('разбор реплики не удался: %s' % str(e)[:120])

    def emit_merged(self, speakers):
        """Два голоса оказались одним человеком — приложение переподпишет реплики."""
        for a, b in speakers.pop_merged():
            self.emit({'kind': 'spkmerge', 'from': a, 'to': b})

    def utter_gigaam(self, track, st, en, aud, speakers):
        """Тот же путь, что у Whisper: реплика — событие со временем,
        уверенностью и голосом (голоса — только на звуке игры)."""
        res = self.model.recognize(aud, sample_rate=SR)
        diar = track != 'you'
        chunk_spk = None
        pieces = gigaam_pieces(res, en - st, want_tokens=True)
        subs = self.mode == 'subs'
        if subs and pieces and len(pieces[0]) > 4:
            t, word = self.said_before(st)
            ws = gigaam_words(pieces[0][4])
            n = len(ws)
            while ws and (ws[0][0][0] <= t + 0.06 or (len(ws) == n and ws[0][0][0] - t < 0.3
                                                      and self._norm(''.join(x[1] for x in ws[0])) == word)):
                ws = ws[1:]
            if len(ws) < n:
                tk = [x for w in ws for x in w]
                p = pieces[0]
                pieces = ([(max(p[0], tk[0][0] - 0.05), p[1], ''.join(x[1] for x in tk).strip(), p[3], tk)] if tk else []) + pieces[1:]
        fine = diar and self.turns if subs or getattr(self, 'split', 'full') == 'full' else None
        # чужой короткий ответ внутри строки — своей репликой; «разрезана» и «не первая часть»
        cut = [fine.split(aud, q, speakers, None if subs else Turns.P_CAM) if fine and len(q) > 4 else [q] for q in pieces]
        pieces = [(p, k > 0, len(c) > 1) for c in cut for k, p in enumerate(c)]
        last = None                         # голос предыдущей части той же строки
        for piece, after, was_cut in pieces:
            a, b, txt, conf = piece[:4]
            if HALLU.search(txt):
                continue
            # Длинная реплика — голос по окнам; сменился внутри — строка режется
            # (двое без паузы выходили одной строкой субтитров, 06.11.2026)
            split = getattr(self, 'split', 'full')
            low = Speakers.RUN_MIN if (split == 'full' and Speakers.ONE_CUT) else Speakers.WIN_MIN
            runs = speakers.runs(aud[int(a * SR):int(b * SR)], short=split == 'full') \
                if diar and split != 'off' and (b - a) >= low else None
            if runs:
                parts = split_by_voice(piece, runs)
                if not parts:
                    # голос один — какой занимает больше времени
                    g = max(runs, key=lambda r: r[1] - r[0])
                    parts = [(a, b, txt, conf, g[2], g[3])]
                for pa, pb, pt, pc, pi, ps in parts:
                    if HALLU.search(pt):
                        continue
                    self.emit({'kind': 'utt', 'track': track,
                               't0': round(st + pa, 2), 't1': round(min(en, st + pb), 2),
                               'text': pt, 'conf': round(pc, 3), 'sure': bool(pc > GIGAAM_SURE), 'seg': round(st, 2),
                               'spk': 'S%d' % (pi + 1), 'spkSim': round(ps, 2)})
                    last = 'S%d' % (pi + 1)
                continue
            ev = {'kind': 'utt', 'track': track,
                  't0': round(st + a, 2), 't1': round(min(en, st + b), 2),
                  'text': txt, 'conf': round(conf, 3), 'sure': bool(conf > GIGAAM_SURE), 'seg': round(st, 2)}
            if diar:
                spk, sim = speakers.who(aud[int(a * SR):int(b * SR)], excl=last if after else None)
                if spk is None and (subs or was_cut):      # голос всего куска здесь — чужой
                    spk, sim = speakers.likely(aud[int(a * SR):int(b * SR)], last if after else None)
                    if spk:
                        ev['weak'] = True       # голос — догадка: к прошлой строке не приклеивать
                elif spk is None:
                    if chunk_spk is None:
                        chunk_spk = speakers.who(aud, fallback=True)
                    spk, sim = chunk_spk
                if spk:
                    ev['spk'] = spk
                    ev['spkSim'] = round(sim, 2)
                last = spk
            self.emit(ev)

    def start(self, vocab, mode='game', model=None, split=None, known=None, src='game', probe=False):
        """Начинает сцену и возвращает номер, с которого читать её события.

        Журнал событий общий на всю жизнь службы. Раньше приложение после
        повторного «Слушать» читало его с нуля и получало заодно «остановлено»
        от прошлой сцены — кнопка сама гасла, и нажимать приходилось дважды.
        Теперь граница сцены отдаётся явно.

        mode='pc' — временный режим для проверки по записи: звук ПК (видео
        задержания) разбирается за обе стороны сразу, потому что голос
        офицера в записи звучит не из микрофона, а из колонок.

        mode='subs' — «Субтитры игры»: только звук игры (src='pc' — весь звук
        ПК), микрофон не открывается вовсе; фразы отдаются и незаконченными.

        probe — «Проверка звука» (26.12.2026): то же прослушивание, но ещё и уровень
        дорожек (события level); само кончается через PROBE_MAX секунд.
        """
        with self.start_lock:
            if self.running:
                return self.scene_from
            # граница — до загрузки модели: строка «модель готова за N с»
            # относится уже к этой сцене
            with self.lock:
                self.scene_from = self.seq
            self.starting, self.cancelled = True, False
            try:
                self.ensure_model(model)
                ensure_spk_model(self.log)
            finally:
                self.starting = False
            if self.cancelled:
                self.log('запуск отменён — микрофон не открывался')
                raise StartCancelled()
            self.vocab = (vocab or '')[:900]
            self.mode = mode if mode in ('pc', 'subs') else 'game'
            subs = self.mode == 'subs'
            if subs:
                self.live = True
            if split in SPLIT_MODES:
                self.split = split
            # У каждой сцены свой флаг остановки и своя очередь. Общий флаг,
            # сброшенный через clear(), оставлял в живых потоки прошлой сцены,
            # если они не успели его заметить, — и звук шёл в разбор дважды.
            self.stop = stop = threading.Event()
            jobs = queue.Queue()
            self.said, self.trims = None, {}
            self.t0 = time.time()
            self.running = True
            pc_track = 'mix' if self.mode == 'pc' else 'around'
            segs = {'you': Segmenter(), pc_track: Segmenter()}
            quiet = {pc_track: Quiet(self.t0)}
            slots = {t: {} for t in segs}   # незаконченная фраза дорожки — для субтитров
            sg = segs[pc_track]
            # тихий голос (далеко, тихий микрофон): начало фразы — как раньше, а держится
            # она, пока звук вдвое громче фона, и берёт 0,25 с до первого громкого кадра.
            # Иначе тихая фраза рассыпалась на обрывки короче MIN_SPEECH и пропадала
            # (14.12.2026: −16 дБ при тихом фоне — замечено фраз 75 → 98 %, слов 38 → 58 %).
            # Только у тихих (KEEP_SOFT): громкую такое удержание склеивало с ответом
            # (15.12.2026, Bodycam: кусков длиннее 9 с 23 → 34 %; с ним — 24 %)
            sg.KEEP_K, sg.PRE_ROLL, sg.KEEP_SOFT = 2.0, 0.25, 6.0
            if subs:
                sg.SOFT_LEN = 4.5      # строки короче: их читают на ходу,
                sg.SILENCE_TAIL = 0.4  # и ответ другого человека — с новой строки
            heard = {}     # что слушает дорожка игры на самом деле — заполняет capture_game
            peaks = {t: 0.0 for t in segs} if probe else None   # громкость с прошлого события level

            def feeder(track):
                def on_chunk(chunk):
                    if track in quiet:
                        quiet[track].feed(chunk, time.time())
                    if peaks is not None and chunk.size:
                        peaks[track] = max(peaks[track], float(np.max(np.abs(chunk))))
                    sg, slot = segs[track], slots[track]
                    done = sg.push(chunk)
                    if not done:
                        done = self.live_cut(sg, slot)
                    for st, en, aud in done:
                        slot['done'] = st            # фраза закончена — незаконченной уже не нужна
                        jobs.put((track, st, en, aud))
                    self.live_feed(track, sg, jobs, slot)
                return on_chunk

            # тишина на дорожке — предупреждение в окне поверх игры, и снятие,
            # как только звук вернулся
            def watch():
                while not stop.wait(5):
                    now = time.time()
                    for track, q in quiet.items():
                        ch = q.check(now)
                        if ch:
                            key = 'pc' if track == 'around' and heard.get('source') == 'pc' else track
                            text = QUIET_TEXT[key] % Quiet.LIMIT
                            self.emit({'kind': 'warn', 'track': track, 'on': ch == 'on', 'text': text})
                            if ch == 'on':
                                self.log('тишина: ' + text)

            threading.Thread(target=watch, daemon=True).start()

            def meter():
                while not stop.wait(0.3):
                    lv = {t: round(peaks[t], 5) for t in peaks}
                    for t in peaks:
                        peaks[t] = 0.0
                    self.emit({'kind': 'level', 'you': lv.get('you', 0), 'game': lv.get(pc_track, 0),
                               'mic': heard.get('mic') or '', 'source': heard.get('source') or ''})
                    # окно закрыли посреди проверки — микрофон не должен остаться открытым
                    if self.stop is stop and time.time() - self.t0 > PROBE_MAX:
                        self.halt()

            if probe:
                threading.Thread(target=meter, daemon=True).start()

            # голоса — заново на каждую сцену: в новой сцене новые люди
            # знакомые голоса (напарники из прошлых сцен) — готовыми центрами
            self.speakers = Speakers(self.log, known)
            if subs:
                self.speakers.strict()
            if subs or getattr(self, 'split', 'full') == 'full':
                self.turns = self.turns or Turns(self.log)
            threading.Thread(target=self.worker, args=(stop, jobs, self.speakers), daemon=True).start()
            # Источник не открылся — это не заметка в журнале, а отдельное
            # событие: приложение показывает его офицеру. Иначе служба молча
            # «слушает» тишину, и сбой выглядит как «Bodycam не слышит».
            def fault(source, text, fix=''):
                self.emit({'kind': 'fault', 'source': source, 'text': text[:200], 'fix': fix})

            # микрофон закрыт настройками Windows — сказать сразу и как открыть:
            # иначе вся сцена пройдёт «в тишине» без единой ошибки
            blocked = None if subs else mic_blocked()
            if blocked:
                self.log('микрофон: ' + blocked)
                fault('микрофон', blocked, MIC_FIX)

            if not subs:
                threading.Thread(target=capture_voice,
                                 args=(stop, feeder('you'), self.log, fault, heard), daemon=True).start()
            threading.Thread(target=capture_game,
                             args=(stop, feeder(pc_track), self.log,
                                   'звук ПК (запись)' if self.mode == 'pc' else 'звук игры', fault,
                                   # в игре — только GTA5; запись с ПК играет плеер, её не сузить
                                   self.mode == 'game' or (subs and src != 'pc'), heard),
                             daemon=True).start()
            self.emit({'kind': 'state', 'running': True, 'mode': self.mode})
            self.log('слушаю' + (' — режим записи: звук ПК разбирается за обе стороны'
                                 if self.mode == 'pc' else ''))
            return self.scene_from

    def halt(self):
        self.live = False
        if not self.running:
            if self.starting:
                self.cancelled = True
            return
        self.stop.set()
        self.running = False
        self.emit({'kind': 'state', 'running': False})
        self.log('остановлено')


# ── HTTP ────────────────────────────────────────────────────────────────────
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer   # noqa: E402
from urllib.parse import urlparse, parse_qs                            # noqa: E402

SESSION = None


# ── Голосовой вопрос в Быстром ИИ (11.11.2026) ──────────────────────────
# Одна фраза: окно Alt+Q само пишет микрофон (только пока человек говорит)
# и присылает звук сюда; здесь — только распознавание GigaAM, звук нигде не
# сохраняется. Модель — общая с записью и субтитрами (shared_gigaam).
class Dictation:
    MAX_SEC = 21   # окно слушает до 20 с (ask_listen.js, MAX)

    def get(self):
        if _gigaam is None and not model_cached('gigaam-v3'):
            raise RuntimeError('нет модели GigaAM — скачайте её во вкладке Bodycam')
        return shared_gigaam()

    def recognize(self, pcm):
        if pcm.size < SR // 4:
            return ''
        pcm = pcm[:SR * self.MAX_SEC]
        res = self.get().recognize(pcm, sample_rate=SR)
        t = _re.sub(r'\s+', ' ', (res.text or '').replace('—', ' ')).strip()
        return '' if not t or HALLU.search(t) else t


DICT = Dictation()


# ── «Найти моменты» в разделе «Видео» (28.12.2026) ───────────────────────
# Готовый ролик, а не живая речь: звук лежит файлом (int16 LE, 16 кГц, моно — его
# достаёт и потом стирает приложение), поэтому фразы распознаются по нескольку сразу.
# Путь тот же, что у Bodycam: Segmenter → GigaAM → голоса, реплики — теми же событиями.
class Scan:
    """Один разбор за раз: start → state … → state с items."""
    FOLDER = 'protocol-moments-'      # читаем только из своей временной папки

    def __init__(self):
        self.lock = threading.Lock()
        self.stop = None
        self.st = {'state': 'none'}

    def busy(self):
        return self.st['state'] == 'run'

    def start(self, path, split='off'):
        path = os.path.realpath(str(path or ''))
        if not os.path.basename(os.path.dirname(path)).startswith(self.FOLDER) or not os.path.isfile(path):
            raise ValueError('нет такого файла')
        with self.lock:
            if self.busy():
                raise ValueError('разбор уже идёт')
            self.stop = stop = threading.Event()
            self.st = st = {'state': 'run', 'p': 0.0}
        threading.Thread(target=self._run, args=(path, split if split in SPLIT_MODES else 'off', stop, st), daemon=True).start()

    def cancel(self):
        if self.stop is not None:
            self.stop.set()

    def state(self):
        st = dict(self.st)
        if st['state'] in ('done', 'error', 'off'):
            self.st = {'state': 'none'}      # отдан — реплики в памяти службы не остаются
        return st

    def _run(self, path, split, stop, st):
        try:
            items = self.read(path, split, stop, st)
            st.update({'state': 'off'} if stop.is_set() else {'items': items, 'p': 1.0, 'state': 'done'})
        except Exception as e:
            st.update({'error': str(e)[:200], 'state': 'error'})

    def read(self, path, split, stop, st, model=None):
        from concurrent.futures import ThreadPoolExecutor
        from collections import deque
        model = model or DICT.get()
        ses = Session('gigaam-v3')
        ses.engine, ses.mode, ses.split = 'gigaam', 'pc', split
        note = lambda t: None    # noqa: E731
        ensure_spk_model(note)
        speakers = Speakers(note)
        ses.turns = Turns(note) if split == 'full' else None

        class Ready:              # utter_gigaam спрашивает модель — ответ уже готов
            res = None

            def recognize(self, aud, sample_rate=SR):
                return self.res
        ses.model = ready = Ready()
        raw = np.memmap(path, dtype='<i2', mode='r') if os.path.getsize(path) >= 2 else np.zeros(0, dtype='<i2')
        sg = Segmenter()
        sg.KEEP_K, sg.PRE_ROLL, sg.KEEP_SOFT = 2.0, 0.25, 6.0      # как у Bodycam
        items, wait = [], deque()
        n = max(1, min(4, (os.cpu_count() or 4) // 4))

        def take():
            s, e, aud, fut = wait.popleft()
            ready.res = fut.result()
            ses.utter_gigaam('mix', s, e, aud, speakers)
            ses.emit_merged(speakers)
            items.extend(x for x in ses.events if x['kind'] in ('utt', 'spkmerge'))
            ses.events = []
            st['p'] = round(min(1.0, e * SR / max(1, raw.size)), 3)
        with ThreadPoolExecutor(n) as pool:
            step = SR // 10
            for i in range(0, raw.size + SR * 2, step):
                if stop.is_set():
                    break
                chunk = np.asarray(raw[i:i + step], dtype=np.float32) / 32768.0 if i < raw.size else np.zeros(step, dtype=np.float32)
                for s, e, aud in sg.push(chunk):
                    wait.append((s, e, aud, pool.submit(model.recognize, aud, sample_rate=SR)))
                while wait and (len(wait) > n * 2 or wait[0][3].done()) and not stop.is_set():
                    take()
            while wait and not stop.is_set():
                take()
            for w in wait:
                w[3].cancel()
        del raw
        return items


SCAN = Scan()


# ── Голос персонажа (22.12.2026) ─────────────────────────────────────────
# Озвучка фраз отыгровки: Silero TTS v5 (русская, на процессоре, лицензия
# CC BY-NC-SA 4.0 — Protocol бесплатный). Модель — архив torch.package: она
# сама выполняет свой код при загрузке, поэтому берётся только файл со сверенной
# суммой (список установки) или файл разработчика. Модель грузится при первой
# фразе и живёт, пока жива служба (служба сама закрывается после простоя).
TTS_MODEL = os.environ.get('PROTOCOL_TTS_MODEL') or os.path.join(HERE, 'models', 'v5_6_ru.pt')
TTS_SPEAKERS = ('aidar', 'eugene', 'baya', 'kseniya', 'xenia')
TTS_RATES = ('x-slow', 'slow', 'medium', 'fast', 'x-fast')
TTS_PITCHES = ('x-low', 'low', 'medium', 'high', 'x-high')
TTS_SR = 48000
TTS_MAX = 1000          # знаков на одну фразу: дольше — уже не реплика
TTS_PIECE = 700         # кусками по предложениям: длинный кусок модель не берёт

_LAT = {'a': 'а', 'b': 'б', 'c': 'к', 'd': 'д', 'e': 'е', 'f': 'ф', 'g': 'г', 'h': 'х', 'i': 'и',
        'j': 'дж', 'k': 'к', 'l': 'л', 'm': 'м', 'n': 'н', 'o': 'о', 'p': 'п', 'q': 'к', 'r': 'р',
        's': 'с', 't': 'т', 'u': 'у', 'v': 'в', 'w': 'в', 'x': 'кс', 'y': 'й', 'z': 'з'}
_LAT2 = (('sh', 'ш'), ('ch', 'ч'), ('zh', 'ж'), ('kh', 'х'), ('ph', 'ф'), ('th', 'т'), ('ya', 'я'),
         ('yu', 'ю'), ('yo', 'ё'), ('ee', 'и'), ('oo', 'у'), ('ck', 'к'))
_LAT_NAME = dict(zip('ABCDEFGHIJKLMNOPQRSTUVWXYZ', ('эй', 'би', 'си', 'ди', 'и', 'эф', 'джи', 'эйч', 'ай', 'джей',
                     'кей', 'эл', 'эм', 'эн', 'оу', 'пи', 'кью', 'ар', 'эс', 'ти', 'ю', 'ви', 'дабл ю', 'экс', 'уай', 'зед')))
_RU_NAME = dict(zip('БВГДЖЗКЛМНПРСТФХЦЧШЩ', ('бэ', 'вэ', 'гэ', 'дэ', 'жэ', 'зэ', 'ка', 'эл', 'эм', 'эн', 'пэ', 'эр',
                    'эс', 'тэ', 'эф', 'ха', 'цэ', 'че', 'ша', 'ща')))
# сокращения с гласной, которые читаются по буквам (без гласных — по буквам и так)
_RU_ABBR = {'УК', 'АК', 'ЭК', 'ОВД', 'МВД', 'ГИБДД', 'ОПГ', 'ИП', 'ООО'}
_ONES = ('ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять',
         'десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать',
         'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать')
_TENS = ('', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят',
         'восемьдесят', 'девяносто')
_HUNDS = ('', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот',
          'восемьсот', 'девятьсот')


def _num_words(n, fem=False):
    """Целое 0…999 999 999 словами (именительный падеж)."""
    if n == 0:
        return _ONES[0]

    def tri(x, f):
        out = []
        if x >= 100:
            out.append(_HUNDS[x // 100])
            x %= 100
        if x >= 20:
            out.append(_TENS[x // 10])
            x %= 10
        if x:
            w = _ONES[x]
            if f and x == 1:
                w = 'одна'
            elif f and x == 2:
                w = 'две'
            out.append(w)
        return out

    def form(x, one, few, many):
        x %= 100
        if 11 <= x <= 19:
            return many
        return one if x % 10 == 1 else few if 2 <= x % 10 <= 4 else many

    words = []
    mil, rest = divmod(n, 1000000)
    th, low = divmod(rest, 1000)
    if mil:
        words += tri(mil, False) + [form(mil, 'миллион', 'миллиона', 'миллионов')]
    if th:
        words += tri(th, True) + [form(th, 'тысяча', 'тысячи', 'тысяч')]
    words += tri(low, fem)
    return ' '.join(words)


def tts_text(text):
    """Текст — в то, что модель прочтёт: цифры словами, латиница русскими буквами,
    без служебных знаков. Модель знает только кириллицу и пунктуацию."""
    t = str(text or '')
    t = _re.sub(r'[\r\n\t]+', '. ', t)
    t = _re.sub(r'(?<=\d)[ \u00a0\u202f](?=\d{3}(?!\d))', '', t)        # «20 000» — одно число
    t = _re.sub(r'\$\s?(\d+(?:[.,]\d+)?)', r'\1 долларов', t)             # «$500» — «500 долларов»
    t = t.replace('$', ' долларов ').replace('%', ' процентов ').replace('№', ' номер ').replace('&', ' и ')

    t = _re.sub(r'<[^>]*>', ' ', t)
    for a, b in (('ст', 'статья'), ('ч', 'часть'), ('п', 'пункт'), ('гл', 'глава'), ('мин', 'минут'), ('сек', 'секунд')):
        t = _re.sub(r'\b' + a + r'\.\s*(?=\d)', b + ' ', t, flags=_re.I)

    def abbr(m):
        w = m.group(0)
        if _re.fullmatch(r'[A-Z]{2,5}', w):
            return ' ' + ' '.join(_LAT_NAME[c] for c in w) + ' '
        if w in _RU_ABBR or (len(w) >= 2 and not _re.search(r'[АЕЁИОУЫЭЮЯ]', w)):
            return ' ' + ' '.join(_RU_NAME.get(c, c.lower()) for c in w) + ' '
        return w
    t = _re.sub(r'\b[A-ZА-ЯЁ]{2,6}\b', abbr, t)

    def lat(m):
        w = m.group(0).lower()
        for a, b in _LAT2:
            w = w.replace(a, b)
        return ''.join(_LAT.get(c, c) for c in w)
    t = _re.sub(r'[A-Za-z]+', lat, t)

    def num(m):
        s = m.group(0).replace(' ', '')
        if '.' in s or ',' in s:
            a, b = _re.split(r'[.,]', s, maxsplit=1)
            if len(a) <= 9 and len(b) <= 3:
                return ' ' + _num_words(int(a)) + ' точка ' + ' '.join(_ONES[int(c)] for c in b) + ' '
            return ' '.join(_ONES[int(c)] for c in s if c.isdigit())
        if len(s) > 9:
            return ' '.join(_ONES[int(c)] for c in s)
        return ' ' + _num_words(int(s)) + ' '
    t = _re.sub(r'\d+(?:[.,]\d+)?', num, t)
    t = _re.sub(r'[^0-9А-Яа-яЁё.,!?:;\-—–()«»"\' ]+', ' ', t)
    t = _re.sub(r'\s+', ' ', t)
    return _re.sub(r'\s+([.,!?:;])', r'\1', t).strip()


def tts_pieces(t, size=TTS_PIECE):
    """Кусками не длиннее size — по концам предложений, иначе по пробелам."""
    out, cur = [], ''
    for s in _re.split(r'(?<=[.!?…])\s+', t):
        while len(s) > size:
            cut = s.rfind(' ', 0, size)
            cut = cut if cut > size // 2 else size
            if cur:
                out.append(cur)
                cur = ''
            out.append(s[:cut].strip())
            s = s[cut:].strip()
        if cur and len(cur) + 1 + len(s) > size:
            out.append(cur)
            cur = s
        else:
            cur = (cur + ' ' + s).strip()
    if cur:
        out.append(cur)
    return [p for p in out if _re.search(r'[А-Яа-яЁё]', p)]


def _ssml(piece, rate, pitch):
    esc = piece.replace('&', ' и ').replace('<', ' ').replace('>', ' ')
    return '<speak><prosody rate="%s" pitch="%s">%s</prosody></speak>' % (rate, pitch, esc)


class Voicer:
    def __init__(self):
        self.model = None
        self.lock = threading.Lock()

    def get(self):
        if self.model is None:
            if not os.path.exists(TTS_MODEL):
                raise RuntimeError('нет модели «Быстрого» голоса — скачайте её в разделе Voice')
            import torch
            torch.set_num_threads(2)   # игре — остальное
            import warnings
            # файл открывает Python, а не torch: русские буквы в пути (C:\Users\Иван) torch не читает — «No such file» (25.12.2026)
            with warnings.catch_warnings(), open(TTS_MODEL, 'rb') as f:   # код модели пишет предупреждения о своих же регулярках
                warnings.simplefilter('ignore')
                m = torch.package.PackageImporter(f).load_pickle('tts_models', 'model')
            m.to(torch.device('cpu'))
            self.model = m
        return self.model

    def say(self, text, speaker, rate='medium', pitch='medium'):
        """Фраза → int16 моно 48 кГц (bytes) и длительность, с."""
        if speaker not in TTS_SPEAKERS:
            raise ValueError('нет такого голоса')
        rate = rate if rate in TTS_RATES else 'medium'
        pitch = pitch if pitch in TTS_PITCHES else 'medium'
        t = tts_text(str(text or '')[:TTS_MAX])
        pieces = tts_pieces(t)
        if not pieces:
            raise ValueError('нечего озвучивать')
        import torch
        with self.lock:
            m = self.get()
            parts = []
            gap = torch.zeros(int(TTS_SR * 0.12))
            for p in pieces:
                with torch.no_grad():
                    if rate == 'medium' and pitch == 'medium':
                        a = m.apply_tts(text=p, speaker=speaker, sample_rate=TTS_SR)
                    else:
                        try:
                            a = m.apply_tts(ssml_text=_ssml(p, rate, pitch), speaker=speaker, sample_rate=TTS_SR)
                        except Exception:
                            a = m.apply_tts(text=p, speaker=speaker, sample_rate=TTS_SR)
                if parts:
                    parts.append(gap)
                parts.append(a.flatten())
            audio = torch.cat(parts).clamp(-1, 1)
        pcm = (audio * 32767).to(torch.int16).numpy().tobytes()
        return pcm, len(pcm) / 2 / TTS_SR


# «Живой» голос: Qwen3-TTS (Apache-2.0). До 24.12.2026 его запускал PyTorch (torch с CUDA, ~10 ГБ скачать, ~4,5 ГБ
# видеопамяти, 5 с на фразу, только NVIDIA). Теперь — готовая программа qwentts.cpp (C++/GGML, MIT) рядом с моделями:
# Vulkan на любой видеокарте, без неё — процессор; 2,7 ГБ скачать, ~2,9 ГБ видеопамяти, фраза ~0,5 с. Модели те же, сжатые
# до 4 бит; автор разницы на слух не нашёл. Две модели:
#   design-q4 (VoiceDesign) — создаёт голос по описанию словами; от фразы к фразе звучит разными людьми,
#     поэтому им делается только образец — один раз;
#   base-q4 (Base) — говорит каждую фразу голосом образца, по его отпечатку (x-vector: ref_text не давать,
#     с ним модель копирует интонацию образца).
# Описание эмоции Base не даётся — голос уплывает; подачу задаёт сам текст. В памяти — одна модель за раз.
LIVE_DIR = os.environ.get('PROTOCOL_LIVE_MODEL') or os.path.join(HERE, 'models', 'live')
LIVE_SR = 24000
LIVE_PIECE = 220        # знаков на кусок: длинный кусок модель читает хуже
LIVE_REF_MAX = 15.0     # секунд образца — больше отпечатку не нужно
LIVE_DESIGN_MAX = 400   # знаков в описании голоса
LIVE_GPU_MB = 2500      # меньше свободно на видеокарте — фраза готовится на процессоре
LIVE_CODEC = 'codec-q8.gguf'
LIVE_TALKER = {'base': 'base-q4.gguf', 'design': 'design-q4.gguf'}
LIVE_ZIP = 'engine.zip'
LIVE_EXE = 'tts-server.exe'


def live_files(kind):
    return [os.path.join(LIVE_DIR, f) for f in (LIVE_ZIP, LIVE_CODEC, LIVE_TALKER['design' if kind == 'design' else 'base'])]


def live_ready(kind='base'):
    return all(os.path.exists(f) for f in live_files(kind))


def live_engine():
    """Программа из engine.zip → путь к .exe. Распаковывается один раз; пропал или обрезан файл (антивирус) — заново."""
    import zipfile
    d = os.path.join(LIVE_DIR, 'engine')
    try:
        with zipfile.ZipFile(os.path.join(LIVE_DIR, LIVE_ZIP)) as z:
            for i in z.infolist():
                p = os.path.join(d, i.filename)
                if i.is_dir() or (os.path.isfile(p) and os.path.getsize(p) == i.file_size):
                    continue
                z.extract(i, d)
    except (OSError, zipfile.BadZipFile) as e:
        raise RuntimeError('программа «Живого» голоса не распаковалась: ' + str(e)[:120])
    return os.path.join(d, LIVE_EXE)


def live_device(text):
    """Ответ «--list-devices» → на чём говорить: отдельная видеокарта с местом под модель, иначе процессор.
    Встроенная графика не берётся: на ней фраза готовится дольше, чем на процессоре (замер 24.12.2026: 10,7 с против 4,3)."""
    best = ('CPU', 0)
    for m in _re.finditer(r'^\s*(\S+)\s+gpu\s+(\d+)\s*/\s*\d+\s*MiB', text or '', _re.M):
        if int(m.group(2)) >= LIVE_GPU_MB and int(m.group(2)) > best[1]:
            best = (m.group(1), int(m.group(2)))
    return best[0]


def upsample2(x):
    """24 → 48 кГц: нули между отсчётами и фильтр — без «звона» линейной интерполяции."""
    y = np.zeros(len(x) * 2, dtype=np.float32)
    y[::2] = x * 2
    return _lowpass(y, LIVE_SR * 2, LIVE_SR * 0.46)


def read_ref(path):
    """Образец голоса → моно float32 и частота; не длиннее LIVE_REF_MAX."""
    import soundfile as sf
    a, sr = sf.read(path, dtype='float32', always_2d=True)
    a = a.mean(1)
    a = a[:int(sr * LIVE_REF_MAX)]
    if len(a) < sr * 1.0:
        raise ValueError('образец голоса короче секунды')
    return a, sr


def tie_child(proc):
    """Программа закрывается вместе со службой, даже снятой через «Диспетчер задач»: иначе держала бы видеопамять дальше.
    Ссылку на «задание» Windows вернуть — пока она жива, жива и программа."""
    try:
        import ctypes
        from ctypes import wintypes as w

        class Basic(ctypes.Structure):
            _fields_ = [('a', ctypes.c_int64), ('b', ctypes.c_int64), ('flags', w.DWORD), ('c', ctypes.c_size_t), ('d', ctypes.c_size_t),
                        ('e', w.DWORD), ('f', ctypes.c_size_t), ('g', w.DWORD), ('h', w.DWORD)]

        class Ext(ctypes.Structure):
            _fields_ = [('basic', Basic), ('io', ctypes.c_uint64 * 6), ('m', ctypes.c_size_t * 4)]
        k = ctypes.WinDLL('kernel32', use_last_error=True)
        k.CreateJobObjectW.restype = w.HANDLE
        k.CreateJobObjectW.argtypes = [ctypes.c_void_p, w.LPCWSTR]
        k.SetInformationJobObject.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD]
        k.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
        job = k.CreateJobObjectW(None, None)
        info = Ext()
        info.basic.flags = 0x2000                     # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if job and k.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)) and k.AssignProcessToJobObject(job, int(proc._handle)):
            return job
    except Exception:
        pass
    return None


def close_job(job):
    if job:
        try:
            import ctypes
            ctypes.windll.kernel32.CloseHandle(ctypes.c_void_p(job))
        except Exception:
            pass


def trim_ram(handle=None):
    """Отдать Windows память, которая сейчас не нужна: после загрузки модели на видеокарту её файл ещё числится за
    программой (~2,7 ГБ). Понадобится — вернётся сама."""
    try:
        import ctypes
        ctypes.windll.psapi.EmptyWorkingSet(ctypes.c_void_p(int(handle)))
    except Exception:
        pass


class LiveVoicer:
    START_SEC = 90          # первый запуск на видеокарте собирает шейдеры — до десятков секунд

    def __init__(self):
        self.model = None          # запущенная программа (Popen)
        self.kind = ''
        self.device = ''           # 'gpu' | 'cpu'
        self.dev = ''              # имя устройства у программы: Vulkan0, CPU
        self.port = 0
        self.voices = {}           # путь образца → (время изменения, имя голоса)
        self.job = None
        self.lock = threading.Lock()

    def _unload(self):
        p, self.model, self.kind, self.voices = self.model, None, '', {}
        if p is not None:
            try:
                p.kill()
                p.wait(10)
            except Exception:
                pass
        close_job(self.job)
        self.job = None

    def drop(self):
        with self.lock:
            self._unload()

    def _alive(self):
        return self.model is not None and self.model.poll() is None

    def _env(self):
        # Без этого Windows иногда кладёт ~1 ГБ модели в обычную память: видеокарта читает её через шину, и каждая фраза
        # до перезапуска готовится в 5–10 раз дольше (замер 24.12.2026: 7 запусков из 7 против 0 из 6)
        return dict(os.environ, GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM='1')

    def _pick(self, exe):
        want = os.environ.get('PROTOCOL_LIVE_DEVICE')
        if want:
            return want
        import subprocess
        try:
            r = subprocess.run([exe, '--list-devices'], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                               timeout=30, creationflags=0x08000000, env=self._env(), cwd=os.path.dirname(exe))
            return live_device(r.stdout.decode('utf-8', 'replace'))
        except Exception:
            return 'CPU'

    def _spawn(self, exe, kind, dev):
        import subprocess
        import socket
        import urllib.request
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            self.port = s.getsockname()[1]
        # пути — от папки программы, без имени пользователя: русские буквы в них (C:\Users\Иван) она не читает (25.12.2026)
        f = [os.path.relpath(x, os.path.dirname(exe)) for x in live_files(kind)]
        # вывод программы не читается и не хранится: в нём может оказаться текст фразы
        p = subprocess.Popen([exe, '--model', f[2], '--codec', f[1], '--device', dev, '--host', '127.0.0.1', '--port', str(self.port),
                              '--lang', 'Russian'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             creationflags=0x08000000, env=self._env(), cwd=os.path.dirname(exe))
        self.model, self.job, self.voices = p, tie_child(p), {}
        end = time.time() + self.START_SEC
        while p.poll() is None and time.time() < end:
            try:
                urllib.request.urlopen('http://127.0.0.1:%d/health' % self.port, timeout=2).read()
                self.kind, self.dev, self.device = kind, dev, 'cpu' if dev == 'CPU' else 'gpu'
                return True
            except Exception:
                time.sleep(0.05)
        self._unload()
        return False

    def _load(self, kind, cpu=False):
        if self.kind == kind and self._alive() and not (cpu and self.device != 'cpu'):
            return
        if not live_ready(kind):
            raise RuntimeError('«Живой» голос не установлен целиком — раздел Voice')
        self._unload()
        exe = live_engine()
        dev = 'CPU' if cpu else self._pick(exe)
        if not self._spawn(exe, kind, dev) and (dev == 'CPU' or not self._spawn(exe, kind, 'CPU')):
            raise RuntimeError('«Живой» голос не запустился — удалите его в разделе Voice и скачайте снова')

    def _post(self, path, body):
        import urllib.request
        import urllib.error
        r = urllib.request.Request('http://127.0.0.1:%d%s' % (self.port, path), json.dumps(body).encode('utf-8'), {'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(r, timeout=300) as a:
                return a.read()
        except urllib.error.HTTPError as e:
            raise RuntimeError('«Живой» голос: ' + e.read().decode('utf-8', 'replace')[:160])

    def warm(self, kind='base'):
        with self.lock:
            self._load(kind)

    def _voice(self, ref):
        st = os.stat(ref)
        got = self.voices.get(ref)
        if got and got[0] == st.st_mtime:
            return got[1]
        import base64
        a, sr = read_ref(ref)
        name = 'v%d' % (len(self.voices) + 1) if not got else got[1]
        pcm = (np.clip(a, -1, 1) * 32767).astype('<i2').tobytes()
        self._post('/v1/audio/voices', {'name': name, 'wav_b64': base64.b64encode(wav_bytes(pcm, sr)).decode('ascii')})
        self.voices[ref] = (st.st_mtime, name)
        return name

    def _speak(self, text, seed, **k):
        """Один кусок → float32 24 кГц. Предел длины — с запасом от текста: сбившись, модель тянула бы звук минутами."""
        b = self._post('/v1/audio/speech', dict({'input': text, 'language': 'Russian', 'response_format': 'pcm', 'seed': seed,
                                                 'max_new_tokens': min(2048, 60 + 4 * len(text))}, **k))
        return np.frombuffer(b[:len(b) // 2 * 2], dtype='<i2').astype(np.float32) / 32767

    def _run(self, kind, fn):
        """fn на загруженной модели. Программа упала (видеопамять заняла игра, сбросился драйвер) — ещё раз на процессоре."""
        with self.lock:
            self._load(kind)
            try:
                out = fn()
                if out and all(len(x) for x in out):
                    return out
            except ValueError:
                raise
            except Exception:
                if self._alive() and self.device == 'cpu':
                    raise
            self._unload()
            self._load(kind, cpu=True)
            out = fn()
            if not out or not all(len(x) for x in out):
                raise RuntimeError('«Живой» голос не прочитал фразу — попробуйте другими словами')
            return out

    def _after(self):
        if self.device == 'gpu' and self._alive():
            trim_ram(self.model._handle)

    def say(self, text, ref):
        """Фраза голосом образца ref → int16 моно 48 кГц (bytes) и длительность, с."""
        import zlib
        t = tts_text(str(text or '')[:TTS_MAX])
        pieces = tts_pieces(t, LIVE_PIECE)
        if not pieces:
            raise ValueError('нечего озвучивать')
        if not ref or not os.path.isfile(ref):
            raise ValueError('нет образца голоса')
        # одна и та же фраза — одна и та же озвучка
        seed = zlib.crc32(t.encode('utf-8')) & 0x7fffffff
        out = self._run('base', lambda: [self._speak(p, seed, voice=self._voice(ref)) for p in pieces])
        self._after()
        return self._pcm(out, LIVE_SR)

    def design(self, instruct, text, seed=0):
        """Новый голос по описанию → (образец 24 кГц int16, звук 48 кГц int16, длительность)."""
        ins = ' '.join(str(instruct or '').split())[:LIVE_DESIGN_MAX]
        if len(ins) < 3:
            raise ValueError('опишите голос хоть парой слов')
        t = tts_text(str(text or '')[:300])
        if not _re.search(r'[А-Яа-яЁё]', t):
            raise ValueError('нечего озвучивать')
        a = self._run('design', lambda: [self._speak(t, int(seed) & 0x7fffffff, voice='', instructions=ins)])[0]
        self._after()
        ref = (np.clip(a, -1, 1) * 32767).astype('<i2').tobytes()
        pcm, sec = self._pcm([a], LIVE_SR)
        return ref, pcm, sec

    @staticmethod
    def _pcm(parts, sr):
        gap = np.zeros(int(sr * 0.15), dtype=np.float32)
        seq = []
        for p in parts:
            if seq:
                seq.append(gap)
            seq.append(p)
        a = np.concatenate(seq) if seq else np.zeros(1, dtype=np.float32)
        peak = float(np.max(np.abs(a))) if len(a) else 0
        if peak > 0.98:
            a = a * (0.95 / peak)
        a = upsample2(a) if sr == LIVE_SR else resample(a, sr, TTS_SR)
        pcm = (np.clip(a, -1, 1) * 32767).astype('<i2').tobytes()
        return pcm, len(pcm) / 2 / TTS_SR


def wav_bytes(pcm, sr=TTS_SR):
    import wave
    b = io.BytesIO()
    with wave.open(b, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm)
    return b.getvalue()


VOICER = Voicer()
LIVE = LiveVoicer()


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def _send(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        try:
            self.wfile.write(body)
        except Exception:
            pass

    def _body(self):
        try:
            n = int(self.headers.get('Content-Length') or 0)
            return json.loads(self.rfile.read(n).decode('utf-8')) if n else {}
        except Exception:
            return {}

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == '/health':
            return self._send({'ok': True, 'api': API, 'running': SESSION.running, 'mode': SESSION.mode,
                               'device': SESSION.device, 'model': SESSION.model_size,
                               'loaded': SESSION.model is not None, 'tts': VOICER.model is not None, 'scan': SCAN.busy()})
        if u.path == '/scan':
            return self._send(dict(SCAN.state(), ok=True))
        if u.path == '/events':
            q = parse_qs(u.query)
            since = int((q.get('since') or ['0'])[0])
            # ждём недолго, чтобы приложение не опрашивало вхолостую
            deadline = time.time() + 8.0
            while time.time() < deadline:
                items, seq = SESSION.since(since)
                if items:
                    return self._send({'items': items, 'seq': seq,
                                       'running': SESSION.running})
                time.sleep(0.15)
            return self._send({'items': [], 'seq': SESSION.seq, 'running': SESSION.running})
        if u.path == '/voice':
            # центр голоса сцены — приложение запоминает напарника (только числа, без звука)
            q = parse_qs(u.query)
            sp = SESSION.speakers
            if 'spk' not in q:
                # все голоса разом — приложение берёт их при «Стоп»
                every = {}
                for i in range(len(sp.cent) if sp is not None else 0):
                    g = sp.voice_of('S%d' % (i + 1))
                    if g:
                        every['S%d' % (i + 1)] = {'ok': True, 'vec': [round(float(x), 5) for x in g[0]], 'n': g[1]}
                return self._send({'ok': True, 'voices': every})
            got = sp.voice_of((q.get('spk') or [''])[0]) if sp is not None else None
            if not got:
                return self._send({'ok': False, 'error': 'нет такого голоса'})
            vec, n = got
            return self._send({'ok': True, 'vec': [round(float(x), 5) for x in vec], 'n': n})
        return self._send({'error': 'нет такого адреса'}, 404)

    def do_POST(self):
        u = urlparse(self.path)
        if u.path == '/net':
            net_off(self._body().get('off'))
            return self._send({'ok': True, 'off': NET_OFF[0]})
        if u.path == '/start':
            b = self._body()
            try:
                known = b.get('known') if isinstance(b.get('known'), list) else None
                since = SESSION.start(b.get('vocab') or '', b.get('mode') or 'game', b.get('model'), b.get('split'), known[:16] if known else None,
                                      b.get('src') or 'game', probe=bool(b.get('probe')))
            except StartCancelled:
                return self._send({'ok': False, 'cancelled': True, 'error': 'запуск отменён'})
            except Exception as e:
                return self._send({'ok': False, 'error': str(e)[:300]}, 500)
            sp = SESSION.speakers
            return self._send({'ok': True, 'device': SESSION.device,
                               'since': since, 'mode': SESSION.mode, 'model': SESSION.model_size,
                               'known': sp.known_map() if sp is not None else {}})
        if u.path == '/split':
            v = self._body().get('split')
            if v not in SPLIT_MODES:
                return self._send({'ok': False, 'error': 'нет такого режима'}, 400)
            SESSION.split = v
            return self._send({'ok': True, 'split': v})
        if u.path == '/live':
            SESSION.live = bool(self._body().get('on'))
            return self._send({'ok': True, 'live': SESSION.live})
        if u.path == '/scan':
            b = self._body()
            try:
                SCAN.start(b.get('path'), b.get('split') or 'off')
                return self._send({'ok': True})
            except Exception as e:
                return self._send({'ok': False, 'error': str(e)[:200]})
        if u.path == '/scan-stop':
            self._body()
            SCAN.cancel()
            return self._send({'ok': True})
        if u.path == '/dictate':
            # звук — int16 LE, 16 кГц, моно, base64
            import base64
            try:
                raw = base64.b64decode(self._body().get('pcm') or '')
                pcm = np.frombuffer(raw[:len(raw) // 2 * 2], dtype='<i2').astype(np.float32) / 32768.0
                return self._send({'ok': True, 'text': DICT.recognize(pcm)})
            except Exception as e:
                return self._send({'ok': False, 'error': str(e)[:200]}, 500)
        if u.path == '/dictate-warm':
            self._body()   # дочитать тело: соединение живое, остаток сломал бы следующий запрос
            # модель грузится, пока человек говорит, — к концу фразы уже готова
            def warm():
                try:
                    DICT.get()
                except Exception:
                    pass
            threading.Thread(target=warm, daemon=True).start()
            return self._send({'ok': True})
        if u.path == '/tts':
            # фраза персонажа → WAV (int16, 48 кГц, моно) в base64; текст нигде не хранится
            import base64
            b = self._body()
            try:
                pcm, sec = VOICER.say(b.get('text') or '', b.get('speaker') or '', b.get('rate') or 'medium',
                                      b.get('pitch') or 'medium')
                return self._send({'ok': True, 'sec': round(sec, 2), 'sr': TTS_SR,
                                   'wav': base64.b64encode(wav_bytes(pcm)).decode('ascii')})
            except ValueError as e:
                return self._send({'ok': False, 'error': str(e)[:200]}, 400)
            except Exception as e:
                return self._send({'ok': False, 'error': str(e)[:200]}, 500)
        if u.path == '/tts-warm':
            self._body()
            def warm_tts():
                try:
                    with VOICER.lock:
                        VOICER.get()
                except Exception:
                    pass
            threading.Thread(target=warm_tts, daemon=True).start()
            return self._send({'ok': True})
        if u.path == '/live-say':
            # фраза «Живым» голосом: ref — путь к образцу (его выбирает главный процесс); текст нигде не хранится
            import base64
            b = self._body()
            try:
                pcm, sec = LIVE.say(b.get('text') or '', b.get('ref') or '')
                return self._send({'ok': True, 'sec': round(sec, 2), 'sr': TTS_SR, 'device': LIVE.device,
                                   'wav': base64.b64encode(wav_bytes(pcm)).decode('ascii')})
            except ValueError as e:
                return self._send({'ok': False, 'error': str(e)[:200]}, 400)
            except Exception as e:
                return self._send({'ok': False, 'error': str(e)[:200]}, 500)
        if u.path == '/live-design':
            # новый голос по описанию: образец (24 кГц) — сохранить, звук (48 кГц) — послушать
            import base64
            b = self._body()
            try:
                ref, pcm, sec = LIVE.design(b.get('instruct') or '', b.get('text') or '', b.get('seed') or 0)
                return self._send({'ok': True, 'sec': round(sec, 2), 'device': LIVE.device,
                                   'ref': base64.b64encode(wav_bytes(ref, LIVE_SR)).decode('ascii'),
                                   'wav': base64.b64encode(wav_bytes(pcm)).decode('ascii')})
            except ValueError as e:
                return self._send({'ok': False, 'error': str(e)[:200]}, 400)
            except Exception as e:
                return self._send({'ok': False, 'error': str(e)[:200]}, 500)
        if u.path == '/live-warm':
            kind = 'design' if self._body().get('kind') == 'design' else 'base'
            def warm_live():
                try:
                    LIVE.warm(kind)
                except Exception:
                    pass
            threading.Thread(target=warm_live, daemon=True).start()
            return self._send({'ok': True})
        if u.path == '/live-drop':
            # видеопамять — игре: модель выгружается, служба живёт
            self._body()
            LIVE.drop()
            return self._send({'ok': True})
        if u.path == '/stop':
            SESSION.halt()
            return self._send({'ok': True})
        if u.path == '/quit':
            SESSION.halt()
            threading.Thread(target=lambda: (time.sleep(0.3), os._exit(0)), daemon=True).start()
            return self._send({'ok': True})
        return self._send({'error': 'нет такого адреса'}, 404)


# Номер договора с приложением (VOICE_API в main.js): сменились запросы — +1 в обоих местах
API = 9


def watch_parent(pid):
    """Protocol закрылся — закрыться тоже. Штатно он просит сам, но снятый через «Диспетчер задач» или упавший —
    не успевает: служба оставалась жить с микрофоном сцены и до 4,5 ГБ видеопамяти «Живого» голоса."""
    k = ctypes.WinDLL('kernel32', use_last_error=True)
    k.OpenProcess.restype = ctypes.c_void_p
    k.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
    h = k.OpenProcess(0x00100000, False, pid)      # SYNCHRONIZE
    if not h:
        if ctypes.get_last_error() == 87:          # такого процесса уже нет
            os._exit(0)
        return

    def wait():
        if k.WaitForSingleObject(h, 0xFFFFFFFF) == 0:
            os._exit(0)
    threading.Thread(target=wait, daemon=True).start()


def main():
    global SESSION
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8777)
    ap.add_argument('--model', default='large-v3-turbo')
    ap.add_argument('--spk-thr', type=float, default=Speakers.THR,
                    help='порог сходства голоса (выше — чаще считает разными людьми)')
    ap.add_argument('--parent', type=int, default=0, help='процесс Protocol: закрылся — закрыться')
    a = ap.parse_args()
    if a.parent:
        watch_parent(a.parent)
    Speakers.THR = a.spk_thr
    SESSION = Session(a.model)
    # Windows с «повторным» адресом пускает на один порт две службы сразу; занят — эта не нужна
    ThreadingHTTPServer.allow_reuse_address = False
    srv = ThreadingHTTPServer(('127.0.0.1', a.port), Handler)
    print('служба распознавания на 127.0.0.1:%d' % a.port, flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()

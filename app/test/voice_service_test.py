# -*- coding: utf-8 -*-
"""Проверка службы распознавания без модели речи: мусор и голоса.

    npm run test:service        (= ..\\voice-env\\Scripts\\python.exe test\\voice_service_test.py)

1. Мусор: «Субтитры создавал DimaTorzok» и подобное отбрасывается, живая
   речь — нет.
2. Голоса: служба различает людей по отпечатку голоса. Голоса берутся из
   синтезатора Windows (Ирина, Зира) и Ирина, пониженная пересэмплированием, —
   три «человека». У ERes2Net свой голос синтеза — 0.87–0.95, чужой —
   0.34–0.54, поэтому порог здесь 0.6. Для живой речи в службе 0.40:
   подобран по настоящей записи задержания, где свои фразы в среднем 0.53.

Звук нигде не сохраняется, кроме временной папки на время проверки.
"""
import os
import re
import sys
import types
import wave
import shutil
import tempfile
import subprocess
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'voice'))
import protocol_voice as pv  # noqa: E402

fails = 0


def ok(cond, what):
    global fails
    if not cond:
        fails += 1
    print(('  ок      ' if cond else '  ПРОВАЛ  ') + what)


print('мусор распознавания:')
seg = types.SimpleNamespace(no_speech_prob=0.1, avg_logprob=-0.3)
for t in ['Субтитры создавал DimaTorzok', 'Продолжение следует...', 'Спасибо за просмотр!',
          'Редактор субтитров А.Семкин Корректор А.Егорова']:
    ok(pv.is_hallucination(t, seg), 'отброшено: ' + t)
for t in ['Спасибо, офицер.', 'Вы задержаны по подозрению в угоне.']:
    ok(not pv.is_hallucination(t, seg), 'оставлено: ' + t)
ok(pv.is_hallucination('Угу.', types.SimpleNamespace(no_speech_prob=0.9, avg_logprob=-1.4)),
   'тишина, принятая за речь, отброшена')

print('голоса:')
tmp = tempfile.mkdtemp(prefix='protocol_voices_')
try:
    ps = (
        "Add-Type -AssemblyName System.Speech;"
        "$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;"
        "$f=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono);"
        "function W($v,$n,$t){$s.SelectVoice($v);$s.SetOutputToWaveFile('" + tmp + "\\'+$n,$f);$s.Speak($t);$s.SetOutputToNull()};"
        "W 'Microsoft Irina Desktop' 'i1.wav' 'На каком основании вы задержали моего подзащитного? Я требую объяснений.';"
        "W 'Microsoft Irina Desktop' 'i2.wav' 'Мой клиент имеет право на телефонный звонок, вы его предоставили?';"
        "W 'Microsoft Zira Desktop' 'z1.wav' 'I did not do anything, let me go right now, this is ridiculous.';"
        "W 'Microsoft Zira Desktop' 'z2.wav' 'Why are you arresting me, I want my lawyer, I know my rights.'"
    )
    r = subprocess.run(['powershell', '-NoProfile', '-Command', ps], capture_output=True)
    if r.returncode != 0 or not os.path.exists(os.path.join(tmp, 'z2.wav')):
        print('  пропущено: синтезатор Windows с голосами Irina и Zira недоступен')
    else:
        def load(n):
            with wave.open(os.path.join(tmp, n)) as w:
                return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768

        def low(x, f=0.8):
            n = int(len(x) / f)
            return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)

        # Синтезированные голоса одного движка похожи сильнее живых (чужие 0.48–0.59,
        # свои 0.87–0.95) — порог для них свой; остальные пороги сдвигаются вместе с ним
        pv.Speakers.THR = 0.68
        sp = pv.Speakers(print)
        ok(sp.ex is not None, 'модель отпечатков голоса загрузилась')
        seq = [load('i1.wav'), load('z1.wav'), load('i2.wav'), low(load('i1.wav')), load('z2.wav'), low(load('i2.wav'))]
        got = [sp.who(x)[0] for x in seq]
        ok(got == ['S1', 'S2', 'S1', 'S3', 'S2', 'S3'], 'три голоса разведены и узнаются снова: ' + ' '.join(map(str, got)))
        ok(sp.who(load('z1.wav')[:8000])[0] is None, 'полсекунды звука — метку не ставим')
        # Реплика короче секунды (14.11.2026): раньше брала голос всего куска — а там
        # обычно другой человек; теперь свой отпечаток, если он однозначен
        z_short = sp.who(load('z2.wav')[:int(16000 * 0.85)])
        ok(z_short[0] == 'S2', 'реплика 0.85 с знакомого голоса — его голос, а не голос куска: ' + str(z_short[0]))
        n_before = len([c for c in sp.cent if c is not None])
        sp.who(load('i1.wav')[:int(16000 * 0.85)])
        ok(len([c for c in sp.cent if c is not None]) == n_before, 'короткая реплика новых голосов не заводит (только узнаёт)')

        # Гигиена центров (05.11.2026): на живой записи реплики с двумя
        # людьми и отпечаток всего куска вливались в центр первого голоса,
        # и всё сливалось в «S1». Склеенная речь двух голосов — та же беда.
        sp2 = pv.Speakers(print)
        a1 = sp2.who(load('i1.wav'))[0]
        mix = np.concatenate([load('i2.wav'), load('z1.wav')])
        before = [(c[1], c[0].copy()) for c in sp2.cent]
        sp2.who(mix, fallback=True)
        ok(len(sp2.cent) == len(before) and all(c[1] == b[0] and np.allclose(c[0], b[1]) for c, b in zip(sp2.cent, before)),
           'отпечаток куска с двумя голосами только ищет — не пополняет и не заводит голос')
        sp2.who(mix)
        z = sp2.who(load('z2.wav'))[0]
        ok(z is not None and z != a1, 'после длинной реплики двух людей второй голос не прилипает к первому: %s / %s' % (a1, z))
        ok(sp2.who(load('i1.wav'))[0] == a1, 'и первый голос узнаётся по-прежнему')
        sp3 = pv.Speakers(print)
        ok(sp3.who(load('i1.wav'), fallback=True)[0] == 'S1', 'отпечаток куска в начале сцены, пока голосов нет, — заводит первый')

        # Двое без паузы — одна строка GigaAM. runs() находит смену голоса,
        # split_by_voice режет строку по словам (06.11.2026).
        # синтезированные голоса похожи сильнее живых — порог смены, как и
        # THR выше, для них свой
        pv.Speakers.CP_THR = 0.5
        sp4 = pv.Speakers(print)
        x1, x2 = load('i2.wav'), load('z1.wav')
        both = np.concatenate([x1, x2])
        rr = sp4.runs(both)
        edge = len(x1) / pv.SR
        ok(rr is not None and len(rr) == 2 and rr[0][2] != rr[1][2] and abs(rr[0][1] - edge) < 1.6,
           'смена голоса внутри строки найдена: %s (стык на %.1f с)' % ([(round(r[0], 1), round(r[1], 1), r[2]) for r in (rr or [])], edge))
        rr1 = pv.Speakers(print).runs(np.concatenate([load('i1.wav'), load('i2.wav')]))
        ok(rr1 is not None and len(rr1) == 1, 'один голос подряд — не режется: %d частей' % len(rr1 or []))
        if rr and len(rr) == 2:
            words = ['Мой', 'клиент', 'имеет', 'право', 'на', 'звонок', 'I', 'did', 'not', 'do', 'anything', 'let', 'me', 'go']
            dur = len(both) / pv.SR
            ts = [i * dur / len(words) for i in range(len(words))]
            toks = [(t, ' ' + w, -0.1) for t, w in zip(ts, words)]
            parts = pv.split_by_voice((0.0, dur, ' '.join(words), -0.1, toks), rr)
            ok(parts and len(parts) == 2 and parts[0][4] != parts[1][4] and 'звонок' in parts[0][2] + parts[1][2]
               and not any(w in parts[0][2].split() and w in parts[1][2].split() for w in words),
               'строка разрезана по целым словам на две реплики: ' + ' | '.join(p[2] for p in (parts or [])))

        # Субтитры (12.12.2026): короткий чужой ответ, прилипший к концу строки
        tn = pv.Turns(print)
        ok(tn.net is not None, 'сеть «кто когда говорит» лежит рядом со службой и грузится')
        x1, x2 = load('i1.wav')[:int(pv.SR * 2.4)], load('z1.wav')[int(pv.SR * 0.1):int(pv.SR * 1.1)]

        def line(snd):
            n = max(2, int(len(snd) / pv.SR / 0.3))
            tk = [(k * len(snd) / pv.SR / n, ' слово%d' % k, -0.1) for k in range(n)]
            return (0.0, len(snd) / pv.SR, ''.join(t[1] for t in tk).strip(), -0.1, tk)
        sp5 = pv.Speakers(print)
        for nm in ('i1.wav', 'i2.wav', 'z1.wav', 'z2.wav'):
            sp5.who(load(nm))
        glued = np.concatenate([x1, x2])
        got = tn.split(glued, line(glued), sp5)
        ok(len(got) == 2 and abs(got[0][1] - 2.4) < 0.45 and got[0][1] == got[1][0],
           'ответ в секунду отделён от чужой строки: ' + ' | '.join('%.1f–%.1f' % p[:2] for p in got))
        ok(len(tn.split(load('i1.wav'), line(load('i1.wav')), sp5)) == 1, 'речь одного человека не режется')
        a5 = sp5.who(load('i1.wav'))[0]
        ok(sp5.who(x1, excl=a5)[0] != a5, 'сосед по разрезу не получает тот же голос')
        # Bodycam: то же разделение, но только при «Деление реплик: полное»
        was, res = pv.gigaam_pieces, {}
        pv.gigaam_pieces = lambda *a, **k: [line(glued)]
        try:
            for how in ('full', 'voice', 'off'):
                S = pv.Session('gigaam-v3')
                S.model = type('M', (), {'recognize': lambda self, *a, **k: None})()
                S.mode, S.split, S.turns, out = 'game', how, tn, []
                S.emit = out.append
                S.utter_gigaam('around', 10.0, 10.0 + len(glued) / pv.SR, glued, sp5)
                res[how] = out
                if how == 'full':
                    mic = []
                    S.emit = mic.append
                    S.utter_gigaam('you', 10.0, 10.0 + len(glued) / pv.SR, glued, sp5)
        finally:
            pv.gigaam_pieces = was
        ok(len(res['full']) == 2 and res['full'][0].get('spk') != res['full'][1].get('spk') and res['full'][1]['t0'] > 11.9,
           'Bodycam: короткий чужой ответ — своей репликой: %s' % [(u['t0'], u['t1'], u.get('spk')) for u in res['full']])
        ok(len(res['off']) == 1 and len(mic) == 1, 'Bodycam: деление выключено и микрофон офицера — строка как была')
        tn.net = None
        ok(tn.split(glued, line(glued), sp5) == [line(glued)], 'сети нет — строка как была')

        # Короткая вставка чужим голосом посреди чужой речи (запись 06.11:
        # короткий вопрос, 1.3 с внутри речи офицера).
        pv.Speakers.INS_THR = 0.5
        ins = load('z1.wav')
        ins = ins[np.argmax(np.abs(ins) > 0.02):][:int(1.8 * pv.SR)]
        a, b = load('i1.wav'), load('i2.wav')
        rr2 = pv.Speakers(print).runs(np.concatenate([a, ins, b]))
        e0, e1 = len(a) / pv.SR, (len(a) + len(ins)) / pv.SR
        mid = [r for r in (rr2 or []) if r[0] > e0 - 0.8 and r[1] < e1 + 0.8]
        ok(rr2 is not None and len(rr2) == 3 and len(mid) == 1 and rr2[0][2] != mid[0][2],
           'вставка 1.8 с чужим голосом — отдельная часть: %s (вставка %.1f–%.1f с)'
           % ([(round(r[0], 1), round(r[1], 1), r[2]) for r in (rr2 or [])], e0, e1))
        # Одна смена в короткой строке (14.11.2026): чужой хвост 1.2 с после 2.2 с
        # речи — окна по 1.5 с его не видят (им нужно ~2 с с каждой стороны).
        # Синтезированным голосам — свой порог, как CP_THR и INS_THR выше.
        pv.Speakers.CP1_THR, pv.Speakers.SIDE_THR = 0.5, 0.6
        head = load('i1.wav'); head = head[np.argmax(np.abs(head) > 0.02):][:int(2.2 * pv.SR)]
        tail = load('z2.wav'); tail = tail[np.argmax(np.abs(tail) > 0.02):][:int(1.2 * pv.SR)]
        sp6 = pv.Speakers(print)
        sp6.who(load('i2.wav')); sp6.who(load('z1.wav'))       # голоса уже знакомы, как к середине сцены
        rr3 = sp6.runs(np.concatenate([head, tail]))
        ok(rr3 is not None and len(rr3) == 2 and rr3[0][2] != rr3[1][2] and abs(rr3[0][1] - 2.2) < 0.6,
           'чужой хвост 1.2 с в строке 3.4 с — отдельная часть: %s' % [(round(r[0], 1), round(r[1], 1), r[2]) for r in (rr3 or [])])
        one = load('i2.wav'); one = one[np.argmax(np.abs(one) > 0.02):][:int(3.4 * pv.SR)]
        rr4 = sp6.runs(one)
        ok(rr4 is None or len(rr4) == 1, 'строка 3.4 с одного голоса — не режется: %d частей' % len(rr4 or []))
        pv.Speakers.ONE_CUT = False
        rr5 = pv.Speakers(print).runs(np.concatenate([head, tail]))
        pv.Speakers.ONE_CUT = True
        ok(rr5 is None or len(rr5) < 2, 'без ONE_CUT эту смену не видно (проверка проверки): %d частей' % len(rr5 or []))
        # Знакомые голоса (24.11.2026): напарник из прошлых сцен приходит готовым
        # центром и узнаётся с первой реплики; чужой голос знакомым не становится
        sk = pv.Speakers(print)
        sk.who(load('i1.wav'))
        got = sk.voice_of('S1')
        ok(got is not None and got[1] == 1 and abs(float(np.linalg.norm(got[0])) - 1) < 1e-3,
           'центр голоса сцены отдаётся для запоминания: реплик %s' % (got and got[1]))
        kn = pv.Speakers(print, known=[{'id': 'kI', 'vec': [float(x) for x in got[0]]}, {'id': 'bad', 'vec': [1, 2]}, {'vec': 'x'}])
        ok(len(kn.cent) == 1 and kn.known_map() == {'S1': 'kI'}, 'знакомый голос — готовым центром, битые записи пропущены: %s' % kn.known_map())
        ok(kn.voice_of('S1') is None, 'знакомый без реплик в этой сцене — уточнять нечего')
        first = kn.who(load('i2.wav'))[0]          # другая фраза того же голоса
        ok(first == 'S1', 'напарник узнан с первой реплики: %s' % first)
        other = kn.who(load('z1.wav'))[0]
        ok(other is not None and other != 'S1', 'чужой голос знакомым не становится: %s' % other)
        own = kn.voice_of('S1')
        ok(own is not None and own[1] == 1, 'после реплики в сцене — свой вклад для уточнения: %s' % (own and own[1]))

        # «Деление реплик: По голосам» — второй проход выключен, вставка не отделяется
        # (синтезированные голоса так непохожи, что 1.8 с находит и первый
        # проход, — поэтому проверяем сам второй: окон по 1 с быть не должно)
        sp5, lens = pv.Speakers(print), []
        _emb = sp5.embed
        sp5.embed = lambda x: (lens.append(len(x)), _emb(x))[1]
        sp5.runs(np.concatenate([a, ins, b]), short=False)
        ok(lens and pv.SR not in lens, '«По голосам» — второй проход (окна по 1 с) не запускается')
        lens.clear(); sp5.runs(np.concatenate([a, ins, b]))
        ok(pv.SR in lens, '«Со вставками» — запускается')
        # «Выкл» — служба строку не режет вовсе (путь 4.3.0)
        ses = pv.Session('gigaam-v3')
        ok(ses.split == 'full', 'по умолчанию — «Со вставками»')
        calls = []
        class _Sp:
            def runs(self, *x, **k): calls.append(1); return None
            def who(self, *x, **k): return ('S1', 0.9)
        class _M:
            def recognize(self, a, sample_rate=None):
                return types.SimpleNamespace(text='раз два три четыре', tokens=[' раз', ' два', ' три', ' четыре'],
                                             timestamps=[0.2, 1.2, 2.2, 3.2], logprobs=[-0.1] * 4)
        ses.model, ses.split = _M(), 'off'
        out = []; ses.emit = out.append
        ses.utter_gigaam('game', 0.0, 4.5, np.zeros(int(4.5 * pv.SR), np.float32), _Sp())
        ok(not calls and len(out) == 1, '«Выкл» — смену голоса не ищет, строка одна: %d / %d' % (len(calls), len(out)))
        ses.split = 'voice'
        ses.utter_gigaam('game', 0.0, 4.5, np.zeros(int(4.5 * pv.SR), np.float32), _Sp())
        ok(len(calls) == 1, '«По голосам» — ищет')

        # Звук только игры: слушаем ОДИН процесс. Процесс-«игра» говорит,
        # процесс-«Discord» молчит — его захват должен быть тишиной, даже
        # если в системе в это время играет что-то ещё.
        print('звук только одного процесса:')
        import threading
        import ctypes
        import proc_loopback as pl
        play = ('import wave, numpy as np, sounddevice as sd, time, sys\n'
                'w = wave.open(sys.argv[1]); x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768\n'
                'time.sleep(1.0); sd.play(x * 0.9, 16000); sd.wait()\n')
        game = subprocess.Popen([sys.executable, '-c', play, os.path.join(tmp, 'i1.wav')])
        quiet = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(9)'])
        got = {}

        def grab(name, pid):
            ctypes.windll.ole32.CoInitializeEx(None, 0)
            stop, buf = threading.Event(), []
            th = threading.Thread(target=pl.capture, args=(pid, stop, buf.append))
            th.start()
            import time as _t
            _t.sleep(6)
            stop.set()
            th.join(5)
            got[name] = np.concatenate(buf) if buf else np.zeros(0, np.float32)

        ths = [threading.Thread(target=grab, args=('игра', game.pid)), threading.Thread(target=grab, args=('посторонний', quiet.pid))]
        [t.start() for t in ths]
        [t.join() for t in ths]
        game.wait()
        quiet.kill()
        lvl = {k: float(np.sqrt(np.mean(v * v))) if len(v) else 0.0 for k, v in got.items()}
        ok(lvl['игра'] > 0.01, 'звук процесса-игры захвачен (громкость %.3f)' % lvl['игра'])
        ok(lvl['посторонний'] < 0.001, 'чужой процесс не слышен (громкость %.4f)' % lvl['посторонний'])

        # Обратный режим (05.12.2026): весь звук ПК, КРОМЕ дерева процессов — так из звука
        # вырезается Spotify. «Spotify» здесь — процесс, чей ДОЧЕРНИЙ играет тон 1234 Гц (у
        # настоящего звук тоже может играть дочерний); рядом другой процесс говорит речь.
        # Меряется тон на своей частоте, а не громкость: на ПК может играть что-то своё.
        print('весь звук, кроме одного приложения:')
        tone = ('import numpy as np, sounddevice as sd, time\n'
                't = np.arange(int(16000 * 4.5)) / 16000.0\n'
                'time.sleep(1.0); sd.play(0.5 * np.sin(2 * np.pi * 1234 * t).astype(np.float32), 16000); sd.wait()\n')
        # Windows считает деревом процесс и его ПРЯМЫХ детей; внук уже не входит (опыт 05.12.2026:
        # тон внука слышен «без приложения»). Поэтому «приложение» — сам Python (не лаунчер venv,
        # он добавил бы уровень), а играет его прямой потомок. У Spotify все процессы — прямые дети
        # главного, глубже нет (проверено на этом ПК).
        base = getattr(sys, '_base_executable', sys.executable)
        env = dict(os.environ, PYTHONPATH=os.pathsep.join(p for p in sys.path if p.lower().endswith('site-packages')))
        wrap = 'import subprocess, sys; subprocess.call([sys.argv[1], "-c", sys.argv[2]])'
        app = subprocess.Popen([base, '-c', wrap, base, tone], env=env)
        talk = subprocess.Popen([sys.executable, '-c', play, os.path.join(tmp, 'i1.wav')])
        got2 = {}

        def grab2(name, exclude):
            ctypes.windll.ole32.CoInitializeEx(None, 0)
            stop, buf = threading.Event(), []
            th = threading.Thread(target=pl.capture, args=(app.pid, stop, buf.append), kwargs={'exclude': exclude})
            th.start()
            import time as _t
            _t.sleep(6)
            stop.set()
            th.join(5)
            got2[name] = np.concatenate(buf) if buf else np.zeros(0, np.float32)

        ths = [threading.Thread(target=grab2, args=('без приложения', True)), threading.Thread(target=grab2, args=('только приложение', False))]
        [t.start() for t in ths]
        [t.join() for t in ths]
        app.wait()
        talk.wait()

        def band(x, hz=1234, w=8):
            if len(x) < 1600:
                return 0.0
            sp = np.abs(np.fft.rfft(x)) / len(x)
            fr = np.fft.rfftfreq(len(x), 1.0 / 16000)
            return float(np.sqrt(np.sum(sp[(fr > hz - w) & (fr < hz + w)] ** 2)))
        t_in, t_out = band(got2['только приложение']), band(got2['без приложения'])
        rms_out = float(np.sqrt(np.mean(got2['без приложения'] ** 2))) if len(got2['без приложения']) else 0.0
        ok(t_in > 0.01, 'тон дочернего процесса приложения слышен в его дереве (%.3f)' % t_in)
        ok(t_out < t_in * 0.05, 'без приложения тона нет (%.4f против %.3f)' % (t_out, t_in))
        ok(rms_out > 0.01, 'без приложения остальной звук слышен — речь другого процесса (громкость %.3f)' % rms_out)
        r = pl.find_skip(('explorer.exe',))
        ok(r[0] and r[1] == 'explorer.exe', 'find_skip находит корень приложения по имени (explorer.exe → %s)' % (r,))
finally:
    shutil.rmtree(tmp, ignore_errors=True)

# Регрессия «Bodycam работает через раз»: каждая сцена открывает звук из
# НОВЫХ потоков; без инициализации COM в каждом из них вторая и следующие
# сцены молча не слышали ничего (Error 0x800401f0, ошибка запуска микрофона).
print('захват звука, три сцены подряд:')
import threading  # noqa: E402
import time  # noqa: E402
for scene in range(3):
    stop = threading.Event()
    got = {'you': 0, 'pc': 0}
    faults = []

    def sink(name):
        def f(chunk):
            got[name] += len(chunk)
        return f

    ts = [threading.Thread(target=pv.capture_voice, args=(stop, sink('you'), lambda m: None, lambda s, t: faults.append(s + ': ' + t))),
          threading.Thread(target=pv.capture_game, args=(stop, sink('pc'), lambda m: None, 'звук ПК', lambda s, t: faults.append(s + ': ' + t)))]
    for t in ts:
        t.start()
    time.sleep(1.5)
    stop.set()
    for t in ts:
        t.join(timeout=5)
    # звук ПК при полной тишине может не прийти вовсе — главное, что нет сбоя
    ok(not faults and got['you'] > 0, 'сцена %d: микрофон слышит (%d отсчётов), сбоев нет%s'
       % (scene + 1, got['you'], (' — ' + '; '.join(faults)) if faults else ''))

# «Стоп», нажатый, пока модель грузится: раньше служба отвечала «остановлено»
# (слушать она ещё не начала), догружала модель и всё равно открывала
# микрофон. Загрузка модели здесь подменена паузой — сама модель не нужна.
print('отмена запуска:')
sess = pv.Session('small')
sess.ensure_model = lambda size=None: time.sleep(1.0)
res = {}


def go():
    try:
        res['since'] = sess.start('', 'game', 'small')
    except pv.StartCancelled:
        res['cancelled'] = True


th = threading.Thread(target=go)
th.start()
time.sleep(0.3)
sess.halt()
th.join(10)
ok(res.get('cancelled') and not sess.running,
   '«стоп» во время загрузки модели отменяет запуск — микрофон не открывается')
sess.ensure_model = lambda size=None: None
since = sess.start('', 'game', 'small')
ok(sess.running, 'следующий запуск после отмены идёт как обычно')
sess.halt()

# «Проверка звука» (26.12.2026): уровни дорожек и имя микрофона; захват подменён — настоящий звук не нужен
print('проверка звука:')
_cv, _cg, _pm = pv.capture_voice, pv.capture_game, pv.PROBE_MAX


def fake_voice(stop, on_chunk, log, fault=None, info=None):
    info['mic'] = 'Микрофон Проба'
    while not stop.wait(0.05):
        on_chunk(np.full(800, 0.05, np.float32))


def fake_game(stop, on_chunk, log, what='', fault=None, only_game=False, info=None):
    info['source'] = 'game'
    while not stop.wait(0.05):
        on_chunk(np.full(800, 0.2, np.float32))


pv.capture_voice, pv.capture_game, pv.PROBE_MAX = fake_voice, fake_game, 1.5
since = sess.start('', 'game', 'small', probe=True)
time.sleep(1.0)
lv = [e for e in sess.since(since)[0] if e['kind'] == 'level']
ok(len(lv) >= 2 and abs(lv[-1]['you'] - 0.05) < 0.001 and abs(lv[-1]['game'] - 0.2) < 0.001 and lv[-1]['mic'] == 'Микрофон Проба' and lv[-1]['source'] == 'game',
   'уровень обеих дорожек, микрофон и источник (%d событий)' % len(lv))
time.sleep(1.4)
ok(not sess.running and sess.stop.is_set(), 'забытая проверка закрывает микрофон сама')
since = sess.start('', 'game', 'small')
time.sleep(0.7)
ok(not [e for e in sess.since(since)[0] if e['kind'] == 'level'], 'обычная запись уровней не шлёт')
sess.halt()
time.sleep(0.2)
pv.capture_voice, pv.capture_game, pv.PROBE_MAX = _cv, _cg, _pm

# Нарезка без тишины: шум не даёт паузы, реплика режется на заминке, а не посреди слова
print('нарезка речи на фоне шума:')
rs = np.random.RandomState(7)
FR = pv.Segmenter.FRAME


def talk(sec, level):
    return (rs.randn(int(sec * pv.SR)) * level).astype(np.float32)


def cut_all(x):
    sg, got = pv.Segmenter(), []
    for i in range(0, len(x), 2048):
        got += sg.push(x[i:i + 2048])
    return got


# 8 с «речи», заминка 0,25 с (фон), ещё 8 с, потом настоящая тишина
stream = np.concatenate([talk(1, 0.001), talk(8, 0.08), talk(0.25, 0.012), talk(8, 0.08), talk(2, 0.001)])
got = cut_all(stream)
ok(len(got) == 2 and abs(got[0][1] - 9.15) < 0.2, 'после 6 с реплика закрывается на заминке (%s)' % ', '.join('%.1f–%.1f' % (g[0], g[1]) for g in got))
ok(abs(sum(len(g[2]) for g in got) - int(16.25 * pv.SR)) < pv.SR * 0.8, 'звук между репликами не потерян')
ok(abs(got[1][0] - got[0][1]) < 0.12, 'вторая реплика начинается там, где кончилась первая')
# смычка согласной (60 мс тише) — не заминка: слово не режется
got = cut_all(np.concatenate([talk(1, 0.001), talk(8, 0.08), talk(0.06, 0.012), talk(3, 0.08), talk(2, 0.001)]))
ok(len(got) == 1, 'короткий провал внутри слова реплику не режет (%d)' % len(got))
# заминок нет вовсе, но на 9-й секунде речь тише: жёсткий разрез приходится туда
stream = np.concatenate([talk(1, 0.001), talk(9, 0.08), talk(0.3, 0.04), talk(9, 0.08), talk(2, 0.001)])
got = cut_all(stream)
ok(len(got) >= 2 and 9.6 < got[0][1] < 10.7 and got[0][1] - got[0][0] <= pv.Segmenter.MAX_LEN + 0.05,
   'без заминок — разрез в самом тихом месте, не длиннее %.0f с (%.1f)' % (pv.Segmenter.MAX_LEN, got[0][1]))
# короткая фраза и обычная пауза — как раньше
got = cut_all(np.concatenate([talk(1, 0.001), talk(2, 0.08), talk(2, 0.001)]))
ok(len(got) == 1 and abs((got[0][1] - got[0][0]) - 2.55) < 0.2, 'короткая фраза закрывается обычной паузой')

# Тихий голос (14.12.2026): над фоном только всплески, между ними — вдвое-втрое громче фона.
# Фон — 10 с: порог по нему выучивается не сразу.
# Фраза держится, пока звук вдвое громче фона, и берёт 0,25 с до начала — у субтитров и, с 15.12.2026,
# у дорожки игры в Bodycam. Микрофон офицера — как был (рассыпается на обрывки).
def cam_seg():
    sg = pv.Segmenter()
    sg.KEEP_K, sg.PRE_ROLL, sg.KEEP_SOFT = 2.0, 0.25, 6.0
    return sg


def subs_seg():
    sg = cam_seg()
    sg.SOFT_LEN, sg.SILENCE_TAIL = 4.5, 0.4
    return sg


def cut_with(sg, x):
    got = []
    for i in range(0, len(x), 2048):
        got += sg.push(x[i:i + 2048])
    return got


quiet = np.concatenate([talk(10, 0.01)] + [np.concatenate([talk(0.15, 0.04), talk(0.6, 0.025)]) for _ in range(4)] + [talk(2, 0.01)])
old, new = cut_with(pv.Segmenter(), quiet), cut_with(subs_seg(), quiet)
ok(len(new) == 1 and new[0][1] - new[0][0] > 2.3, 'субтитры: тихая фраза — одним куском (%s)' % ', '.join('%.2f–%.2f' % (g[0], g[1]) for g in new))
ok(new and 9.7 < new[0][0] < 9.85, 'субтитры: 0,25 с до первого громкого кадра — в начале фразы (%.2f)' % (new[0][0] if new else -1))
cam = cut_with(cam_seg(), quiet)
ok(len(cam) == 1 and 9.7 < cam[0][0] < 9.85, 'Bodycam: тихая фраза — тоже одним куском')
ok(len(old) > 1 and old[0][0] > 9.95, 'микрофон — как раньше: обрывками, без запаса (%s)' % ', '.join('%.2f–%.2f' % (g[0], g[1]) for g in old))
ok(not cut_with(subs_seg(), (talk(20, 0.01) * (1 + 0.3 * np.sin(np.arange(int(20 * pv.SR)) / pv.SR * 2))).astype(np.float32)),
   'субтитры: гуляющий шум без речи — не фраза')
# громкая фраза, за ней гул вдвое громче фона, потом ответ: гул её не держит — это две фразы
loud = np.concatenate([talk(10, 0.01), talk(1.5, 0.3), talk(0.8, 0.025), talk(1.5, 0.3), talk(2, 0.01)])
ok(len(cut_with(cam_seg(), loud)) == len(cut_with(pv.Segmenter(), loud)) == 2, 'громкая фраза не держится дольше: ответ — отдельно')

# Фраза, пока она звучит (15.12.2026): слово уходит на экран подтверждённым и больше не меняется;
# читается только конец фразы; слова после возможной смены голоса ждут. Модель поддельная:
# «слышит» слова по времени, номер секунды записан в самом звуке.
print('субтитры, фраза ещё звучит:')
WORDS = [(0.3 + 0.4 * i, w) for i, w in enumerate('стой на месте руки на капот не двигайся сейчас будет обыск машины и багажника тоже'.split())]


class LiveModel:
    def __init__(self):
        self.read, self.twist = [], {}

    def recognize(self, aud, sample_rate=16000):
        a = float(aud[0])
        b = a + len(aud) / pv.SR
        self.read.append(b - a)
        ws = [(t - a, self.twist.get((w, len(self.read)), w)) for t, w in WORDS if a - 0.05 <= t < b - 0.1]
        return types.SimpleNamespace(text='', tokens=[' ' + w for _, w in ws], timestamps=[max(0.0, t) for t, _ in ws], logprobs=[-0.1] * len(ws))


class LiveVoices:
    at = None            # секунда, где «сменился голос»

    def changes(self, aud, short=True, cache=None):
        return (None, [self.at]) if self.at and len(aud) / pv.SR > self.at + 0.3 else (None, [])

    def guess(self, aud):
        return 'S1'


def live_run(model, voices, to=6.0, seg=0.0, slot=None, step=0.4, mode='subs', split='full'):
    s = pv.Session('gigaam-v3')
    s.model, s.engine, s.live, s.mode, s.turns, s.split = model, 'gigaam', True, mode, None, split
    out, slot = [], {} if slot is None else slot
    s.emit = lambda o: out.append(o)
    empty = types.SimpleNamespace(empty=lambda: True)
    for d in np.arange(0.6, to, step):
        slot.update(seg=seg, aud=(seg + np.arange(int(d * pv.SR)) / pv.SR).astype(np.float32))
        s.live_piece('around', slot, empty, voices)
        if slot.get('cut'):
            break
    return [o['lines'][0].split() for o in out], slot, out


_m = LiveModel()
got, _, ev_ = live_run(_m, LiveVoices())
ok(all(b[:len(a)] == a for a, b in zip(got, got[1:])) and len(got[-1]) >= 12, 'слова только прибавляются: %d → %d' % (len(got[0]), len(got[-1])))
ok(max(len(b) - len(a) for a, b in zip(got, got[1:])) <= 3, 'и понемногу, а не фразой')
ok(got[-1] == [w for _, w in WORDS][:len(got[-1])], 'на стыках окна слова не теряются и не двоятся: ' + ' '.join(got[-1]))
ok(max(_m.read) < 4.2, 'читается только конец фразы: не больше %.1f с из 5,8' % max(_m.read))
ok(ev_[-1]['spk'] == 'S1' and ev_[0]['spk'] is None, 'цвет — когда голос узнан дважды')
_m = LiveModel()
_m.twist = {('капот', 8): 'комод', ('на', 8): 'но'}        # один проход ослышался
got, _, _ = live_run(_m, LiveVoices())
ok('комод' not in sum(got, []), 'слово, прочитанное иначе одним проходом, на экран не попало')
_v = LiveVoices()
_v.at = 1.6
got, slot, _ = live_run(LiveModel(), _v)
ok(slot.get('cut') == (0.0, 1.6) and all(len(g) <= 4 for g in got), 'смена голоса: фраза режется, слова второго в строку первого не попали: ' + ' '.join(got[-1]))
ok([w[0].strip() for w in slot['carry'][2]] == ['руки', 'на', 'капот'], 'услышанное после разреза — в запас следующей фразе')
_v.at = None
slot.pop('cut')                                  # её забирает поток звука (live_cut)
got, slot, _ = live_run(LiveModel(), _v, to=0.7, seg=1.6, slot=slot)
ok(got == [['на']], 'и показывается с первого её прохода')
# Bodycam: та же смена голоса; «Деление реплик: выключено» — не режем и на ходу, слова не придерживаем
_v.at = 1.6
for _sp in ('full', 'off'):
    got, slot, _ = live_run(LiveModel(), _v, mode='game', split=_sp)
    if _sp == 'full':
        ok(slot.get('cut') == (0.0, 1.6), 'Bodycam: смена голоса режет фразу')
    else:
        ok(not slot.get('cut') and len(got[-1]) >= 12, 'Bodycam, деление выключено: фраза целая, слова идут (%d)' % len(got[-1]))
# смену голоса услышали поздно: «руки» уже на экране, а фраза разрезана перед ним — второй раз не пишем
_s = pv.Session('gigaam-v3')
_s.said = (0.0, 1.5, 'руки')
ok(_s.said_before(1.4) == (1.5 - 1.4, 'руки') and _s.said_before(5.0) == (-1.0, ''), 'показанное прошлой фразой помнится только для соседней')
_s.model, _s.mode = types.SimpleNamespace(recognize=lambda a, sample_rate: types.SimpleNamespace(
    text='', tokens=[' Руки', ' на', ' капот'], timestamps=[0.12, 0.5, 0.9], logprobs=[-0.1] * 3)), 'subs'
_out = []
_s.emit = _out.append
_s.utter_gigaam('around', 1.4, 2.9, np.zeros(int(1.5 * pv.SR), np.float32), types.SimpleNamespace(
    runs=lambda *a, **k: None, who=lambda *a, **k: ('S1', 0.6), likely=lambda *a, **k: (None, 0)))
ok([o['text'] for o in _out] == ['на капот'] and _out[0]['seg'] == 1.4, 'и в готовой реплике его тоже нет: %s' % [o['text'] for o in _out])
try:
    pv.Session.both(lambda: 1, lambda: 1 / 0)
    ok(False, 'сбой соседнего потока не теряется')
except ZeroDivisionError:
    ok(pv.Session.both(lambda: 1, lambda: 2) == (1, 2), 'два дела рядом; сбой соседнего потока не теряется')

# Тишина звука игры: одни нули дольше 60 с — «звук не доходит» (не тот
# процесс, игра без звука). Тихий фон — не тревога.
print('тишина звука игры:')
q = pv.Quiet(0.0)
zeros = np.zeros(1600, np.float32)
noise = (np.random.RandomState(1).randn(1600) * 0.002).astype(np.float32)
for t in range(5, 60, 5):
    q.feed(zeros, float(t))
ok(q.check(59.0) is None, '59 с нулей — ещё не тревога')
q.feed(zeros, 65.0)
ok(q.check(65.0) == 'on' and q.check(70.0) is None, '60+ с нулей — тревога, и один раз, а не каждые 5 с')
q.feed(noise, 75.0)
ok(q.check(75.0) == 'off', 'звук вернулся — тревога снята')
q2 = pv.Quiet(0.0)
ok_q2 = True
for t in range(5, 300, 5):
    q2.feed(noise * 0.1, float(t))
    ok_q2 = ok_q2 and q2.check(float(t)) is None
ok(ok_q2 and not q2.alarm, 'тихий фон (0.0002) — не тревога за 5 мин')
ok('GTA5' in pv.QUIET_TEXT['around'] % pv.Quiet.LIMIT and 'you' not in pv.QUIET_TEXT,
   'микрофон по нулям не проверяется (гарнитуры в паузе отдают нули); текст про игру: «'
   + pv.QUIET_TEXT['around'] % pv.Quiet.LIMIT + '»')

# Микрофон, закрытый настройками приватности Windows, — программа получает
# тишину без ошибки. Служба читает настройку и говорит, какую включить.
print('доступ к микрофону в Windows:')
real = pv.mic_blocked()
ok(real is None, 'на этом ПК доступ открыт: ' + str(real))


class FakeReg:
    HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER = 1, 2

    def __init__(self, deny):
        self.deny = deny

    def OpenKey(self, root, path):
        key = (root, path.endswith('NonPackaged'))
        reg = self

        class K:
            def __enter__(s):
                return key

            def __exit__(s, *a):
                return False
        return K()

    def QueryValueEx(self, key, name):
        return ('Deny' if key == self.deny else 'Allow', 1)


saved = sys.modules.get('winreg')
try:
    sys.modules['winreg'] = FakeReg((2, True))
    why = pv.mic_blocked()
    ok(why and 'классическим приложениям' in why, 'выключено для классических приложений — так и сказано: «%s»' % why)
    sys.modules['winreg'] = FakeReg((2, False))
    ok('Доступ к микрофону' in (pv.mic_blocked() or ''), 'выключен общий доступ — так и сказано')
    ok('Параметры' in pv.MIC_FIX, 'к сбою приложен путь в настройках Windows')
finally:
    if saved is not None:
        sys.modules['winreg'] = saved

# GigaAM ставит тире на смене говорящего — по нему кусок делится на реплики со
# своим временем и уверенностью; обрывки без слов («.», «Д.») отбрасываются.
print('GigaAM: реплики из куска:')
toks = [' —', ' Так', ' чё', '?', ' —', ' Я', ' тебе', ' не', ' ну', 'жен', '.', ' —', ' Д', '.']
ts = [0.0, 0.04, 0.16, 0.3, 1.8, 1.96, 2.08, 2.56, 2.68, 2.8, 2.92, 3.0, 3.1, 3.2]
lps = [-0.2, -0.03, -0.2, -0.4, -0.1, 0.0, -0.04, -0.5, -0.36, 0.0, -0.46, -0.3, -0.9, -0.9]
r = types.SimpleNamespace(text='', tokens=toks, timestamps=ts, logprobs=lps)
pcs = pv.gigaam_pieces(r, 4.0)
ok([p[2] for p in pcs] == ['Так чё?', 'Я тебе не нужен.'], 'по тире — две реплики, обрывок «Д.» отброшен: %s' % [p[2] for p in pcs])
# конец реплики — где начал говорить следующий (первое слово после тире)
ok(abs(pcs[0][0] - 0.04) < 1e-6 and abs(pcs[0][1] - 1.96) < 1e-6 and abs(pcs[1][1] - 3.1) < 1e-6,
   'у каждой реплики своё время: %s' % [(round(p[0], 2), round(p[1], 2)) for p in pcs])
ok(all(p[3] > pv.GIGAAM_SURE for p in pcs), 'уверенность — средний логарифм вероятности токенов')
ok(pv.gigaam_pieces(types.SimpleNamespace(text='Вы задержаны.', tokens=None, timestamps=None, logprobs=None), 2.0)[0][2] == 'Вы задержаны.',
   'без токенов — весь текст одной репликой')
ok(pv.model_mark('gigaam-v3') == 'v3_e2e_rnnt_encoder.int8.onnx' and pv.model_mark('small') == 'model.bin',
   'готовность модели — по своему файлу: у GigaAM кодировщик, у Whisper model.bin')

print('склейка голосов:')
# Один человек, поделённый на два «голоса» (запись 29.10: офицер — S1 и S6),
# узнаётся по близости центров и склеивается; разные люди — нет. На придуманных
# отпечатках: модель не нужна, проверяется сама раскладка.
_thr = pv.Speakers.THR
pv.Speakers.THR = pv.Speakers.BASE
rng = np.random.default_rng(7)


def _unit(v):
    return (v / np.linalg.norm(v)).astype(np.float32)


_a, _b = _unit(rng.normal(size=64)), _unit(rng.normal(size=64))


def _near(base, k=0.25):
    return _unit(base + k * _unit(rng.normal(size=64)))


def _at(base, sim):
    """Отпечаток с заданным сходством с base."""
    o = rng.normal(size=64); o = _unit(o - (o @ base) * base)
    return _unit(sim * base + (1 - sim * sim) ** 0.5 * o)


sm = pv.Speakers(lambda m: None)
sm.cent = [[_near(_a), 1], [_near(_a), 1], [_near(_b) + _near(_b) + _near(_b), 3]]
ok(sm._merge(1) == 1 and sm.pop_merged() == [], 'два голоса по одной реплике не склеиваем — центры шумят')
sm.cent[0] = [_near(_a) + _near(_a) + _near(_a), 3]
got = sm._merge(1)
ok(got == 0 and sm.cent[1] is None and sm.cent[0][1] == 4, 'осколок в одну реплику влит в зрелый голос того же человека: %s' % got)
ok(sm.pop_merged() == [('S2', 'S1')] and sm.pop_merged() == [], 'о склейке сообщается один раз')
ok(sm.root(1) == 0 and sm.cent[2] is not None and sm._merge(2) == 2, 'другой человек не склеен')
j, sim = sm._match(_near(_a))
ok(j == 0, 'новые реплики склеенного голоса идут в общий: %s' % j)
j2, _ = sm._match(_near(_b), excl=1)
ok(j2 == 2, 'влитый голос в сравнении не участвует: %s' % j2)

print('пороги раскладки (14.11.2026):')
st = pv.Speakers(lambda m: None)
ok(st._thr(3.0, 9) > st._thr(1.5, 9) > st._thr(0.8, 9) > st._thr(0.8, 1), 'порог растёт с длиной реплики и со зрелостью голоса')
st.cent = [[6 * _a, 6]]
half = _at(_a, 0.50)
ok(st._match(half, 0.8, upd=False)[0] == 0, 'сходство 0.50 при реплике 0.8 с — тот же человек')
j3, _ = st._match(half, 3.0)
ok(j3 == 1 and len(st.cent) == 2, 'то же сходство при реплике 3 с — новый человек, а не чужой голос (было: порог 0.40 на всё): %s' % j3)
st2 = pv.Speakers(lambda m: None)
st2.cent = [[_at(_a, 0.99), 1]]
ok(st2._match(_at(_a, 0.42), 1.5, upd=False)[0] == 0, 'молодому голосу (одна реплика) порог ниже: 0.42 — он')
st3 = pv.Speakers(lambda m: None)
st3.cent = [[6 * _a, 6], [6 * _b, 6]]
j4, _ = st3._match(_at(_a, 0.45), 3.0)
ok(j4 == 0 and st3.cent[0][1] == 6 and len(st3.cent) == 2, 'до порога не дотянул, но зрелый голос заметно ближе второго — он, без пополнения центра')
ok(st3._match(_at(_a, 0.30), 0.7)[0] is None and len(st3.cent) == 2, 'реплика короче секунды нового голоса не заводит')
ok(abs(st._speech(np.concatenate([0.3 * np.sin(np.arange(16000) / 5).astype(np.float32), np.zeros(48000, np.float32)])) - 1.25) < 0.2,
   'длина речи, а не куска: 1 с звука и 3 с тишины — около секунды')
pv.Speakers.THR = _thr

print('память (12.12.2026):')
_out = subprocess.run([sys.executable, '-c', 'import sys; sys.path.insert(0, %r); import protocol_voice as pv, os; '
                       'print("faster_whisper" in sys.modules, "ctranslate2" in sys.modules, os.environ.get("OPENBLAS_NUM_THREADS"))'
                       % os.path.dirname(os.path.abspath(pv.__file__))], capture_output=True, text=True).stdout.split()
ok(_out == ['False', 'False', '1'], 'Whisper и CUDA не грузятся, пока не выбраны: %s' % _out)
_load, _n, _ready = pv.load_gigaam, [], pv.model_cached


class _Fake:
    def recognize(self, pcm, sample_rate=0):
        return types.SimpleNamespace(text='проверка')


pv.drop_gigaam()
pv.load_gigaam = lambda path: _n.append(1) or _Fake()
pv.model_cached = lambda size: True
_s = pv.Session('gigaam-v3')
pv.DICT.recognize(np.zeros(16000, np.float32))
_s.ensure_model('gigaam-v3')
ok(len(_n) == 1 and _s.model is pv.DICT.get(), 'GigaAM одна на Alt+V, запись и субтитры: загрузок %d' % len(_n))
pv.load_gigaam, pv.model_cached = _load, _ready
pv.drop_gigaam()

print('разбор готового ролика — «Найти моменты» (28.12.2026, без модели):')
_keep = pv.load_gigaam, pv.model_cached, pv.ensure_spk_model
pv.load_gigaam, pv.model_cached, pv.ensure_spk_model = (lambda path: types.SimpleNamespace(recognize=lambda pcm, sample_rate=0: types.SimpleNamespace(text='проверка', tokens=['про', 'верка'], timestamps=[0.1, 0.5], logprobs=[-0.1, -0.1]))), (lambda size: True), (lambda note: None)
_dir = tempfile.mkdtemp(prefix='protocol-moments-')
_raw, _other = os.path.join(_dir, 'sound.raw'), os.path.join(tempfile.gettempdir(), 'protocol_scan_%d.raw' % os.getpid())
try:
    _t = np.arange(16000 * 12) / 16000.0
    _snd = (np.sin(2 * np.pi * 180 * _t) + 0.5 * np.sin(2 * np.pi * 700 * _t)) * 6000 * (((_t > 2) & (_t < 4)) | ((_t > 7) & (_t < 9)))
    _snd.astype('<i2').tofile(_raw)
    shutil.copy(_raw, _other)
    for _bad in (_other, os.path.join(_dir, 'нет.raw'), '', None):
        try:
            pv.SCAN.start(_bad); ok(False, 'чужой файл не читается: %r' % _bad)
        except ValueError:
            pass
    ok(True, 'читается только файл из своей временной папки')
    pv.drop_gigaam()
    pv.SCAN.start(_raw)
    ok(pv.SCAN.busy(), 'разбор идёт')
    try:
        pv.SCAN.start(_raw); ok(False, 'второй разбор разом — отказ')
    except ValueError:
        ok(True, 'второй разбор разом — отказ')
    for _ in range(300):
        _st = pv.SCAN.state()
        if _st['state'] != 'run':
            break
        time.sleep(0.05)
    _it = [x for x in _st.get('items', []) if x['kind'] == 'utt']
    ok(_st['state'] == 'done' and len(_it) == 2 and abs(_it[0]['t0'] - 2) < 0.6 and abs(_it[1]['t0'] - 7) < 0.6,
       'реплики — со временем ролика: %s' % (_st.get('error') or [(x['t0'], x['text']) for x in _it]))
    ok(pv.SCAN.state() == {'state': 'none'}, 'отданные реплики в памяти службы не остаются')
    pv.SCAN.start(_raw); pv.SCAN.cancel()
    for _ in range(100):
        _st = pv.SCAN.state()
        if _st['state'] != 'run':
            break
        time.sleep(0.05)
    ok(_st['state'] in ('off', 'done'), 'отмена останавливает: %s' % _st['state'])
finally:
    shutil.rmtree(_dir, ignore_errors=True)
    if os.path.exists(_other):
        os.remove(_other)
    pv.drop_gigaam()
    pv.load_gigaam, pv.model_cached, pv.ensure_spk_model = _keep

print('голос персонажа (22.12.2026, без модели):')
_o = subprocess.run([sys.executable, '-c', 'import sys; sys.path.insert(0, %r); import protocol_voice; print("torch" in sys.modules)'
                     % os.path.dirname(os.path.abspath(pv.__file__))], capture_output=True, text=True).stdout.strip()
ok(_o == 'False', 'torch не грузится, пока не попросили голос: %s' % _o)
for src, want in [('Штраф $20 000', 'Штраф двадцать тысяч долларов'), ('УК ст. 12.8 ч. 3', 'у ка статья двенадцать точка восемь часть три'),
                  ('LSPD, жетон 42', 'эл эс пи ди, жетон сорок два'), ('<b>Стоять</b>', 'Стоять'),
                  ('1 000 000', 'один миллион'), ('21 год', 'двадцать один год'), ('ФБР и ДТП', 'эф бэ эр и дэ тэ пэ'),
                  ('НЕТ! ДА.', 'НЕТ! ДА.')]:
    got = pv.tts_text(src)
    ok(got == want, 'текст: %r → %r' % (src, got))
_ps = pv.tts_pieces(pv.tts_text('Длинное предложение для проверки. ' * 80))
ok(len(_ps) > 1 and max(map(len, _ps)) <= pv.TTS_PIECE, 'длинное — кусками до %d знаков: %s' % (pv.TTS_PIECE, [len(p) for p in _ps]))
ok(pv.tts_pieces(pv.tts_text('123 !!! ...')) != [] and pv.tts_pieces('...') == [], 'без букв — нечего озвучивать')
try:
    import torch as _t

    class _TTSFake:
        def __init__(self):
            self.calls = []

        def apply_tts(self, text=None, ssml_text=None, speaker='', sample_rate=0):
            self.calls.append((text, ssml_text, speaker, sample_rate))
            return _t.full((sample_rate // 10,), 0.5)

    _f = _TTSFake()
    _v = pv.Voicer()
    _v.model = _f
    _pcm, _sec = _v.say('Руки на руль', 'xenia')
    ok(len(_pcm) == 2 * 4800 and abs(_sec - 0.1) < 1e-6 and _f.calls[-1][0] == 'Руки на руль' and _f.calls[-1][3] == 48000,
       'фраза → 48 кГц int16, обычный текст без SSML')
    _v.say('Медленно', 'aidar', 'slow', 'low')
    ok(_f.calls[-1][1] == '<speak><prosody rate="slow" pitch="low">Медленно</prosody></speak>', 'скорость и высота — SSML: %s' % _f.calls[-1][1])
    _v.say('Тест', 'aidar', 'warp9', 'evil')
    ok(_f.calls[-1][0] == 'Тест', 'неизвестные скорость и высота — обычные')
    for _bad in [('Тест', 'random'), ('...', 'aidar')]:
        try:
            _v.say(*_bad)
            ok(False, 'отказ: %r' % (_bad,))
        except ValueError:
            ok(True, 'отказ: %r' % (_bad,))
    _wav = pv.wav_bytes(_pcm)
    with wave.open(__import__('io').BytesIO(_wav)) as _w:
        ok(_w.getframerate() == 48000 and _w.getnchannels() == 1 and _w.getnframes() == 4800, 'WAV: 48 кГц, моно')
    _old = pv.TTS_MODEL
    pv.TTS_MODEL = os.path.join(tempfile.gettempdir(), 'нет-такой-модели.pt')
    try:
        pv.Voicer().get()
        ok(False, 'нет модели — понятная ошибка')
    except RuntimeError as e:
        ok('Voice' in str(e), 'нет модели — понятная ошибка (где скачать — раздел Voice)')
    pv.TTS_MODEL = _old
except ImportError:
    print('  (torch не установлен — озвучка не проверена)')

print('«Живой» голос (подставная программа вместо qwentts.cpp):')
_tmp = tempfile.mkdtemp(prefix='live_')
_old_dir = pv.LIVE_DIR
pv.LIVE_DIR = _tmp
ok(not pv.live_ready('base') and not pv.live_ready('design'), 'пустая папка — «Живой» не готов')
import zipfile
with zipfile.ZipFile(os.path.join(_tmp, 'engine.zip'), 'w') as _z:
    _z.writestr('tts-server.exe', b'exe' * 100)
    _z.writestr('ggml.dll', b'dll' * 50)
for _f in ['codec-q8.gguf', 'base-q4.gguf']:
    open(os.path.join(_tmp, _f), 'wb').close()
ok(pv.live_ready('base') and not pv.live_ready('design'), 'программа, звук и модель речи на месте — готов; без второй модели свой голос не создать')
_exe = pv.live_engine()
_dll = os.path.join(_tmp, 'engine', 'ggml.dll')
ok(os.path.getsize(_exe) == 300 and os.path.getsize(_dll) == 150, 'программа распакована')
os.remove(_exe); open(_dll, 'wb').close()
pv.live_engine()
ok(os.path.getsize(_exe) == 300 and os.path.getsize(_dll) == 150, 'антивирус убрал или обрезал файл — распаковано заново')
_dv = '[GGML] load_backend: loaded\n3 device(s):\n  Vulkan0    gpu    %s /  11943 MiB  NVIDIA GeForce RTX 5070\n  Vulkan1    igpu   15278 /  16082 MiB  AMD Radeon(TM) Graphics\n  CPU        cpu    16758 /  31653 MiB  AMD Ryzen 7'
ok(pv.live_device(_dv % 11175) == 'Vulkan0' and pv.live_device(_dv % 900) == 'CPU' and pv.live_device(_dv.replace('gpu    %s', 'igpu    900')) == 'CPU' and pv.live_device('') == 'CPU',
   'отдельная видеокарта с местом — на ней; занята или есть только встроенная — на процессоре')
# 24 → 48 кГц: частота та же, зеркала выше 12 кГц подавлены
_x = np.sin(2 * np.pi * 1000 * np.arange(24000) / 24000.0).astype(np.float32)
_y = pv.upsample2(_x)
_sp = np.abs(np.fft.rfft(_y * np.hanning(len(_y))))
_fr = np.fft.rfftfreq(len(_y), 1 / 48000.0)
ok(len(_y) == 48000 and abs(_fr[np.argmax(_sp)] - 1000) < 5 and _sp[_fr > 12500].sum() < 0.01 * _sp.sum(),
   '24 → 48 кГц: тон на месте, зеркальных частот нет (%.4f)' % (_sp[_fr > 12500].sum() / _sp.sum()))


def _wav_file(path, sec, sr=24000):
    a = (np.sin(2 * np.pi * 180 * np.arange(int(sr * sec)) / sr) * 9000).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(a.tobytes())


_ref = os.path.join(_tmp, 'ref.wav')
_wav_file(_ref, 20)
_a, _sr = pv.read_ref(_ref)
ok(_sr == 24000 and len(_a) == int(24000 * pv.LIVE_REF_MAX), 'образец длиннее %d с — обрезан' % pv.LIVE_REF_MAX)
_wav_file(os.path.join(_tmp, 'short.wav'), 0.5)
try:
    pv.read_ref(os.path.join(_tmp, 'short.wav'))
    ok(False, 'образец короче секунды — отказ')
except ValueError:
    ok(True, 'образец короче секунды — отказ')
open(os.path.join(_tmp, 'design-q4.gguf'), 'wb').close()


class _Prog:
    """Вместо процесса программы: жива, пока не сняли."""
    _handle = 0

    def __init__(self):
        self.dead = False

    def poll(self):
        return 1 if self.dead else None

    def kill(self):
        self.dead = True

    def wait(self, t=None):
        return 0


class _LV(pv.LiveVoicer):
    def __init__(self):
        super().__init__()
        self.sent, self.starts, self.boom, self.nogpu = [], [], None, False

    def _pick(self, exe):
        return 'Vulkan0'

    def _spawn(self, exe, kind, dev):
        self.starts.append((kind, dev))
        if self.nogpu and dev != 'CPU':
            return False
        self.model, self.kind, self.dev, self.device, self.voices = _Prog(), kind, dev, 'cpu' if dev == 'CPU' else 'gpu', {}
        return True

    def _post(self, path, body):
        self.sent.append((path, body))
        if path.endswith('/voices'):
            return b'{}'
        if self.boom:
            self.boom(self)
        n = 24000 if body.get('instructions') else 2400 * len(body['input']) // 10
        return np.full(n, 9000, dtype='<i2').tobytes()

    def said(self):
        return [b for p, b in self.sent if p.endswith('/speech')]


_lv = _LV()
_pcm, _sec = _lv.say('Документы в бардачке.', _ref)
_v, _b = _lv.sent[0][1], _lv.said()[0]
ok(_lv.sent[0][0] == '/v1/audio/voices' and 'ref_text' not in _v and _v['wav_b64'] and _b['voice'] == _v['name'] and _b['input'] == 'Документы в бардачке.' and _b['language'] == 'Russian',
   'фраза — клон по отпечатку образца (без текста образца), по-русски')
ok(60 < _b['max_new_tokens'] < 200, 'длина звука ограничена по тексту — сбившись, модель не тянет его минутами: %d' % _b['max_new_tokens'])
ok(abs(_sec - len(_pcm) / 2 / 48000.0) < 1e-6 and len(_pcm) == 2 * 2 * (2400 * 21 // 10), 'на выходе 48 кГц int16, как у «Быстрого»')
_lv.sent = []
_lv.say(' '.join('Предложение номер %d для проверки нарезки фразы.' % i for i in range(30)), _ref)
_pieces = [b['input'] for b in _lv.said()]
ok(len(_pieces) > 4 and max(map(len, _pieces)) <= pv.LIVE_PIECE, 'длинная фраза — куски до %d знаков: %d' % (pv.LIVE_PIECE, len(_pieces)))
ok(not any(p.endswith('/voices') for p, _ in _lv.sent), 'отпечаток образца считается один раз')
os.utime(_ref, (1000000000, 1000000000))
_lv.say('Ещё раз.', _ref)
ok(sum(p.endswith('/voices') for p, _ in _lv.sent) == 1, 'образец изменился — отпечаток заново')
_lv.sent = []
_lv.say('Одна и та же фраза.', _ref); _lv.say('Другая фраза.', _ref); _lv.say('Одна и та же фраза.', _ref)
_sd = [b['seed'] for b in _lv.said()]
ok(_sd[0] == _sd[2] != _sd[1], 'одна фраза — одна озвучка, другая — другая')
for _bad in [('...', _ref), ('Текст', os.path.join(_tmp, 'нет.wav')), ('Текст', '')]:
    try:
        _lv.say(*_bad)
        ok(False, 'отказ: %r' % (_bad[0],))
    except ValueError as e:
        ok(True, 'отказ: %r → %s' % (_bad[0], e))
_lv.sent = []
_r, _p, _s = _lv.design('  низкий   хриплый голос  ', 'Добрый день, офицер.', 7)
_ra, _d = np.frombuffer(_r, dtype='<i2'), _lv.said()[0]
ok(_lv.kind == 'design' and _d['instructions'] == 'низкий хриплый голос' and _d['voice'] == '' and _d['seed'] == 7 and len(_ra) == 24000 and abs(_s - 1.0) < 0.01,
   'новый голос: своя модель, описание без лишних пробелов, образец 24 кГц, звук 48 кГц')
for _bad in [('a', 'Текст'), ('низкий голос', '...')]:
    try:
        _lv.design(*_bad)
        ok(False, 'отказ создания: %r' % (_bad,))
    except ValueError as e:
        ok(True, 'отказ создания: %r → %s' % (_bad[0], e))


def _crash(v):
    if v.device == 'gpu':
        v.model.dead = True
        raise ConnectionResetError('программа закрылась')


_lv.say('Стоять.', _ref)
_lv.starts, _lv.boom = [], _crash
ok(len(_lv.say('Стоять.', _ref)[0]) > 0 and _lv.starts == [('base', 'CPU')], 'программа упала (видеопамять заняла игра) — та же фраза на процессоре')
_lv.drop()
ok(_lv.model is None and _lv.voices == {}, 'выгрузка — программа закрыта, видеопамять — игре')
_lv.boom, _lv.nogpu, _lv.starts = None, True, []
ok(len(_lv.say('Стоять.', _ref)[0]) > 0 and _lv.starts == [('base', 'Vulkan0'), ('base', 'CPU')], 'на видеокарте не запустилась — на процессоре')


def _dead(v):
    raise RuntimeError('«Живой» голос: сбой')


_lv.boom = _dead
try:
    _lv.say('Стоять.', _ref)
    ok(False, 'не вышло и на процессоре — отказ словами')
except RuntimeError as e:
    ok('Живой' in str(e), 'не вышло и на процессоре — отказ словами, без повторов по кругу')
_lv.drop()
os.environ['GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM'] = '0'
ok(pv.LiveVoicer()._env()['GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM'] == '1', 'модель — только в видеопамяти: без этой настройки фраза бывает в 5–10 раз дольше')
del os.environ['GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM']
# русские буквы в пути (C:\Users\Иван): программа «Живого» и torch такой путь не читают — оба голоса молчали (25.12.2026)
import types
_cyr, _was = os.path.join(_tmp, 'Иван', 'live'), (pv.LIVE_DIR, pv.TTS_MODEL)
pv.LIVE_DIR, _got = _cyr, []
_exe = os.path.join(_cyr, 'engine', pv.LIVE_EXE)


class _Seen:
    def __init__(self, args, **k):
        _got.append((args, k.get('cwd')))

    def poll(self):
        return 1


import subprocess
_pop, subprocess.Popen = subprocess.Popen, _Seen
try:
    pv.LiveVoicer()._spawn(_exe, 'base', 'CPU')
finally:
    subprocess.Popen = _pop
_a, _cwd = _got[0]
ok(all(x.isascii() for x in _a[1:]) and [os.path.normpath(os.path.join(_cwd, _a[_a.index(k) + 1])) for k in ('--model', '--codec')] == [pv.live_files('base')[2], pv.live_files('base')[1]],
   'русские буквы в пути: программе «Живого» — пути от её папки, и ведут они к тем же файлам')
_real, _open = sys.modules.get('torch'), []
_ft = types.ModuleType('torch')
_ft.set_num_threads = lambda n: None
_ft.device = lambda x: x
_ft.package = types.SimpleNamespace(PackageImporter=lambda f: types.SimpleNamespace(load_pickle=lambda a, b: (_open.append(f if isinstance(f, str) else f.read()), types.SimpleNamespace(to=lambda d: None))[1]))
pv.TTS_MODEL = os.path.join(_tmp, 'Иван.pt')
with open(pv.TTS_MODEL, 'wb') as _f:
    _f.write(b'model')
sys.modules['torch'] = _ft
try:
    pv.Voicer().get()
finally:
    sys.modules.pop('torch')
    if _real:
        sys.modules['torch'] = _real
    pv.LIVE_DIR, pv.TTS_MODEL = _was
ok(_open == [b'model'], 'и «Быстрому»: модель открывает Python, torch получает готовый файл, а не путь')
# настоящая программа (не модель): закрывается вместе со службой
import subprocess
_pp = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'], stdin=subprocess.DEVNULL, creationflags=0x08000000)
_job = pv.tie_child(_pp)
pv.close_job(_job)
try:
    _pp.wait(5)
    ok(bool(_job), 'программа привязана к службе: службу сняли — закрылась и она')
except subprocess.TimeoutExpired:
    _pp.kill()
    ok(False, 'программа привязана к службе')
pv.LIVE_DIR = _old_dir
shutil.rmtree(_tmp, ignore_errors=True)

print('«Полная приватность»: служба в сеть не ходит:')
_sm, _said = pv.SPK_MODEL, []
_ur = __import__('urllib.request').request
_keep, _went = _ur.urlretrieve, []
_ur.urlretrieve = lambda *a, **k: _went.append(a) or (_ for _ in ()).throw(OSError('проверка: сети нет'))
pv.SPK_MODEL = os.path.join(tempfile.gettempdir(), 'protocol_no_such_dir', 'speaker.onnx')
pv.net_off(True)
ok(pv.ensure_spk_model(_said.append) is False and not _went and 'Приватность' in _said[-1], 'модели голосов нет — не скачивает, а говорит почему')
ok(os.environ.get('HF_HUB_OFFLINE') == '1', 'huggingface — без сети')
pv.net_off(False)
pv.ensure_spk_model(_said.append)
ok(len(_went) == 1 and os.environ.get('HF_HUB_OFFLINE') == '0', 'выключили — скачивание снова пробуется')
_ur.urlretrieve, pv.SPK_MODEL = _keep, _sm
shutil.rmtree(os.path.join(tempfile.gettempdir(), 'protocol_no_such_dir'), ignore_errors=True)

print('Protocol закрылся не сам (диспетчер задач, сбой):')
import json  # noqa: E402
import time  # noqa: E402
import urllib.request  # noqa: E402
_main = re.search(r'VOICE_API = (\d+)', open(os.path.join(HERE, '..', 'main.js'), encoding='utf-8').read())
ok(_main and int(_main.group(1)) == pv.API, 'номер договора в main.js и в службе один (%s)' % pv.API)
_port = 8700 + os.getpid() % 60
_par = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)'])
_srv = subprocess.Popen([sys.executable, os.path.join(HERE, '..', 'voice', 'protocol_voice.py'), '--port', str(_port),
                         '--parent', str(_par.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    _h = None
    for _ in range(150):
        try:
            _h = json.loads(urllib.request.urlopen('http://127.0.0.1:%d/health' % _port, timeout=1).read())
            break
        except OSError:
            time.sleep(0.2)
    ok(_h and _h.get('api') == pv.API, 'служба отвечает и называет номер договора')
    # Windows с «повторным» адресом пускала на один порт обе, и модель речи грузилась дважды (27.12.2026)
    _two = subprocess.run([sys.executable, os.path.join(HERE, '..', 'voice', 'protocol_voice.py'), '--port', str(_port),
                           '--parent', str(_par.pid)], timeout=30, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    ok(_two.returncode not in (0, None) and _srv.poll() is None, 'вторая служба на том же порту не встаёт, первая работает')
    urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:%d/quit' % _port, data=b'{}', method='POST'), timeout=2).read()
    _srv.wait(5)
    _srv = subprocess.Popen([sys.executable, os.path.join(HERE, '..', 'voice', 'protocol_voice.py'), '--port', str(_port),
                             '--parent', str(_par.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    _h = None
    for _ in range(150):
        try:
            _h = json.loads(urllib.request.urlopen('http://127.0.0.1:%d/health' % _port, timeout=1).read())
            break
        except OSError:
            time.sleep(0.2)
    ok(_h and _h.get('ok'), 'служба закрылась — следующая сразу встаёт на тот же порт')
    _par.kill(); _par.wait()
    try:
        _srv.wait(5)
    except subprocess.TimeoutExpired:
        pass
    ok(_srv.poll() == 0, 'хозяина нет — служба вышла сама, микрофон и видеопамять свободны')
    _late = subprocess.run([sys.executable, os.path.join(HERE, '..', 'voice', 'protocol_voice.py'), '--port', str(_port),
                            '--parent', str(_par.pid)], timeout=30, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    ok(_late.returncode == 0, 'хозяина не стало ещё до запуска — служба не остаётся')
finally:
    for _p in (_par, _srv):
        if _p.poll() is None:
            _p.kill()

print('\n' + ('ПРОВАЛОВ: %d' % fails if fails else 'служба: всё в порядке'))
sys.exit(1 if fails else 0)

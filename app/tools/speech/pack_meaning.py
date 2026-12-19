"""
Упаковка языковой модели Bodycam: rubert-tiny-turbo (MIT, https://huggingface.co/sergeyzh/rubert-tiny-turbo) → app/bodycam/voice_meaning.bin.
Запуск: voice-env\\Scripts\\python.exe app\\tools\\speech\\pack_meaning.py <папка с model.safetensors, tokenizer.json, config.json>

117 МБ → 11 МБ: 89 % веса — словарь на 84 тысячи частей слов. Остаются строчная кириллица, короткая латиница, цифры и знаки (53 тысячи);
словарь — по 4 бита на число, слои — по 8. Замер 19.12.2026: узнавание фраз от этого не изменилось (app/CLAUDE.md).
После упаковки — npm run train:speech: верхние веса привязаны к этому файлу.

Формат: uint32 — длина заголовка JSON, заголовок {d, h, ff, layers, pos, vocab: 'слово\\n…', at: {имя: [сдвиг, строк, столбцов, бит]}}, дальше данные.
Матрица с битами 4 и 8 — масштабы строк float32, потом числа; 32 — float32 как есть.
"""
import json, os, re, struct, sys
import numpy as np

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'bodycam', 'voice_meaning.bin')
POS = 64


def tensors(path):
    raw = open(path, 'rb').read()
    n = struct.unpack('<Q', raw[:8])[0]
    head = json.loads(raw[8:8 + n])
    out = {}
    for k, v in head.items():
        if k == '__metadata__' or v['dtype'] != 'F32':
            continue
        s, e = v['data_offsets']
        out[k.replace('bert.', '', 1)] = np.frombuffer(raw[8 + n + s:8 + n + e], np.float32).reshape(v['shape'])
    return out


def quant(a, bits):
    m = 2 ** (bits - 1) - 1
    top = np.abs(a).max(-1, keepdims=True) / m + 1e-12
    best = err = None
    for f in ((1,) if bits == 8 else (1, .9, .8, .7, .6, .5)):   # масштаб строки — тот, с которым ошибка меньше
        s = top * f
        z = np.clip(np.round(a / s), -m, m)
        e = ((a - z * s) ** 2).sum(-1, keepdims=True)
        if best is None:
            best, err, scale = z, e, s
        else:
            best, scale, err = np.where(e < err, z, best), np.where(e < err, s, scale), np.minimum(e, err)
    return best.astype(np.int8), scale.astype(np.float32).ravel()


cfg = json.load(open(os.path.join(SRC, 'config.json'), encoding='utf-8'))
w = tensors(os.path.join(SRC, 'model.safetensors'))
vocab = json.load(open(os.path.join(SRC, 'tokenizer.json'), encoding='utf-8'))['model']['vocab']
keep = [t for t, _ in sorted(vocab.items(), key=lambda x: x[1])
        if re.fullmatch(r'\[(UNK|CLS|SEP)\]|(##)?[а-яё]+|(##)?\d{1,2}|(##)?[a-z]{1,2}|[^\w\s]', t)]
blob, at = bytearray(), {}


def put(name, a, bits):
    a = np.atleast_2d(a)
    while len(blob) % 4:
        blob.append(0)
    at[name] = [len(blob), a.shape[0], a.shape[1], bits]
    if bits == 32:
        blob.extend(a.astype('<f4').tobytes())
        return
    z, s = quant(a, bits)
    blob.extend(s.astype('<f4').tobytes())
    if bits == 8:
        blob.extend(z.tobytes())
    else:
        u = (z + 8).astype(np.uint8)
        blob.extend((u[:, 0::2] | (u[:, 1::2] << 4)).tobytes())


put('words', w['embeddings.word_embeddings.weight'][[vocab[t] for t in keep]], 4)
put('pos', w['embeddings.position_embeddings.weight'][:POS] + w['embeddings.token_type_embeddings.weight'][0], 32)
put('n0', np.stack([w['embeddings.LayerNorm.weight'], w['embeddings.LayerNorm.bias']]), 32)
for i in range(cfg['num_hidden_layers']):
    p = 'encoder.layer.%d.' % i
    for short, name in (('q', 'attention.self.query'), ('k', 'attention.self.key'), ('v', 'attention.self.value'), ('o', 'attention.output.dense'), ('f', 'intermediate.dense'), ('g', 'output.dense')):
        put(short + str(i), w[p + name + '.weight'], 8)
        put(short + str(i) + 'b', w[p + name + '.bias'], 32)
    for short, name in (('a', 'attention.output.LayerNorm'), ('z', 'output.LayerNorm')):
        put(short + str(i), np.stack([w[p + name + '.weight'], w[p + name + '.bias']]), 32)
head = json.dumps({'d': cfg['hidden_size'], 'h': cfg['num_attention_heads'], 'ff': cfg['intermediate_size'], 'layers': cfg['num_hidden_layers'], 'pos': POS, 'vocab': '\n'.join(keep), 'at': at}, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
head += b' ' * (-(len(head) + 4) % 4)
with open(OUT, 'wb') as f:
    f.write(struct.pack('<I', len(head)) + head + bytes(blob))
print('слов', len(keep), 'файл', round(os.path.getsize(OUT) / 1e6, 1), 'МБ')

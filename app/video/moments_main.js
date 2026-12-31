/**
 * «Найти моменты» (28.12.2026, просьба автора): прочитать готовый ролик так же, как Bodycam слушает и смотрит живое задержание.
 *
 *   звук     — скрытое окно раскодирует все дорожки в одну → временный файл → служба распознавания (Scan в protocol_voice.py);
 *   картинка — кадр в секунду → временный файл → protocol_eyes.exe, несколько сразу; прочитанный кадр сразу стирается.
 *
 * Отсюда выходят только реплики и строки чата; что они значат, решает страница (moments.js) — теми же правилами, что у Bodycam.
 * Всё на этом ПК. Ролик только читается; папка с временными файлами стирается в конце, при отмене, закрытии и следующем запуске.
 */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const PRE = 'protocol-moments-';   // служба читает звук только из такой папки

/**
 * Какие кадры раскодировать, чтобы увидеть ролик раз в step секунд: ключевой кадр рядом — его одного, нет — с ключевого до нужного.
 * → { runs: [[i, to]…] — куски подряд в порядке файла, want: Set(номера нужных) }
 */
function framePlan(t, end, step) {
  const want = new Set(), K = t.key, near = step * 0.6;
  let k = 0;
  for (let T = t.pts[K[0]] || 0; T < end; T += step) {
    while (k + 1 < K.length && t.pts[K[k + 1]] <= T) k++;
    const a = K[k], b = K[k + 1];
    if (T - t.pts[a] <= near) { want.add(a); continue; }
    if (b != null && t.pts[b] - T <= near) { want.add(b); continue; }
    let f = a;
    for (let x = a; x < (b == null ? t.n : b); x++) if (t.pts[x] <= T && t.pts[x] >= t.pts[f]) f = x;
    want.add(f);
  }
  const runs = [];
  for (let q = 0; q < K.length; q++) {
    const a = K[q], b = q + 1 < K.length ? K[q + 1] : t.n;
    let to = -1;
    for (let x = a; x < b; x++) if (want.has(x)) to = x + 1;
    if (to > 0) { const l = runs[runs.length - 1]; if (l && l[1] === a) l[1] = to; else runs.push([a, to]); }
  }
  return { runs, want };
}

/** Читатели картинок: по кадру каждому, следующий — когда прочитан прошлый. */
function readers(o) {
  const env = Object.assign({}, process.env, { PROTOCOL_EYES_STILL: '1' });   // экран не снимается: только эти картинки
  const all = [], queue = [], out = [], room = [];
  let over = false, ends = null, why = '', done = 0;
  const alive = () => all.filter((r) => r.p).length;
  const drop = (f) => fs.promises.unlink(f).catch(() => {});
  function next() {
    for (const r of all) if (r.p && !r.job && queue.length) {
      r.job = queue.shift(); r.left = 3; r.lines = [];   // уведомления — один взгляд, чат — два
      try { r.p.stdin.write('F\tN\t' + r.job.file + '\nF\tC\t' + r.job.file + '\n'); } catch (e) {}
    }
    while (room.length && (queue.length < 6 || !alive())) room.shift()();
    if (!alive()) queue.splice(0).forEach((x) => drop(x.file));
    if (ends && !queue.length && !all.some((r) => r.p && r.job)) finish();
  }
  function got(r) { const j = r.job; r.job = null; if (j) { drop(j.file); done++; o.tick(done); } next(); }
  function line(r, s) {
    const f = s.split('\t');
    if (!r.job) { if (f[0] === 'E' && f[1] === 'nolang') why = 'nolang'; return; }
    if (f[0] === 'N' || f[0] === 'C') r.lines.push(String(f[1] || '').slice(0, 300));
    else if (f[0] === '.') { out.push({ t: r.job.t, k: f[1], l: r.lines }); r.lines = []; if (--r.left <= 0) got(r); }
    else if (f[0] === 'E') { if (f[1] === 'nolang') { why = 'nolang'; kill(r); } else { r.lines = []; if (r.left === 3) r.left = 2; else r.left = 0; if (!r.left) got(r); } }
  }
  function kill(r) { const p = r.p; r.p = null; if (r.job) { drop(r.job.file); r.job = null; } if (p) try { p.kill(); } catch (e) {} next(); }
  for (let i = 0; i < o.n; i++) {
    const r = { p: null, job: null, left: 0, lines: [], buf: '' };
    try { r.p = o.spawn(o.exe, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env }); } catch (e) { why = why || 'error'; continue; }
    all.push(r);
    const p = r.p;
    p.stdin.on('error', () => {});
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (c) => { r.buf += c; let i2; while ((i2 = r.buf.indexOf('\n')) >= 0) { const s = r.buf.slice(0, i2).replace(/\r$/, ''); r.buf = r.buf.slice(i2 + 1); if (s && !over) line(r, s); } });
    const gone = () => { if (r.p === p && !over) { why = why || 'error'; kill(r); } };
    p.on('error', gone); p.on('exit', gone);
    try { p.stdin.write('S\t1500\tCN\t0\t1\n'); } catch (e) {}
  }
  function finish() { if (over) return; over = true; all.forEach((r) => { if (r.p) try { r.p.kill(); } catch (e) {} }); room.splice(0).forEach((f) => f()); if (ends) ends(); }
  return {
    /** Кадр на чтение. Обещание — «можно следующий»: картинок на диске не больше десятка. */
    push(t, file) { if (over || !alive()) { drop(file); return Promise.resolve(); } queue.push({ t, file }); const p = queue.length >= 6 ? new Promise((r) => room.push(r)) : Promise.resolve(); next(); return p; },
    end() { return new Promise((r) => { if (over) return r(); ends = r; next(); }); },
    stop: finish, out, why: () => why, alive: () => alive() > 0
  };
}

/** Папки, оставшиеся от снятого Protocol. */
function sweep() {
  try { for (const f of fs.readdirSync(os.tmpdir())) if (f.startsWith(PRE)) { const d = path.join(os.tmpdir(), f); if (Date.now() - fs.statSync(d).mtimeMs > 6 * 3600000) fs.rmSync(d, { recursive: true, force: true }); } } catch (e) {}
}

/**
 * o: { src, work(moments) — скрытое окно, tell(p), eyes: { exe(), spawn }, voice: { ready(), warm(), start(файл), state(), stop() } }
 * → { utts, eyes, notes: [ключи], dur }
 */
async function run(j, o) {
  if (j.stop) throw o.human('отменено');
  const src = o.src, dir = fs.mkdtempSync(path.join(os.tmpdir(), PRE)), notes = [], dur = src.duration, human = o.human;
  const st = { snd: null, pic: null };
  let told = 0;
  const tell = (now) => { if (now || Date.now() - told > 150) { told = Date.now(); o.tell({ moments: true, snd: st.snd, pic: st.pic }); } };
  const halt = [];
  j.halt = () => halt.splice(0).forEach((f) => { try { f(); } catch (e) {} });
  j.dir = dir;
  try {
    const speech = !src.audio.length ? 'nosound' : o.voice.ready();   // '' — можно; иначе почему нет
    if (speech) notes.push(speech); else { st.snd = 0; o.voice.warm(); }
    let R = null, frames = 0;
    const exe = o.eyes.exe();
    if (exe && fs.existsSync(exe)) {
      R = readers({ exe, spawn: o.eyes.spawn, n: Math.max(1, Math.min(3, Math.floor(os.cpus().length / 4))), tick: (n) => { st.pic = Math.min(1, n / Math.max(1, frames)); tell(); } });
      halt.push(() => R.stop());
    } else notes.push('noeyes');
    const plan = R ? framePlan(src.video, dur, 1) : null;
    if (plan) { frames = plan.want.size; st.pic = 0; }
    if (!R && speech) throw human('искать нечем: ' + (speech === 'nosound' ? 'в ролике нет звука' : 'Bodycam не скачан') + ', а помощник чтения чата не запускается');
    tell(true);
    // звук службе — как только он весь раскодирован; кадры читаются тем временем
    let utts = [], hear = Promise.resolve(), n = 0;
    const raw = path.join(dir, 'sound.raw'), fd = speech ? null : fs.openSync(raw, 'w');
    let open = fd != null;
    const shut = () => { if (open) { open = false; fs.closeSync(fd); } };
    halt.push(shut);
    const listen = async () => {
      const r = await o.voice.start(raw);
      if (!r.ok) { notes.push('nospeech'); st.snd = 1; return; }
      halt.push(() => o.voice.stop());
      for (let miss = 0; !j.stop;) {
        await new Promise((x) => setTimeout(x, 300));
        const s = await o.voice.state();
        if (!s) { if (++miss > 20) { notes.push('nospeech'); break; } continue; }
        miss = 0;
        if (s.state === 'run') { st.snd = 0.1 + 0.9 * (s.p || 0); tell(); continue; }
        if (s.state === 'done') utts = s.items || []; else notes.push('nospeech');
        break;
      }
      st.snd = 1; tell(true);
    };
    try {
      const w = await o.work({
        plan, audio: !speech, dur,
        frame: async (t, buf) => { if (!R || !R.alive()) return; const f = path.join(dir, (++n) + '.jpg'); await fs.promises.writeFile(f, buf); if (j.stop) return; await R.push(t, f); },
        pcm: (buf, p) => { if (open) fs.writeSync(fd, buf); st.snd = 0.1 * p; tell(); },
        pcmEnd: () => { shut(); hear = listen(); hear.catch(() => {}); }
      });
      if (w.aErr) notes.push('nospeech');
      if (w.vErr) notes.push('nopicture');
    } finally { shut(); }
    if (R) { await R.end(); st.pic = 1; if (R.why()) notes.push(R.why() === 'nolang' ? 'nolang' : R.out.length ? '' : 'noeyes'); tell(true); }
    await hear;
    if (j.stop) throw human('отменено');
    return { utts, eyes: R ? R.out.sort((a, b) => a.t - b.t) : [], notes: notes.filter((x, i) => x && notes.indexOf(x) === i), dur };
  } finally {
    j.halt();
    clean(dir);
  }
}
/** Помощник, которого только что сняли, ещё миг держит свой кадр — пробуем несколько раз. */
function clean(dir, k) { fs.promises.rm(dir, { recursive: true, force: true }).catch(() => { if ((k || 0) < 10) setTimeout(() => clean(dir, (k || 0) + 1), 300); }); }

module.exports = { run, framePlan, readers, sweep, PRE };

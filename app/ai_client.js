/**
 * ai_client.js — клиент прокси для приложения.
 *
 * Шлёт запросы к вашему Cloudflare Worker (адрес и пароль — в ai_config.js).
 * Ключа OpenAI здесь нет: он на воркере. В приложение ключ не попадает.
 *
 * Экспортирует window.makeProxyLLM() -> async (system, user, opts?) -> text,
 * совместимую с движком ai_engine.js (Assistant ждёт такую функцию).
 * opts.onDelta(текст на сейчас) — ответ потоком (чат, с 04.12.2026); без него — как раньше.
 */

(function () {
  "use strict";

  function makeProxyLLM() {
    var cfg = window.AI_CONFIG || {};
    var url = cfg.PROXY_URL;
    if (!url) return null;             // не настроен — движок покажет только поиск

    var headers = { "Content-Type": "application/json" };
    if (cfg.APP_SECRET) headers["x-app-secret"] = cfg.APP_SECRET;

    // Запрос с повтором. Ограничение по времени: зависший воркер раньше держал
    // «ИИ думает» бесконечно. Сбой сети и временные 502/503/504 — один повтор:
    // по замеру 03.11.2026 такое случается, и со второго раза проходит.
    // Таймер держит только ожидание заголовков ответа; поток дальше следит сам (idle).
    async function post(body) {
      var resp, ac = null;
      for (var attempt = 0; attempt < 2; attempt++) {
        ac = typeof AbortController === "function" ? new AbortController() : null;
        var timer = ac ? setTimeout(function () { ac.abort(); }, 50000) : null;
        try {
          resp = await fetch(url, { method: "POST", headers: headers, signal: ac ? ac.signal : undefined, body: JSON.stringify(body) });
        } catch (e) {
          if (e && e.name === "AbortError") throw new Error("ИИ не ответил за 50 с");
          if (attempt === 0) continue;
          throw new Error("не удалось связаться с прокси: " + e);
        } finally {
          if (timer) clearTimeout(timer);
        }
        if (attempt === 0 && (resp.status === 502 || resp.status === 503 || resp.status === 504)) continue;
        // 429 — лимит запросов у провайдера: короткая пауза и ещё раз
        if (attempt === 0 && resp.status === 429) { await new Promise(function (r) { setTimeout(r, 2500); }); continue; }
        break;
      }
      if (!resp.ok) await fail(resp);
      return { resp: resp, ac: ac };
    }

    // Потоковый ответ (04.12.2026, чат): воркер отдаёт поток провайдера как есть —
    // SSE «data: {choices:[{delta:{content}}]}» … «data: [DONE]», строки «: …» —
    // комментарии (OpenRouter). onDelta(весь текст на сейчас) — на каждый кусок.
    // Буквы собираются потоковым TextDecoder: русская буква на стыке кусков сети
    // иначе становится «�» (так уже ломалась скачанная база до 4.2.0).
    // Старый воркер про поток не знает и отвечает JSON — принимаем и его.
    // Оборвалось посреди (сеть, ошибка в потоке, нет [DONE]) — бросаем с .midStream:
    // вызывающий повторит обычным запросом.
    async function readStream(r, onDelta) {
      var resp = r.resp;
      if (!/event-stream/i.test(resp.headers.get("Content-Type") || "")) {
        var d = await resp.json();
        var t0 = d.text || "";
        if (t0) onDelta(t0);
        return t0;
      }
      var reader = resp.body.getReader(), dec = new TextDecoder("utf-8"), buf = "", text = "", done = false, err = null;
      var idle = null;
      function arm() { clearTimeout(idle); idle = setTimeout(function () { try { r.ac && r.ac.abort(); } catch (e) {} try { reader.cancel(); } catch (e) {} }, 50000); }
      function line(l) {
        l = l.replace(/\r$/, "");
        if (!l || l.charAt(0) === ":" || l.indexOf("data:") !== 0) return;
        var p = l.slice(5).trim();
        if (p === "[DONE]") { done = true; return; }
        var o;
        try { o = JSON.parse(p); } catch (e) { return; }
        if (o && o.error) { err = new Error("ИИ оборвал ответ: " + (o.error.message || o.error)); return; }
        var c = o && o.choices && o.choices[0] && o.choices[0].delta && o.choices[0].delta.content;
        if (typeof c === "string" && c) { text += c; try { onDelta(text); } catch (e) {} }
      }
      arm();
      try {
        for (;;) {
          var ch = await reader.read();
          if (ch.done) break;
          arm();
          buf += dec.decode(ch.value, { stream: true });
          var i;
          while ((i = buf.indexOf("\n")) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); if (err) break; }
          if (err || done) break;
        }
        buf += dec.decode();
        if (buf && !err && !done) line(buf);
      } catch (e) {
        err = err || new Error("связь с ИИ оборвалась");
      } finally {
        clearTimeout(idle);
        if (!done) { try { reader.cancel(); } catch (e) {} }
      }
      if (!err && !done) err = new Error("ответ ИИ оборвался");
      if (err) { err.midStream = true; err.partial = text; throw err; }
      return text;
    }

    return async function (system, user, opts) {
      var body = { system: system, user: user, model: cfg.MODEL || "gpt-4o-mini" };
      var onDelta = opts && typeof opts.onDelta === "function" ? opts.onDelta : null;
      if (onDelta) {
        try {
          return await readStream(await post(Object.assign({ stream: true }, body)), onDelta);
        } catch (e) {
          if (!e || !e.midStream) throw e;
          // оборвалось посреди ответа — один обычный запрос; кусок с экрана убрать
          try { onDelta(""); } catch (e2) {}
        }
      }
      var d = await (await post(body)).resp.json();
      var t = d.text || "";
      if (onDelta && t) { try { onDelta(t); } catch (e) {} }
      return t;
    };

    // Ответ не 2xx — понятная ошибка (бросает всегда).
    async function fail(resp) {
      var detail = "", limit = null;
      try { var eb = await resp.json(); detail = eb.error || ""; limit = eb.limit || null; } catch (e) {}
      // 409 — предел воркера (сейчас — аудит законов): его текст уже готов
      // для человека, показываем как есть, а поле limit — для экрана аудита
      if (resp.status === 409 && detail) {
        var le = new Error(detail);
        le.limit = limit || { kind: "?" };
        throw le;
      }
      if (resp.status === 403)
        throw new Error("прокси отклонил запрос (проверьте APP_SECRET)");
      if (resp.status === 500)
        throw new Error("на прокси не задан ключ OpenAI");
      if (resp.status === 429)
        throw new Error("ИИ перегружен: у провайдера кончился лимит запросов (429). Подождите минуту");
      // предел воркера — около 24 тыс. символов на запрос
      if (resp.status === 413)
        throw new Error("запрос слишком большой для ИИ (413)");
      throw new Error("прокси HTTP " + resp.status + " " + detail);
    }
  }

  // Остаток предела на воркере — без запроса к ИИ, ничего не тратит: kind — "audit" (аудит законов)
  // или "persona" (реплики персонажа). null — воркер не ответил или предела на нём нет; решает воркер.
  async function auditQuota() { return quota("audit"); }
  async function quota(kind) {
    var cfg = window.AI_CONFIG || {};
    if (!cfg.PROXY_URL) return null;
    var headers = { "Content-Type": "application/json" };
    if (cfg.APP_SECRET) headers["x-app-secret"] = cfg.APP_SECRET;
    var ac = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ac ? setTimeout(function () { ac.abort(); }, 8000) : null;
    try {
      var r = await fetch(cfg.PROXY_URL, { method: "POST", headers: headers, signal: ac ? ac.signal : undefined, body: JSON.stringify({ quota: kind }) });
      if (!r.ok) return null;
      var d = await r.json();
      return d && d.quota ? d.quota : null;
    } catch (e) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // «Плохой ответ» (01.12.2026): по нажатию человека — этот вопрос и ответ автору.
  // На воркере хранится 30 дней (worker-ai, KV), к ИИ не идёт и ничего не тратит.
  // fb = {q, a, server, kind, where, ver, note}. Итог: {ok} или {ok:false, error}.
  async function feedback(fb) {
    var cfg = window.AI_CONFIG || {};
    if (!cfg.PROXY_URL) return { ok: false, error: "ИИ не настроен" };
    var headers = { "Content-Type": "application/json" };
    if (cfg.APP_SECRET) headers["x-app-secret"] = cfg.APP_SECRET;
    var ac = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ac ? setTimeout(function () { ac.abort(); }, 10000) : null;
    try {
      var r = await fetch(cfg.PROXY_URL, { method: "POST", headers: headers, signal: ac ? ac.signal : undefined, body: JSON.stringify({ feedback: fb }) });
      var d = null; try { d = await r.json(); } catch (e) {}
      if (r.ok && d && d.ok) return { ok: true };
      return { ok: false, error: (d && d.error) || ("HTTP " + r.status) };
    } catch (e) {
      return { ok: false, error: "нет связи" };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  window.makeProxyLLM = makeProxyLLM;
  window.proxyAuditQuota = auditQuota;
  window.proxyQuota = quota;
  window.proxyFeedback = feedback;
})();

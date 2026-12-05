'use strict';
// Какие наборы базы устарели (29.11.2026) — без Electron и файлов, чтобы проверять
// тестом (test/data_sets_test.js). main.js даёт сюда манифесты и has(s) — «скачан ли
// набор s в userData».
//
// Раньше всё решала одна общая дата: любая правка одного закона — и каждый
// пользователь качал все 20 наборов (~35 МБ), а скачанный набор оставался главнее
// встроенного, даже если был старее (скачал 08.11, обновил приложение с базой
// 01.12 — так и сидел на 08.11). Теперь у каждого набора в манифесте отпечаток sha
// (parser/integrate.py, с 29.11.2026): набор свежий, если отпечаток совпал с тем,
// что у пользователя сейчас — скачанным или встроенным. Манифест без отпечатков
// (база до 29.11) — сравнение дат, как раньше.

// Что у пользователя сейчас для набора s: отпечаток и дата (скачанный главнее встроенного).
function currentSet(s, local, bundled, has) {
  if (has(s)) {
    return { sha: ((local && local.fetchedSha) || {})[s] || '',
             updated: ((local && local.fetched) || {})[s] || (local && local.updated) || '' };
  }
  const b = ((bundled || {}).servers || {})[s];
  // ни скачанного, ни встроенного — у пользователя этого набора нет вовсе: качать всегда
  if (!b) return { sha: '', updated: '' };
  return { sha: b.sha || '', updated: (bundled && bundled.updated) || '' };
}

function staleServers(remote, local, bundled, has) {
  const rs = (remote && remote.servers) || {};
  return Object.keys(rs).filter((s) => {
    const want = (rs[s] && rs[s].sha) || '';
    const cur = currentSet(s, local, bundled, has);
    if (want && cur.sha) return want !== cur.sha;
    return cur.updated < (remote.updated || '');
  });
}

// Дата базы у пользователя — самая старая из его наборов (встроенные — дата сборки).
function effectiveDate(servers, local, bundled, has) {
  let min = '';
  servers.forEach((s) => {
    const u = currentSet(s, local, bundled, has).updated;
    if (!min || (u && u < min)) min = u;
  });
  return min;
}

// Какие скачанные наборы старше встроенных в этой версии приложения → [имена].
// Набора, которого во встроенной базе нет, не трогаем: скачанный — единственный.
function olderThanBundled(downloaded, local, bundled) {
  if (!bundled || !bundled.updated || !local) return [];
  return downloaded.filter((s) => {
    if (!((bundled.servers || {})[s])) return false;
    const at = (local.fetched || {})[s] || local.updated || '';
    return !(at && at >= bundled.updated);
  });
}

// Отпечаток набора — как в parser/integrate.py (set_fingerprint): первые 16 знаков
// SHA-256 байтов файла. Текст приходит строкой — байты UTF-8 те же.
function fingerprint(text) {
  return require('crypto').createHash('sha256').update(Buffer.from(String(text), 'utf8')).digest('hex').slice(0, 16);
}

module.exports = { currentSet, staleServers, effectiveDate, olderThanBundled, fingerprint };

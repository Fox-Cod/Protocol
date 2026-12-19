// «Статья с экрана» (12.11.2026): распознавание текста на картинке встроенным
// OCR Windows (Windows.Media.Ocr) — на этом ПК, без сети и без своих моделей.
// Скрипт уходит в PowerShell закодированным (-EncodedCommand), путь к картинке —
// переменной окружения: никаких кавычек и экранирования в командной строке.
// Русский язык распознавания ставится вместе с русским языком Windows; нет его —
// ответ { error: 'nolang' }, и окно говорит, где его добавить.
'use strict';
const { execFile } = require('child_process');

const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
  function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait() | Out-Null; $task.Result }
  $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
  $null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
  $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'ru'))
  if (-not $eng) { '{"error":"nolang"}'; exit 0 }
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:PROTOCOL_OCR_IMG)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $res = Await ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
  $stream.Dispose()
  $lines = @($res.Lines | ForEach-Object { $_.Text })
  ConvertTo-Json -Compress @{ lines = $lines }
} catch {
  ConvertTo-Json -Compress @{ error = [string]$_.Exception.Message }
}
`;
const ENCODED = Buffer.from(SCRIPT, 'utf16le').toString('base64');

/** Строки текста на PNG-картинке: { lines: [...] } или { error }. */
function ocrFile(pngPath) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', ENCODED], {
      windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8',
      env: Object.assign({}, process.env, { PROTOCOL_OCR_IMG: pngPath }),
    }, (err, stdout) => {
      const out = String(stdout || '').trim();
      try {
        const j = JSON.parse(out.slice(out.indexOf('{')));
        if (j && Array.isArray(j.lines)) return resolve({ lines: j.lines.map(String) });
        if (j && j.lines && typeof j.lines === 'string') return resolve({ lines: [j.lines] });
        return resolve({ error: (j && j.error) || 'пустой ответ' });
      } catch (e) {
        resolve({ error: err ? String(err.message || err).slice(0, 200) : 'не удалось прочитать ответ распознавания' });
      }
    });
  });
}

module.exports = { ocrFile };

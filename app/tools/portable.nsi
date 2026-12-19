; Protocol.exe — portable с кэшем распаковки (04.12.2026). Собирает tools/build-portable.js.
;
; Шаблон portable в electron-builder при КАЖДОМ запуске стирал папку во %TEMP%,
; распаковывал туда ~330 МБ и стирал её после выхода: 4,9 с до интерфейса, из них
; на само приложение — 0,27 с. Здесь распаковка — один раз на сборку, в
; %TEMP%\Protocol\<версия-отпечаток>; следующие запуски запускают готовое (0,25 с).
;
; Почему %TEMP%: это кэш, а не установка. Его убирают «Контроль памяти» и «Очистка
; диска» Windows и сам человек; убрали — следующий запуск распакует заново (~4 с).
; Поэтому перед запуском сверяется, что на месте ВСЕ файлы (список .files едет в
; архиве): Windows может стереть часть, и сломанное запускать нельзя.
;
; Две копии одновременно: распаковка — в свою «.part»-папку, переименование целиком;
; кто не успел — берёт готовую. «.ready» пишется последним.
;
; После выхода приложения: в папке «.drop» — стереть её (настройка «Быстрый запуск»
; выключена или нажато «Очистить»; файл кладёт приложение, само себя стереть оно не
; может — его файлы заняты, пока оно работает).
;
; Определения снаружи: ARCHIVE (7z с win-unpacked и .files), PLUGINS (Nsis7z), OUT,
; ICON, KEY (версия-отпечаток), VER, VER4.

Unicode true
CRCCheck off
WindowIcon off
AutoCloseWindow true
SilentInstall silent
RequestExecutionLevel user
; архив уже сжат 7z (распаковывается быстрее встроенного LZMA) — второй раз не жмём
SetCompress off
!addplugindir "${PLUGINS}"

Name "Protocol"
; без этого окно сообщения подписано «Protocol Setup» — как у установщика
Caption "Protocol"
OutFile "${OUT}"
Icon "${ICON}"
VIProductVersion "${VER4}"
VIAddVersionKey "ProductName" "Protocol"
VIAddVersionKey "FileDescription" "Протокол — справочник по законам Majestic RP"
VIAddVersionKey "ProductVersion" "${VER}"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "CompanyName" "Lee Meller"
VIAddVersionKey "LegalCopyright" "Copyright © 2026 Lee Meller"

!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "TextFunc.nsh"

Var dir
Var tmp

; $0 — папка; $1 ← 1, если распаковка в ней цела: есть «.ready» и все файлы из «.files»
Function complete
	StrCpy $1 0
	${IfNot} ${FileExists} "$0\.ready"
		Return
	${EndIf}
	ClearErrors
	FileOpen $4 "$0\.files" r
	${If} ${Errors}
		Return
	${EndIf}
	StrCpy $1 1
	${Do}
		ClearErrors
		FileRead $4 $5
		${If} ${Errors}
			${Break}
		${EndIf}
		${TrimNewLines} $5 $5
		${If} $5 != ""
		${AndIfNot} ${FileExists} "$0\$5"
			StrCpy $1 0
			${Break}
		${EndIf}
	${Loop}
	FileClose $4
FunctionEnd

; Готовит распаковку: $dir ← папка, из которой запускать; $1 ← 1, если она цела,
; 0 — распаковать не удалось (не хватило места: проверяется по .files после распаковки).
; ВНИМАНИЕ: ${If} ${Errors} в NSIS сам сбрасывает флаг ошибки — проверять его один раз.
Function prepare
	StrCpy $dir "$TEMP\Protocol\${KEY}"
	StrCpy $0 $dir
	Call complete
	${If} $1 == 1
		Return
	${EndIf}
	; своя папка у каждой копии — по номеру процесса (два запуска в одну миллисекунду
	; по времени получили бы одну и стирали бы друг другу распаковку)
	System::Call 'kernel32::GetCurrentProcessId()i.r2'
	StrCpy $tmp "$dir.part$2"
	RMDir /r "$tmp"
	InitPluginsDir
	${IfNot} ${FileExists} "$PLUGINSDIR\app.7z"
		File "/oname=$PLUGINSDIR\app.7z" "${ARCHIVE}"
	${EndIf}
	SetOutPath "$tmp"
	Nsis7z::Extract "$PLUGINSDIR\app.7z"
	SetOutPath "$EXEDIR"
	FileOpen $3 "$tmp\.ready" w
	FileWrite $3 "${KEY}"
	FileClose $3
	; распаковалось ли всё (места на диске не хватило, архив повреждён — нет)
	StrCpy $0 $tmp
	Call complete
	${If} $1 != 1
		RMDir /r "$tmp"
		StrCpy $1 0
		Return
	${EndIf}
	; на месте неполная (Windows стёрла часть) — убрать. Сначала переименовать: занятую
	; (в ней работает копия) Windows переименовать не даст, и её файлы не тронем. Прямой
	; RMDir /r стёр бы у работающей копии всё, что не держит открытым, — а между проверкой
	; и стиранием её могла распаковать и запустить другая копия (найдено проверкой).
	StrCpy $0 $dir
	Call complete
	${If} $1 != 1
	${AndIf} ${FileExists} "$dir\*.*"
		; антивирус или только что закрытая копия держат папку доли секунды — до четырёх попыток
		${For} $6 1 4
			ClearErrors
			Rename "$dir" "$dir.old$2"
			${IfNot} ${Errors}
				RMDir /r "$dir.old$2"
				${Break}
			${EndIf}
			Sleep 250
		${Next}
	${EndIf}
	; только что распакованное проверяет антивирус, и переименование на миг не даётся: без
	; повтора запуск шёл из «.part», а следующий распаковывал всё заново (16.12.2026)
	${For} $6 1 4
		ClearErrors
		Rename "$tmp" "$dir"
		StrCpy $7 0
		${If} ${Errors}
			StrCpy $7 1
		${EndIf}
		${If} $7 == 0
			${Break}
		${EndIf}
		StrCpy $0 $dir
		Call complete
		${If} $1 == 1
			${Break}
		${EndIf}
		Sleep 250
	${Next}
	${If} $7 == 1
		; другая копия успела первой — её распаковка готова, наша лишняя
		${If} $1 == 1
			RMDir /r "$tmp"
		${Else}
			; не вышло вовсе (папка занята и неполная) — запускаем из своей, после выхода сотрём
			StrCpy $dir "$tmp"
			FileOpen $3 "$tmp\.drop" w
			FileClose $3
		${EndIf}
	${EndIf}
	StrCpy $1 1
FunctionEnd

Section
	System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_DIR", "$EXEDIR").r0'
	System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_FILE", "$EXEPATH").r0'
	System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_APP_FILENAME", "Protocol").r0'
	${GetParameters} $R0

	; Запуск — до двух попыток: в миг между проверкой и запуском папку могла убрать другая
	; копия (закрылась с «.drop» или сочла неполной) — тогда готовим заново.
	StrCpy $R2 0
	${Do}
		Call prepare
		${If} $1 != 1
			MessageBox MB_ICONSTOP "Protocol не запустился: не удалось распаковать его во временную папку$\r$\n$TEMP\Protocol$\r$\n$\r$\nСкорее всего, на диске не хватает места (нужно около 350 МБ). Освободите место и запустите ещё раз."
			SetErrorLevel 2
			Quit
		${EndIf}
		Delete "$PLUGINSDIR\app.7z"
		ClearErrors
		ExecWait '"$dir\Protocol.exe" $R0' $R1
		StrCpy $R3 0
		${If} ${Errors}
			StrCpy $R3 1
		${EndIf}
		${If} $R3 == 0
			${Break}
		${EndIf}
		IntOp $R2 $R2 + 1
		${If} $R2 >= 2
			MessageBox MB_ICONSTOP "Windows не дала запустить Protocol из временной папки$\r$\n$dir$\r$\n$\r$\nТак бывает, если файл заблокировал антивирус или «Интеллектуальное управление приложениями». Подробности — в README на странице Protocol на GitHub."
			SetErrorLevel 2
			Quit
		${EndIf}
		Sleep 300
	${Loop}

	; «.drop» — стереть папку после выхода. Только через переименование: если в ней работает
	; другая копия Protocol (второй щелчок по exe: вторая копия сразу выходит, а её обёртка
	; доходит сюда), Windows переименовать не даст — прямой RMDir /r стёр бы у работающей
	; копии все незанятые файлы. Занята — ещё до трёх раз через секунду (дочерние процессы
	; приложения выходят не мгновенно), потом оставить: сотрёт обёртка той копии.
	${If} ${FileExists} "$dir\.drop"
		SetOutPath "$EXEDIR"
		System::Call 'kernel32::GetCurrentProcessId()i.r2'
		StrCpy $R4 0
		${Do}
			ClearErrors
			Rename "$dir" "$dir.del$2"
			StrCpy $R3 0
			${If} ${Errors}
				StrCpy $R3 1
			${EndIf}
			${If} $R3 == 0
				RMDir /r "$dir.del$2"
				RMDir "$TEMP\Protocol"
				${Break}
			${EndIf}
			IntOp $R4 $R4 + 1
			${If} $R4 >= 4
				${Break}
			${EndIf}
			Sleep 1000
		${Loop}
	${EndIf}
	SetErrorLevel $R1
SectionEnd

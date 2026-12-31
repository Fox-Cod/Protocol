// Помощник мыши для Селектора (21.12.2026, решение автора: «свой помощник только для мыши»).
//
// Electron слышит из игры только клавиатурные сочетания, кнопку мыши — нет. Этот помощник ставит перехват ТОЛЬКО мыши
// (WH_MOUSE_LL) и пишет в stdout:
//   D<TAB>процесс<TAB>заголовок…  колёсико нажато (и чьё окно было впереди — Protocol открывает Селектор только над игрой)
//   U                             колёсико отпущено
//   M<TAB>x<TAB>y                 где курсор — только пока колёсико зажато или Селектор на экране, не чаще раза в 15 мс
//   C<TAB>x<TAB>y                 щелчок левой кнопкой (отпущена) — только пока Селектор на экране
//   B                             правая кнопка нажата — тоже (отмена)
//   K<TAB>1 | 0                   клавишу Селектора отпустили | к вопросу она уже была отпущена
//   H<TAB>раз                     курсор двигался, а перехват молчал: поставлен заново (раз — сколько подряд)
// В «D» четыре поля: процесс и заголовок окна впереди, процесс и заголовок окна под курсором (24.12.2026).
// Команды Protocol — строками в stdin (24.12.2026: в игре щелчок по Селектору был ещё и ударом):
//   I                             для проверки: ответ I<TAB>событий мыши<TAB>сколько раз ставился перехват
//   G                             Селектор на экране: левую и правую кнопку забирать себе, игре не отдавать. Protocol повторяет
//                                 каждую секунду; замолчал дольше чем на 2,5 с — помощник сам перестаёт
//   S                             Селектор закрыт: мышь снова вся у игры
//   P<TAB>x<TAB>y                 поставить курсор (середина круга), физические точки экрана
//   K<TAB>клавиша                 Селектор открыли этой клавишей (код Windows): сказать, когда её отпустят; 0 — больше не нужно
//   F<TAB>окно                    вывести окно Селектора вперёд. Ответ: F<TAB>1 — впереди, F<TAB>0 — не вышло
// Зачем F: игра читает мышь мимо перехвата (raw input), и забранный щелчок всё равно был ударом. Raw input Windows шлёт только
// программе, которая впереди, — значит, на время Селектора впереди должен быть он. Передний план Windows даёт тому, кто получил
// последнее нажатие, поэтому (приём Chromium, foreground_helper.cc) помощник занимает F22, сам её нажимает — один раз, если Electron
// не справился, — и, получив своё же нажатие, выводит окно. Других нажатий он не шлёт.
// Клавиатуру не слушает: по K спрашивает у Windows про одну названную клавишу, зажата ли она. Без Селектора на экране нажатия не глотает: игра получает мышь как раньше. Остальное движение мыши,
// другие щелчки и колесо прокрутки не передаются никуда. Закрылся Protocol (stdin кончился) — помощник выходит.
//
// Запущен со словом front (31.12.2026) — другая работа: мышь не слушает вовсе, а говорит, чьё окно впереди, когда оно меняется:
//   W<TAB>процесс<TAB>заголовок   по нему Protocol занимает клавишу Селектора только в игре, а в других программах отдаёт
//
// Собирается компилятором C# из .NET Framework, который есть в каждой Windows 10/11: node tools/build-mouse.js.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class ProtocolMouse
{
    delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int idHook, HookProc fn, IntPtr hMod, uint threadId);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int nCode, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG msg);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool PostThreadMessage(uint thread, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool PeekMessage(out MSG msg, IntPtr hwnd, uint min, uint max, uint remove);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hwnd, int id, uint mods, uint vk);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hwnd, int id);
    [DllImport("user32.dll")] static extern UIntPtr SetTimer(IntPtr hwnd, UIntPtr id, uint ms, IntPtr fn);
    [DllImport("user32.dll")] static extern bool KillTimer(IntPtr hwnd, UIntPtr id);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowEx(uint ex, string cls, string name, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr p);

    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint what);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint flags, StringBuilder name, ref uint size);

    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x; public int y; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint data; public uint flags; public uint time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
    [StructLayout(LayoutKind.Explicit)] struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public InputUnion u; }

    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }
    [StructLayout(LayoutKind.Sequential)] struct MSLLHOOKSTRUCT { public int x; public int y; public uint mouseData; public uint flags; public uint time; public IntPtr extra; }

    const int WH_MOUSE_LL = 14, WM_MOUSEMOVE = 0x0200, WM_LBUTTONDOWN = 0x0201, WM_LBUTTONUP = 0x0202, WM_RBUTTONDOWN = 0x0204, WM_RBUTTONUP = 0x0205, WM_MBUTTONDOWN = 0x0207, WM_MBUTTONUP = 0x0208;

    static readonly HookProc Proc = Hook;   // держим ссылку: иначе сборщик мусора уберёт делегат, и перехват упадёт
    static readonly object Gate = new object();
    static readonly Queue<string> Events = new Queue<string>();
    static readonly AutoResetEvent Wake = new AutoResetEvent(false);
    static volatile bool held, guard;
    static volatile int guardAt;          // когда Protocol подтвердил, что Селектор на экране
    static bool tookL, tookR;             // нажатие забрали — забрать и отпускание, даже если Селектор уже закрылся
    static bool Guarded() { return guard && unchecked(Environment.TickCount - guardAt) < 2500; }
    static IntPtr downFront; static POINT downAt;   // чьё окно было впереди и где курсор в миг нажатия колёсика
    static int seen;                      // сколько событий мыши пришло — по нему видно, жив ли перехват
    static int mx, my, moved;   // последнее место курсора, пока колёсико зажато

    // Обработчик перехвата — только запомнить и разбудить писателя: Windows ждёт его недолго, иначе снимает перехват
    static IntPtr Hook(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            seen++;
            int m = wParam.ToInt32();
            if (m == WM_MBUTTONDOWN)
            {
                MSLLHOOKSTRUCT d = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                held = true; downFront = GetForegroundWindow(); downAt.x = d.x; downAt.y = d.y;
                lock (Gate) Events.Enqueue("D"); Wake.Set();
            }
            else if (m == WM_MBUTTONUP) { held = false; lock (Gate) Events.Enqueue("U"); Wake.Set(); }
            else if (m == WM_LBUTTONDOWN) { tookL = Guarded(); if (tookL) return (IntPtr)1; }
            else if (m == WM_RBUTTONDOWN) { tookR = Guarded(); if (tookR) { lock (Gate) Events.Enqueue("B"); Wake.Set(); return (IntPtr)1; } }   // отмена — сразу по нажатию: клавишу могут отпустить раньше кнопки
            else if (m == WM_RBUTTONUP && tookR) { tookR = false; return (IntPtr)1; }
            else if (m == WM_LBUTTONUP && tookL)
            {
                tookL = false;
                MSLLHOOKSTRUCT c = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                lock (Gate) Events.Enqueue("C\t" + c.x + "\t" + c.y); Wake.Set();
                return (IntPtr)1;
            }
            else if (m == WM_MOUSEMOVE && (held || Guarded()))
            {
                MSLLHOOKSTRUCT p = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                Interlocked.Exchange(ref mx, p.x); Interlocked.Exchange(ref my, p.y); Interlocked.Exchange(ref moved, 1);
                Wake.Set();
            }
        }
        return CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
    }

    // ── вывести окно вперёд (F) — всё в главном потоке: ему приходит и своё нажатие F22 ──
    const uint WM_APP_FRONT = 0x8001, WM_HOTKEY = 0x0312, WM_TIMER = 0x0113;
    const int VK_F22 = 0x85;
    static uint mainThread;
    static IntPtr target, own;
    static int tries;
    static UIntPtr timer;
    static bool keysOn;
    static void Say(string s) { lock (Gate) Events.Enqueue(s); Wake.Set(); }
    // F22 — со всеми сочетаниями Alt/Ctrl/Shift: человек держит Alt+C, а на бегу ещё и Shift; 0x4000 — без автоповтора
    static void Keys(bool on)
    {
        if (on == keysOn) return;
        keysOn = on;
        for (int m = 0; m < 8; m++) { if (on) RegisterHotKey(own, 100 + m, (uint)m | 0x4000, VK_F22); else UnregisterHotKey(own, 100 + m); }
    }
    static void TapF22()
    {
        INPUT[] a = new INPUT[2];
        a[0].type = 1; a[0].u.ki.vk = VK_F22;
        a[1].type = 1; a[1].u.ki.vk = VK_F22; a[1].u.ki.flags = 2;
        SendInput(2, a, Marshal.SizeOf(typeof(INPUT)));
    }
    static void Front(IntPtr w)   // новая просьба; 0 — отмена (Селектор закрылся)
    {
        if (timer != UIntPtr.Zero) { KillTimer(IntPtr.Zero, timer); timer = UIntPtr.Zero; }
        Keys(false);
        target = w; tries = 0;
        if (w != IntPtr.Zero) timer = SetTimer(IntPtr.Zero, UIntPtr.Zero, 15, IntPtr.Zero);   // Electron — время справиться самому; дольше нельзя: сейчас щёлкнут
    }
    static void FrontStep()
    {
        if (target == IntPtr.Zero) { Front(IntPtr.Zero); return; }
        bool ok = GetForegroundWindow() == target;
        if (ok || tries >= 3 || !IsWindowVisible(target)) { Front(IntPtr.Zero); Say(ok ? "F\t1" : "F\t0"); return; }
        tries++;
        Keys(true);
        TapF22();
        KillTimer(IntPtr.Zero, timer);
        timer = SetTimer(IntPtr.Zero, UIntPtr.Zero, 60, IntPtr.Zero);
    }

    // ── перехват жив? (24.12.2026, жалоба автора «колёсико не всегда работает») ──
    // Windows ждёт обработчик недолго и, если ПК занят игрой, снимает перехват молча: процесс жив, а колёсика нет до перезапуска
    // Protocol. Узнать об этом нельзя, поэтому перехват ставится заново: каждые RENEW мс и сразу, если курсор двигался, а событий нет.
    static IntPtr hook = IntPtr.Zero;
    static UIntPtr health;
    static int renewMs = 15000, installs, renewedAt, seenWas, deadRun, upTicks;
    static POINT posWas; static bool posKnown;
    static bool Install()
    {
        IntPtr h = SetWindowsHookEx(WH_MOUSE_LL, Proc, GetModuleHandle(null), 0);
        if (h == IntPtr.Zero) return false;
        if (hook != IntPtr.Zero) UnhookWindowsHookEx(hook);   // новый уже стоит — нажатие между ними не потеряется
        hook = h; installs++; renewedAt = Environment.TickCount;
        return true;
    }
    // ── клавиша Селектора: ждём, когда отпустят (31.12.2026; раньше это делал помощник рации) ──
    const uint WM_APP_KEY = 0x8002;
    static int upVk;
    static UIntPtr upTimer;
    static bool IsDown(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
    static void KeyAsk(int vk)
    {
        if (upTimer != UIntPtr.Zero) { KillTimer(IntPtr.Zero, upTimer); upTimer = UIntPtr.Zero; }
        upVk = 0;
        if (vk < 8 || vk > 254) return;   // кнопки мыши и мусор — нет
        if (!IsDown(vk)) { Say("K\t0"); return; }
        upVk = vk; upTimer = SetTimer(IntPtr.Zero, UIntPtr.Zero, 15, IntPtr.Zero);
    }
    static void KeyStep() { if (upVk != 0 && !IsDown(upVk)) { KeyAsk(0); Say("K\t1"); } }

    static void Health()
    {
        POINT p; bool ok = GetCursorPos(out p);
        bool went = ok && posKnown && (p.x != posWas.x || p.y != posWas.y), silent = seen == seenWas;
        if (ok) { posWas = p; posKnown = true; }
        seenWas = seen;
        // отпускание колёсика не дошло — не считать его зажатым вечно
        if (held && silent && GetAsyncKeyState(4) >= 0) { if (++upTicks >= 2) { upTicks = 0; held = false; Say("U"); } } else upTicks = 0;
        if (held || Guarded() || tookL || tookR) return;   // посреди нажатия не трогать
        if (!silent) deadRun = 0;
        else if (went) { Install(); deadRun++; if (deadRun == 2 || deadRun == 10) Say("H\t" + deadRun); return; }
        if (unchecked(Environment.TickCount - renewedAt) >= renewMs) Install();
    }

    static string Clean(string s) { return (s ?? "").Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' '); }

    // Имя процесса окна. Сначала — запросом с наименьшими правами: он отвечает и про защищённую игру
    static string ProcName(uint pid)
    {
        IntPtr h = OpenProcess(0x1000, false, pid);
        if (h != IntPtr.Zero)
        {
            try { StringBuilder sb = new StringBuilder(1024); uint n = 1024; if (QueryFullProcessImageName(h, 0, sb, ref n)) return Path.GetFileNameWithoutExtension(sb.ToString()); }
            catch (Exception) { }
            finally { CloseHandle(h); }
        }
        try { return Process.GetProcessById((int)pid).ProcessName; } catch (Exception) { return ""; }
    }
    // Чьё окно: имя процесса и заголовок — по ним Protocol узнаёт игру
    static string Whose(IntPtr w)
    {
        string proc = "", title = "";
        try
        {
            if (w == IntPtr.Zero) return "\t";
            uint pid; GetWindowThreadProcessId(w, out pid);
            StringBuilder sb = new StringBuilder(256); GetWindowText(w, sb, 256); title = sb.ToString();
            proc = ProcName(pid);
        }
        catch (Exception) { }
        return Clean(proc) + "\t" + Clean(title);
    }

    // ── front: чьё окно впереди ──
    delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int obj, int child, uint thread, uint time);
    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventProc fn, uint pid, uint thread, uint flags);
    static readonly WinEventProc FrontProc = delegate { TellFront(); };   // держим ссылку, как у перехвата
    static string frontWas;
    static void TellFront()
    {
        string s = Whose(GetForegroundWindow());
        if (s == frontWas) return;
        frontWas = s; Say("W\t" + s);
    }
    static int FrontMain()
    {
        MSG msg;
        Thread c = new Thread(delegate() { try { while (Console.In.ReadLine() != null) { } } catch (Exception) { } Environment.Exit(0); });
        c.IsBackground = true; c.Start();
        Thread w = new Thread(Writer); w.IsBackground = true; w.Start();
        Say("R");
        SetWinEventHook(3, 3, IntPtr.Zero, FrontProc, 0, 0, 0);          // EVENT_SYSTEM_FOREGROUND: Windows сама скажет о смене окна
        SetTimer(IntPtr.Zero, UIntPtr.Zero, 700, IntPtr.Zero);           // и на случай, если не сказала или у окна сменился заголовок
        TellFront();
        while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) if (msg.message == WM_TIMER) TellFront(); else DispatchMessage(ref msg);
        return 0;
    }

    static void Writer()
    {
        Stream raw = Console.OpenStandardOutput();
        StreamWriter o = new StreamWriter(raw, new UTF8Encoding(false));
        o.NewLine = "\n";
        while (true)
        {
            Wake.WaitOne();
            while (true)
            {
                string e = null;
                lock (Gate) if (Events.Count > 0) e = Events.Dequeue();
                if (e == null) break;
                if (e == "U" && Interlocked.Exchange(ref moved, 0) == 1) o.WriteLine("M\t" + mx + "\t" + my);   // где отпустили — раньше самого отпускания
                o.WriteLine(e == "D" ? "D\t" + Whose(downFront) + "\t" + Whose(GetAncestor(WindowFromPoint(downAt), 2)) : e);
            }
            if (Interlocked.Exchange(ref moved, 0) == 1 && (held || Guarded())) o.WriteLine("M\t" + mx + "\t" + my);
            try { o.Flush(); } catch (Exception) { Environment.Exit(0); }   // Protocol закрылся — некому писать
            Thread.Sleep(15);
        }
    }

    static void Commands()
    {
        try
        {
            string s;
            while ((s = Console.In.ReadLine()) != null)
            {
                string[] f = s.Split('\t');
                int x, y;
                if (f[0] == "G") { guardAt = Environment.TickCount; guard = true; }
                else if (f[0] == "I") Say("I\t" + seen + "\t" + installs);
                else if (f[0] == "S") { guard = false; PostThreadMessage(mainThread, WM_APP_FRONT, IntPtr.Zero, IntPtr.Zero); }
                else if (f[0] == "K" && f.Length > 1 && int.TryParse(f[1], out x)) PostThreadMessage(mainThread, WM_APP_KEY, (IntPtr)x, IntPtr.Zero);
                else if (f[0] == "F" && f.Length > 1 && int.TryParse(f[1], out x)) PostThreadMessage(mainThread, WM_APP_FRONT, (IntPtr)x, IntPtr.Zero);
                else if (f[0] == "P" && f.Length > 2 && int.TryParse(f[1], out x) && int.TryParse(f[2], out y)) SetCursorPos(x, y);
            }
        }
        catch (Exception) { }
        Environment.Exit(0);
    }

    static int Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "front") return FrontMain();
        // точки — физические, как и у перехвата: иначе при масштабе экрана курсор встал бы не туда
        try { if (!SetProcessDpiAwarenessContext((IntPtr)(-4))) SetProcessDPIAware(); } catch (Exception) { try { SetProcessDPIAware(); } catch (Exception) { } }
        // выше обычного: через перехват идёт каждое движение мыши, и под нагрузкой игры Windows иначе снимает его за опоздание
        try { Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.High; Thread.CurrentThread.Priority = ThreadPriority.Highest; } catch (Exception) { }
        int ms; if (int.TryParse(Environment.GetEnvironmentVariable("PROTOCOL_MOUSE_RENEW"), out ms) && ms >= 100) renewMs = ms;   // для проверки
        MSG msg;
        mainThread = GetCurrentThreadId();
        PeekMessage(out msg, IntPtr.Zero, 0, 0, 0);   // завести очередь сообщений до первых команд
        own = CreateWindowEx(0x08000000, "STATIC", "", 0x80000000, 0, 0, 0, 0, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);   // невидимое: ему приходит F22
        // Protocol закрыл stdin (или его самого нет) — выйти: помощник не живёт без Protocol
        Thread watch = new Thread(Commands);
        watch.IsBackground = true; watch.Start();
        Thread w = new Thread(Writer); w.IsBackground = true; w.Start();

        if (!Install()) { Console.Error.WriteLine("hook failed: " + Marshal.GetLastWin32Error()); return 2; }
        Console.Out.Write("R\n"); Console.Out.Flush();   // готов
        health = SetTimer(IntPtr.Zero, UIntPtr.Zero, (uint)Math.Min(2000, renewMs), IntPtr.Zero);
        while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0)   // перехват работает, пока у потока есть очередь сообщений
        {
            if (msg.message == WM_APP_FRONT) Front(msg.wParam);
            else if (msg.message == WM_APP_KEY) KeyAsk((int)msg.wParam);
            else if (msg.message == WM_TIMER && upTimer != UIntPtr.Zero && msg.wParam == (IntPtr)(long)upTimer.ToUInt64()) KeyStep();
            else if (msg.message == WM_TIMER && msg.wParam == (IntPtr)(long)health.ToUInt64()) Health();
            else if (msg.message == WM_TIMER && msg.wParam == (IntPtr)(long)timer.ToUInt64()) FrontStep();
            else if (msg.message == WM_HOTKEY && target != IntPtr.Zero) SetForegroundWindow(target);
        }
        UnhookWindowsHookEx(hook);
        return 0;
    }
}

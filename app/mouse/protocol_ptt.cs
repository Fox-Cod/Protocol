// Помощник рации для Voice (23.12.2026, решение автора: «пусть пользователи выбирают сами»).
//
// Голос персонажа звучит в игре, только пока открыта рация (по умолчанию N, на удержании). Два режима Voice из четырёх
// просят помощи у Windows — ими человек включает их сам, в карточке «В голосовой чат игры» → «Рация в игре»:
//   «Ждать клавишу»   — фраза ждёт, пока человек зажмёт клавишу рации; отпустил — фраза останавливается.
//                       Помощник спрашивает у Windows состояние ОДНОЙ клавиши (GetAsyncKeyState) раз в 15 мс.
//                       Перехвата клавиатуры нет: остальные клавиши он не видит, нажатия не глотает.
//   «Нажимать за меня» — помощник сам зажимает клавишу рации на время фразы (SendInput) и отпускает после.
// Команды — строками в stdin, ответы — в stdout:
//   W<TAB>vk   следить за клавишей: сразу её состояние (D — зажата, U — отпущена), дальше — каждое изменение
//   S          перестать следить
//   P<TAB>vk   зажать клавишу (ответ P); сам отпускает через 2 минуты, если Protocol не отпустил (ответ X)
//   L          отпустить зажатую (ответ L)
// Для Селектора в режиме «Зажать» (24.12.2026) — отдельно от слежения рации:
//   H<TAB>vk   сказать, когда эту клавишу отпустят: H<TAB>1 — отпустили; H<TAB>0 — уже была отпущена. H<TAB>0 — не следить
// Для макросов Селектора (24.12.2026, system/macro.js) — строки в чат игры, только после щелчка по макросу:
//   F          чьё окно впереди: F<TAB>процесс<TAB>заголовок (печатать можно только в игру)
//   N          держит ли человек сейчас хоть одну клавишу: N<TAB>1 или N<TAB>0 (какую — не говорит)
//   K<TAB>vk   нажать и отпустить клавишу (ответ K)
//   T<TAB>b64  напечатать текст (UTF-8 в base64), буквами, а не клавишами — раскладка не важна; ответ T<TAB>1,
//              окно впереди сменилось посреди текста — остановиться, T<TAB>0
//   V          Ctrl+V (ответ V)
// В начале — R (готов). Закрылся Protocol (stdin кончился) — отпускает зажатое и выходит.
// Кнопки мыши 4 и 5 (vk 5, 6) и колёсико (vk 4) — тоже: на них часто вешают рацию.
//
// Собирается компилятором C# из .NET Framework, который есть в каждой Windows 10/11: node tools/build-mouse.js.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class ProtocolPtt
{
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);

    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);

    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public InputUnion u; }

    const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
    const uint KEYEVENTF_EXTENDEDKEY = 0x1, KEYEVENTF_KEYUP = 0x2, KEYEVENTF_UNICODE = 0x4, KEYEVENTF_SCANCODE = 0x8;
    const uint MOUSEEVENTF_MIDDLEDOWN = 0x20, MOUSEEVENTF_MIDDLEUP = 0x40, MOUSEEVENTF_XDOWN = 0x80, MOUSEEVENTF_XUP = 0x100;

    static readonly object Gate = new object();
    // UTF-8: в заголовке окна бывают русские буквы
    static readonly TextWriter Out = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
    static int watchVk = 0, heldVk = 0, upVk = 0;
    static bool watchDown = false;
    static DateTime heldAt;

    static void Say(string s) { lock (Gate) { try { Out.Write(s + "\n"); Out.Flush(); } catch (Exception) { } } }

    static bool Ok(int vk) { return vk == 4 || vk == 5 || vk == 6 || (vk >= 8 && vk <= 254); }

    static void Send(int vk, bool down)
    {
        var a = new INPUT[1];
        if (vk == 4 || vk == 5 || vk == 6)
        {
            a[0].type = INPUT_MOUSE;
            if (vk == 4) a[0].u.mi.dwFlags = down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP;
            else { a[0].u.mi.dwFlags = down ? MOUSEEVENTF_XDOWN : MOUSEEVENTF_XUP; a[0].u.mi.mouseData = (uint)(vk == 5 ? 1 : 2); }
        }
        else
        {
            // скан-код: игры читают его, а не виртуальную клавишу
            uint sc = MapVirtualKey((uint)vk, 0);
            bool ext = vk == 0x2D || vk == 0x2E || (vk >= 0x21 && vk <= 0x28) || vk == 0xA3 || vk == 0xA5 || vk == 0x6F;
            a[0].type = INPUT_KEYBOARD;
            a[0].u.ki.wVk = (ushort)vk;
            a[0].u.ki.wScan = (ushort)sc;
            a[0].u.ki.dwFlags = (sc != 0 ? KEYEVENTF_SCANCODE : 0) | (ext ? KEYEVENTF_EXTENDEDKEY : 0) | (down ? 0 : KEYEVENTF_KEYUP);
        }
        SendInput(1, a, Marshal.SizeOf(typeof(INPUT)));
    }

    static void Tap(int vk) { Send(vk, true); Thread.Sleep(35); Send(vk, false); }

    static bool Type(string s)
    {
        IntPtr w = GetForegroundWindow();
        for (int i = 0; i < s.Length; i++)
        {
            if (GetForegroundWindow() != w) return false;
            var a = new INPUT[2];
            for (int k = 0; k < 2; k++)
            {
                a[k].type = INPUT_KEYBOARD;
                a[k].u.ki.wScan = s[i];
                a[k].u.ki.dwFlags = KEYEVENTF_UNICODE | (k == 1 ? KEYEVENTF_KEYUP : 0);
            }
            SendInput(2, a, Marshal.SizeOf(typeof(INPUT)));
            Thread.Sleep(6);
        }
        return true;
    }

    static string Clean(string s) { return (s ?? "").Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' '); }
    static string Front()
    {
        string proc = "", title = "";
        try
        {
            IntPtr w = GetForegroundWindow();
            uint pid; GetWindowThreadProcessId(w, out pid);
            var sb = new StringBuilder(256); GetWindowText(w, sb, 256); title = sb.ToString();
            try { proc = Process.GetProcessById((int)pid).ProcessName; } catch (Exception) { }
        }
        catch (Exception) { }
        return Clean(proc) + "\t" + Clean(title);
    }
    // Только клавиши, которые попали бы в чат или сломали бы набор: буквы, цифры, знаки, стрелки, F1–F24, Ctrl/Alt/Shift/Win. Мышь,
    // геймпад, медиа и служебные коды не в счёт: некоторые программы и драйверы держат их «нажатыми» всегда, и макрос ждал бы вечно
    static bool Typing(int vk)
    {
        return vk == 8 || vk == 9 || vk == 13 || (vk >= 16 && vk <= 18) || vk == 27 || (vk >= 32 && vk <= 46) || (vk >= 48 && vk <= 57) || (vk >= 65 && vk <= 92)
            || (vk >= 96 && vk <= 135) || (vk >= 160 && vk <= 165) || (vk >= 186 && vk <= 192) || (vk >= 219 && vk <= 223) || vk == 226;
    }
    static bool AnyDown()
    {
        for (int vk = 8; vk <= 226; vk++) if (Typing(vk) && (GetAsyncKeyState(vk) & 0x8000) != 0) return true;
        return false;
    }

    static void Release(string why)
    {
        int vk;
        lock (Gate) { vk = heldVk; heldVk = 0; }
        if (vk == 0) return;
        Send(vk, false);
        Say(why);
    }

    static void Poll()
    {
        while (true)
        {
            int vk; bool was;
            lock (Gate) { vk = watchVk; was = watchDown; }
            if (vk != 0)
            {
                bool now = (GetAsyncKeyState(vk) & 0x8000) != 0;
                if (now != was) { lock (Gate) { if (watchVk == vk) watchDown = now; } Say(now ? "D" : "U"); }
            }
            int uv;
            lock (Gate) { uv = upVk; }
            if (uv != 0 && (GetAsyncKeyState(uv) & 0x8000) == 0)
            {
                bool mine;
                lock (Gate) { mine = upVk == uv; if (mine) upVk = 0; }
                if (mine) Say("H\t1");
            }
            bool late;
            lock (Gate) { late = heldVk != 0 && (DateTime.UtcNow - heldAt).TotalSeconds > 120; }
            if (late) Release("X");
            Thread.Sleep(15);
        }
    }

    [STAThread]
    static void Main()
    {
        var t = new Thread(Poll) { IsBackground = true };
        t.Start();
        Say("R");
        var input = Console.In;
        string line;
        while ((line = input.ReadLine()) != null)
        {
            var f = line.Split('\t');
            int vk = 0;
            if (f.Length > 1) int.TryParse(f[1], out vk);
            if (f[0] == "W" && Ok(vk))
            {
                bool now = (GetAsyncKeyState(vk) & 0x8000) != 0;
                lock (Gate) { watchVk = vk; watchDown = now; }
                Say(now ? "D" : "U");
            }
            else if (f[0] == "H")
            {
                bool now = Ok(vk) && (GetAsyncKeyState(vk) & 0x8000) != 0;
                lock (Gate) { upVk = now ? vk : 0; }
                if (Ok(vk) && !now) Say("H\t0");
            }
            else if (f[0] == "S") { lock (Gate) { watchVk = 0; watchDown = false; } }
            else if (f[0] == "P" && Ok(vk))
            {
                int old;
                lock (Gate) { old = heldVk; }
                if (old != 0 && old != vk) Release("L");
                lock (Gate) { heldVk = vk; heldAt = DateTime.UtcNow; }
                Send(vk, true);
                Say("P");
            }
            else if (f[0] == "F") Say("F\t" + Front());
            else if (f[0] == "N") Say("N\t" + (AnyDown() ? "1" : "0"));
            else if (f[0] == "K" && Ok(vk)) { Tap(vk); Say("K"); }
            else if (f[0] == "V") { Send(0xA2, true); Thread.Sleep(20); Tap(0x56); Thread.Sleep(20); Send(0xA2, false); Say("V"); }
            else if (f[0] == "T" && f.Length > 1)
            {
                string txt = "";
                try { txt = Encoding.UTF8.GetString(Convert.FromBase64String(f[1])); } catch (Exception) { }
                if (txt.Length > 300) txt = txt.Substring(0, 300);
                Say("T\t" + (Type(txt) ? "1" : "0"));
            }
            else if (f[0] == "L") { if (heldVk != 0) Release("L"); else Say("L"); }
        }
        Release("L");
    }
}

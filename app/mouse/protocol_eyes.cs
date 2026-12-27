// Глаза Bodycam (26.12.2026, просьба автора): читает чат и уведомления игры с экрана — на этом ПК, без сети.
//
// Наручники, обыск и доставку делают через меню игры молча: Bodycam их не слышит, а игра пишет о них в чат и в уведомления.
// Раз в 1,5 с помощник берёт два участка окна игры — чат слева сверху и уведомления снизу по центру, — распознаёт их встроенным
// в Windows распознаванием текста (Windows.Media.Ocr, как «Статья с экрана») и отдаёт строки Protocol. Что строка значит, решает
// Protocol (bodycam/game_events.js).
//
// Снимок — ТОЛЬКО когда впереди окно игры: чужие окна сюда не попадают. Картинка живёт в памяти доли секунды, на диск не пишется,
// никуда не уходит. Исключение — «Проверить на видео» (человек включает сам, до перезапуска): читается и чужое окно, но только
// развёрнутое на весь экран, — запись задержания в браузере или плеере. Игру не трогает: в её процесс не заглядывает, читает то же, что видно на экране.
//
// В stdout (UTF-8, строка на событие):
//   R                       готов
//   E<TAB>nolang|текст      русского распознавания в Windows нет / ошибка (nolang — и выход)
//   N<TAB>строка            строка уведомления         } одно чтение: строки, потом «.»
//   C<TAB>строка            строка чата, сверху вниз   }
//   .<TAB>N|C<TAB>снимок, мс<TAB>чтение, мс
//   W<TAB>0|1               игра не впереди / снова впереди
// В stdin: S<TAB>мс<TAB>CN|C|N<TAB>0|1<TAB>0|1 — настройки: как часто, что читать, крупный ли чат, видео ли (можно менять на ходу);
//          F<TAB>N|C<TAB>путь — прочитать картинку вместо экрана (проверки). stdin закрылся — выход.
// PROTOCOL_EYES_STILL=1 — экран не снимать вовсе, только картинки из F.
//
// Собирается компилятором C# из .NET Framework: node tools/build-mouse.js.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Windows.Foundation;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

static class ProtocolEyes
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out RECT r);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd, ref POINT p);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr mon, ref MONITOR m);
    [StructLayout(LayoutKind.Sequential)] struct MONITOR { public int size; public RECT all, work; public uint flags; }
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr hwnd, IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr dst, int x, int y, int w, int h, IntPtr src, int sx, int sy, uint rop);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint flags, StringBuilder name, ref uint size);
    [DllImport("kernel32.dll")] static extern bool SetProcessInformation(IntPtr h, int what, ref THROTTLE t, int size);
    [StructLayout(LayoutKind.Sequential)] struct THROTTLE { public uint version, control, state; }
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int l, t, r, b; }

    // Уведомления — каждый раз, чат — через раз: он висит дольше. Первые секунды чаще: надо запомнить, что висело в чате до записи.
    const int FIRST = 1000, FIRST_TURNS = 8;
    static volatile int tick = 1500;
    static volatile bool readChat = true, readNotes = true, bigChat, video;
    static OcrEngine engine;
    static readonly object gate = new object();
    static int turn;

    static void Say(string s) { lock (Console.Out) { Console.Out.Write(s + "\n"); Console.Out.Flush(); } }

    static bool IsGame(IntPtr w)
    {
        if (w == IntPtr.Zero) return false;
        uint pid; GetWindowThreadProcessId(w, out pid);
        IntPtr h = OpenProcess(0x1000, false, pid);   // только имя программы
        if (h != IntPtr.Zero)
        {
            var sb = new StringBuilder(1024); uint n = 1024;
            bool ok = QueryFullProcessImageName(h, 0, sb, ref n); CloseHandle(h);
            if (ok)
            {
                string f = Path.GetFileNameWithoutExtension(sb.ToString());
                return f.StartsWith("GTA5", StringComparison.OrdinalIgnoreCase);
            }
        }
        // игра от имени администратора имени не отдаёт — судим по заголовку
        var t = new StringBuilder(256); GetWindowText(w, t, 256);
        return t.ToString().StartsWith("Majestic Multiplayer", StringComparison.OrdinalIgnoreCase);
    }

    // Место чата и уведомлений на экране — в долях высоты окна: у широких экранов они на тех же местах
    static Rectangle Zone(char what, int w, int h)
    {
        if (what == 'N') return System.Drawing.Rectangle.Intersect(new Rectangle(w / 2 - (int)(h * .2), (int)(h * .72), (int)(h * .4), (int)(h * .27)), new Rectangle(0, 0, w, h));
        // «крупный чат»: в игре чат растянут — новые строки, а они снизу, иначе не попадали бы в снимок
        return new Rectangle(0, (int)(h * .02), Math.Min(w, (int)(h * (bigChat ? .8 : .6))), (int)(h * (bigChat ? .64 : .42)));
    }

    // Окно во весь экран: видео, а не страница браузера с перепиской. Панель задач видна — уже не оно
    static bool Full(IntPtr w, out RECT r)
    {
        r = new RECT(); var p = new POINT(); var m = new MONITOR(); m.size = Marshal.SizeOf(m);
        if (w == IntPtr.Zero || !GetClientRect(w, out r) || !ClientToScreen(w, ref p) || !GetMonitorInfo(MonitorFromWindow(w, 2), ref m)) return false;
        return p.x == m.all.l && p.y == m.all.t && r.r == m.all.r - m.all.l && r.b == m.all.b - m.all.t && r.b >= 480;
    }

    // Где в кадре сама игра: у видео 16:9 на широком мониторе по бокам чёрные полосы, у широкого видео на обычном — сверху и снизу.
    // Верим полосам, только если они ровные и остаётся обычная картинка: тёмная сцена полосой не считается. null — не понять.
    static readonly double[] SHAPES = { 16 / 9.0, 16 / 10.0, 4 / 3.0, 64 / 27.0, 43 / 18.0, 2.4, 32 / 9.0 };
    static Rectangle? Picture(Bitmap f)
    {
        int w = f.Width, h = f.Height, l = 0, r = 0, t = 0, b = 0;
        var d = f.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
        try
        {
            Func<int, int, bool> dark = (x, y) => (Marshal.ReadInt32(d.Scan0, y * d.Stride + x * 4) & 0xE0E0E0) == 0;   // каждый цвет меньше 32
            Func<int, bool> col = x => { for (int y = 0; y < h; y += 6) if (!dark(x, y)) return false; return true; };
            Func<int, bool> row = y => { for (int x = 0; x < w; x += 6) if (!dark(x, y)) return false; return true; };
            while (l < w / 3 && col(l)) l++;
            while (r < w / 3 && col(w - 1 - r)) r++;
            while (t < h / 3 && row(t)) t++;
            while (b < h / 3 && row(h - 1 - b)) b++;
        }
        finally { f.UnlockBits(d); }
        if (l < 4 && r < 4 && t < 4 && b < 4) return new Rectangle(0, 0, w, h);
        if (Math.Abs(l - r) > w * .01 || Math.Abs(t - b) > h * .01) return null;
        var p = new Rectangle(l, t, w - l - r, h - t - b);
        foreach (var k in SHAPES) if (Math.Abs(p.Width / (double)p.Height / k - 1) < .015) return p;
        return null;
    }

    static Bitmap Grab(POINT p, int w, int h, out bool ok)
    {
        var b = new Bitmap(w, h, PixelFormat.Format32bppRgb); IntPtr sdc = GetDC(IntPtr.Zero);
        using (var g = Graphics.FromImage(b)) { IntPtr dc = g.GetHdc(); ok = BitBlt(dc, 0, 0, w, h, sdc, p.x, p.y, 0x00CC0020); g.ReleaseHdc(dc); }
        ReleaseDC(IntPtr.Zero, sdc);
        return b;
    }

    // Увеличение до размера, на котором распознавание точнее всего: как два экрана 1440p, для любого экрана
    static Bitmap Scale(Bitmap s, Rectangle r, int full)
    {
        double k = Math.Max(1, Math.Min(3, 2880.0 / full));
        var b = new Bitmap((int)(r.Width * k), (int)(r.Height * k), PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(b))
        {
            g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.CompositingMode = CompositingMode.SourceCopy;
            g.DrawImage(s, new Rectangle(0, 0, b.Width, b.Height), r, GraphicsUnit.Pixel);
        }
        return b;
    }

    static int[] integral = new int[0]; static byte[] light = new byte[0];
    // Чат лежит прямо на картинке игры: светлые буквы на снегу и на небе. Каждая точка сравнивается со своим окружением — остаются
    // буквы, а ровный фон уходит в белый. Проба на 19 снимках: 47 событий из 65 одним видом, 51 — двумя (r = 8 и 14) вместе; без этого 36.
    static byte[] Flatten(byte[] a, int w, int h, int r, int gain)
    {
        int n = w * h, W = w + 1;
        if (light.Length < n) light = new byte[n];
        if (integral.Length < W * (h + 1)) integral = new int[W * (h + 1)];
        Array.Clear(integral, 0, W);
        for (int y = 0; y < h; y++)
        {
            int s = 0; integral[(y + 1) * W] = 0;
            for (int x = 0, i = y * w; x < w; x++, i++)
            {
                byte m = Math.Max(a[i * 4], Math.Max(a[i * 4 + 1], a[i * 4 + 2]));
                light[i] = m; s += m; integral[(y + 1) * W + x + 1] = integral[y * W + x + 1] + s;
            }
        }
        var o = new byte[n];
        for (int y = 0; y < h; y++)
        {
            int y0 = Math.Max(0, y - r), y1 = Math.Min(h, y + r + 1);
            for (int x = 0; x < w; x++)
            {
                int x0 = Math.Max(0, x - r), x1 = Math.Min(w, x + r + 1);
                int s = integral[y1 * W + x1] - integral[y0 * W + x1] - integral[y1 * W + x0] + integral[y0 * W + x0];
                int v = (light[y * w + x] - s / ((x1 - x0) * (y1 - y0))) * gain;
                o[y * w + x] = (byte)(255 - (v < 0 ? 0 : v > 255 ? 255 : v));
            }
        }
        return o;
    }

    static IBuffer Buf(byte[] a) { using (var w = new DataWriter()) { w.WriteBytes(a); return w.DetachBuffer(); } }

    static List<string> Read(Bitmap frame, Rectangle r, char what, int full, int look)
    {
        using (var b = Scale(frame, r, full))
        {
            int w = b.Width, h = b.Height;
            var d = b.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            var a = new byte[w * h * 4];
            for (int y = 0; y < h; y++) Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), a, y * w * 4, w * 4);
            b.UnlockBits(d);
            SoftwareBitmap sb;
            if (what == 'N') sb = SoftwareBitmap.CreateCopyFromBuffer(Buf(a), BitmapPixelFormat.Bgra8, w, h, BitmapAlphaMode.Ignore);
            else sb = SoftwareBitmap.CreateCopyFromBuffer(Buf(look == 0 ? Flatten(a, w, h, 8, 5) : Flatten(a, w, h, 14, 4)), BitmapPixelFormat.Gray8, w, h);
            using (sb)
            {
                var op = engine.RecognizeAsync(sb);
                for (int i = 0; op.Status == AsyncStatus.Started; i++) { if (i > 2000) { op.Cancel(); throw new Exception("распознавание зависло"); } Thread.Sleep(2); }
                var rows = new List<KeyValuePair<double, string>>();
                foreach (var l in op.GetResults().Lines)
                {
                    double top = double.MaxValue;
                    foreach (var q in l.Words) top = Math.Min(top, q.BoundingRect.Y);
                    rows.Add(new KeyValuePair<double, string>(top, l.Text.Replace('\t', ' ').Replace('\n', ' ').Replace('\r', ' ')));
                }
                rows.Sort((x, y) => x.Key.CompareTo(y.Key));
                var res = new List<string>();
                foreach (var x in rows) res.Add(x.Value);
                return res;
            }
        }
    }

    static void Out(char what, List<string> lines, long shot, long read)
    {
        var sb = new StringBuilder();
        foreach (var l in lines) sb.Append(what).Append('\t').Append(l).Append('\n');
        sb.Append(".\t").Append(what).Append('\t').Append(shot).Append('\t').Append(read);
        Say(sb.ToString());
    }

    static void One(char what, IntPtr win, Rectangle pic)
    {
        var z = Zone(what, pic.Width, pic.Height); z.Offset(pic.Location);
        var p = new POINT { x = z.X, y = z.Y };
        ClientToScreen(win, ref p);
        var sw = Stopwatch.StartNew();
        bool ok;
        using (var b = Grab(p, z.Width, z.Height, out ok))
        {
            long shot = sw.ElapsedMilliseconds;
            if (!ok || GetForegroundWindow() != win) return;   // пока снимали, впереди оказалось другое окно — снимок выбрасываем
            sw.Restart();
            var lines = Read(b, new Rectangle(0, 0, z.Width, z.Height), what, pic.Height, turn / 2 % 2);
            Out(what, lines, shot, sw.ElapsedMilliseconds);
        }
    }

    static void Watch()
    {
        int front = -1, bad = 0, look = 0; Rectangle pic = Rectangle.Empty; IntPtr was = IntPtr.Zero;
        for (;;)
        {
            var sw = Stopwatch.StartNew();
            try
            {
                IntPtr w = GetForegroundWindow(); bool game = IsGame(w); RECT r = new RECT();
                if (game) game = GetClientRect(w, out r) && r.b >= 480 && r.r >= 640;
                if (game) pic = new Rectangle(0, 0, r.r, r.b);
                else if (video && Full(w, out r))
                {
                    game = true;
                    if (w != was) { pic = new Rectangle(0, 0, r.r, r.b); look = 0; }
                    // полосы ищем в первые секунды и потом изредка: другое видео в том же окне
                    if (look++ < 4 || look % 8 == 0)
                    {
                        var p = new POINT(); ClientToScreen(w, ref p); bool ok;
                        using (var b = Grab(p, r.r, r.b, out ok)) { var q = ok && GetForegroundWindow() == w ? Picture(b) : null; if (q != null) pic = q.Value; }
                    }
                }
                was = w;
                if ((game ? 1 : 0) != front) { front = game ? 1 : 0; Say("W\t" + front); }
                if (game) lock (gate)
                {
                    if (readNotes) One('N', w, pic);
                    if (readChat && turn % 2 == 0) One('C', w, pic);
                    turn++;
                }
                bad = 0;
            }
            catch (Exception e) { if (bad++ == 0) Say("E\t" + e.GetBaseException().Message.Replace('\n', ' ')); if (bad > 20) Environment.Exit(3); }
            Thread.Sleep(Math.Max(300, (turn < FIRST_TURNS ? FIRST : tick) - (int)sw.ElapsedMilliseconds));
        }
    }

    // Игра — первая (замер автора 26.12.2026 у казино: 99–113 → 95–107 FPS с помощником без этого): самый низкий приоритет, «режим
    // эффективности» Windows и только последние четыре логических ядра — у гибридных процессоров это как раз экономные.
    // Распознавание раскладывает работу по всем ядрам сразу и мешало бы потокам игры на каждом.
    static void Quiet()
    {
        var p = Process.GetCurrentProcess();
        try { p.PriorityClass = ProcessPriorityClass.Idle; } catch { }
        try { var t = new THROTTLE { version = 1, control = 1, state = 1 }; SetProcessInformation(p.Handle, 4, ref t, Marshal.SizeOf(t)); } catch { }
        try { int n = Environment.ProcessorCount; if (n >= 8 && n < 64) p.ProcessorAffinity = new IntPtr(15L << (n - 4)); } catch { }
    }

    static int Main()
    {
        try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware(); } catch { try { SetProcessDPIAware(); } catch { } }
        Quiet();
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)));
        var stdin = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        try { engine = OcrEngine.TryCreateFromLanguage(new Language("ru")); }
        catch (Exception e) { Say("E\t" + e.GetBaseException().Message.Replace('\n', ' ')); return 2; }
        if (engine == null) { Say("E\tnolang"); return 0; }
        Say("R");
        if (Environment.GetEnvironmentVariable("PROTOCOL_EYES_STILL") != "1") { var t = new Thread(Watch); t.IsBackground = true; t.Start(); }
        string s;
        while ((s = stdin.ReadLine()) != null)
        {
            var f = s.Split('\t');
            if (f[0] == "S" && f.Length >= 4)
            {
                int ms; if (int.TryParse(f[1], out ms)) tick = Math.Max(800, Math.Min(10000, ms));
                readChat = f[2].IndexOf('C') >= 0; readNotes = f[2].IndexOf('N') >= 0; bigChat = f[3] == "1"; video = f.Length > 4 && f[4] == "1";
                continue;
            }
            if (f[0] != "F" || f.Length < 3) continue;
            try
            {
                lock (gate) using (var b = new Bitmap(f[2]))
                {
                    char what = f[1] == "N" ? 'N' : 'C';
                    var looks = what == 'N' ? 1 : 2; Rectangle? q = video ? Picture(b) : null;
                    var pic = q ?? new Rectangle(0, 0, b.Width, b.Height); var z = Zone(what, pic.Width, pic.Height); z.Offset(pic.Location);
                    for (int i = 0; i < looks; i++) { var sw = Stopwatch.StartNew(); var l = Read(b, z, what, pic.Height, i); Out(what, l, 0, sw.ElapsedMilliseconds); }
                }
            }
            catch (Exception e) { Say("E\t" + e.GetBaseException().Message.Replace('\n', ' ')); }
        }
        return 0;
    }
}

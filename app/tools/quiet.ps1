# Запуск программы на отдельном невидимом рабочем столе Windows (см. quiet.js).
# Окна живые: рисуются, снимаются, бывают «поверх всех», но на экране их нет и фокус у человека они не берут.
param([string]$exe, [string]$line, [string]$cwd)
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class Quiet {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct SI { public int cb; public string r, desktop, title; public int x,y,w,h,cx,cy,fill,flags; public short show, r2; public IntPtr r3, hin, hout, herr; }
  [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr p, t; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)] struct JB { public long a, b; public uint flags; public UIntPtr c, d; public uint e; public UIntPtr f; public uint g, h; }
  [StructLayout(LayoutKind.Sequential)] struct JX { public JB basic; public ulong i1,i2,i3,i4,i5,i6; public UIntPtr m1,m2,m3,m4; }
  [DllImport("user32", SetLastError=true, CharSet=CharSet.Unicode)] static extern IntPtr CreateDesktopW(string n, IntPtr a, IntPtr b, int f, uint acc, IntPtr s);
  [DllImport("user32")] static extern bool CloseDesktop(IntPtr d);
  [DllImport("kernel32", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool CreateProcessW(string a, System.Text.StringBuilder c, IntPtr p, IntPtr t, bool inh, uint fl, IntPtr env, string cwd, ref SI si, out PI pi);
  [DllImport("kernel32")] static extern IntPtr GetStdHandle(int n);
  [DllImport("kernel32")] static extern bool SetHandleInformation(IntPtr h, uint m, uint f);
  [DllImport("kernel32")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32")] static extern bool GetExitCodeProcess(IntPtr h, out uint c);
  [DllImport("kernel32")] static extern uint ResumeThread(IntPtr h);
  [DllImport("kernel32", CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObjectW(IntPtr a, string n);
  [DllImport("kernel32")] static extern bool SetInformationJobObject(IntPtr j, int c, ref JX x, int len);
  [DllImport("kernel32")] static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  public static int Run(string exe, string line, string cwd) {
    IntPtr d = CreateDesktopW("ProtocolTests", IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
    if (d == IntPtr.Zero) { Console.Error.WriteLine("quiet: рабочий стол не создан, код " + Marshal.GetLastWin32Error()); return 251; }
    var si = new SI(); si.cb = Marshal.SizeOf(typeof(SI)); si.desktop = "ProtocolTests"; si.flags = 0x100;
    si.hin = GetStdHandle(-10); si.hout = GetStdHandle(-11); si.herr = GetStdHandle(-12);
    foreach (var h in new[]{ si.hin, si.hout, si.herr }) SetHandleInformation(h, 1, 1);
    // закрыли запускающего — закрывается и проверка со всеми своими процессами
    IntPtr job = CreateJobObjectW(IntPtr.Zero, null); var jx = new JX(); jx.basic.flags = 0x2000; SetInformationJobObject(job, 9, ref jx, Marshal.SizeOf(typeof(JX)));
    PI pi; var c = new System.Text.StringBuilder("\"" + exe + "\" " + line);
    if (!CreateProcessW(exe, c, IntPtr.Zero, IntPtr.Zero, true, 4, IntPtr.Zero, cwd, ref si, out pi)) { Console.Error.WriteLine("quiet: не запустилось, код " + Marshal.GetLastWin32Error()); return 252; }
    AssignProcessToJobObject(job, pi.p); ResumeThread(pi.t);
    WaitForSingleObject(pi.p, 0xFFFFFFFF); uint code; GetExitCodeProcess(pi.p, out code); CloseDesktop(d); return (int)code;
  }
}
'@
exit [Quiet]::Run($exe, $line, $cwd)

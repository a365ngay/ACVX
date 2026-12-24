# Runs host.cs against a clipboard of its own: a window station that is not the user's has another one.
# Without -Inside it makes that station and starts itself there. Used by desktop-clipboard.test.mjs.
param([string]$Source, [string]$Out, [switch]$Inside)
$ErrorActionPreference = 'Stop'
if (-not $Inside) {
  Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Station {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct SI { public int cb; public string r, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, r2; public IntPtr p, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr process, thread; public int pid, tid; }
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowStation(string n, int f, uint a, IntPtr s);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetProcessWindowStation(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateDesktop(string n, IntPtr d, IntPtr m, int f, uint a, IntPtr s);
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int i, StringBuilder s, int n, out int need);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcess(string app, StringBuilder cmd, IntPtr a, IntPtr b, bool inherit, uint f, IntPtr env, string dir, ref SI s, out PI p);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out int code);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr h, uint code);
  static void Must(bool ok) { if (!ok) throw new System.ComponentModel.Win32Exception(); }
  public static int Run(string cmd, uint ms) {
    // only an administrator may choose its name; Windows gives it one
    IntPtr mine = GetProcessWindowStation(), station = CreateWindowStation(null, 0, 0x37F, IntPtr.Zero);
    Must(station != IntPtr.Zero);
    var name = new StringBuilder(200); int need;
    Must(GetUserObjectInformation(station, 2, name, 400, out need));
    Must(SetProcessWindowStation(station));
    IntPtr desk = CreateDesktop("acvx-test", IntPtr.Zero, IntPtr.Zero, 0, 0x1FF, IntPtr.Zero);
    int err = Marshal.GetLastWin32Error();
    SetProcessWindowStation(mine);
    if (desk == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(err);
    var s = new SI(); s.cb = Marshal.SizeOf(s); s.desktop = name + "\\acvx-test";
    PI p;
    Must(CreateProcess(null, new StringBuilder(cmd), IntPtr.Zero, IntPtr.Zero, false, 0x08000000, IntPtr.Zero, null, ref s, out p));
    if (WaitForSingleObject(p.process, ms) != 0) { TerminateProcess(p.process, 9); return 9; }
    int code; GetExitCodeProcess(p.process, out code); return code;
  }
}
'@
  # Windows gives everybody in this session the same station: one run at a time
  $turn = New-Object System.Threading.Mutex $false, 'acvx-test-clipboard'
  try { [void]$turn.WaitOne(60000) } catch [System.Threading.AbandonedMutexException] {}
  exit [Station]::Run("powershell.exe -NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Inside -Source `"$Source`" -Out `"$Out`"", 60000)
}
$answer = @{}
try {
  # host.cs as it is, but for two things: writing to the clipboard can be made to fail here, and it does not wait before it tries again
  $code = [IO.File]::ReadAllText($Source)
  foreach ($what in 'mine', 'saved') {
    $call = "Clipboard.SetDataObject($what,"
    if (-not $code.Contains($call)) { throw "host.cs has no $call" }
    $code = $code.Replace($call, "Fault.Set(`"$what`", $what,")
  }
  $wait = 'Thread.Sleep(50 + i * 10)'
  if (-not $code.Contains($wait)) { throw "host.cs has no $wait" }
  $code = $code.Replace($wait, 'Thread.Sleep(1)')
  Add-Type -ReferencedAssemblies System.Drawing, System.Windows.Forms, System.Web.Extensions -TypeDefinition ($code + @'

public static class Fault {
  [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int i, StringBuilder s, int n, out int need);
  public static string Station() { var s = new StringBuilder(200); int n; GetUserObjectInformation(GetProcessWindowStation(), 2, s, 400, out n); return s.ToString(); }
  // Fails: "mine", "saved", or both. Empties: the clipboard is empty by then. Copies: what another program puts there.
  public static string Fails = "", Copies = "";
  public static bool Empties;
  public static void Set(string what, object data, bool copy, int times = 10, int delay = 100) {
    if (Fails.IndexOf(what) < 0) { Clipboard.SetDataObject(data, copy, times, delay); return; }
    if (Empties) Clipboard.Clear();
    if (Copies != "") Clipboard.SetText(Copies);
    throw new ExternalException("made to fail");
  }
}
'@)
  $answer.station = [Fault]::Station()
  if (-not $answer.station -or $answer.station -eq 'WinSta0') { throw 'not in a station of its own' }
  $clip = [System.Windows.Forms.Clipboard]
  # window 1 is never in front: no key is sent
  $paste = @{ id = 1; op = 'paste'; text = 'NHAM'; into = @{ hwnd = 1 } } | ConvertTo-Json -Compress
  function Try-Paste($had, $fails, $empties, $copies) {
    if ($had) { $clip::SetText($had) } else { $clip::Clear() }
    [Fault]::Fails = $fails; [Fault]::Empties = $empties; [Fault]::Copies = $copies
    $reply = [AcmDesk]::Handle($paste) | ConvertFrom-Json
    @{ error = $reply.error; text = $clip::GetText() }
  }
  $answer.other = Try-Paste 'OLD' '' $false ''
  $answer.empty = Try-Paste '' '' $false ''
  $answer.untouched = Try-Paste 'OLD' 'mine' $false ''
  $answer.halfway = Try-Paste 'OLD' 'mine' $true ''
  $answer.copied = Try-Paste 'OLD' 'mine' $true 'NEW'
  $answer.lost = Try-Paste 'OLD' 'mine saved' $true ''
} catch { $answer.failed = "$_" }
[IO.File]::WriteAllText($Out, ($answer | ConvertTo-Json -Compress))

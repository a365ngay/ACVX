// acm desktop host: compiled once by PowerShell (Add-Type) and driven by src/desktop-mcp.mjs.
// One JSON request per line in, one JSON reply per line out. Windows only, .NET Framework, no packages.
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
using System.Web.Script.Serialization;
using System.Windows.Forms;

public static class AcmDesk {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public InputUnion U; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);

  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr dst, int x, int y, int w, int h, IntPtr src, int sx, int sy, uint rop);

  // screen copy that includes layered windows such as the overlay (ACM_DESKTOP_OVERLAY=capture)
  static void CaptureBlt(Graphics g, int left, int top, int width, int height) {
    IntPtr screen = GetDC(IntPtr.Zero), dst = g.GetHdc();
    try { BitBlt(dst, 0, 0, width, height, screen, left, top, 0x00CC0020 | 0x40000000); }
    finally { g.ReleaseHdc(dst); ReleaseDC(IntPtr.Zero, screen); }
  }
  [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize, dwTime; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO li);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int v, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT v, int size);

  const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
  const uint KEYUP = 0x2, UNICODE = 0x4, EXTENDED = 0x1;
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

  public static void Init() {
    try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware(); } catch { SetProcessDPIAware(); }
    AcmInput.Start();
    if (!string.Equals(Environment.GetEnvironmentVariable("ACM_DESKTOP_OVERLAY"), "off", StringComparison.OrdinalIgnoreCase)) AcmOverlay.Start();
  }

  public static string Handle(string line) {
    var reply = new Dictionary<string, object>();
    try {
      var req = Json.Deserialize<Dictionary<string, object>>(line);
      reply["id"] = req.ContainsKey("id") ? req["id"] : null;
      reply["result"] = Run(Str(req, "op"), req);
    } catch (UserMouseException e) {
      reply["error"] = "USER_MOUSE";
      reply["detail"] = e.Detail;
    } catch (Exception e) {
      reply["error"] = e.Message;
    }
    return Json.Serialize(reply);
  }

  // what the agent is doing, shown on the overlay while it works
  static readonly Dictionary<string, string> Doing = new Dictionary<string, string> {
    { "shot", "đang xem màn hình" }, { "shotwin", "đang xem cửa sổ" }, { "focus", "đang chuyển cửa sổ" },
    { "move", "đang di chuột" }, { "click", "đang bấm chuột" }, { "drag", "đang kéo thả" },
    { "scroll", "đang cuộn" }, { "type", "đang gõ phím" }, { "paste", "đang gõ phím" }, { "keys", "đang bấm phím" } };

  static object Run(string op, Dictionary<string, object> a) {
    string doing;
    if (Doing.TryGetValue(op, out doing)) {
      AcmOverlay.Activity(doing, null, false);
    }
    switch (op) {
      case "release": AcmOverlay.HideNow(); tracking = false; return "ok";
      case "ping": return "pong";
      case "overlay": return AcmOverlay.State();
      case "screen": return Screen_();
      case "shot": return Shot(Int(a, "left"), Int(a, "top"), Int(a, "width"), Int(a, "height"), Int(a, "maxWidth"), Int(a, "quality"), IntPtr.Zero);
      case "shotwin": return ShotWindow(new IntPtr(Long(a, "hwnd")), Int(a, "maxWidth"), Int(a, "quality"));
      case "windows": return Windows();
      case "window": return WindowInfo(new IntPtr(Long(a, "hwnd")));
      case "focus": { var r = Focus(new IntPtr(Long(a, "hwnd"))); Mark(); return r; }
      case "reclaim": return Reclaim(Int(a, "idleMs"), Int(a, "maxWaitMs"));
      case "foreground": return WindowInfo(GetForegroundWindow());
      case "at": { var w = WindowFromPoint(new POINT { X = Int(a, "x"), Y = Int(a, "y") }); return w == IntPtr.Zero ? null : WindowInfo(GetAncestor(w, 2)); }
      case "move": { var r = MoveTo(Int(a, "x"), Int(a, "y")); Mark(); return r; }
      case "click": { var r = Click(Int(a, "x"), Int(a, "y"), Str(a, "button"), Math.Max(1, Int(a, "count"))); Mark(); return r; }
      case "drag": { var r = Drag(Int(a, "x"), Int(a, "y"), Int(a, "x2"), Int(a, "y2")); Mark(); return r; }
      case "scroll": { var r = Scroll(Int(a, "x"), Int(a, "y"), Int(a, "dx"), Int(a, "dy")); Mark(); return r; }
      case "type": { Still(a); var r = TypeText(Str(a, "text")); Mark(); return r; }
      case "paste": { var r = PasteText(Str(a, "text"), a); Mark(); return r; }
      case "keys": { Still(a); var r = Keys((System.Collections.ArrayList)a["keys"]); Mark(); return r; }
      default: throw new Exception("unknown op " + op);
    }
  }

  static object Screen_() {
    var v = SystemInformation.VirtualScreen;
    var mons = new List<object>();
    foreach (var s in Screen.AllScreens) mons.Add(new Dictionary<string, object> {
      { "left", s.Bounds.Left }, { "top", s.Bounds.Top }, { "width", s.Bounds.Width }, { "height", s.Bounds.Height }, { "primary", s.Primary } });
    return new Dictionary<string, object> { { "left", v.Left }, { "top", v.Top }, { "width", v.Width }, { "height", v.Height }, { "monitors", mons } };
  }

  // One window as it draws itself (PrintWindow), so windows on top of it do not get in the picture.
  // Coordinates stay those of the window's visible frame on the screen.
  static object ShotWindow(IntPtr h, int maxWidth, int quality) {
    if (!IsWindow(h)) throw new Exception("Không thấy cửa sổ này (đã đóng?)");
    RECT outer; GetWindowRect(h, out outer);
    var frame = Bounds(h);
    return Shot(frame.Left, frame.Top, frame.Right - frame.Left, frame.Bottom - frame.Top, maxWidth, quality, h, outer);
  }

  static object Shot(int left, int top, int width, int height, int maxWidth, int quality, IntPtr hwnd, RECT outer = default(RECT)) {
    if (width <= 0 || height <= 0) { var v = SystemInformation.VirtualScreen; left = v.Left; top = v.Top; width = v.Width; height = v.Height; }
    if (maxWidth <= 0) maxWidth = 1280;
    if (quality <= 0 || quality > 100) quality = 70;
    double scale = Math.Min(1.0, (double)maxWidth / width);
    int w = Math.Max(1, (int)Math.Round(width * scale)), h = Math.Max(1, (int)Math.Round(height * scale));
    using (var full = new Bitmap(width, height, PixelFormat.Format24bppRgb)) {
      bool drawn = false;
      if (hwnd != IntPtr.Zero) {
        int ow = outer.Right - outer.Left, oh = outer.Bottom - outer.Top;
        using (var whole = new Bitmap(Math.Max(1, ow), Math.Max(1, oh), PixelFormat.Format32bppArgb)) {
          using (var g = Graphics.FromImage(whole)) {
            IntPtr dc = g.GetHdc();
            try { drawn = PrintWindow(hwnd, dc, 2); } finally { g.ReleaseHdc(dc); } // 2 = PW_RENDERFULLCONTENT
          }
          if (drawn) using (var g = Graphics.FromImage(full)) g.DrawImage(whole, new Rectangle(0, 0, width, height), new Rectangle(left - outer.Left, top - outer.Top, width, height), GraphicsUnit.Pixel);
        }
      }
      if (!drawn) {
        bool hid = AcmOverlay.HideForCapture();
        try { using (var g = Graphics.FromImage(full)) { if (AcmOverlay.InCapture) CaptureBlt(g, left, top, width, height); else g.CopyFromScreen(left, top, 0, 0, new Size(width, height), CopyPixelOperation.SourceCopy); } }
        finally { if (hid) AcmOverlay.ShowAfterCapture(); }
      }
      using (var small = new Bitmap(w, h, PixelFormat.Format24bppRgb)) {
        using (var g = Graphics.FromImage(small)) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.DrawImage(full, 0, 0, w, h); }
        var enc = Array.Find(ImageCodecInfo.GetImageEncoders(), c => c.MimeType == "image/jpeg");
        var ps = new EncoderParameters(1); ps.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)quality);
        using (var ms = new MemoryStream()) {
          small.Save(ms, enc, ps);
          return new Dictionary<string, object> {
            { "data", Convert.ToBase64String(ms.ToArray()) }, { "left", left }, { "top", top },
            { "width", w }, { "height", h }, { "scale", scale } };
        }
      }
    }
  }

  static bool Cloaked(IntPtr h) { int c; return DwmGetWindowAttribute(h, 14, out c, 4) == 0 && c != 0; }

  static RECT Bounds(IntPtr h) {
    RECT r;
    // the visible frame, without the invisible resize border Windows 10/11 add
    if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) GetWindowRect(h, out r);
    return r;
  }

  static Dictionary<string, object> WindowInfo(IntPtr h) {
    if (h == IntPtr.Zero || !IsWindow(h)) throw new Exception("Không thấy cửa sổ này (đã đóng?)");
    var sb = new StringBuilder(GetWindowTextLength(h) + 1);
    GetWindowText(h, sb, sb.Capacity);
    uint pid; GetWindowThreadProcessId(h, out pid);
    string proc = "";
    try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
    var r = Bounds(h);
    return new Dictionary<string, object> {
      { "hwnd", h.ToInt64() }, { "title", sb.ToString() }, { "process", proc }, { "pid", (long)pid },
      { "left", r.Left }, { "top", r.Top }, { "width", r.Right - r.Left }, { "height", r.Bottom - r.Top },
      { "minimized", IsIconic(h) }, { "foreground", GetForegroundWindow() == h } };
  }

  static object Windows() {
    var list = new List<object>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0 || GetWindow(h, 4) != IntPtr.Zero || Cloaked(h)) return true;
      try { list.Add(WindowInfo(h)); } catch { }
      return true;
    }, IntPtr.Zero);
    return list;
  }

  static object Focus(IntPtr h) {
    if (!IsWindow(h)) throw new Exception("Không thấy cửa sổ này (đã đóng?)");
    if (IsIconic(h)) ShowWindow(h, 9); // SW_RESTORE
    // Windows only lets the foreground owner hand over focus: borrow its input queue for a moment.
    // (No Alt tap: that leaves the target with its menu bar activated.)
    uint me = GetCurrentThreadId(), dummy;
    uint fg = GetWindowThreadProcessId(GetForegroundWindow(), out dummy);
    bool attached = fg != 0 && fg != me && AttachThreadInput(me, fg, true);
    try { BringWindowToTop(h); SetForegroundWindow(h); }
    finally { if (attached) AttachThreadInput(me, fg, false); }
    if (GetForegroundWindow() != h) {
      // fallback: a process that just sent input may set the foreground; 0xE8 is an unassigned key
      Send(new List<INPUT> { Key(0xE8, 0, 0), Key(0xE8, 0, KEYUP) });
      SetForegroundWindow(h);
    }
    for (int i = 0; i < 20 && GetForegroundWindow() != h; i++) Thread.Sleep(25);
    return WindowInfo(h);
  }

  static INPUT Mouse(uint flags, uint data) {
    var i = new INPUT { type = INPUT_MOUSE };
    i.U.mi.dwFlags = flags; i.U.mi.mouseData = data;
    return i;
  }

  static INPUT Key(ushort vk, ushort scan, uint flags) {
    var i = new INPUT { type = INPUT_KEYBOARD };
    i.U.ki.wVk = vk; i.U.ki.wScan = scan; i.U.ki.dwFlags = flags;
    return i;
  }

  static void Send(List<INPUT> inputs) {
    if (inputs.Count == 0) return;
    uint sent = SendInput((uint)inputs.Count, inputs.ToArray(), Marshal.SizeOf(typeof(INPUT)));
    if (sent != inputs.Count) throw new Exception("Windows chặn thao tác (cửa sổ đang ở quyền Administrator hoặc màn hình khoá/UAC?)");
  }

  /* ---------- the mouse, moved like a hand: a curved path, faster in the middle ---------- */

  static readonly Random Rng = new Random();
  public class UserMouseException : Exception { public string Detail; public UserMouseException(string d) : base("USER_MOUSE") { Detail = d; } }

  // Glide the cursor to (x, y). If the mouse is pulled away meanwhile (you took it), stop.
  static void Glide(int x, int y) {
    POINT p; GetCursorPos(out p);
    double dx = x - p.X, dy = y - p.Y, dist = Math.Sqrt(dx * dx + dy * dy);
    if (dist < 2) { SetCursorPos(x, y); AcmOverlay.AgentCursor(new Point(x, y)); return; }
    int ms = (int)Math.Min(800, 220 + dist * 0.4);
    double off = (Rng.NextDouble() * 2 - 1) * Math.Min(110, dist * 0.15); // bend the path a little
    double cx = p.X + dx * 0.5 - dy / dist * off, cy = p.Y + dy * 0.5 + dx / dist * off;
    var sw = Stopwatch.StartNew();
    int lx = p.X, ly = p.Y;
    uint hand = AcmInput.LastHuman;
    while (true) {
      double t = Math.Min(1.0, sw.Elapsed.TotalMilliseconds / ms);
      double e = t < 0.5 ? 4 * t * t * t : 1 - Math.Pow(-2 * t + 2, 3) / 2; // ease in-out
      double u = 1 - e;
      int px = (int)Math.Round(u * u * p.X + 2 * u * e * cx + e * e * x);
      int py = (int)Math.Round(u * u * p.Y + 2 * u * e * cy + e * e * y);
      // you moved the real mouse (hardware input, not software) while the agent glides: stop
      if (AcmInput.Hooked ? AcmInput.MouseSince(hand) : false) throw new UserMouseException("hardware mouse input at t=" + t.ToString("0.00"));
      if (!AcmInput.Hooked) {
        POINT now; GetCursorPos(out now);
        if (Math.Abs(now.X - lx) > 12 || Math.Abs(now.Y - ly) > 12) throw new UserMouseException("cursor pulled to " + now.X + "," + now.Y);
      }
      SetCursorPos(px, py);
      lx = px; ly = py;
      AcmOverlay.AgentCursor(new Point(px, py));
      if (t >= 1) break;
      Thread.Sleep(7);
    }
    Thread.Sleep(50 + Rng.Next(70)); // settle, as a hand does before clicking
  }

  static object MoveTo(int x, int y) { Glide(x, y); return "ok"; }

  static object Click(int x, int y, string button, int count) {
    uint down = 0x2, up = 0x4; // left
    if (button == "right") { down = 0x8; up = 0x10; } else if (button == "middle") { down = 0x20; up = 0x40; }
    Glide(x, y);
    AcmOverlay.Activity("đang bấm chuột", new Point(x, y), true);
    for (int i = 0; i < Math.Min(count, 3); i++) {
      Send(new List<INPUT> { Mouse(down, 0) });
      Thread.Sleep(55 + Rng.Next(45));
      Send(new List<INPUT> { Mouse(up, 0) });
      Thread.Sleep(80 + Rng.Next(40));
    }
    return "ok";
  }

  static object Drag(int x, int y, int x2, int y2) {
    Glide(x, y);
    Send(new List<INPUT> { Mouse(0x2, 0) });
    Thread.Sleep(120);
    try { Glide(x2, y2); }
    finally { Thread.Sleep(80); Send(new List<INPUT> { Mouse(0x4, 0) }); }
    return "ok";
  }

  static object Scroll(int x, int y, int dx, int dy) {
    Glide(x, y);
    // one notch at a time, like a wheel
    for (int i = 0; i < Math.Abs(dy); i++) { Send(new List<INPUT> { Mouse(0x0800, unchecked((uint)(dy > 0 ? -120 : 120))) }); Thread.Sleep(35); }
    for (int i = 0; i < Math.Abs(dx); i++) { Send(new List<INPUT> { Mouse(0x1000, unchecked((uint)(dx > 0 ? 120 : -120))) }); Thread.Sleep(35); }
    return "ok";
  }

  static object TypeText(string text) {
    foreach (char c in text ?? "") {
      if (c == '\r') continue;
      if (c == '\n') Send(new List<INPUT> { Key(0x0D, 0, 0), Key(0x0D, 0, KEYUP) });
      else if (c == '\t') Send(new List<INPUT> { Key(0x09, 0, 0), Key(0x09, 0, KEYUP) });
      else Send(new List<INPUT> { Key(0, c, UNICODE), Key(0, c, UNICODE | KEYUP) });
      Thread.Sleep(4);
    }
    return "ok";
  }

  // keys: [[vk, extended(0/1)], ...]: pressed in order, released in reverse
  static object Keys(System.Collections.ArrayList keys) {
    var down = new List<INPUT>(); var up = new List<INPUT>();
    foreach (System.Collections.ArrayList k in keys) {
      ushort vk = Convert.ToUInt16(k[0]); uint ext = Convert.ToInt32(k[1]) != 0 ? EXTENDED : 0;
      down.Add(Key(vk, 0, ext));
      up.Insert(0, Key(vk, 0, ext | KEYUP));
    }
    down.AddRange(up);
    Send(down);
    return "ok";
  }

  /* ---------- you taking over: notice it, wait for you, take the mouse back ---------- */

  static bool tracking;
  static uint agentTick;          // when the agent's last input went in
  static POINT agentCursor;       // where it left the mouse
  static IntPtr agentFg;          // the window it was working in
  static RECT agentFgRect;

  static uint LastInput() { var li = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)) }; GetLastInputInfo(ref li); return li.dwTime; }

  static void Mark() {
    Thread.Sleep(30); // let Windows take in what was just sent
    agentTick = (uint)Environment.TickCount;
    GetCursorPos(out agentCursor);
    agentFg = GetForegroundWindow();
    agentFgRect = Bounds(agentFg);
    tracking = true;
  }

  static string Title(IntPtr h) {
    if (h == IntPtr.Zero) return "";
    var sb = new StringBuilder(GetWindowTextLength(h) + 1); GetWindowText(h, sb, sb.Capacity); return sb.ToString();
  }

  // Before an agent action: did you use the mouse / keyboard or switch window since its last one?
  // If so wait till your hands are off for idleMs, then put its window back in front and the mouse
  // where it left it. Says what happened so the agent can tell you.
  static object Reclaim(int idleMs, int maxWaitMs) {
    var res = new Dictionary<string, object> { { "interrupted", false } };
    if (!tracking) return res;
    if (idleMs <= 0) idleMs = 1500;
    if (maxWaitMs <= 0) maxWaitMs = 30000;
    bool userInput = AcmInput.Hooked ? AcmInput.AnySince(agentTick) : unchecked((int)(LastInput() - agentTick)) > 150;
    POINT cur; GetCursorPos(out cur);
    bool moved = Math.Abs(cur.X - agentCursor.X) > 3 || Math.Abs(cur.Y - agentCursor.Y) > 3;
    // the cursor moved but no hand touched the mouse (some other program): just put it back
    if (moved && AcmInput.Hooked && !AcmInput.MouseSince(agentTick)) { SetCursorPos(agentCursor.X, agentCursor.Y); moved = false; }
    IntPtr fg = GetForegroundWindow();
    bool fgChanged = agentFg != IntPtr.Zero && fg != agentFg;
    if (!userInput && !moved && !fgChanged) return res;
    res["interrupted"] = true;
    res["mouseMoved"] = moved;
    res["input"] = userInput;
    if (fgChanged) { res["from"] = Title(agentFg); res["to"] = Title(fg); }
    int start = Environment.TickCount;
    AcmOverlay.Paused(true);
    try {
      while (unchecked(Environment.TickCount - (int)(AcmInput.Hooked ? AcmInput.LastHuman : LastInput())) < idleMs) {
        if (Environment.TickCount - start > maxWaitMs) { res["gaveUp"] = true; return res; }
        Thread.Sleep(100);
      }
    } finally { AcmOverlay.Paused(false); }
    res["waitedMs"] = Environment.TickCount - start;
    if (agentFg != IntPtr.Zero && IsWindow(agentFg)) {
      if (GetForegroundWindow() != agentFg) { Focus(agentFg); res["refocused"] = Title(agentFg); }
      var r = Bounds(agentFg);
      res["windowMoved"] = r.Left != agentFgRect.Left || r.Top != agentFgRect.Top || r.Right != agentFgRect.Right || r.Bottom != agentFgRect.Bottom;
    } else if (agentFg != IntPtr.Zero) {
      res["windowClosed"] = true;
    }
    SetCursorPos(agentCursor.X, agentCursor.Y);
    Mark();
    return res;
  }

  /* ---------- typing through the clipboard (Vietnamese input methods rewrite typed keys) ---------- */

  static readonly string[] Keep = { DataFormats.UnicodeText, DataFormats.Text, DataFormats.Rtf, DataFormats.Html, DataFormats.FileDrop, DataFormats.Bitmap };

  // the clipboard is shared with every app (and clipboard history): keep trying while another one holds it
  static void Retry(Action act) {
    for (int i = 0; ; i++) {
      try { act(); return; }
      catch (ExternalException) { if (i >= 30) throw; Thread.Sleep(50 + i * 10); }
    }
  }

  // what Windows makes itself out of the others, or what only says something about them
  static readonly string[] Aside = { DataFormats.Locale, DataFormats.OemText, DataFormats.StringFormat, DataFormats.Dib, "Format17", "DataObject", "Ole Private Data",
    "ExcludeClipboardContentFromMonitorProcessing", "CanIncludeInClipboardHistory", "CanUploadToCloudClipboard" };

  // right before the keys: is it still the window that was looked at (desktop-mcp.mjs, guardForeground)?
  static void Still(Dictionary<string, object> a) {
    object v;
    var into = a.TryGetValue("into", out v) ? v as Dictionary<string, object> : null;
    long h = into == null ? 0 : Long(into, "hwnd");
    if (h != 0 && GetForegroundWindow().ToInt64() != h) throw new Exception("Chưa gửi phím: cửa sổ nhận bàn phím vừa đổi. Chụp lại màn hình rồi quyết định tiếp.");
  }

  // is what is there what PasteText put there, or nothing? Anything else is not taken away.
  static bool Replaceable(string text) {
    var cur = Clipboard.GetDataObject();
    if (cur == null) return true;
    if (cur.GetDataPresent(DataFormats.UnicodeText, false)) return (cur.GetData(DataFormats.UnicodeText, false) as string) == text;
    foreach (var f in cur.GetFormats(false)) if (Array.IndexOf(Aside, f) < 0) return false;
    return true;
  }

  static object PasteText(string text, Dictionary<string, object> a) {
    Exception err = null;
    string warn = null;
    bool late = false;
    var th = new Thread(() => {
      try {
        DataObject saved = null;
        Retry(() => {
          saved = null; warn = null;
          var cur = Clipboard.GetDataObject();
          if (cur == null) return;
          var keep = new DataObject();
          foreach (var f in Keep) if (cur.GetDataPresent(f, false)) { var v = cur.GetData(f, false); if (v != null) keep.SetData(f, false, v); }
          var gone = new List<string>();
          foreach (var f in cur.GetFormats(false)) if (!keep.GetDataPresent(f, false) && Array.IndexOf(Aside, f) < 0) gone.Add(f);
          if (gone.Count > 0) warn = "clipboard cũ đã được trả lại nhưng thiếu các định dạng riêng của ứng dụng (" + string.Join(", ", gone.GetRange(0, Math.Min(4, gone.Count)).ToArray()) + (gone.Count > 4 ? "…" : "") + ")";
          if (keep.GetFormats(false).Length > 0) saved = keep;
          // something is there that could not be given back: then it is not taken away
          else if (cur.GetFormats(false).Length > 0) throw new InvalidOperationException("không sao lưu được nội dung đang có trong clipboard của người dùng nên không thay nó. Thử method=\"keys\", hoặc nhờ người dùng chép thứ khác rồi làm lại");
        });
        var mine = new DataObject();
        mine.SetData(DataFormats.UnicodeText, false, text);
        // keep it out of Win+V clipboard history and cloud clipboard
        mine.SetData("ExcludeClipboardContentFromMonitorProcessing", false, new MemoryStream(new byte[1]));
        mine.SetData("CanIncludeInClipboardHistory", false, new MemoryStream(BitConverter.GetBytes(0)));
        if (Volatile.Read(ref late)) throw new Exception("quá lâu");
        // this can fail after it has emptied the clipboard: what was there is put back then too
        try {
          Retry(() => Clipboard.SetDataObject(mine, true, 0, 0));
          Thread.Sleep(30);
          if (Volatile.Read(ref late)) throw new Exception("quá lâu");
          Still(a);
          Send(new List<INPUT> { Key(0x11, 0, 0), Key(0x56, 0, 0), Key(0x56, 0, KEYUP), Key(0x11, 0, KEYUP) });
          Thread.Sleep(350); // the app reads the clipboard after the key
        } catch (Exception e) { err = e; }
        try {
          Retry(() => {
            if (!Replaceable(text)) warn = null; // never taken away, or something copied meanwhile: it stays
            else if (saved != null) Clipboard.SetDataObject(saved, true, 0, 0);
            else Clipboard.Clear();
          });
        } catch (Exception e) { warn = "không trả lại được clipboard cũ (" + e.Message + ")"; }
      } catch (Exception e) { err = e; warn = null; }
    });
    th.SetApartmentState(ApartmentState.STA);
    th.Start();
    if (!th.Join(20000)) { Volatile.Write(ref late, true); throw new Exception("Không dán được qua clipboard: quá 20 giây"); }
    if (err != null) throw new Exception("Không dán được qua clipboard: " + err.Message + (warn == null ? "" : "; " + warn));
    return warn ?? "ok";
  }

  static string Str(Dictionary<string, object> a, string k) { object v; return a.TryGetValue(k, out v) && v != null ? v.ToString() : null; }
  static int Int(Dictionary<string, object> a, string k) { object v; return a.TryGetValue(k, out v) && v != null ? Convert.ToInt32(v) : 0; }
  static long Long(Dictionary<string, object> a, string k) { object v; return a.TryGetValue(k, out v) && v != null ? Convert.ToInt64(v) : 0; }
}

// The "agent is driving" overlay, steady for as long as the agent works (like Claude's / Codex's
// computer use): a coloured frame round every screen, a status pill at the top of the main screen,
// the agent's own pointer (a ring and an "ACVX" tag round the cursor while it moves the mouse) and a
// ripple where it clicks. Click-through, never takes focus, kept out of screenshots. Only the parts
// that change are redrawn. No timer hides it: it goes when the agent says it is done (op "release")
// or its session ends (this process exits).
public class AcmOverlay : Form {
  [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr h, uint affinity);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);

  static AcmOverlay ov;
  static bool excluded; // Windows keeps it out of screen captures by itself
  public static bool InCapture; // ACM_DESKTOP_OVERLAY=capture
  const int ThinkingAfterMs = 1500; // between actions the pill says the agent is thinking
  const int RingMs = 650;
  static readonly Color Accent = Color.FromArgb(255, 217, 119, 87);
  static readonly Color Waiting = Color.FromArgb(255, 230, 180, 40);
  static readonly Color Dark = Color.FromArgb(255, 30, 30, 30);
  static readonly Color Key = Color.FromArgb(255, 1, 2, 3); // transparent colour

  string label = "";
  string shown = null;   // pill text on screen
  Rectangle pillRect = Rectangle.Empty;
  bool paused;
  DateTime last = DateTime.MinValue;
  Point? cursor;         // the agent's pointer, screen coordinates
  readonly List<KeyValuePair<Point, DateTime>> rings = new List<KeyValuePair<Point, DateTime>>();
  readonly System.Windows.Forms.Timer tick = new System.Windows.Forms.Timer { Interval = 33 };
  Rectangle virt;
  readonly Font pillFont = new Font("Segoe UI", 10.5f, FontStyle.Bold, GraphicsUnit.Point);
  readonly Font tagFont = new Font("Segoe UI", 8.5f, FontStyle.Bold, GraphicsUnit.Point);

  public static void Start() {
    var ready = new ManualResetEvent(false);
    var th = new Thread(() => {
      try {
        ov = new AcmOverlay();
        IntPtr h = ov.Handle; // create it, hidden
        // acm starts this process with its window hidden, and Windows applies that to the first
        // ShowWindow of the process: spend that call here so the overlay can show later
        ShowWindow(h, 0);
        if (string.Equals(Environment.GetEnvironmentVariable("ACM_DESKTOP_OVERLAY"), "capture", StringComparison.OrdinalIgnoreCase)) { excluded = true; InCapture = true; }
        else ov.PickCaptureMode();
      } catch { ov = null; }
      ready.Set();
      if (ov != null) Application.Run();
    });
    th.SetApartmentState(ApartmentState.STA);
    th.IsBackground = true;
    th.Start();
    ready.WaitOne(5000);
  }

  AcmOverlay() {
    FormBorderStyle = FormBorderStyle.None;
    ShowInTaskbar = false;
    StartPosition = FormStartPosition.Manual;
    BackColor = Key;
    TransparencyKey = Key;
    DoubleBuffered = true;
    virt = SystemInformation.VirtualScreen;
    Bounds = virt;
    tick.Tick += (s, e) => Step();
  }

  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get {
      var cp = base.CreateParams;
      cp.ExStyle |= 0x80000 | 0x20 | 0x80 | 0x08000000 | 0x8; // layered, transparent, toolwindow, noactivate, topmost
      return cp;
    }
  }

  static void On(Action<AcmOverlay> act) {
    var o = ov;
    if (o == null) return;
    try { o.BeginInvoke(new Action(() => act(o))); } catch { }
  }

  void Wake() {
    last = DateTime.Now;
    if (!InCapture && (DateTime.Now - pickedAt).TotalSeconds > 20) PickCaptureMode();
    if (!Visible) {
      virt = SystemInformation.VirtualScreen;
      Bounds = virt;
      shown = null;
      Visible = true;
      Invalidate();
    }
    SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x1 | 0x2 | 0x10 | 0x40); // stay on top, no move/size/activate
    if (!tick.Enabled) tick.Start();
  }

  public static object State() { return new Dictionary<string, object> { { "running", ov != null }, { "excludedFromCapture", excluded }, { "remote", remoteName ?? "" } }; }

  /*
   * Kept out of screen captures, the overlay is also missing from a remote desktop stream
   * (Chrome Remote Desktop, UltraViewer, TeamViewer, AnyDesk… capture the screen too): someone
   * watching remotely would not see it. So while such a session is on, it stays in captures and is
   * hidden just for the agent's own screenshots. ACM_DESKTOP_OVERLAY=exclude / remote forces one way.
   */
  static string remoteName;
  DateTime pickedAt = DateTime.MinValue;
  static readonly string[] RemoteViewers = { "remoting_desktop", "TeamViewer", "UltraViewer_Desktop", "AnyDesk", "rustdesk", "Splashtop", "SRAgent", "ScreenConnect.WindowsClient", "parsecd" };

  static string RemoteViewer() {
    int me = Process.GetCurrentProcess().SessionId;
    foreach (var name in RemoteViewers) {
      try { foreach (var p in Process.GetProcessesByName(name)) if (p.SessionId == me) return name; } catch { }
    }
    return null;
  }

  void PickCaptureMode() {
    pickedAt = DateTime.Now;
    string mode = (Environment.GetEnvironmentVariable("ACM_DESKTOP_OVERLAY") ?? "").ToLowerInvariant();
    remoteName = mode == "exclude" ? null : mode == "remote" ? "remote" : RemoteViewer();
    excluded = remoteName == null && SetWindowDisplayAffinity(Handle, 0x11); // WDA_EXCLUDEFROMCAPTURE, Windows 10 2004+
    if (!excluded) SetWindowDisplayAffinity(Handle, 0); // WDA_NONE: visible to remote viewers
  }

  public static void Activity(string what, Point? at, bool ring) {
    On(o => {
      o.label = what;
      o.Wake();
      if (at.HasValue) o.MoveCursor(at.Value);
      if (ring && at.HasValue) { o.rings.Add(new KeyValuePair<Point, DateTime>(at.Value, DateTime.Now)); o.InvalidateAround(at.Value, 46); }
      o.UpdatePill();
    });
  }

  // the agent's pointer while it glides the mouse
  public static void AgentCursor(Point p) { On(o => { o.last = DateTime.Now; o.MoveCursor(p); }); }

  public static void Paused(bool on) {
    On(o => { o.paused = on; o.Wake(); o.shown = null; o.Invalidate(); });
  }

  public static void HideNow() { On(o => { o.tick.Stop(); o.Visible = false; o.cursor = null; o.rings.Clear(); }); }

  public static bool HideForCapture() {
    var o = ov;
    if (o == null || excluded) return false;
    bool was = false;
    try { o.Invoke(new Action(() => { was = o.Visible; if (was) { o.Visible = false; o.Update(); } })); } catch { }
    if (was) Thread.Sleep(60); // one or two screen refreshes for the window to be gone
    return was;
  }

  public static void ShowAfterCapture() { On(o => o.Visible = true); }

  Point Local(Point p) { return new Point(p.X - virt.Left, p.Y - virt.Top); }

  // the classic arrow pointer, 1.6x, tip at p
  static Point[] Arrow(Point p) {
    int[,] pts = { { 0, 0 }, { 0, 18 }, { 4, 14 }, { 7, 21 }, { 10, 20 }, { 7, 13 }, { 13, 13 } };
    var res = new Point[pts.GetLength(0)];
    for (int i = 0; i < res.Length; i++) res[i] = new Point(p.X + (int)(pts[i, 0] * 1.6), p.Y + (int)(pts[i, 1] * 1.6));
    return res;
  }

  void InvalidateAround(Point screen, int r) {
    var l = Local(screen);
    Invalidate(new Rectangle(l.X - r, l.Y - r, r * 2 + 64, r * 2 + 52)); // + the arrow and the "ACVX" tag
  }

  void MoveCursor(Point p) {
    if (cursor.HasValue) InvalidateAround(cursor.Value, 24);
    cursor = p;
    InvalidateAround(p, 24);
  }

  string PillText() {
    if (paused) return "\u23F8  Bạn đang dùng máy: acm tạm dừng, làm tiếp khi bạn ngừng tay";
    bool thinking = (DateTime.Now - last).TotalMilliseconds > ThinkingAfterMs;
    return "\u25CF  ACVX đang điều khiển máy tính  \u00B7  " + (thinking ? "đang nghĩ bước tiếp theo" : label) + "  \u00B7  tạm thời đừng dùng chuột, bàn phím";
  }

  void UpdatePill() {
    string t = PillText();
    if (t == shown) return;
    if (!pillRect.IsEmpty) Invalidate(pillRect);
    shown = t;
    pillRect = PillRect(t);
    Invalidate(pillRect);
  }

  Rectangle PillRect(string t) {
    var main = Screen.PrimaryScreen.Bounds;
    Size size = TextRenderer.MeasureText(t, pillFont);
    int w = size.Width + 36, h = size.Height + 14;
    return new Rectangle(main.Left - virt.Left + (main.Width - w) / 2, main.Top - virt.Top + 14, w + 1, h + 1);
  }

  void Step() {
    if (paused) last = DateTime.Now;
    foreach (var r in rings) InvalidateAround(r.Key, 46);
    rings.RemoveAll(r => (DateTime.Now - r.Value).TotalMilliseconds > RingMs);
    UpdatePill();
    tick.Interval = rings.Count > 0 ? 33 : 250; // fast only while something moves
  }

  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics;
    g.SmoothingMode = SmoothingMode.None; // edges blended with the key colour would show a dark fringe
    var accent = paused ? Waiting : Accent;
    using (var pen = new Pen(accent, 5)) {
      foreach (var sc in Screen.AllScreens) {
        var b = sc.Bounds;
        g.DrawRectangle(pen, b.Left - virt.Left + 2, b.Top - virt.Top + 2, b.Width - 5, b.Height - 5);
      }
    }
    if (shown == null) { shown = PillText(); pillRect = PillRect(shown); }
    if (pillRect.IntersectsWith(e.ClipRectangle)) {
      var r = pillRect;
      int h = r.Height - 1, w = r.Width - 1;
      using (var bg = new SolidBrush(Dark))
      using (var border = new Pen(accent, 2))
      using (var path = new GraphicsPath()) {
        path.AddArc(r.X, r.Y, h, h, 90, 180);
        path.AddArc(r.X + w - h, r.Y, h, h, 270, 180);
        path.CloseFigure();
        g.FillPath(bg, path);
        g.DrawPath(border, path);
      }
      TextRenderer.DrawText(g, shown, pillFont, new Point(r.X + 18, r.Y + 7), Color.White, Dark);
    }
    if (cursor.HasValue) {
      // the agent's own pointer: an arrow cursor in the accent colour, tip on the point, and its name
      var c = Local(cursor.Value);
      g.SmoothingMode = SmoothingMode.AntiAlias; // the soft edge reads as the cursor's shadow
      using (var path = new GraphicsPath()) {
        path.AddPolygon(Arrow(c));
        using (var fill = new SolidBrush(accent)) g.FillPath(fill, path);
        using (var edge = new Pen(Color.White, 2f) { LineJoin = LineJoin.Round }) g.DrawPath(edge, path);
      }
      g.SmoothingMode = SmoothingMode.None;
      var tag = new Rectangle(c.X + 20, c.Y + 26, 44, 18);
      using (var bg = new SolidBrush(accent)) g.FillRectangle(bg, tag);
      using (var edge = new Pen(Color.White, 1)) g.DrawRectangle(edge, tag);
      TextRenderer.DrawText(g, "ACVX", tagFont, tag, Color.White, accent, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
    }
    foreach (var ring in rings) {
      double t = (DateTime.Now - ring.Value).TotalMilliseconds / RingMs;
      if (t > 1) continue;
      int rad = 8 + (int)(t * 34);
      var p = Local(ring.Key);
      using (var pen = new Pen(accent, t < 0.5 ? 4 : 2)) g.DrawEllipse(pen, p.X - rad, p.Y - rad, rad * 2, rad * 2);
    }
  }
}

// Real hands on the mouse / keyboard, told apart from input programs make (SendInput, remote tools):
// low-level hooks see the "injected" flag. Own thread with its own message loop, so they answer fast.
public static class AcmInput {
  delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, HookProc proc, IntPtr mod, uint thread);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);

  static HookProc mouseProc, keyProc; // kept alive for the hooks
  static volatile uint lastHuman, lastMouse;
  public static bool Hooked;
  public static uint LastHuman { get { return lastHuman; } }

  public static bool MouseSince(uint tick) { return lastMouse != 0 && unchecked((int)(lastMouse - tick)) > 0; }
  public static bool AnySince(uint tick) { return lastHuman != 0 && unchecked((int)(lastHuman - tick)) > 0; }

  public static void Start() {
    var ready = new ManualResetEvent(false);
    var th = new Thread(() => {
      mouseProc = (code, w, l) => {
        // MSLLHOOKSTRUCT.flags at offset 12: LLMHF_INJECTED 1, LLMHF_LOWER_IL_INJECTED 2
        if (code >= 0 && (Marshal.ReadInt32(l, 12) & 3) == 0) { uint t = (uint)Environment.TickCount; lastHuman = t; lastMouse = t; }
        return CallNextHookEx(IntPtr.Zero, code, w, l);
      };
      keyProc = (code, w, l) => {
        // KBDLLHOOKSTRUCT.flags at offset 8: LLKHF_INJECTED 0x10, LLKHF_LOWER_IL_INJECTED 2
        if (code >= 0 && (Marshal.ReadInt32(l, 8) & 0x12) == 0) lastHuman = (uint)Environment.TickCount;
        return CallNextHookEx(IntPtr.Zero, code, w, l);
      };
      IntPtr mod = GetModuleHandle(null);
      Hooked = SetWindowsHookEx(14, mouseProc, mod, 0) != IntPtr.Zero & SetWindowsHookEx(13, keyProc, mod, 0) != IntPtr.Zero;
      ready.Set();
      if (Hooked) Application.Run();
    });
    th.IsBackground = true;
    th.Start();
    ready.WaitOne(3000);
  }
}

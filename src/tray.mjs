import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { ensureDir } from './fsx.mjs';
import { acmHome } from './paths.mjs';

/*
 * Windows notification-area ("tray") icon for the acm app, with no extra library: a small hidden
 * PowerShell process shows a NotifyIcon and talks to acm over its stdin/stdout, one line per message.
 *
 *   acm -> tray : "tip|<text>"   tooltip (Windows keeps at most 63 characters)
 *                 "busy|<text>"  what quitting would stop now (empty: nothing), asked before quitting
 *                 "note|<text>"  a one-off Windows notification from the icon
 *   tray -> ACVX : "open"         left click or "Mở ACVX"
 *                 "quit"         "Tắt ACVX" (confirmed when busy)
 *
 * The tray process ends when its stdin closes, so the icon goes away with acm however acm ends.
 */

export const TRAY_SCRIPT = String.raw`param([string]$Ico)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$script:busy = ''
$icon = New-Object System.Windows.Forms.NotifyIcon
$icon.Icon = New-Object System.Drawing.Icon($Ico)
$icon.Text = 'ACVX'
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$open = $menu.Items.Add('Mở ACVX')
$open.Font = New-Object System.Drawing.Font($open.Font, [System.Drawing.FontStyle]::Bold)
$null = $menu.Items.Add('-')
$quit = $menu.Items.Add('Tắt ACVX')
$icon.ContextMenuStrip = $menu

function Send-Tray([string]$s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }
function Close-Tray { $timer.Stop(); $icon.Visible = $false; $icon.Dispose(); [System.Windows.Forms.Application]::Exit() }

$open.add_Click({ Send-Tray 'open' })
$icon.add_MouseClick({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Send-Tray 'open' } })
$quit.add_Click({
  if ($script:busy) {
    $ans = [System.Windows.Forms.MessageBox]::Show(($script:busy + [Environment]::NewLine + [Environment]::NewLine + 'Vẫn tắt ACVX?'), 'ACVX', 'YesNo', 'Warning', 'Button2')
    if ($ans -ne [System.Windows.Forms.DialogResult]::Yes) { return }
  }
  Send-Tray 'quit'
})

# not the Console In reader: its ReadLineAsync reads synchronously and would freeze the icon until acm writes
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$script:pending = $reader.ReadLineAsync()
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 300
$timer.add_Tick({
  while ($script:pending.IsCompleted) {
    $line = $script:pending.Result
    if ($null -eq $line) { Close-Tray; return }
    $i = $line.IndexOf('|')
    $k = if ($i -ge 0) { $line.Substring(0, $i) } else { $line }
    $v = if ($i -ge 0) { $line.Substring($i + 1) } else { '' }
    if ($k -eq 'tip') { $icon.Text = $v.Substring(0, [Math]::Min(63, $v.Length)) }
    elseif ($k -eq 'busy') { $script:busy = $v }
    elseif ($k -eq 'note') { $icon.ShowBalloonTip(8000, 'ACVX', $v, [System.Windows.Forms.ToolTipIcon]::Info) }
    elseif ($k -eq 'exit') { Close-Tray; return }
    $script:pending = $reader.ReadLineAsync()
  }
})
$timer.Start()
$icon.Visible = $true
[System.Windows.Forms.Application]::Run()
`;

/** One protocol line: no line breaks inside, so a text can never split into two commands. */
export const trayLine = (key, text = '') => `${key}|${String(text).replace(/[\r\n]+/g, ' ').trim()}\n`;

/** Tooltip and quit warning for the server status ({ turns, logins }). */
export function trayState({ turns = 0, logins = 0 } = {}, url = '') {
  const parts = [];
  if (turns) parts.push(`${turns} lượt chat`);
  if (logins) parts.push(`${logins} đăng nhập`);
  return {
    tip: parts.length ? `ACVX · đang chạy ${parts.join(', ')}` : `ACVX · ${url.replace(/^https?:\/\//, '').replace(/\/$/, '')}`,
    busy: parts.length ? `Đang chạy ${parts.join(', ')}. Tắt ACVX sẽ dừng ${parts.length > 1 ? 'chúng' : 'nó'}.` : '',
  };
}

/**
 * Show the tray icon (Windows only; elsewhere returns null). onOpen / onQuit run on the user's clicks.
 * Returns { update(status), close() }.
 */
export function startTray({ ico, url = '', env = process.env, onOpen, onQuit, log = () => {}, spawnFn = spawn } = {}) {
  if (process.platform !== 'win32' && !env.ACM_TRAY_FORCE) return null;
  const script = join(ensureDir(acmHome(env)), 'tray.ps1');
  writeFileSync(script, `﻿${TRAY_SCRIPT}`, 'utf8'); // BOM: Windows PowerShell 5.1 reads BOM-less scripts as ANSI
  const child = spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Sta', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', script, '-Ico', ico], {
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  let alive = true;
  let last = '';
  child.on('error', (error) => { alive = false; log(`acm tray: ${error.message}`); });
  child.on('exit', () => { alive = false; });
  child.stdin.on('error', () => { alive = false; });
  let err = '';
  child.stderr.on('data', (d) => { err = `${err}${d}`.slice(-2000); });
  child.on('exit', (code) => { if (code) log(`acm tray thoát mã ${code}${err ? `: ${err.trim()}` : ''}`); });
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const cmd = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (cmd === 'open') onOpen?.();
      else if (cmd === 'quit') onQuit?.();
    }
  });
  const write = (s) => { if (alive && child.stdin.writable) child.stdin.write(s); };
  const tray = {
    child,
    update(status) {
      const st = trayState(status, url);
      const next = trayLine('tip', st.tip) + trayLine('busy', st.busy);
      if (next !== last) { last = next; write(next); }
    },
    close() {
      write(trayLine('exit'));
      try { child.stdin.end(); } catch { /* gone */ }
    },
  };
  tray.update({});
  // Windows 11 puts a new app's icon among the hidden ones (behind ^): say where it is, once
  const seen = join(acmHome(env), 'tray-seen');
  if (!existsSync(seen)) {
    write(trayLine('note', 'ACVX đang chạy ngầm. Icon nằm trong nhóm icon ẩn (^) ở góc taskbar, kéo ra taskbar để luôn thấy.'));
    try { writeFileSync(seen, new Date().toISOString()); } catch { /* shown again next time */ }
  }
  return tray;
}

/* Windows dialogs for a folder or an export file, opened on this computer. */

import { spawn } from 'node:child_process';

/**
 * Windows folder picker, shown on this computer by the local app server (the page itself cannot
 * read real folder paths). Resolves to the chosen path, or null when cancelled / not on Windows.
 */
export function pickFolder(start = '') {
  if (process.platform !== 'win32') return Promise.resolve(null);
  const ps = [
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0 }',
    '$owner.Show(); $owner.Activate()',
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
    "$d.Description = 'Chọn thư mục dự án cho ACVX'",
    '$d.UseDescriptionForTitle = $true',
    '$d.ShowNewFolderButton = $true',
    `$start = '${start.replace(/'/g, "''")}'`,
    'if ($start -and (Test-Path -LiteralPath $start)) { $d.SelectedPath = $start }',
    "if ($d.ShowDialog($owner) -eq 'OK') { $d.SelectedPath }",
    '$owner.Close()',
  ].join('\n');
  const encoded = Buffer.from(ps, 'utf16le').toString('base64');
  return new Promise((resolveP) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => child.kill(), 10 * 60_000);
    child.on('close', () => { clearTimeout(timer); resolveP(out.trim().split(/\r?\n/).pop() || null); });
    child.on('error', () => { clearTimeout(timer); resolveP(null); });
  });
}

/**
 * Windows open/save dialog for an acm export pack (.acm.tar.gz). Resolves to the chosen path, or
 * null when cancelled / not on Windows (the page then lets you type the path).
 */
export function pickPackFile({ save = false, name = '' } = {}) {
  if (process.platform !== 'win32') return Promise.resolve(null);
  const ps = [
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0 }',
    '$owner.Show(); $owner.Activate()',
    save ? '$d = New-Object System.Windows.Forms.SaveFileDialog' : '$d = New-Object System.Windows.Forms.OpenFileDialog',
    save ? "$d.Title = 'Lưu file chuyển máy của ACVX'" : "$d.Title = 'Chọn file chuyển máy của ACVX'",
    "$d.Filter = 'File acm (*.tar.gz)|*.tar.gz;*.tgz|Tất cả (*.*)|*.*'",
    "$d.InitialDirectory = [Environment]::GetFolderPath('UserProfile') + '\\Downloads'",
    save ? `$d.FileName = '${String(name).replace(/'/g, "''")}'` : '',
    save ? '$d.OverwritePrompt = $true' : '$d.CheckFileExists = $true',
    "if ($d.ShowDialog($owner) -eq 'OK') { $d.FileName }",
    '$owner.Close()',
  ].filter(Boolean).join('\n');
  const encoded = Buffer.from(ps, 'utf16le').toString('base64');
  return new Promise((resolveP) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => child.kill(), 10 * 60_000);
    child.on('close', () => { clearTimeout(timer); resolveP(out.trim().split(/\r?\n/).pop() || null); });
    child.on('error', () => { clearTimeout(timer); resolveP(null); });
  });
}

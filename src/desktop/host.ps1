# Starts the acm desktop host (host.cs) and serves one JSON request per line. Run by src/desktop-mcp.mjs.
param([Parameter(Mandatory = $true)][string]$Source)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false
[Console]::InputEncoding = $utf8
[Console]::OutputEncoding = $utf8
try {
  Add-Type -Path $Source -ReferencedAssemblies System.Drawing, System.Windows.Forms, System.Web.Extensions
} catch {
  $errs = $_.Exception.Errors | Where-Object { -not $_.IsWarning -or $_.ErrorText } | Select-Object -First 3 | ForEach-Object { "host.cs($($_.Line)): $($_.ErrorText)" }
  [Console]::Error.WriteLine("Không biên dịch được host.cs: " + ($(if ($errs) { $errs -join '; ' } else { $_.Exception.Message })))
  exit 1
}
[AcmDesk]::Init()
[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()
while ($null -ne ($line = [Console]::In.ReadLine())) {
  [Console]::Out.WriteLine([AcmDesk]::Handle($line))
  [Console]::Out.Flush()
}

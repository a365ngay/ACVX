# Makes src/desktop/x11-glyphs.mjs: the letters of the overlay on Linux (x11-overlay.mjs) as small pictures. An X server
# has no letters with Vietnamese accents of its own. Run on Windows, with the free DejaVu fonts (dejavu-fonts.github.io)
# installed, only when the overlay's words change:  powershell -File tools/x11-glyphs.ps1
param([string]$Font = "$env:WINDIR\Fonts\DejaVuSans-Bold.ttf")
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot
$overlay = [IO.File]::ReadAllText("$root/src/desktop/x11-overlay.mjs")
$part = [regex]::Match($overlay, '(?s)// words[^\n]*\n(.*?)// end of words').Groups[1].Value
$words = (([regex]::Matches($part, "'([^']*)'") | ForEach-Object { $_.Groups[1].Value }) -join '') + 'ACVX '
$chars = ($words.ToCharArray() | Where-Object { [int]$_ -ge 32 } | Sort-Object { [int]$_ } -Unique) -join ''
$fonts = New-Object Drawing.Text.PrivateFontCollection
$fonts.AddFontFile($Font)
$out = "// Made by tools/x11-glyphs.ps1 from DejaVu Sans Bold: do not edit. Per size: the letters, their widths, and their shades one after another (deflated).`nexport const GLYPHS = {`n"
foreach ($size in 13, 26) {
  $f = New-Object Drawing.Font($fonts.Families[0], $size, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
  $format = [Drawing.StringFormat]::GenericTypographic.Clone()
  $format.FormatFlags = $format.FormatFlags -bor [Drawing.StringFormatFlags]::MeasureTrailingSpaces
  $height = [int][math]::Ceiling($size * 1.35)
  $data = New-Object IO.MemoryStream
  $widths = @()
  foreach ($c in $chars.ToCharArray()) {
    $probe = New-Object Drawing.Bitmap(8, 8)
    $g = [Drawing.Graphics]::FromImage($probe)
    $g.TextRenderingHint = 'AntiAlias'
    $w = [math]::Max(1, [int][math]::Round($g.MeasureString([string]$c, $f, 1000, $format).Width))
    $g.Dispose(); $probe.Dispose()
    $b = New-Object Drawing.Bitmap($w, $height)
    $g = [Drawing.Graphics]::FromImage($b)
    $g.Clear([Drawing.Color]::Black)
    $g.TextRenderingHint = 'AntiAlias'
    $g.DrawString([string]$c, $f, [Drawing.Brushes]::White, 0, [single]($size * 0.1), $format)
    for ($y = 0; $y -lt $height; $y++) { for ($x = 0; $x -lt $w; $x++) { $data.WriteByte($b.GetPixel($x, $y).G) } }
    $g.Dispose(); $b.Dispose()
    $widths += $w
  }
  $packed = New-Object IO.MemoryStream
  $z = New-Object IO.Compression.DeflateStream($packed, [IO.Compression.CompressionLevel]::Optimal, $true)
  $raw = $data.ToArray(); $z.Write($raw, 0, $raw.Length); $z.Dispose()
  $quoted = $chars.Replace('\', '\\').Replace("'", "\'")
  $out += "  ${size}: { height: $height, chars: '$quoted', widths: [$($widths -join ', ')], data: '$([Convert]::ToBase64String($packed.ToArray()))' },`n"
}
[IO.File]::WriteAllText("$root/src/desktop/x11-glyphs.mjs", "$out};`n", (New-Object Text.UTF8Encoding $false))
"$($chars.Length) letters"

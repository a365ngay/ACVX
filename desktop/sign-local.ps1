param(
    [Parameter(Mandatory)][ValidateSet('CheckApi','Sign','Notarize')][string]$Action,
    [string]$App
)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'ACVX-Signing'
$rc = Join-Path $dir 'tools\apple-codesign-0.29.0-x86_64-pc-windows-msvc\rcodesign.exe'
if ((Get-FileHash -LiteralPath $rc).Hash -ne '4763D9E8A66A01A5CFF91AD77071EC8A7032F2EBD103BA78FCCDDAB397BB5DEA') {
    throw 'Unexpected rcodesign executable'
}
$key = $null
function Invoke-AppleTool {
    & $rc -C /dev/null @args
    if ($LASTEXITCODE) { throw "rcodesign failed ($LASTEXITCODE)" }
}
if ($Action -ne 'CheckApi') {
    $App = (Resolve-Path -LiteralPath $App).Path
    if ((Split-Path $App -Leaf) -ne 'ACVX.app') { throw 'Expected ACVX.app' }
    $node = Join-Path $App 'Contents/Resources/runtime/node'
    $exe = Join-Path $App 'Contents/MacOS/acvx'
    $desk = Join-Path $App 'Contents/Resources/runtime/src/desktop/acm-desktop'
    $lazy = Join-Path $App 'Contents/Resources/runtime/bin/acm-lazy'
    if (!(Test-Path $exe) -or !(Test-Path $node) -or !(Test-Path $desk) -or !(Test-Path $lazy)) { throw 'Missing ACVX executables' }
}
$work = Join-Path $dir ([guid]::NewGuid().ToString())
$acl = New-Object Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true,$false)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
    [Security.Principal.WindowsIdentity]::GetCurrent().User,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
[IO.Directory]::CreateDirectory($work,$acl) | Out-Null
Push-Location $work
try {
    if ($Action -eq 'Sign') {
        $pass = Get-Content "$dir/password.dpapi" | ConvertTo-SecureString
        [IO.File]::WriteAllText("$work/pass", [Net.NetworkCredential]::new('', $pass).Password)
        '<plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><true/></dict></plist>' |
            Set-Content node.plist -Encoding ASCII
        Invoke-AppleTool sign --for-notarization --p12-file "$dir/developer.p12" --p12-password-file pass --entitlements-xml-file 'Contents/Resources/runtime/node:node.plist' $App
        Invoke-AppleTool verify $node
        Invoke-AppleTool verify $exe
        Invoke-AppleTool verify $desk
        Invoke-AppleTool verify $lazy
    } else {
        $api = Get-Content "$dir/notary.json" -Raw | ConvertFrom-Json
        if ($api.keyId -cnotmatch '^[A-Z0-9]{10}$') { throw 'Invalid Key ID' }
        $key = "private_keys/AuthKey_$($api.keyId).p8"
        New-Item -ItemType Directory private_keys | Out-Null
        [IO.File]::WriteAllText("$work/$key", [Net.NetworkCredential]::new('', ($api.encrypted | ConvertTo-SecureString)).Password)
        $auth = @('--api-issuer',$api.issuer,'--api-key',$api.keyId)
        if ($Action -eq 'CheckApi') {
            Invoke-AppleTool notary-list @auth | Out-Null
            Write-Output 'Apple API authenticated'
        } else {
            Invoke-AppleTool verify $node
            Invoke-AppleTool verify $exe
            Invoke-AppleTool verify $desk
            Invoke-AppleTool verify $lazy
            Invoke-AppleTool notary-submit @auth --staple $App
        }
    }
} finally {
    Pop-Location
    foreach ($file in @('pass','node.plist',$key)) {
        if ($file -and (Test-Path -LiteralPath "$work/$file")) { Remove-Item -LiteralPath "$work/$file" }
    }
    if (Test-Path "$work/private_keys") { [IO.Directory]::Delete("$work/private_keys") }
    [IO.Directory]::Delete($work)
}

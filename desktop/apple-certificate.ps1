param([string]$Certificate)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'ACVX-Signing'
$openssl = Join-Path $env:ProgramFiles 'Git\usr\bin\openssl.exe'
if (!(Test-Path $openssl)) { $openssl = (Get-Command openssl.exe).Source }
function Invoke-OpenSslChecked {
    & $openssl @args
    if ($LASTEXITCODE) { throw "OpenSSL failed ($LASTEXITCODE)" }
}
$key = Join-Path $dir 'developer.key'
$csr = Join-Path $dir 'ACVX.certSigningRequest'
$protected = Join-Path $dir 'password.dpapi'
try {
    if (!$Certificate) {
        if (Test-Path $dir) { throw "Signing directory already exists: $dir" }
        New-Item -ItemType Directory -Path $dir | Out-Null
        $env:ACVX_KEY_PASS = Invoke-OpenSslChecked rand -base64 32
        ConvertTo-SecureString $env:ACVX_KEY_PASS -AsPlainText -Force | ConvertFrom-SecureString | Set-Content $protected
        Invoke-OpenSslChecked req -new -newkey rsa:2048 -sha256 -subj '/CN=ACVX Developer ID Application' -passout env:ACVX_KEY_PASS -keyout $key -out $csr
        Invoke-OpenSslChecked req -in $csr -verify -noout
        Write-Output $csr
        return
    }
    $password = Get-Content $protected | ConvertTo-SecureString
    $env:ACVX_KEY_PASS = [Net.NetworkCredential]::new('', $password).Password
    $pem = Join-Path $dir 'developer.pem'
    Invoke-OpenSslChecked x509 -inform DER -in $Certificate -out $pem
    $subject = Invoke-OpenSslChecked x509 -in $pem -noout -subject -nameopt RFC2253
    if ($subject -notmatch 'CN=Developer ID Application: ' -or $subject -notmatch 'OU=4A4GC38MSN(,|$)') { throw 'Unexpected signing identity' }
    $p12 = Join-Path $dir 'developer.p12'
    Invoke-OpenSslChecked pkcs12 -export -inkey $key -in $pem -passin env:ACVX_KEY_PASS -passout env:ACVX_KEY_PASS -out $p12 -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1
    Write-Output $p12
} finally {
    Remove-Item Env:ACVX_KEY_PASS -ErrorAction SilentlyContinue
}

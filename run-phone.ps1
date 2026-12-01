# Lets a phone on the SAME Wi-Fi use the editor. Phones only allow the live camera over HTTPS, so this makes a private
# certificate. Every visit needs the one-time key printed below. Close this window to switch phone access off.
# Use it on a home or office network you trust, not on public Wi-Fi.
param([string]$Bind = '0.0.0.0', [int]$Port = 8443, [string]$CertificateDirectory = '')
Set-Location $PSScriptRoot
if (-not (Test-Path web\dist\index.html)) { Push-Location web; npm.cmd ci; npm.cmd run build; Pop-Location }
$ssl = @("$env:ProgramFiles\Git\usr\bin\openssl.exe", "$env:ProgramFiles\Git\mingw64\bin\openssl.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $ssl) { Write-Host 'Git for Windows is needed to make the certificate.'; exit 1 }
$ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1).IPv4Address.IPAddress
if (-not $ip) { $ip = '127.0.0.1' }
$dir = if ($CertificateDirectory) { $CertificateDirectory } else { Join-Path $env:LOCALAPPDATA 'PeelPhone' }
New-Item -ItemType Directory -Force $dir | Out-Null
$ErrorActionPreference = 'Continue'
& $ssl req -x509 -newkey rsa:2048 -nodes -days 30 -keyout "$dir\key.pem" -out "$dir\cert.pem" -subj "/CN=Peel" -addext "subjectAltName=IP:$ip,IP:127.0.0.1" *> $null
if (-not (Test-Path "$dir\cert.pem")) { Write-Host 'The certificate could not be made.'; exit 1 }
$b = New-Object byte[] 18; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
$env:PEEL_KEY = [Convert]::ToBase64String($b).Replace('+', 'A').Replace('/', 'B')
Write-Host ''
Write-Host "  On your phone open:  https://${ip}:$Port/app.html?key=$env:PEEL_KEY"
Write-Host '  The phone warns once that the certificate is private. Continue past it, then allow the camera.'
Write-Host '  If Windows asks about the firewall, allow PRIVATE networks only.'
Write-Host ''
& .\.venv\Scripts\python.exe -m uvicorn main:app --app-dir server --host $Bind --port $Port --ssl-keyfile "$dir\key.pem" --ssl-certfile "$dir\cert.pem"

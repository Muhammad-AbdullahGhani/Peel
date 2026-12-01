# Opens the editor in its own desktop window (no browser tabs or address bar). Closing the window stops the server.
Set-Location $PSScriptRoot
if (-not (Test-Path web\dist\index.html)) { Push-Location web; npm.cmd ci; npm.cmd run build; Pop-Location }
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
$server = Start-Process -PassThru -WindowStyle Hidden .\.venv\Scripts\python.exe -ArgumentList '-m uvicorn main:app --app-dir server --host 127.0.0.1 --port 8080'
try {
  for ($i = 0; $i -lt 60; $i++) { try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8080/api/brain -TimeoutSec 1 | Out-Null; break } catch { Start-Sleep -Milliseconds 500 } }
  # A separate profile folder makes Edge wait until this window closes.
  Start-Process $edge -Wait -ArgumentList "--app=http://127.0.0.1:8080/app.html", "--user-data-dir=`"$env:LOCALAPPDATA\PeelWindow`"", '--window-size=1360,860', '--no-first-run'
} finally {
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$($server.Id)" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
}

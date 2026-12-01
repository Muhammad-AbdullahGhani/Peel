# Starts the poster editor at http://127.0.0.1:8080 (builds the page first if needed).
Set-Location $PSScriptRoot
if (-not (Test-Path web\dist\index.html)) { Push-Location web; npm.cmd ci; npm.cmd run build; Pop-Location }
Start-Process "http://127.0.0.1:8080"
& .\.venv\Scripts\python.exe -m uvicorn main:app --app-dir server --host 127.0.0.1 --port 8080

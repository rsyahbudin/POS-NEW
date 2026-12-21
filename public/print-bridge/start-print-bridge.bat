@echo off
rem Starts the POS print bridge and keeps it running. Written for the one-click installer on the Printer page:
rem the address, token and node path come from config.bat in this folder.
cd /d "%~dp0"
if not exist config.bat (
  echo config.bat tidak ada. Jalankan installer dari halaman Printer lagi.
  exit /b 1
)
call config.bat

:loop
rem Pick up a newer bridge from the server; keep the current one when the download fails.
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing ($env:PRINT_BRIDGE_URL + '/print-bridge/print-bridge.mjs') -OutFile 'print-bridge.new' -TimeoutSec 15; Move-Item -Force 'print-bridge.new' 'print-bridge.mjs' } catch {}" >nul 2>nul
"%NODE%" print-bridge.mjs >> print-bridge.log 2>&1
rem Exit code 2 means the token was rejected: stop instead of retrying forever.
if %errorlevel%==2 exit /b 2
ping -n 6 127.0.0.1 >nul
goto loop

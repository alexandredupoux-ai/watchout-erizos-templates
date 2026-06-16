@echo off
setlocal

cd /d "%~dp0"

echo ======================================
echo   Watchout ^<^> Erizos (portable)
echo ======================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
if errorlevel 1 (
  echo.
  echo [ERROR] Failed to start the portable server.
  pause
  exit /b 1
)

pause

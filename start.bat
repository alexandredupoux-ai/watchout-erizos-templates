@echo off
setlocal

REM Start from this script's directory
cd /d "%~dp0"

echo ======================================
echo   Watchout ^<^> Erizos - Start App
echo ======================================
echo.

where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm was not found. Install Node.js first.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies...
  call npm.cmd install
  if errorlevel 1 (
    echo.
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

echo Starting dev server...
echo Open http://127.0.0.1:5175 in your browser.
echo.
call npm.cmd run dev

echo.
echo Dev server stopped.
pause

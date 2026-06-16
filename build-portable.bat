@echo off
setlocal

cd /d "%~dp0"

echo ======================================
echo   Build portable release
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

call npm.cmd run build:portable
if errorlevel 1 (
  echo.
  echo [ERROR] Portable build failed.
  pause
  exit /b 1
)

echo.
echo Done. Copy the folder:
echo   release\Watchout-Erizos-Portable
echo.
echo On any PC, run Lancer.bat (no Node.js required).
echo.
pause

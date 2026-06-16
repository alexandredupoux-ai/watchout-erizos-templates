@echo off
setlocal

cd /d "%~dp0"

echo ======================================
echo   Build single portable EXE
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

set CSC_IDENTITY_AUTO_DISCOVERY=false
call npm.cmd run build:exe
if errorlevel 1 (
  echo.
  echo [ERROR] EXE build failed.
  pause
  exit /b 1
)

echo.
echo Done. Portable EXE:
echo   release\Watchout-Erizos-Bridge-Portable.exe
echo.
pause

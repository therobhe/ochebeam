@echo off
REM Starts ochecast with your installed Node.js - double-click in Explorer (Windows).
REM No Node.js? Use the ready-made download instead, see USER-GUIDE.md.
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found.
  echo Install it from https://nodejs.org ^(version 20 or newer^),
  echo or download the ready-made ochecast app ^(see USER-GUIDE.md^).
  pause
  exit /b 1
)

if not exist node_modules (
  echo First start: installing ochecast's parts ^(needs internet once^) ...
  call npm install --omit=dev
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

call npm start
pause

@echo off
rem Double-click to start Card Lab. It opens in your browser; close this window to stop it.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Download it from https://nodejs.org and try again.
  pause
  exit /b 1
)
node server.js --open
pause

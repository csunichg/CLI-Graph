@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install Node 24 and reopen.
  pause
  exit /b 1
)
node graph\server.mjs --open
if errorlevel 1 pause

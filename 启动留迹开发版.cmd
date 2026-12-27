@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\vite\bin\vite.js" (
  call npm ci --no-audit --no-fund --ignore-scripts
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node scripts/local-home.mjs --open
if errorlevel 1 pause

@echo off
title Agent Factory
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies, first run only...
  call npm install
)
start "" cmd /c "timeout /t 8 >nul & start http://localhost:4317"
call npm start

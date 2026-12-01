@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao encontrado. Instale Node.js LTS em https://nodejs.org e execute este arquivo novamente.
  pause
  exit /b 1
)
start "" "http://localhost:3000"
node servidor.js
pause

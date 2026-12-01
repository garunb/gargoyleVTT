@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0INICIAR_MESA_ONLINE.ps1"
if errorlevel 1 pause

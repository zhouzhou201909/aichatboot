@echo off
setlocal
cd /d "%~dp0"
start "" powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\share-launcher.ps1"
exit /b 0

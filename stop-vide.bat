@echo off
setlocal
cd /d "%~dp0"

echo Stopping running VIDE server and OCR service processes...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-vide.ps1"
if "%~1"=="" pause

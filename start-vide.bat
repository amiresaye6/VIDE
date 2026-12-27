@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   VIDE v1 - Visual Indexing ^& Data Extraction
echo   100%% Offline LAN Web Application
echo ==================================================

if not exist "client\dist\index.html" (
  echo [1/3] Building offline React frontend...
  call npm run build
  if errorlevel 1 (
    echo Failed to build frontend.
    pause
    exit /b 1
  )
) else (
  echo [1/3] Offline React frontend already built.
)

set "OCR_OFFLINE_ONLY=true"
set "HF_HUB_OFFLINE=1"
set "TRANSFORMERS_OFFLINE=1"

set "OCR_PORT_VAL=8001"
if exist "ocr-service\.env" (
  for /f "tokens=1,* delims==" %%A in ('findstr /R /C:"^OCR_PORT=." "ocr-service\.env" 2^>nul') do set "OCR_PORT_VAL=%%B"
)

netstat -ano | findstr ":%OCR_PORT_VAL% " | findstr "LISTENING" >nul
if errorlevel 1 (
  echo [2/3] Starting decoupled local OCR service ^(100%% offline^) on 127.0.0.1:%OCR_PORT_VAL%...
  start "VIDE OCR Service" /min "%~dp0ocr-service\.venv\Scripts\python.exe" "%~dp0ocr-service\main.py"
) else (
  echo [2/3] Local OCR service already listening on port %OCR_PORT_VAL%.
)

netstat -ano | findstr ":3000 " | findstr "LISTENING" >nul
if not errorlevel 1 (
  echo [ERROR] Port 3000 is already in use by a running server.
  echo Run stop-vide.bat first to stop the old VIDE/OCR processes, then run start-vide.bat again.
  pause
  exit /b 1
)

echo [3/3] Starting VIDE Express server on 0.0.0.0:3000...
echo Operators on the LAN can open http://^<server-ip^>:3000 in Chrome or Edge.
node server/index.js
pause

@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   VIDE v1 - Visual Indexing & Data Extraction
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
)

echo [2/3] Starting local PaddleOCR service on 127.0.0.1:8001...
start "VIDE PaddleOCR Worker" /min "%~dp0ocr-service\.venv\Scripts\python.exe" "%~dp0ocr-service\main.py"

echo [3/3] Starting VIDE Express server on 0.0.0.0:3000...
echo Operators on the LAN can open http://^<server-ip^>:3000 in Chrome or Edge.
node server/index.js
pause

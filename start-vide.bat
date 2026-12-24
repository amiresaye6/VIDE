@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   VIDE v1 - Visual Indexing ^& Data Extraction
echo   100%% Offline LAN Web Application
echo ==================================================

if not exist "client\dist\index.html" (
  echo [1/4] Building offline React frontend...
  call npm run build
  if errorlevel 1 (
    echo Failed to build frontend.
    pause
    exit /b 1
  )
)

set "NUQTA_HTTP_URL="
if exist "ocr-service\.env" (
  for /f "tokens=1,* delims==" %%A in ('findstr /R /C:"^OCR_NUQTA_BASE_URL=." "ocr-service\.env" 2^>nul') do set "NUQTA_HTTP_URL=%%B"
)
if defined NUQTA_HTTP_URL (
  if exist "ocr-service\models\nuqta\nuqta-ocr-0.8b-Q4_K_M.gguf" (
    netstat -ano | findstr ":8080 " | findstr "LISTENING" >nul
    if errorlevel 1 (
      set "LLAMA_EXE="
      for /f "delims=" %%I in ('where llama-server 2^>nul') do if not defined LLAMA_EXE set "LLAMA_EXE=%%I"
      if not defined LLAMA_EXE if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\llama-server.exe" (
        set "LLAMA_EXE=%LOCALAPPDATA%\Microsoft\WinGet\Links\llama-server.exe"
      )
      if not defined LLAMA_EXE (
        for /d %%D in ("%LOCALAPPDATA%\Microsoft\WinGet\Packages\ggml.llamacpp*") do (
          if exist "%%D\llama-server.exe" set "LLAMA_EXE=%%D\llama-server.exe"
        )
      )
      if defined LLAMA_EXE (
        echo [2/4] Starting Nuqta GGUF server on 127.0.0.1:8080...
        start "VIDE Nuqta GGUF Server" /min "%LLAMA_EXE%" -m "%~dp0ocr-service\models\nuqta\nuqta-ocr-0.8b-Q4_K_M.gguf" --mmproj "%~dp0ocr-service\models\nuqta\nuqta-ocr-0.8b-mmproj-f16.gguf" -c 16384 --jinja --host 127.0.0.1 --port 8080
      )
    )
  )
)

echo [3/4] Starting decoupled local OCR service on 127.0.0.1:8001...
start "VIDE OCR Service" /min "%~dp0ocr-service\.venv\Scripts\python.exe" "%~dp0ocr-service\main.py"

echo [4/4] Starting VIDE Express server on 0.0.0.0:3000...
echo Operators on the LAN can open http://^<server-ip^>:3000 in Chrome or Edge.
node server/index.js
pause

@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   Standalone Modular OCR Service (Port 8001)
echo ==================================================

set "NUQTA_HTTP_URL="
if exist ".env" (
  for /f "tokens=1,* delims==" %%A in ('findstr /R /C:"^OCR_NUQTA_BASE_URL=." ".env" 2^>nul') do set "NUQTA_HTTP_URL=%%B"
)
if defined NUQTA_HTTP_URL (
  if exist "models\nuqta\nuqta-ocr-0.8b-Q4_K_M.gguf" (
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
        echo Starting Nuqta GGUF server on 127.0.0.1:8080...
        start "Nuqta GGUF Server" /min "%LLAMA_EXE%" -m "%~dp0models\nuqta\nuqta-ocr-0.8b-Q4_K_M.gguf" --mmproj "%~dp0models\nuqta\nuqta-ocr-0.8b-mmproj-f16.gguf" -c 16384 --jinja --host 127.0.0.1 --port 8080
      )
    )
  )
)

if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8001
) else (
  python -m uvicorn app.main:app --host 127.0.0.1 --port 8001
)
pause

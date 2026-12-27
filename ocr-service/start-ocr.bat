@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   Standalone Modular OCR Service (100%% Offline)
echo ==================================================

if not exist ".env" if exist ".env.example" (
  copy ".env.example" ".env" >nul
)

set "OCR_OFFLINE_ONLY=true"
set "HF_HUB_OFFLINE=1"
set "TRANSFORMERS_OFFLINE=1"

set "OCR_HOST_VAL=127.0.0.1"
set "OCR_PORT_VAL=8001"
if exist ".env" (
  for /f "tokens=1,* delims==" %%A in ('findstr /R /C:"^OCR_HOST=." ".env" 2^>nul') do set "OCR_HOST_VAL=%%B"
  for /f "tokens=1,* delims==" %%A in ('findstr /R /C:"^OCR_PORT=." ".env" 2^>nul') do set "OCR_PORT_VAL=%%B"
)

netstat -ano | findstr ":%OCR_PORT_VAL% " | findstr "LISTENING" >nul
if not errorlevel 1 (
  echo Port %OCR_PORT_VAL% is already listening. Stop the existing OCR service before restarting.
  pause
  exit /b 1
)

echo Starting OCR Service on %OCR_HOST_VAL%:%OCR_PORT_VAL%...
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -m uvicorn app.main:app --host %OCR_HOST_VAL% --port %OCR_PORT_VAL%
) else (
  python -m uvicorn app.main:app --host %OCR_HOST_VAL% --port %OCR_PORT_VAL%
)
pause

@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   Standalone Modular OCR Service (Port 8001)
echo ==================================================

if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8001
) else (
  python -m uvicorn app.main:app --host 127.0.0.1 --port 8001
)
pause

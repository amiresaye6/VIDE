@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   VIDE v1 - Clean ^& Rebuild System (100%% Offline)
echo ==================================================

echo [1/4] Cleaning previous frontend build and Vite cache...
if exist "client\dist" (
  rmdir /s /q "client\dist"
  if errorlevel 1 (
    echo Failed to remove client\dist.
    pause
    exit /b 1
  )
)
if exist "client\node_modules\.vite" (
  rmdir /s /q "client\node_modules\.vite"
)

echo [2/4] Rebuilding offline React frontend...
call npm run build
if errorlevel 1 (
  echo Failed to build frontend.
  pause
  exit /b 1
)

echo [3/4] Running Node backend verification tests...
call npm test
if errorlevel 1 (
  echo Backend verification tests failed.
  pause
  exit /b 1
)

if exist "ocr-service\.venv\Scripts\python.exe" (
  echo [4/4] Running OCR microservice unit tests ^(offline^)...
  set "OCR_OFFLINE_ONLY=true"
  set "HF_HUB_OFFLINE=1"
  set "TRANSFORMERS_OFFLINE=1"
  "ocr-service\.venv\Scripts\python.exe" -m unittest discover -s ocr-service\tests -v
  if errorlevel 1 (
    echo OCR microservice unit tests failed.
    pause
    exit /b 1
  )
) else (
  echo [4/4] Skipping OCR tests ^(ocr-service\.venv not found^).
)

echo.
echo Clean rebuild completed successfully!
echo Run start-vide.bat to start the 100%% offline OCR service and VIDE server.
pause

@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   VIDE v1 - Clean ^& Rebuild System
echo ==================================================

echo [1/3] Cleaning previous frontend build and Vite cache...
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

echo [2/3] Rebuilding offline React frontend...
call npm run build
if errorlevel 1 (
  echo Failed to build frontend.
  pause
  exit /b 1
)

echo [3/3] Running backend verification tests...
node --test server/tests/*.test.js
if errorlevel 1 (
  echo Backend verification tests failed.
  pause
  exit /b 1
)

echo.
echo Clean rebuild completed successfully!
echo Run start-vide.bat to start the OCR worker and VIDE server.
pause

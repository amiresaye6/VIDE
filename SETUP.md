# VIDE v1 — Offline Windows LAN Setup & Operator Guide

## 1. Prerequisites on the Host Machine
- **Node.js v20+ / v24+ (LTS x64)**
- **Python 3.12 (x64)** (with `ocr-service/.venv` already created and populated)

## 2. Configure `.env`
Edit `.env` in the root `VIDE/` folder:
```env
PORT=3000
HOST=0.0.0.0
ARCHIVE_ROOT=D:\ArchiveRoot
DB_PATH=./data/vide.db
OCR_ENGINE=paddle
OCR_SERVICE_URL=http://127.0.0.1:8001
OCR_TIMEOUT_MS=20000
OCR_MODELS_DIR=./ocr-service/models
```
- `ARCHIVE_ROOT` supports both local paths (`D:\ArchiveRoot`) and Windows UNC network shares (`\\ScannerServer\ArchiveRoot`). VIDE only performs **read-only** access on `ARCHIVE_ROOT`.

## 3. Pre-cache PaddleOCR Models for 100% Offline Operation
Before disconnecting the host machine from the internet, run the warmup script once so Arabic and English recognition + detection models are cached locally in `ocr-service/models/`:
```powershell
.\ocr-service\.venv\Scripts\python.exe ocr-service\main.py
```
Then open `http://localhost:3000/system` (or `POST /api/health/ocr-warmup`) and click **Warmup Arabic + English Models**.

## 4. Start VIDE v1
Double-click `start-vide.bat` (or run from PowerShell):
- Starts the local **PaddleOCR** FastAPI service on `127.0.0.1:8001`
- Starts the **Express** server + built React SPA on `0.0.0.0:3000`

## 5. Windows Firewall (Allow LAN Workstations)
Run once in an Administrator PowerShell on the host machine:
```powershell
New-NetFirewallRule -DisplayName "VIDE LAN Web App (TCP 3000)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private,Domain
```
Operators on the same local network open `http://<host-lan-ip>:3000` in Chrome or Edge.

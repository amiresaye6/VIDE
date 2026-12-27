# Standalone Modular OCR Service

A self-contained, **100% offline-capable** FastAPI OCR microservice built with **Provider**, **Adapter**, and **Registry/Factory** design patterns. Any external system can consume OCR over HTTP while swapping or testing models without changing client code.

## Architecture

* `app/providers/base.py` — `OcrProvider` abstract port (`is_available`, `loaded_models`, `warmup`, `recognize`).
* `app/providers/paddle_adapter.py` — `PaddleOcrProvider` (`paddle`).
* `app/providers/nuqta_adapter.py` — `NuqtaOcrProvider` (`nuqta`) for `SalahALHaismawi/Nuqta-Arabic-OCR-0.8B` (local 100% offline Transformers on GPU/CPU or HTTP endpoint).
* `app/providers/vlm_http_adapter.py` — `VlmHttpOcrProvider` (`vlm`) for any OpenAI-compatible / Ollama Vision-LLM.
* `app/providers/fallback_adapter.py` — `FallbackOcrProvider` (`fallback`) composite strategy: tries primary provider first and falls back to secondary when text is empty or confidence is below `OCR_FALLBACK_MIN_CONFIDENCE`.
* `app/providers/mock_adapter.py` — `MockOcrProvider` (`mock`) for deterministic testing.
* `app/registry.py` — `ProviderRegistry` factory & lazy provider resolver.
* `app/preprocessing.py` — Configurable image preprocessing pipeline (padding, upscaling, optional contrast normalization / grayscale).

## Easy Standalone Installation (for Other Systems)

### Option 1: One-click setup on an internet-connected machine (caches everything for offline use)
1. Copy the `ocr-service` folder anywhere you want.
2. Copy `.env.example` to `.env` and set `OCR_DEFAULT_PROVIDER=nuqta` (or `paddle`).
3. Run **`setup-ocr.bat`** (or `powershell -File setup-ocr.ps1 -WithNuqta`):
   * Creates `.venv`
   * Installs `requirements.txt` and (when Nuqta is enabled) `requirements-nuqta.txt` (auto-selecting CUDA PyTorch if an NVIDIA GPU is present)
   * Downloads and caches all model weights into `.\models`
4. From then on, run **`start-ocr.bat`** with **zero internet access** (`OCR_OFFLINE_ONLY=true` enforces `HF_HUB_OFFLINE=1` and `TRANSFORMERS_OFFLINE=1`).

### Option 2: Deploying to a 100% air-gapped server (no internet at all)
1. On an online machine, run:
   ```powershell
   powershell -ExecutionPolicy Bypass -File setup-ocr.ps1 -WithNuqta -ExportWheels
   ```
   This populates `.\wheels` and caches all model weights in `.\models`.
2. Copy the `ocr-service` folder (including `wheels\`, `models\`, and `.env`) to the offline machine.
3. On the offline machine, run **`setup-ocr.bat`** — it automatically detects `.\wheels` and installs everything via `pip install --no-index --find-links .\wheels` with zero internet access.
4. Run **`start-ocr.bat`**.

### Manual pip install (if using an existing Python environment)
```powershell
pip install -r requirements.txt
# Optional for local Nuqta-Arabic-OCR 0.8B:
pip install -r requirements-nuqta.txt
```

## HTTP API

* `GET /health` — Service status, default provider, loaded models, and registered providers.
* `GET /providers` — Lists available providers, handwriting support, and supported languages.
* `POST /ocr` — Multipart upload (`image`, `lang`, optional `provider`, `mode`, `preprocess`, `options`).
* `POST /ocr/base64` — JSON payload (`image_base64`, `lang`, optional `provider`, `mode`, `preprocess`, `options`).
* `POST /warmup` / `POST /warmup/json` — Pre-loads weights for a provider + language.

### Example: Switch provider per request

```bash
curl -X POST http://127.0.0.1:8001/ocr \
  -F "image=@crop.png" \
  -F "lang=ara+eng" \
  -F "provider=nuqta" \
  -F "mode=handwriting"
```

## Adding a New OCR Adapter

See **[INTEGRATING_NEW_MODEL.md](./INTEGRATING_NEW_MODEL.md)** for the complete developer guide.

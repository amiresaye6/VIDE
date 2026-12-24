# Standalone Modular OCR Service

A self-contained FastAPI OCR microservice built with **Provider**, **Adapter**, and **Registry/Factory** design patterns so any external system can consume OCR over HTTP while swapping or testing underlying models without changing client code.

## Architecture

* `app/providers/base.py` — `OcrProvider` abstract port (`is_available`, `loaded_models`, `warmup`, `recognize`).
* `app/providers/paddle_adapter.py` — `PaddleOcrProvider` (`paddle`).
* `app/providers/vlm_http_adapter.py` — `VlmHttpOcrProvider` (`vlm`) for any OpenAI-compatible / Ollama Vision-LLM (e.g., `qwen2.5vl:3b`, `Qari-OCR`) supporting Arabic handwriting.
* `app/providers/fallback_adapter.py` — `FallbackOcrProvider` (`fallback`) composite strategy: tries primary provider first and falls back to secondary when text is empty or confidence is below `OCR_FALLBACK_MIN_CONFIDENCE`.
* `app/providers/mock_adapter.py` — `MockOcrProvider` (`mock`) for deterministic testing.
* `app/registry.py` — `ProviderRegistry` factory & lazy provider resolver.
* `app/preprocessing.py` — Configurable image preprocessing pipeline (padding, upscaling, optional contrast normalization / grayscale).

## Running Standalone

```powershell
# Copy .env.example to .env if you want custom settings
.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8001
```

Or run `start-ocr.bat` on Windows.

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
  -F "provider=vlm" \
  -F "mode=handwriting"
```

## Adding a New OCR Adapter

See the full step-by-step developer guide in **[INTEGRATING_NEW_MODEL.md](./INTEGRATING_NEW_MODEL.md)** covering:
* Exact `OcrProvider` interface & `OcrRequest` / `OcrResult` schemas
* Complete adapter code template (lazy loading, thread safety, offline weight caching)
* Registering providers & multiple presets in `ProviderRegistry`
* Image preprocessing controls and `FallbackOcrProvider` composition
* Unit/API testing and live verification checklist

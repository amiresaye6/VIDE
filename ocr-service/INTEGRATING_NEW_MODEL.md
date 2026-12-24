# Integrating a New OCR Model into `ocr-service`

This guide explains every step, contract, configuration hook, and edge case required to integrate a new OCR engine or model (e.g., Tesseract, Surya, TrOCR, Kraken, Hugging Face transformers, ONNX, or a Vision-LLM) into `ocr-service`.

Because `ocr-service` uses the **Port / Adapter** (`OcrProvider`), **Registry / Factory** (`ProviderRegistry`), and **Decorator / Strategy** (`FallbackOcrProvider`) patterns, adding a new model requires **zero changes** to FastAPI routes, VIDE, or any external caller.

---

## 1. Architecture & Request Lifecycle

Every OCR call follows this exact pipeline:

1. **HTTP Entrypoint** (`app/main.py`):
   * `POST /ocr` (multipart image upload) or `POST /ocr/base64` (JSON with base64 image).
   * Validates `Authorization: Bearer <OCR_API_KEY>` when `OCR_API_KEY` is configured.
   * Decodes the image into a `PIL.Image.Image` in `"RGB"` mode.
2. **Provider Resolution** (`app/registry.py`):
   * `ProviderRegistry.get(req.provider)` resolves `req.provider` (or `default_provider` if omitted).
   * Lazily instantiates the adapter on first use and checks `provider.is_available()`.
   * Returns HTTP `400` if unknown provider, or HTTP `503` if unavailable.
3. **Preprocessing** (`app/preprocessing.py`):
   * Applies `preprocess_image(pil_img, req.preprocess)`:
     * Converts to RGB
     * Optional grayscale (`grayscale=True`)
     * Optional autocontrast (`normalize_contrast=True`)
     * Proportional upscaling if `height < min_height` (default `64px`, Lanczos)
     * White border padding (`pad_px=8` default) to prevent edge character clipping
4. **Adapter Execution** (`app/providers/<your_adapter>.py`):
   * Calls `provider.recognize(prepared_image, request)`.
   * Adapter translates canonical `OcrRequest` -> engine inputs, executes inference, and maps engine outputs -> canonical `OcrResult`.
5. **JSON Response**:
   * Serializes `OcrResult` (including backward-compatible fields `text`, `confidence`, `durationMs`, `lang`, `engine` plus `provider`, `model`, `lines`, `meta`).

---

## 2. The `OcrProvider` Contract (`app/providers/base.py`)

Every model adapter **must** subclass `OcrProvider` (`app/providers/base.py`).

### Class Attributes

| Attribute | Type | Purpose |
| --- | --- | --- |
| `provider_id` | `str` | Default identifier (e.g. `"tesseract"`). Note: `ProviderRegistry` uses the registered key as `ProviderInfo.id` in `/providers` and `/health`. |
| `display_name` | `str` | Human-readable name shown in `/providers` and UI diagnostics. |
| `supports_handwriting` | `bool` | Whether the model reliably supports handwritten text (`True` / `False`). |
| `supported_languages` | `tuple[str, ...]` | Supported language codes/hints (e.g. `("ara", "eng", "ara+eng", "auto")`). |

### Required Methods

#### 1. `is_available(self) -> tuple[bool, Optional[str]]`
* **Purpose**: Report whether the provider can run in the current environment.
* **Rules**:
  * **Must be fast** — called on every `GET /health` and `GET /providers`.
  * **Never** download weights, run inference, or raise unhandled exceptions here.
  * Check imports (e.g., `import pytesseract`), binaries (`shutil.which("tesseract")`), required env vars, or model files on disk.
  * Return `(True, None)` if ready, or `(False, "clear human-readable reason")` if not.

#### 2. `loaded_models(self) -> list[str]`
* **Purpose**: Report which models/languages are currently loaded in memory.
* **Return**: List of short identifier strings (e.g., `["ara+eng"]` or `["trocr-base-ar"]`).

#### 3. `warmup(self, lang: str = "ar", options: Optional[dict[str, Any]] = None) -> dict[str, Any]`
* **Purpose**: Pre-load model weights into memory (called by `POST /warmup` and `POST /warmup/json`).
* **Rules**:
  * Load/initialize the model for `lang` (using `options` if applicable).
  * Raise `ProviderUnavailableError` if initialization fails.
  * Return a JSON-serializable status dict, e.g. `{"status": "ready", "provider": self.provider_id, "lang": lang}`.

#### 4. `recognize(self, image: Image.Image, request: OcrRequest) -> OcrResult`
* **Purpose**: Perform OCR on a cropped or full image and return a canonical `OcrResult`.
* **Inputs**:
  * `image`: `PIL.Image.Image` already converted to `"RGB"` (and preprocessed according to `request.preprocess`).
  * `request`: `OcrRequest` instance (see Section 3).
* **Rules**:
  * Measure execution time with `time.perf_counter()` and set `durationMs`.
  * Return an `OcrResult` instance.
  * Raise `ProviderUnavailableError` if the underlying runtime/endpoint cannot execute.
  * **Encoding / Arabic RTL rule**: Always return text in **logical UTF-8 character order** (standard Unicode strings). Do **not** apply visual BiDi reordering (`python-bidi` / `arabic-reshaper`), because web browsers, databases, and Excel expect logical Unicode order.

### Provided Helper

* `OcrProvider.normalize_lang(lang_hint: str) -> str`:
  * Maps `"eng"` / `"en"` -> `"en"`
  * Maps `"auto"` -> `"auto"`
  * Maps `"ara"` / `"ar"` / `"ara+eng"` / anything else -> `"ar"`
  * Your adapter may use `normalize_lang()` or inspect `request.lang` directly (for example, Tesseract needs `"ara+eng"`, while PaddleOCR needs `"ar"` or `"en"`).

---

## 3. Canonical Schemas (`app/schemas.py`)

### Input: `OcrRequest`

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `lang` | `str` | `"ara+eng"` | Language hint (`"ara"`, `"eng"`, `"ara+eng"`, `"ar"`, `"en"`, `"auto"`). |
| `provider` | `Optional[str]` | `None` | Requested registry key override; `None` uses server default. |
| `mode` | `"printed" \| "handwriting" \| "auto"` | `"auto"` | Hint your adapter can use to pick a prompt, model variant, or post-processing. |
| `preprocess` | `PreprocessOptions` | `enabled=True, pad_px=8, min_height=64, grayscale=False, normalize_contrast=False` | Preprocessing parameters already applied before `recognize()` is called. |
| `options` | `dict[str, Any]` | `{}` | Free-form per-request overrides specific to your adapter (e.g. `{"model": "...", "beam_size": 5}`). |

### Output: `OcrResult` and `OcrLine`

```python
class OcrLine(BaseModel):
    text: str
    confidence: Optional[float] = None          # 0.0..1.0 if available, else None
    bbox: Optional[list[list[float]]] = None    # Optional polygon [[x1, y1], [x2, y2], ...]

class OcrResult(BaseModel):
    text: str                                   # Final joined text (trimmed)
    lines: list[OcrLine] = []                   # Line-level breakdown
    confidence: Optional[float] = None          # Average confidence (0.0..1.0) or None
    durationMs: int = 0                         # Inference latency in milliseconds
    lang: str                                   # Normalized language used
    provider: str                               # Adapter provider_id (or registered id)
    model: Optional[str] = None                 # Specific model/checkpoint identifier
    engine: str                                 # Legacy alias (usually same as provider_id)
    meta: dict[str, Any] = {}                   # Optional debug/diagnostic metadata
```

> **Important note on `confidence` for `FallbackOcrProvider`:**
> If your model does **not** produce calibrated probabilities in `[0.0, 1.0]`, set `confidence=None` (do **not** hardcode `0.0`). `FallbackOcrProvider` triggers fallback when `result.text` is empty OR `result.confidence is not None and result.confidence < min_confidence`.

---

## 4. Step-by-Step Walkthrough (Complete Example)

Below is a complete, production-ready walkthrough for adding a new adapter (using a generic local model/engine called `ExampleModel` as a template).

### Step 1: Create `app/providers/<name>_adapter.py`

Create `ocr-service/app/providers/example_adapter.py`:

```python
from __future__ import annotations

import threading
import time
from typing import Any, Optional

from PIL import Image

from ..config import Settings
from ..schemas import OcrLine, OcrRequest, OcrResult
from .base import OcrProvider, ProviderUnavailableError


class ExampleModelProvider(OcrProvider):
    """Adapter for ExampleModel OCR."""

    provider_id = "example"
    display_name = "Example OCR Model"
    supports_handwriting = True
    supported_languages = ("ara", "eng", "ara+eng", "auto")

    def __init__(
        self,
        settings: Settings,
        provider_id: str = "example",
        model_name: Optional[str] = None,
    ) -> None:
        self.provider_id = provider_id
        self.settings = settings
        self.default_model = model_name or settings.example_model_name
        self._models: dict[str, Any] = {}
        self._lock = threading.Lock()

    def is_available(self) -> tuple[bool, Optional[str]]:
        # Check dependencies / local model directory WITHOUT downloading weights
        try:
            import some_ocr_lib  # noqa: F401
        except Exception as exc:
            return False, f"some_ocr_lib not installed: {exc}"

        return True, None

    def loaded_models(self) -> list[str]:
        return list(self._models.keys())

    def _get_model(self, model_name: str) -> Any:
        with self._lock:
            if model_name in self._models:
                return self._models[model_name]

            try:
                import some_ocr_lib
            except Exception as exc:
                raise ProviderUnavailableError(f"Failed to import some_ocr_lib: {exc}") from exc

            try:
                # Cache weights inside self.settings.models_dir for offline portability
                model_dir = self.settings.models_dir / "example"
                model_dir.mkdir(parents=True, exist_ok=True)
                instance = some_ocr_lib.load_model(
                    model_name,
                    cache_dir=str(model_dir),
                )
            except Exception as exc:
                raise ProviderUnavailableError(f"Failed to load {model_name}: {exc}") from exc

            self._models[model_name] = instance
            return instance

    def warmup(
        self, lang: str = "ar", options: Optional[dict[str, Any]] = None
    ) -> dict[str, Any]:
        model_name = str((options or {}).get("model") or self.default_model)
        self._get_model(model_name)
        return {
            "status": "ready",
            "provider": self.provider_id,
            "lang": self.normalize_lang(lang),
            "model": model_name,
        }

    def recognize(self, image: Image.Image, request: OcrRequest) -> OcrResult:
        started = time.perf_counter()
        model_name = str(request.options.get("model") or self.default_model)
        model = self._get_model(model_name)

        # Call your model/library here using `image` (PIL RGB), `request.lang`, `request.mode`
        # Example raw output: [("extracted line", 0.94, [[0, 0], [100, 0], [100, 20], [0, 20]])]
        raw_items = model.predict(image, lang=request.lang)

        lines: list[OcrLine] = []
        scores: list[float] = []
        for text_val, conf, poly in raw_items:
            cleaned = str(text_val).strip()
            if not cleaned:
                continue
            score = float(conf) if conf is not None else None
            if score is not None:
                scores.append(score)
            lines.append(OcrLine(text=cleaned, confidence=score, bbox=poly))

        joined_text = " ".join(l.text for l in lines).strip()
        avg_conf = round(sum(scores) / len(scores), 4) if scores else None
        duration_ms = int((time.perf_counter() - started) * 1000)

        return OcrResult(
            text=joined_text,
            lines=lines,
            confidence=avg_conf,
            durationMs=duration_ms,
            lang=self.normalize_lang(request.lang),
            provider=self.provider_id,
            model=model_name,
            engine=self.provider_id,
            meta={"mode": request.mode},
        )
```

> **Concurrency note:** FastAPI executes sync route handlers (`def recognize_multipart` / `_run_ocr`) in a threadpool, while `recognize_multipart` itself is `async def` (because it `await image.read()`) and then calls sync `_run_ocr`. Always guard lazy model initialization with `threading.Lock()` as shown above.

---

### Step 2: Add Configuration Settings (`app/config.py` and `.env.example`)

If your model needs environment configuration (weights path, model name, GPU/CPU flag, API URL, timeout):

1. Add fields to `Settings` in `ocr-service/app/config.py` and populate them inside `Settings.from_env()`:
   ```python
   # Inside Settings dataclass:
   example_model_name: str = "example-ar-v1"

   # Inside Settings.from_env():
   example_model_name=os.environ.get("OCR_EXAMPLE_MODEL", "example-ar-v1").strip(),
   ```
2. Document the new environment variables in `ocr-service/.env.example`.

---

### Step 3: Export and Register in `ProviderRegistry`

1. Export the class in `ocr-service/app/providers/__init__.py`:
   ```python
   from .example_adapter import ExampleModelProvider
   ```
2. Register it inside `build_default_registry(settings: Settings)` in `ocr-service/app/registry.py`:
   ```python
   registry.register("example", lambda: ExampleModelProvider(settings))
   ```

#### Registering Multiple Variants of One Adapter

Because `ProviderRegistry.register(key, factory)` keys providers by `key` and `list_providers()` binds `info.id = pid`, you can register multiple presets of the same adapter class:

```python
registry.register(
    "vlm-fast",
    lambda: VlmHttpOcrProvider(settings),  # or pass custom model/provider_id
)
registry.register(
    "example-handwriting",
    lambda: ExampleModelProvider(settings, provider_id="example-handwriting", model_name="hw-large"),
)
```

Any caller can then switch between them per request with `provider=example-handwriting` or set `OCR_DEFAULT_PROVIDER=example-handwriting`.

---

### Step 4: Dependencies & Offline Weight Caching

1. Add Python dependencies to `ocr-service/requirements.txt` (or note optional extras if heavy, e.g. `transformers`, `torch`, `pytesseract`).
2. Keep all cached model weights inside `settings.models_dir` (`OCR_MODELS_DIR`) so the service remains self-contained and offline-portable:
   * **Hugging Face / Transformers**: pass `cache_dir=str(self.settings.models_dir / "hf")` or set `HF_HOME` / `HF_HUB_OFFLINE=1` when air-gapped.
   * **PyTorch Hub**: set `TORCH_HOME` inside `self.settings.models_dir`.
   * **PaddleOCR**: already configured via `PADDLE_HOME`, `PADDLEOCR_HOME`, `PADDLE_PDX_CACHE_HOME` in `app/config.py`.
3. Update `scripts/check-and-setup.ps1` if you want automated pre-caching during initial Windows setup.

---

### Step 5: Preprocessing Control (`app/preprocessing.py`)

By default, `app/main.py` runs `preprocess_image()` before `provider.recognize()` with:
* `enabled = settings.enable_preprocessing` (`True` by default)
* `pad_px = 8` (adds an 8px white margin around cropped selections)
* `min_height = 64` (upscales tiny crops under 64px height using Lanczos)
* `grayscale = False`
* `normalize_contrast = False`

**Customizing per request:** Callers can pass `preprocess` JSON:
```json
{
  "enabled": true,
  "pad_px": 16,
  "min_height": 120,
  "grayscale": true,
  "normalize_contrast": true
}
```
Or disable default preprocessing (`{"enabled": false}`) if a model (such as a VLM trained on natural colors/crops) prefers raw pixels.

**Model-specific preprocessing:** If your model requires grayscale, binarization, fixed input height (e.g. `32px` or `384x384`), or normalization tensors, perform that conversion **inside your adapter's `recognize()`** rather than modifying shared `preprocessing.py` so other providers remain unaffected.

---

### Step 6: Configuring Automatic Fallback (`FallbackOcrProvider`)

You can combine a fast printed-text model (primary) with a high-accuracy handwriting model (secondary) with zero code changes via `.env`:

```env
OCR_DEFAULT_PROVIDER=paddle
OCR_FALLBACK_PROVIDER=example
OCR_FALLBACK_MIN_CONFIDENCE=0.60
```

When `OCR_FALLBACK_PROVIDER` is set:
1. `build_default_registry()` registers a composite `"fallback"` provider and sets it as the default.
2. Each request runs the primary provider first.
3. If `text` is empty or `confidence < 0.60`, it automatically runs the secondary provider and populates `meta.fallbackUsed = true`, `meta.primaryProvider`, and `meta.primaryConfidence`.
4. Callers can still target either provider directly by passing `provider=paddle` or `provider=example`.

---

### Step 7: Writing Automated Tests (`ocr-service/tests/`)

Always add tests using `unittest` (and `fastapi.testclient.TestClient`) so your adapter can be verified without requiring live external downloads in CI:

```python
import unittest
from PIL import Image
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.providers.example_adapter import ExampleModelProvider
from app.registry import ProviderRegistry
from app.schemas import OcrRequest


class ExampleAdapterTests(unittest.TestCase):
    def test_recognize_returns_canonical_result(self):
        settings = Settings()
        adapter = ExampleModelProvider(settings)
        # Mock internal heavy model loader on adapter._get_model for fast unit testing
        # Assert OcrResult fields: text, lines, confidence, durationMs, provider, model
        ...

    def test_registered_in_api(self):
        reg = ProviderRegistry(default_provider="example")
        reg.register("example", ExampleModelProvider(Settings()))
        client = TestClient(create_app(Settings(default_provider="example"), reg))
        res = client.get("/providers")
        self.assertEqual(res.status_code, 200)
```

Run the Python test suite from the workspace root:

```powershell
ocr-service\.venv\Scripts\python.exe -m unittest discover -s ocr-service\tests -v
```

---

### Step 8: Verifying Live HTTP Endpoints & Using with VIDE or External Systems

1. **Start `ocr-service` standalone:**
   ```powershell
   cd ocr-service
   .venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
   ```
2. **Verify registration:**
   ```bash
   curl http://127.0.0.1:8001/providers
   ```
3. **Warm up & test via multipart upload:**
   ```bash
   curl -X POST http://127.0.0.1:8001/warmup -F "lang=ara+eng" -F "provider=example"
   curl -X POST http://127.0.0.1:8001/ocr \
     -F "image=@sample.png" \
     -F "lang=ara+eng" \
     -F "provider=example" \
     -F "mode=handwriting"
   ```
4. **Test via JSON/Base64 (for external systems):**
   ```bash
   curl -X POST http://127.0.0.1:8001/ocr/base64 \
     -H "Content-Type: application/json" \
     -d '{"image_base64":"<BASE64_PNG>","lang":"ara+eng","provider":"example"}'
   ```
5. **Use as VIDE's active provider:**
   * Either set `OCR_DEFAULT_PROVIDER=example` in `ocr-service/.env` (works for all clients including VIDE), **or**
   * Set `OCR_PROVIDER=example` in VIDE's root `.env` (`server/config.js` forwards it automatically on every `/ocr` and `/warmup` call).
   * VIDE's `TopNav` and `SystemStatusPage` automatically read `providers` and `defaultProvider` from `/api/health`.

---

## 5. Quick Integration Checklist

- [ ] Subclassed `OcrProvider` in `ocr-service/app/providers/<name>_adapter.py`
- [ ] Implemented fast, non-downloading `is_available()`
- [ ] Implemented thread-safe lazy model loading (`threading.Lock`)
- [ ] Cached weights inside `settings.models_dir` for offline operation
- [ ] Returned canonical `OcrResult` with logical UTF-8 text (no visual BiDi reversal) and `confidence=None` if uncalibrated
- [ ] Exported adapter in `app/providers/__init__.py` and registered in `app/registry.py`
- [ ] Added any new env settings to `app/config.py` and `.env.example`
- [ ] Added unit + `TestClient` tests in `ocr-service/tests/` and verified all tests pass
- [ ] Tested live `GET /providers`, `POST /warmup`, and `POST /ocr`

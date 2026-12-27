from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_local_env(env_path: Path) -> None:
    """Load key=value pairs from a local .env file without overriding existing env vars."""
    if not env_path.is_file():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val
    except OSError:
        pass


def _parse_bool(val: str | None, default: bool = False) -> bool:
    if val is None:
        return default
    return val.strip().lower() in ("1", "true", "yes", "on")


@dataclass
class Settings:
    host: str = "127.0.0.1"
    port: int = 8001
    models_dir: Path = field(default_factory=lambda: (BASE_DIR / "models").resolve())
    default_provider: str = "paddle"
    fallback_provider: str = ""
    fallback_min_confidence: float = 0.55
    api_key: str = ""
    cors_origins: list[str] = field(default_factory=lambda: ["*"])
    enable_preprocessing: bool = True
    offline_only: bool = True
    vlm_base_url: str = "http://127.0.0.1:11434/v1"
    vlm_api_key: str = ""
    vlm_model: str = "qwen2.5vl:3b"
    vlm_timeout_sec: float = 45.0
    nuqta_model_name: str = "SalahALHaismawi/Nuqta-Arabic-OCR-0.8B"
    nuqta_base_url: Optional[str] = None
    nuqta_timeout_seconds: float = 60.0
    nuqta_device: str = "auto"
    nuqta_max_new_tokens: int = 512
    queue_backend: str = "sqlite"
    queue_workers: int = 1
    queue_max_size: int = 100
    queue_db_path: Path = field(default_factory=lambda: (BASE_DIR / "data" / "ocr_queue.db").resolve())
    job_ttl_seconds: int = 600
    sync_wait_timeout_sec: float = 120.0
    redis_url: str = ""

    @classmethod
    def from_env(cls) -> "Settings":
        _load_local_env(BASE_DIR / ".env")

        models_raw = os.environ.get("OCR_MODELS_DIR", str(BASE_DIR / "models"))
        models_dir = Path(models_raw)
        if not models_dir.is_absolute():
            models_dir = (BASE_DIR / models_dir).resolve()
        else:
            models_dir = models_dir.resolve()
        models_dir.mkdir(parents=True, exist_ok=True)

        offline_only = _parse_bool(os.environ.get("OCR_OFFLINE_ONLY"), default=True)

        # Keep Paddle/PaddleOCR/PaddleX caches self-contained inside models_dir
        os.environ.setdefault("PADDLE_HOME", str(models_dir))
        os.environ.setdefault("PADDLEOCR_HOME", str(models_dir))
        os.environ.setdefault("PADDLE_PDX_CACHE_HOME", str(models_dir))
        os.environ.setdefault("DISABLE_MODEL_SOURCE_CHECK", "True")
        os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")

        # Keep HuggingFace / Transformers caches inside models_dir/nuqta and enforce offline mode
        nuqta_cache_dir = (models_dir / "nuqta").resolve()
        os.environ.setdefault("HF_HOME", str(nuqta_cache_dir))
        os.environ.setdefault("HF_HUB_CACHE", str(nuqta_cache_dir))
        os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
        os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
        if offline_only:
            os.environ["HF_HUB_OFFLINE"] = "1"
            os.environ["TRANSFORMERS_OFFLINE"] = "1"

        raw_origins = os.environ.get("OCR_CORS_ORIGINS", "*").strip()
        cors_origins = [o.strip() for o in raw_origins.split(",") if o.strip()] or ["*"]

        default_provider = (
            os.environ.get("OCR_DEFAULT_PROVIDER")
            or os.environ.get("OCR_ENGINE")
            or "paddle"
        ).strip().lower()

        nuqta_base_raw = os.environ.get("OCR_NUQTA_BASE_URL", "").strip()

        queue_db_raw = os.environ.get("OCR_QUEUE_DB_PATH", str(BASE_DIR / "data" / "ocr_queue.db"))
        queue_db_path = Path(queue_db_raw)
        if not queue_db_path.is_absolute():
            queue_db_path = (BASE_DIR / queue_db_path).resolve()
        else:
            queue_db_path = queue_db_path.resolve()
        queue_db_path.parent.mkdir(parents=True, exist_ok=True)

        return cls(
            host=os.environ.get("OCR_HOST", "127.0.0.1").strip(),
            port=int(os.environ.get("OCR_PORT", "8001")),
            models_dir=models_dir,
            default_provider=default_provider,
            fallback_provider=os.environ.get("OCR_FALLBACK_PROVIDER", "").strip().lower(),
            fallback_min_confidence=float(os.environ.get("OCR_FALLBACK_MIN_CONFIDENCE", "0.55")),
            api_key=os.environ.get("OCR_API_KEY", "").strip(),
            cors_origins=cors_origins,
            enable_preprocessing=_parse_bool(
                os.environ.get("OCR_ENABLE_PREPROCESSING"), default=True
            ),
            offline_only=offline_only,
            vlm_base_url=os.environ.get(
                "OCR_VLM_BASE_URL", "http://127.0.0.1:11434/v1"
            ).strip(),
            vlm_api_key=os.environ.get("OCR_VLM_API_KEY", "").strip(),
            vlm_model=os.environ.get("OCR_VLM_MODEL", "qwen2.5vl:3b").strip(),
            vlm_timeout_sec=float(os.environ.get("OCR_VLM_TIMEOUT_SEC", "45.0")),
            nuqta_model_name=os.environ.get(
                "OCR_NUQTA_MODEL", "SalahALHaismawi/Nuqta-Arabic-OCR-0.8B"
            ).strip(),
            nuqta_base_url=nuqta_base_raw or None,
            nuqta_timeout_seconds=float(os.environ.get("OCR_NUQTA_TIMEOUT", "60.0")),
            nuqta_device=os.environ.get("OCR_NUQTA_DEVICE", "auto").strip().lower(),
            nuqta_max_new_tokens=int(os.environ.get("OCR_NUQTA_MAX_NEW_TOKENS", "512")),
            queue_backend=os.environ.get("OCR_QUEUE_BACKEND", "sqlite").strip().lower() or "sqlite",
            queue_workers=max(1, int(os.environ.get("OCR_QUEUE_WORKERS", "1"))),
            queue_max_size=max(1, int(os.environ.get("OCR_QUEUE_MAX_SIZE", "100"))),
            queue_db_path=queue_db_path,
            job_ttl_seconds=max(30, int(os.environ.get("OCR_JOB_TTL_SECONDS", "600"))),
            sync_wait_timeout_sec=max(5.0, float(os.environ.get("OCR_SYNC_WAIT_TIMEOUT_SEC", "120.0"))),
            redis_url=os.environ.get("OCR_REDIS_URL", "").strip(),
        )

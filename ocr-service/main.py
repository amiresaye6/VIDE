"""Backward-compatible entrypoint shim for ocr-service."""

from app.config import Settings
from app.main import app  # noqa: F401


def get_engine(lang_code: str = "ar"):
    """Preserve compatibility with scripts/check-and-setup.ps1 model pre-caching."""
    paddle_provider = app.state.registry.get("paddle")
    return paddle_provider.get_engine(lang_code)


if __name__ == "__main__":
    import uvicorn

    cfg = getattr(app.state, "settings", None) or Settings.from_env()
    uvicorn.run(app, host=cfg.host, port=cfg.port, log_level="info")

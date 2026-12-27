from __future__ import annotations

import time
from typing import Any, Optional

from PIL import Image

from ..schemas import OcrLine, OcrRequest, OcrResult
from .base import OcrProvider


class MockOcrProvider(OcrProvider):
    """Deterministic in-memory OCR adapter for tests and integration dry-runs."""

    provider_id = "mock"
    display_name = "Mock OCR"
    supports_handwriting = True
    supported_languages = ("ara", "eng", "ara+eng", "auto")

    def __init__(
        self,
        default_text: str = "MOCK_OCR_TEXT",
        default_confidence: float = 0.99,
        provider_id: str = "mock",
    ) -> None:
        self.provider_id = provider_id
        self.default_text = default_text
        self.default_confidence = default_confidence
        self.warmed_langs: list[str] = []

    def is_available(self) -> tuple[bool, Optional[str]]:
        return True, None

    def loaded_models(self) -> list[str]:
        return list(self.warmed_langs)

    def warmup(
        self, lang: str = "ar", options: Optional[dict[str, Any]] = None
    ) -> dict[str, Any]:
        code = self.normalize_lang(lang)
        if code not in self.warmed_langs:
            self.warmed_langs.append(code)
        return {"status": "ready", "provider": self.provider_id, "lang": code}

    def recognize(self, image: Image.Image, request: OcrRequest) -> OcrResult:
        started = time.perf_counter()
        text = str(request.options.get("mock_text", self.default_text))
        conf_raw = request.options.get("mock_confidence", self.default_confidence)
        conf = float(conf_raw) if conf_raw is not None else None
        duration_ms = int((time.perf_counter() - started) * 1000)

        lines = [OcrLine(text=text, confidence=conf)] if text.strip() else []
        return OcrResult(
            text=text,
            lines=lines,
            confidence=conf,
            durationMs=duration_ms,
            lang=self.normalize_lang(request.lang),
            provider=self.provider_id,
            model="mock-v1",
            engine=self.provider_id,
            meta={"imageSize": [image.width, image.height], "mode": request.mode},
        )

from __future__ import annotations

from typing import Any, Optional

from PIL import Image

from ..schemas import OcrRequest, OcrResult
from .base import OcrProvider


class FallbackOcrProvider(OcrProvider):
    """Composite strategy: run primary provider first and fall back to secondary on low confidence/empty text."""

    provider_id = "fallback"
    display_name = "Composite Fallback OCR"

    def __init__(
        self,
        primary: OcrProvider,
        secondary: OcrProvider,
        min_confidence: float = 0.55,
    ) -> None:
        self.primary = primary
        self.secondary = secondary
        self.min_confidence = min_confidence
        self.supports_handwriting = primary.supports_handwriting or secondary.supports_handwriting
        merged_langs = list(dict.fromkeys([*primary.supported_languages, *secondary.supported_languages]))
        self.supported_languages = tuple(merged_langs)

    def is_available(self) -> tuple[bool, Optional[str]]:
        p_ok, p_err = self.primary.is_available()
        s_ok, s_err = self.secondary.is_available()
        if p_ok or s_ok:
            return True, None
        return False, f"Primary ({p_err}); Secondary ({s_err})"

    def loaded_models(self) -> list[str]:
        return [*self.primary.loaded_models(), *self.secondary.loaded_models()]

    def warmup(
        self, lang: str = "ar", options: Optional[dict[str, Any]] = None
    ) -> dict[str, Any]:
        results: dict[str, Any] = {"provider": self.provider_id, "lang": lang}
        p_ok, _ = self.primary.is_available()
        s_ok, _ = self.secondary.is_available()
        if p_ok:
            results["primary"] = self.primary.warmup(lang, options=options)
        if s_ok:
            results["secondary"] = self.secondary.warmup(lang, options=options)
        return results

    def _needs_fallback(self, result: OcrResult) -> bool:
        if not result.text.strip():
            return True
        if result.confidence is not None and result.confidence < self.min_confidence:
            return True
        return False

    def recognize(self, image: Image.Image, request: OcrRequest) -> OcrResult:
        primary_res = self.primary.recognize(image, request)
        if not self._needs_fallback(primary_res):
            return primary_res

        sec_ok, _ = self.secondary.is_available()
        if not sec_ok:
            return primary_res

        try:
            sec_res = self.secondary.recognize(image, request)
        except Exception as exc:
            primary_res.meta["fallbackAttempted"] = True
            primary_res.meta["fallbackError"] = str(exc)
            return primary_res

        if sec_res.text.strip():
            sec_res.meta.update(
                {
                    "fallbackUsed": True,
                    "primaryProvider": primary_res.provider,
                    "primaryConfidence": primary_res.confidence,
                    "primaryText": primary_res.text,
                }
            )
            return sec_res

        return primary_res

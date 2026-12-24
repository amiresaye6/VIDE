from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Optional

from PIL import Image

from ..schemas import OcrRequest, OcrResult, ProviderInfo


class ProviderUnavailableError(RuntimeError):
    """Raised when a requested OCR provider cannot be initialized or reached."""


class OcrProvider(ABC):
    """Port / abstract interface that all OCR model adapters must implement."""

    provider_id: str = "base"
    display_name: str = "Base OCR Provider"
    supports_handwriting: bool = False
    supported_languages: tuple[str, ...] = ("ara", "eng", "ara+eng")

    @staticmethod
    def normalize_lang(lang_hint: str) -> str:
        hint = (lang_hint or "ara+eng").lower().strip()
        if hint in ("eng", "en"):
            return "en"
        if hint == "auto":
            return "auto"
        return "ar"

    @abstractmethod
    def is_available(self) -> tuple[bool, Optional[str]]:
        """Return (available, error_reason) without triggering heavy weight downloads."""

    @abstractmethod
    def loaded_models(self) -> list[str]:
        """Return identifiers of models currently loaded in memory."""

    @abstractmethod
    def warmup(
        self, lang: str = "ar", options: Optional[dict[str, Any]] = None
    ) -> dict[str, Any]:
        """Pre-load weights into memory for faster subsequent inference."""

    @abstractmethod
    def recognize(self, image: Image.Image, request: OcrRequest) -> OcrResult:
        """Run OCR on a PIL RGB image and return canonical OcrResult."""

    def info(self, is_default: bool = False) -> ProviderInfo:
        available, err = self.is_available()
        return ProviderInfo(
            id=self.provider_id,
            name=self.display_name,
            available=available,
            isDefault=is_default,
            supportsHandwriting=self.supports_handwriting,
            languages=list(self.supported_languages),
            loadedModels=self.loaded_models(),
            error=err,
        )

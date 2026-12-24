from __future__ import annotations

from collections.abc import Callable
from typing import Optional

from .config import Settings
from .providers import (
    FallbackOcrProvider,
    MockOcrProvider,
    NuqtaOcrProvider,
    OcrProvider,
    PaddleOcrProvider,
    ProviderUnavailableError,
    VlmHttpOcrProvider,
)
from .schemas import ProviderInfo


class ProviderNotFoundError(KeyError):
    """Raised when a requested provider ID is not registered."""


class ProviderRegistry:
    """Registry & lazy factory for interchangeable OCR provider adapters."""

    def __init__(self, default_provider: str = "paddle") -> None:
        self._factories: dict[str, Callable[[], OcrProvider]] = {}
        self._instances: dict[str, OcrProvider] = {}
        self.default_provider = default_provider

    def register(
        self,
        provider_id: str,
        factory: Callable[[], OcrProvider] | OcrProvider,
    ) -> None:
        key = provider_id.strip().lower()
        if isinstance(factory, OcrProvider):
            self._instances[key] = factory
            self._factories[key] = lambda inst=factory: inst
        else:
            self._factories[key] = factory
            self._instances.pop(key, None)

    def has(self, provider_id: str) -> bool:
        return provider_id.strip().lower() in self._factories

    def get(self, provider_id: Optional[str] = None) -> OcrProvider:
        key = (provider_id or self.default_provider).strip().lower()
        if key not in self._factories:
            available = ", ".join(sorted(self._factories.keys()))
            raise ProviderNotFoundError(
                f"Unknown OCR provider '{key}'. Registered providers: [{available}]"
            )
        if key not in self._instances:
            self._instances[key] = self._factories[key]()
        ok, err = self._instances[key].is_available()
        if not ok:
            raise ProviderUnavailableError(err or f"OCR provider '{key}' is unavailable")
        return self._instances[key]

    def get_unchecked(self, provider_id: Optional[str] = None) -> OcrProvider:
        key = (provider_id or self.default_provider).strip().lower()
        if key not in self._factories:
            available = ", ".join(sorted(self._factories.keys()))
            raise ProviderNotFoundError(
                f"Unknown OCR provider '{key}'. Registered providers: [{available}]"
            )
        if key not in self._instances:
            self._instances[key] = self._factories[key]()
        return self._instances[key]

    def list_providers(self) -> list[ProviderInfo]:
        infos: list[ProviderInfo] = []
        for pid in self._factories:
            inst = self.get_unchecked(pid)
            info = inst.info(is_default=(pid == self.default_provider))
            info.id = pid
            infos.append(info)
        return infos

    def loaded_languages(self) -> list[str]:
        langs: list[str] = []
        for inst in self._instances.values():
            for model in inst.loaded_models():
                if model not in langs:
                    langs.append(model)
        return langs


def build_default_registry(settings: Settings) -> ProviderRegistry:
    registry = ProviderRegistry(default_provider=settings.default_provider)
    registry.register("paddle", lambda: PaddleOcrProvider(settings))
    registry.register("nuqta", lambda: NuqtaOcrProvider(settings))
    registry.register("vlm", lambda: VlmHttpOcrProvider(settings))
    registry.register("mock", lambda: MockOcrProvider())

    if settings.fallback_provider and settings.fallback_provider != settings.default_provider:
        primary_id = settings.default_provider
        secondary_id = settings.fallback_provider
        if registry.has(primary_id) and registry.has(secondary_id):
            registry.register(
                "fallback",
                lambda: FallbackOcrProvider(
                    primary=registry.get_unchecked(primary_id),
                    secondary=registry.get_unchecked(secondary_id),
                    min_confidence=settings.fallback_min_confidence,
                ),
            )
            registry.default_provider = "fallback"

    return registry

import sys
import unittest
from pathlib import Path

from PIL import Image

SERVICE_ROOT = Path(__file__).resolve().parent.parent
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.preprocessing import preprocess_image  # noqa: E402
from app.providers.base import OcrProvider, ProviderUnavailableError  # noqa: E402
from app.providers.fallback_adapter import FallbackOcrProvider  # noqa: E402
from app.providers.mock_adapter import MockOcrProvider  # noqa: E402
from app.registry import ProviderNotFoundError, ProviderRegistry  # noqa: E402
from app.schemas import OcrRequest, OcrResult, PreprocessOptions  # noqa: E402


class UnavailableDummyProvider(OcrProvider):
    provider_id = "unavailable"
    display_name = "Unavailable"

    def is_available(self):
        return False, "Missing weights"

    def loaded_models(self):
        return []

    def warmup(self, lang="ar", options=None):
        raise ProviderUnavailableError("Unavailable")

    def recognize(self, image, request):
        raise ProviderUnavailableError("Unavailable")


class CustomSwapProvider(OcrProvider):
    provider_id = "custom"
    display_name = "Custom"
    supports_handwriting = True

    def is_available(self):
        return True, None

    def loaded_models(self):
        return ["custom-v1"]

    def warmup(self, lang="ar", options=None):
        return {"status": "ready", "provider": self.provider_id, "lang": lang}

    def recognize(self, image, request):
        return OcrResult(
            text="CUSTOM_RESULT",
            confidence=0.95,
            durationMs=1,
            lang="ar",
            provider=self.provider_id,
            model="custom-v1",
            engine=self.provider_id,
        )


class RegistryAndFallbackTests(unittest.TestCase):
    def test_registry_default_override_and_errors(self):
        reg = ProviderRegistry(default_provider="mock")
        reg.register("mock", MockOcrProvider(default_text="PRIMARY"))
        reg.register("custom", lambda: CustomSwapProvider())
        reg.register("broken", lambda: UnavailableDummyProvider())

        self.assertEqual(reg.get().provider_id, "mock")
        self.assertEqual(reg.get("custom").provider_id, "custom")

        with self.assertRaises(ProviderNotFoundError):
            reg.get("nonexistent")

        with self.assertRaises(ProviderUnavailableError):
            reg.get("broken")

        infos = {p.id: p for p in reg.list_providers()}
        self.assertTrue(infos["mock"].isDefault)
        self.assertFalse(infos["broken"].available)
        self.assertEqual(infos["broken"].error, "Missing weights")

    def test_fallback_triggers_on_low_confidence_or_empty(self):
        primary = MockOcrProvider(default_text="WEAK", default_confidence=0.2)
        secondary = CustomSwapProvider()
        composite = FallbackOcrProvider(primary=primary, secondary=secondary, min_confidence=0.6)

        img = Image.new("RGB", (64, 24), color=(255, 255, 255))
        res = composite.recognize(img, OcrRequest(lang="ara+eng"))
        self.assertEqual(res.text, "CUSTOM_RESULT")
        self.assertTrue(res.meta.get("fallbackUsed"))
        self.assertEqual(res.meta.get("primaryProvider"), "mock")

    def test_fallback_keeps_primary_when_confident(self):
        primary = MockOcrProvider(default_text="STRONG", default_confidence=0.92)
        secondary = CustomSwapProvider()
        composite = FallbackOcrProvider(primary=primary, secondary=secondary, min_confidence=0.6)

        img = Image.new("RGB", (64, 24), color=(255, 255, 255))
        res = composite.recognize(img, OcrRequest(lang="eng"))
        self.assertEqual(res.text, "STRONG")
        self.assertFalse(res.meta.get("fallbackUsed", False))

    def test_preprocessing_upscales_and_pads(self):
        small = Image.new("RGB", (50, 20), color=(0, 0, 0))
        out = preprocess_image(small, PreprocessOptions(enabled=True, min_height=60, pad_px=10))
        # Height scaled from 20 -> 60, plus 10px top & bottom padding = 80
        self.assertEqual(out.height, 80)
        # Width scaled 3x (50 -> 150) plus 10px left & right = 170
        self.assertEqual(out.width, 170)


if __name__ == "__main__":
    unittest.main()

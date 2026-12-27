import base64
import io
import json
import sys
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

SERVICE_ROOT = Path(__file__).resolve().parent.parent
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402
from app.providers.mock_adapter import MockOcrProvider  # noqa: E402
from app.registry import ProviderRegistry  # noqa: E402


def _make_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (80, 32), color=(255, 255, 255)).save(buf, format="PNG")
    return buf.getvalue()


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.registry = ProviderRegistry(default_provider="mock")
        self.registry.register("mock", MockOcrProvider(default_text="HELLO_OCR"))
        self.registry.register("alt", MockOcrProvider(default_text="ALT_OCR", provider_id="alt"))
        self.settings = Settings(default_provider="mock", api_key="")
        self.app = create_app(settings=self.settings, registry=self.registry)
        self.client = TestClient(self.app)

    def test_health_and_providers_endpoints(self):
        health = self.client.get("/health")
        self.assertEqual(health.status_code, 200)
        data = health.json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["defaultProvider"], "mock")
        self.assertEqual(len(data["providers"]), 2)

        providers = self.client.get("/providers")
        self.assertEqual(providers.status_code, 200)
        ids = [p["id"] for p in providers.json()]
        self.assertEqual(ids, ["mock", "alt"])

    def test_multipart_ocr_and_provider_switch(self):
        png = _make_png_bytes()
        r1 = self.client.post(
            "/ocr",
            files={"image": ("crop.png", png, "image/png")},
            data={"lang": "ara+eng"},
        )
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r1.json()["text"], "HELLO_OCR")
        self.assertEqual(r1.json()["provider"], "mock")

        r2 = self.client.post(
            "/ocr",
            files={"image": ("crop.png", png, "image/png")},
            data={
                "lang": "eng",
                "provider": "alt",
                "mode": "handwriting",
                "options": json.dumps({"mock_text": "OVERRIDDEN"}),
            },
        )
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(r2.json()["text"], "OVERRIDDEN")
        self.assertEqual(r2.json()["provider"], "alt")

    def test_base64_ocr_and_warmup(self):
        b64 = base64.b64encode(_make_png_bytes()).decode("ascii")
        res = self.client.post(
            "/ocr/base64",
            json={
                "image_base64": f"data:image/png;base64,{b64}",
                "lang": "ara",
                "provider": "alt",
            },
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["text"], "ALT_OCR")

        warm = self.client.post("/warmup", data={"lang": "ara", "provider": "mock"})
        self.assertEqual(warm.status_code, 200)
        self.assertEqual(warm.json()["status"], "ready")

    def test_bearer_api_key_protection(self):
        reg = ProviderRegistry(default_provider="mock")
        reg.register("mock", MockOcrProvider())
        sec_app = create_app(
            settings=Settings(default_provider="mock", api_key="secret-token"),
            registry=reg,
        )
        sec_client = TestClient(sec_app)

        self.assertEqual(sec_client.get("/health").status_code, 200)
        self.assertEqual(sec_client.get("/providers").status_code, 401)
        self.assertEqual(
            sec_client.get("/providers", headers={"Authorization": "Bearer secret-token"}).status_code,
            200,
        )


if __name__ == "__main__":
    unittest.main()

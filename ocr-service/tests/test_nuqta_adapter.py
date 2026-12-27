import io
import json
import os
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

SERVICE_ROOT = Path(__file__).resolve().parent.parent
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402
from app.providers.base import ProviderUnavailableError  # noqa: E402
from app.providers.nuqta_adapter import DEFAULT_NUQTA_PROMPT, NuqtaOcrProvider  # noqa: E402
from app.registry import build_default_registry  # noqa: E402
from app.schemas import OcrRequest  # noqa: E402


def _make_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (96, 36), color=(255, 255, 255)).save(buf, format="PNG")
    return buf.getvalue()


class NuqtaAdapterTests(unittest.TestCase):
    def test_is_available_does_not_download_or_load_weights(self):
        # HTTP mode: available when httpx/requests exists and base_url is set
        http_settings = Settings(nuqta_base_url="http://127.0.0.1:8080/v1")
        http_provider = NuqtaOcrProvider(http_settings)
        ok, err = http_provider.is_available()
        self.assertTrue(ok)
        self.assertIsNone(err)
        self.assertEqual(http_provider.loaded_models(), [http_settings.nuqta_model_name])

        # Local mode without transformers/torch installed: reports clear reason without downloading
        local_settings = Settings(nuqta_base_url=None)
        local_provider = NuqtaOcrProvider(local_settings)
        with patch("importlib.util.find_spec", return_value=None):
            ok_local, err_local = local_provider.is_available()
        self.assertFalse(ok_local)
        self.assertIn("OCR_NUQTA_BASE_URL", err_local)
        self.assertEqual(local_provider.loaded_models(), [])

    def test_http_openai_mode_decoding_params_and_result(self):
        settings = Settings(
            nuqta_base_url="http://127.0.0.1:8080/v1",
            nuqta_model_name="SalahALHaismawi/Nuqta-Arabic-OCR-0.8B-GGUF",
            nuqta_max_new_tokens=256,
        )
        provider = NuqtaOcrProvider(settings)
        captured = {}

        def fake_post(url, payload, timeout):
            captured["url"] = url
            captured["payload"] = payload
            captured["timeout"] = timeout
            return {
                "choices": [
                    {
                        "message": {
                            "content": "  بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ \n رقم 104  "
                        }
                    }
                ]
            }

        img = Image.new("RGB", (120, 48), color=(255, 255, 255))
        with patch.object(provider, "_http_post_json", side_effect=fake_post):
            res = provider.recognize(
                img,
                OcrRequest(lang="ara+eng", mode="handwriting"),
            )

        self.assertEqual(captured["url"], "http://127.0.0.1:8080/v1/chat/completions")
        self.assertEqual(captured["payload"]["temperature"], 0)
        self.assertEqual(captured["payload"]["max_tokens"], 256)
        self.assertEqual(
            captured["payload"]["chat_template_kwargs"],
            {"enable_thinking": False},
        )
        self.assertEqual(
            captured["payload"]["messages"][0]["content"][0]["text"],
            DEFAULT_NUQTA_PROMPT,
        )

        self.assertEqual(res.provider, "nuqta")
        self.assertEqual(res.model, "SalahALHaismawi/Nuqta-Arabic-OCR-0.8B-GGUF")
        self.assertIsNone(res.confidence)
        self.assertGreaterEqual(res.durationMs, 0)
        self.assertEqual(res.text, "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\nرقم 104")
        self.assertEqual(len(res.lines), 2)
        self.assertIsNone(res.lines[0].confidence)
        self.assertEqual(res.meta["backend"], "http_openai")
        self.assertEqual(res.meta["mode"], "handwriting")

    def test_http_ollama_native_mode_disables_thinking_and_overrides_options(self):
        settings = Settings(
            nuqta_base_url="http://127.0.0.1:11434",
            nuqta_model_name="nuqta-ocr",
        )
        provider = NuqtaOcrProvider(settings)
        captured = {}

        def fake_post(url, payload, timeout):
            captured["url"] = url
            captured["payload"] = payload
            return {"message": {"content": "عقد بيع 2026"}}

        img = Image.new("RGB", (80, 32), color=(255, 255, 255))
        with patch.object(provider, "_http_post_json", side_effect=fake_post):
            res = provider.recognize(
                img,
                OcrRequest(
                    lang="ara",
                    options={
                        "model": "nuqta-q8",
                        "prompt": "Custom prompt",
                        "max_new_tokens": 128,
                    },
                ),
            )

        self.assertEqual(captured["url"], "http://127.0.0.1:11434/api/chat")
        self.assertEqual(captured["payload"]["model"], "nuqta-q8")
        self.assertIs(captured["payload"]["think"], False)
        self.assertIs(captured["payload"]["stream"], False)
        self.assertEqual(captured["payload"]["options"]["temperature"], 0)
        self.assertEqual(captured["payload"]["options"]["num_predict"], 128)
        self.assertEqual(captured["payload"]["messages"][0]["content"], "Custom prompt")
        self.assertEqual(res.text, "عقد بيع 2026")
        self.assertEqual(res.meta["backend"], "http_ollama")

    def test_local_transformers_mode_sets_enable_thinking_false_and_greedy(self):
        settings = Settings(nuqta_base_url=None)
        provider = NuqtaOcrProvider(settings)
        calls = {}

        class FakeTensor:
            def __init__(self, shape=(1, 4)):
                self.shape = shape

            def __getitem__(self, idx):
                return FakeTensor((4,))

        class FakeInputs(dict):
            def to(self, device):
                calls["device"] = device
                return self

        class FakeProcessor:
            def apply_chat_template(self, messages, **kwargs):
                calls["chat_template_kwargs"] = kwargs
                return "FORMATTED_PROMPT"

            def __call__(self, **kwargs):
                return FakeInputs({"input_ids": FakeTensor((1, 4))})

            def decode(self, token_ids, skip_special_tokens=True):
                calls["skip_special_tokens"] = skip_special_tokens
                return "محضر تسليم ابتدائي"

        class FakeModel:
            def generate(self, **kwargs):
                calls["generate_kwargs"] = kwargs
                return [FakeTensor((1, 10))]

        class FakeNoGrad:
            def __enter__(self):
                return None

            def __exit__(self, *args):
                return False

        fake_torch = types.SimpleNamespace(no_grad=lambda: FakeNoGrad())

        img = Image.new("RGB", (100, 40), color=(255, 255, 255))
        with patch.dict(sys.modules, {"torch": fake_torch}):
            with patch.object(
                provider,
                "_load_local_model",
                return_value=(FakeModel(), FakeProcessor(), "cpu"),
            ):
                res = provider.recognize(img, OcrRequest(lang="ara+eng"))

        self.assertIs(calls["chat_template_kwargs"]["enable_thinking"], False)
        self.assertIs(calls["generate_kwargs"]["do_sample"], False)
        self.assertEqual(calls["generate_kwargs"]["max_new_tokens"], 512)
        self.assertEqual(res.text, "محضر تسليم ابتدائي")
        self.assertEqual(res.meta["backend"], "transformers")
        self.assertIsNone(res.confidence)

    def test_warmup_http_ready_and_failure(self):
        settings = Settings(nuqta_base_url="http://127.0.0.1:8080/v1")
        provider = NuqtaOcrProvider(settings)

        with patch.object(provider, "_http_get_json", return_value={"data": []}):
            ready = provider.warmup("ara")
        self.assertEqual(ready["status"], "ready")
        self.assertEqual(ready["provider"], "nuqta")

        with patch.object(provider, "_http_get_json", side_effect=RuntimeError("conn refused")):
            with self.assertRaises(ProviderUnavailableError):
                provider.warmup("ara")

    def test_nuqta_appears_in_providers_and_serves_ocr_route(self):
        settings = Settings(
            default_provider="paddle",
            nuqta_base_url="http://127.0.0.1:8080/v1",
            api_key="",
        )
        reg = build_default_registry(settings)
        app = create_app(settings=settings, registry=reg)
        client = TestClient(app)

        providers_res = client.get("/providers")
        self.assertEqual(providers_res.status_code, 200)
        providers_map = {p["id"]: p for p in providers_res.json()}
        self.assertIn("nuqta", providers_map)
        self.assertTrue(providers_map["nuqta"]["available"])
        self.assertTrue(providers_map["nuqta"]["supportsHandwriting"])

        nuqta_instance = reg.get("nuqta")
        with patch.object(
            nuqta_instance,
            "_http_post_json",
            return_value={"choices": [{"message": {"content": "مشروع رقم ٤٥"}}]},
        ):
            ocr_res = client.post(
                "/ocr",
                files={"image": ("crop.png", _make_png_bytes(), "image/png")},
                data={"lang": "ara+eng", "provider": "nuqta", "mode": "handwriting"},
            )

        self.assertEqual(ocr_res.status_code, 200)
        body = ocr_res.json()
        self.assertEqual(body["text"], "مشروع رقم ٤٥")
        self.assertEqual(body["provider"], "nuqta")
        self.assertIsNone(body["confidence"])
        self.assertGreaterEqual(body["durationMs"], 0)
        self.assertEqual(body["model"], settings.nuqta_model_name)

    def test_offline_only_enforces_local_files_only_and_hf_env(self):
        with patch.dict(os.environ, {"OCR_OFFLINE_ONLY": "true"}, clear=False):
            cfg = Settings.from_env()
        self.assertTrue(cfg.offline_only)
        self.assertEqual(os.environ.get("HF_HUB_OFFLINE"), "1")
        self.assertEqual(os.environ.get("TRANSFORMERS_OFFLINE"), "1")

        provider = NuqtaOcrProvider(Settings(nuqta_base_url=None, offline_only=True))
        recorded = {}

        class FakeProcessor:
            @classmethod
            def from_pretrained(cls, model_name, **kwargs):
                recorded["processor_kwargs"] = kwargs
                return cls()

        class FakeModel:
            @classmethod
            def from_pretrained(cls, model_name, **kwargs):
                recorded["model_kwargs"] = kwargs
                return cls()

            def to(self, device):
                return self

            def eval(self):
                return self

        fake_transformers = types.SimpleNamespace(
            AutoProcessor=FakeProcessor,
            AutoModelForImageTextToText=FakeModel,
        )
        fake_torch = types.SimpleNamespace(
            cuda=types.SimpleNamespace(is_available=lambda: False),
            float32="fp32",
        )

        with patch.dict(sys.modules, {"transformers": fake_transformers, "torch": fake_torch}):
            provider._load_local_model("SalahALHaismawi/Nuqta-Arabic-OCR-0.8B")

        self.assertIs(recorded["processor_kwargs"]["local_files_only"], True)
        self.assertIs(recorded["model_kwargs"]["local_files_only"], True)


if __name__ == "__main__":
    unittest.main()

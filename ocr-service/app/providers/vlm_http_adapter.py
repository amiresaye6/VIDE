from __future__ import annotations

import base64
import io
import json
import time
import urllib.error
import urllib.request
from typing import Any, Optional

from PIL import Image

from ..config import Settings
from ..schemas import OcrLine, OcrRequest, OcrResult
from .base import OcrProvider, ProviderUnavailableError


class VlmHttpOcrProvider(OcrProvider):
    """Adapter for local/remote OpenAI-compatible Vision-LLM endpoints (Ollama, vLLM, llama.cpp)."""

    provider_id = "vlm"
    display_name = "Vision-LLM (OpenAI-Compatible)"
    supports_handwriting = True
    supported_languages = ("ara", "eng", "ara+eng", "auto")

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._warmed_models: set[str] = set()

    def is_available(self) -> tuple[bool, Optional[str]]:
        if not self.settings.vlm_base_url or not self.settings.vlm_model:
            return False, "OCR_VLM_BASE_URL and OCR_VLM_MODEL are required"
        return True, None

    def loaded_models(self) -> list[str]:
        if self._warmed_models:
            return sorted(self._warmed_models)
        return [self.settings.vlm_model] if self.settings.vlm_model else []

    def _build_prompt(self, request: OcrRequest) -> str:
        lang_hint = (request.lang or "ara+eng").lower()
        if lang_hint in ("eng", "en"):
            lang_desc = "English"
        elif lang_hint in ("ara", "ar"):
            lang_desc = "Arabic"
        else:
            lang_desc = "Arabic and/or English"

        mode_hint = (
            "The text may be handwritten."
            if request.mode == "handwriting"
            else "Transcribe printed or handwritten text accurately."
        )
        return (
            f"You are a strict OCR transcription engine. Extract and return ONLY the exact {lang_desc} "
            f"text visible in this cropped document image, preserving numbers and punctuation. "
            f"{mode_hint} Do not add explanations, quotes, markdown, or translation. "
            f"If no text is visible, return an empty string."
        )

    def warmup(
        self, lang: str = "ar", options: Optional[dict[str, Any]] = None
    ) -> dict[str, Any]:
        ok, err = self.is_available()
        if not ok:
            raise ProviderUnavailableError(err or "VLM provider is not configured")

        base = self.settings.vlm_base_url.rstrip("/")
        model = str((options or {}).get("model") or self.settings.vlm_model)
        req = urllib.request.Request(f"{base}/models", method="GET")
        if self.settings.vlm_api_key:
            req.add_header("Authorization", f"Bearer {self.settings.vlm_api_key}")

        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                if resp.status >= 400:
                    raise ProviderUnavailableError(f"VLM endpoint returned HTTP {resp.status}")
        except urllib.error.URLError as exc:
            raise ProviderUnavailableError(f"VLM endpoint unreachable at {base}: {exc}") from exc

        self._warmed_models.add(model)
        return {"status": "ready", "provider": self.provider_id, "lang": lang, "model": model}

    def recognize(self, image: Image.Image, request: OcrRequest) -> OcrResult:
        started = time.perf_counter()
        ok, err = self.is_available()
        if not ok:
            raise ProviderUnavailableError(err or "VLM provider is not configured")

        base = str(request.options.get("base_url") or self.settings.vlm_base_url).rstrip("/")
        model = str(request.options.get("model") or self.settings.vlm_model)

        buf = io.BytesIO()
        image.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")

        payload = {
            "model": model,
            "temperature": 0,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": self._build_prompt(request)},
                        {
                            "type": "image_url",
                            "image_url": {"url": f"data:image/png;base64,{b64}"},
                        },
                    ],
                }
            ],
        }

        body = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            f"{base}/chat/completions",
            data=body,
            method="POST",
            headers={"Content-Type": "application/json"},
        )
        if self.settings.vlm_api_key:
            req.add_header("Authorization", f"Bearer {self.settings.vlm_api_key}")

        try:
            with urllib.request.urlopen(req, timeout=self.settings.vlm_timeout_sec) as resp:
                raw_json = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="ignore")
            raise ProviderUnavailableError(
                f"VLM HTTP error ({exc.code}): {detail}"
            ) from exc
        except urllib.error.URLError as exc:
            raise ProviderUnavailableError(f"VLM endpoint unreachable at {base}: {exc}") from exc

        choices = raw_json.get("choices") or []
        content = ""
        if choices:
            content = str(choices[0].get("message", {}).get("content") or "").strip()

        self._warmed_models.add(model)
        duration_ms = int((time.perf_counter() - started) * 1000)
        lines = [OcrLine(text=line.strip()) for line in content.splitlines() if line.strip()]

        return OcrResult(
            text=" ".join(l.text for l in lines).strip(),
            lines=lines,
            confidence=None,
            durationMs=duration_ms,
            lang=self.normalize_lang(request.lang),
            provider=self.provider_id,
            model=model,
            engine=self.provider_id,
        )

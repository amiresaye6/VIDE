from __future__ import annotations

import base64
import importlib.util
import io
import threading
import time
from typing import Any, Optional

from PIL import Image

from ..config import Settings
from ..schemas import OcrLine, OcrRequest, OcrResult
from .base import OcrProvider, ProviderUnavailableError

DEFAULT_NUQTA_PROMPT = (
    "Transcribe the Arabic text in this image exactly as written. "
    "Include only the diacritics (tashkeel) that are visible in the image."
)


class NuqtaOcrProvider(OcrProvider):
    """Adapter for SalahALHaismawi/Nuqta-Arabic-OCR-0.8B (HTTP llama-server/vLLM/Ollama or local Transformers)."""

    provider_id = "nuqta"
    display_name = "Nuqta Arabic OCR 0.8B"
    supports_handwriting = True
    supported_languages = ("ara", "eng", "ara+eng", "auto")

    def __init__(self, settings: Settings, provider_id: str = "nuqta") -> None:
        self.provider_id = provider_id
        self.settings = settings
        self._local_models: dict[str, tuple[Any, Any, str]] = {}
        self._warmed_models: set[str] = set()
        self._lock = threading.Lock()

    def _get_base_url(self, options: Optional[dict[str, Any]] = None) -> Optional[str]:
        raw = (options or {}).get("base_url") or self.settings.nuqta_base_url
        if raw and str(raw).strip():
            return str(raw).strip().rstrip("/")
        return None

    @staticmethod
    def _detect_http_style(base_url: str, options: Optional[dict[str, Any]] = None) -> str:
        explicit = str((options or {}).get("api_style") or "").strip().lower()
        if explicit in ("ollama", "openai"):
            return explicit
        lower = base_url.lower().rstrip("/")
        if lower.endswith("/v1"):
            return "openai"
        if lower.endswith("/api") or ":11434" in lower:
            return "ollama"
        return "openai"

    @staticmethod
    def _http_endpoints(base_url: str, style: str) -> tuple[str, str]:
        trimmed = base_url.rstrip("/")
        if style == "ollama":
            root = trimmed[:-4] if trimmed.lower().endswith("/api") else trimmed
            return f"{root}/api/tags", f"{root}/api/chat"
        v1_root = trimmed if trimmed.lower().endswith("/v1") else f"{trimmed}/v1"
        return f"{v1_root}/models", f"{v1_root}/chat/completions"

    def is_available(self) -> tuple[bool, Optional[str]]:
        if self._get_base_url():
            has_http = (
                importlib.util.find_spec("httpx") is not None
                or importlib.util.find_spec("requests") is not None
            )
            if not has_http:
                return False, "HTTP mode requires 'httpx' or 'requests' to be installed."
            return True, None

        has_transformers = importlib.util.find_spec("transformers") is not None
        has_torch = importlib.util.find_spec("torch") is not None
        if has_transformers and has_torch:
            return True, None

        if importlib.util.find_spec("nuqta_ocr") is not None:
            return True, None

        return (
            False,
            "Local Nuqta mode requires 'transformers' and 'torch' (or set OCR_NUQTA_BASE_URL for HTTP mode).",
        )

    def loaded_models(self) -> list[str]:
        if self._local_models:
            return list(self._local_models.keys())
        if self._warmed_models:
            return sorted(self._warmed_models)
        if self._get_base_url():
            return [self.settings.nuqta_model_name]
        return []

    def _build_prompt(self, request: OcrRequest) -> str:
        override = request.options.get("prompt")
        if override is not None and str(override).strip():
            return str(override).strip()
        return DEFAULT_NUQTA_PROMPT

    def _http_get_json(self, url: str, timeout: float) -> dict[str, Any]:
        if importlib.util.find_spec("httpx") is not None:
            import httpx

            with httpx.Client(timeout=timeout) as client:
                resp = client.get(url)
                if resp.status_code >= 400:
                    raise ProviderUnavailableError(
                        f"Nuqta HTTP readiness check failed ({resp.status_code}): {resp.text}"
                    )
                return resp.json() if resp.content else {}

        import requests

        resp = requests.get(url, timeout=timeout)
        if resp.status_code >= 400:
            raise ProviderUnavailableError(
                f"Nuqta HTTP readiness check failed ({resp.status_code}): {resp.text}"
            )
        return resp.json() if resp.content else {}

    def _http_post_json(self, url: str, payload: dict[str, Any], timeout: float) -> dict[str, Any]:
        if importlib.util.find_spec("httpx") is not None:
            import httpx

            with httpx.Client(timeout=timeout) as client:
                resp = client.post(url, json=payload)
                if resp.status_code >= 400:
                    raise ProviderUnavailableError(
                        f"Nuqta HTTP error ({resp.status_code}): {resp.text}"
                    )
                return resp.json()

        import requests

        resp = requests.post(url, json=payload, timeout=timeout)
        if resp.status_code >= 400:
            raise ProviderUnavailableError(
                f"Nuqta HTTP error ({resp.status_code}): {resp.text}"
            )
        return resp.json()

    def _load_local_model(self, model_name: str) -> tuple[Any, Any, str]:
        with self._lock:
            if model_name in self._local_models:
                return self._local_models[model_name]

            try:
                import torch
                from transformers import AutoModelForImageTextToText, AutoProcessor
            except Exception as exc:
                raise ProviderUnavailableError(
                    f"Failed to import transformers/torch for local Nuqta inference: {exc}"
                ) from exc

            cache_dir = self.settings.models_dir / "nuqta"
            cache_dir.mkdir(parents=True, exist_ok=True)

            device = self.settings.nuqta_device
            if device == "auto":
                device = "cuda" if torch.cuda.is_available() else "cpu"

            if device != "cpu":
                bf16_ok = getattr(torch.cuda, "is_bf16_supported", lambda: False)()
                dtype = torch.bfloat16 if bf16_ok else torch.float16
            else:
                dtype = torch.float32

            try:
                local_only = bool(self.settings.offline_only)
                processor = AutoProcessor.from_pretrained(
                    model_name,
                    cache_dir=str(cache_dir),
                    local_files_only=local_only,
                )
                try:
                    model = AutoModelForImageTextToText.from_pretrained(
                        model_name,
                        cache_dir=str(cache_dir),
                        local_files_only=local_only,
                        dtype=dtype,
                    ).to(device)
                except TypeError:
                    model = AutoModelForImageTextToText.from_pretrained(
                        model_name,
                        cache_dir=str(cache_dir),
                        local_files_only=local_only,
                        torch_dtype=dtype,
                    ).to(device)
                model.eval()
            except Exception as exc:
                hint = (
                    " (offline mode is active; run setup-ocr.bat / setup-vide.bat once with internet to cache weights)"
                    if self.settings.offline_only
                    else ""
                )
                raise ProviderUnavailableError(
                    f"Failed to load local Nuqta model '{model_name}'{hint}: {exc}"
                ) from exc

            bundle = (model, processor, device)
            self._local_models[model_name] = bundle
            return bundle

    def warmup(
        self, lang: str = "ar", options: Optional[dict[str, Any]] = None
    ) -> dict[str, Any]:
        opts = options or {}
        model_name = str(opts.get("model") or self.settings.nuqta_model_name)
        base_url = self._get_base_url(opts)

        if base_url:
            style = self._detect_http_style(base_url, opts)
            ready_url, _ = self._http_endpoints(base_url, style)
            try:
                self._http_get_json(ready_url, timeout=min(10.0, self.settings.nuqta_timeout_seconds))
            except ProviderUnavailableError:
                raise
            except Exception as exc:
                raise ProviderUnavailableError(
                    f"Nuqta HTTP endpoint unreachable at {base_url}: {exc}"
                ) from exc
            self._warmed_models.add(model_name)
            return {
                "status": "ready",
                "provider": self.provider_id,
                "lang": self.normalize_lang(lang),
                "model": model_name,
            }

        self._load_local_model(model_name)
        return {
            "status": "ready",
            "provider": self.provider_id,
            "lang": self.normalize_lang(lang),
            "model": model_name,
        }

    def _recognize_http(
        self,
        rgb_image: Image.Image,
        prompt: str,
        model_name: str,
        max_new_tokens: int,
        base_url: str,
        options: dict[str, Any],
    ) -> tuple[str, str]:
        style = self._detect_http_style(base_url, options)
        _, chat_url = self._http_endpoints(base_url, style)

        buf = io.BytesIO()
        rgb_image.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")

        if style == "ollama":
            payload: dict[str, Any] = {
                "model": model_name,
                "stream": False,
                "think": False,
                "options": {
                    "temperature": 0,
                    "num_predict": max_new_tokens,
                },
                "messages": [
                    {
                        "role": "user",
                        "content": prompt,
                        "images": [b64],
                    }
                ],
            }
            backend_type = "http_ollama"
        else:
            payload = {
                "model": model_name,
                "temperature": 0,
                "max_tokens": max_new_tokens,
                "chat_template_kwargs": {"enable_thinking": False},
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": prompt},
                            {
                                "type": "image_url",
                                "image_url": {"url": f"data:image/png;base64,{b64}"},
                            },
                        ],
                    }
                ],
            }
            backend_type = "http_openai"

        try:
            raw_json = self._http_post_json(
                chat_url,
                payload,
                timeout=self.settings.nuqta_timeout_seconds,
            )
        except ProviderUnavailableError:
            raise
        except Exception as exc:
            raise ProviderUnavailableError(
                f"Nuqta HTTP request failed at {chat_url}: {exc}"
            ) from exc

        if style == "ollama":
            content = str((raw_json.get("message") or {}).get("content") or "")
        else:
            choices = raw_json.get("choices") or []
            content = str((choices[0].get("message") or {}).get("content") or "") if choices else ""

        self._warmed_models.add(model_name)
        return content, backend_type

    def _recognize_local(
        self,
        rgb_image: Image.Image,
        prompt: str,
        model_name: str,
        max_new_tokens: int,
    ) -> tuple[str, str]:
        import torch

        model, processor, device = self._load_local_model(model_name)
        messages = [
            {
                "role": "user",
                "content": [
                    {"type": "image", "image": rgb_image},
                    {"type": "text", "text": prompt},
                ],
            }
        ]
        text_prompt = processor.apply_chat_template(
            messages,
            tokenize=False,
            add_generation_prompt=True,
            enable_thinking=False,
        )
        inputs = processor(
            text=[text_prompt],
            images=[rgb_image],
            padding=True,
            return_tensors="pt",
        ).to(device)

        with torch.no_grad():
            generated_ids = model.generate(
                **inputs,
                max_new_tokens=max_new_tokens,
                do_sample=False,
            )

        prompt_len = inputs["input_ids"].shape[1]
        trimmed_ids = generated_ids[0][prompt_len:]
        decoded = processor.decode(trimmed_ids, skip_special_tokens=True)
        return str(decoded or ""), "transformers"

    def recognize(self, image: Image.Image, request: OcrRequest) -> OcrResult:
        started = time.perf_counter()
        rgb_image = image.convert("RGB")
        model_name = str(request.options.get("model") or self.settings.nuqta_model_name)
        max_new_tokens = int(
            request.options.get("max_new_tokens") or self.settings.nuqta_max_new_tokens
        )
        prompt = self._build_prompt(request)
        base_url = self._get_base_url(request.options)

        if base_url:
            raw_text, backend_type = self._recognize_http(
                rgb_image=rgb_image,
                prompt=prompt,
                model_name=model_name,
                max_new_tokens=max_new_tokens,
                base_url=base_url,
                options=request.options,
            )
        else:
            raw_text, backend_type = self._recognize_local(
                rgb_image=rgb_image,
                prompt=prompt,
                model_name=model_name,
                max_new_tokens=max_new_tokens,
            )

        cleaned_lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
        joined_text = "\n".join(cleaned_lines)
        lines = [OcrLine(text=line, confidence=None, bbox=None) for line in cleaned_lines]
        duration_ms = int((time.perf_counter() - started) * 1000)

        return OcrResult(
            text=joined_text,
            lines=lines,
            confidence=None,
            durationMs=duration_ms,
            lang=self.normalize_lang(request.lang),
            provider=self.provider_id,
            model=model_name,
            engine=self.provider_id,
            meta={"mode": request.mode, "backend": backend_type},
        )

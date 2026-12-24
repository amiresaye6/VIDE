from __future__ import annotations

import importlib.util
import threading
import time
from typing import Any, Optional

import numpy as np
from PIL import Image

from ..config import Settings
from ..schemas import OcrLine, OcrRequest, OcrResult
from .base import OcrProvider, ProviderUnavailableError


class PaddleOcrProvider(OcrProvider):
    """Adapter for PaddleOCR 2.x and 3.x pipelines."""

    provider_id = "paddle"
    display_name = "PaddleOCR"
    supports_handwriting = False
    supported_languages = ("ara", "eng", "ara+eng")

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._engines: dict[str, Any] = {}
        self._lock = threading.Lock()

    def is_available(self) -> tuple[bool, Optional[str]]:
        try:
            # On Windows, torch must be imported before paddle/paddlex to avoid DLL conflicts
            if importlib.util.find_spec("torch") is not None:
                import torch  # noqa: F401
            import paddleocr  # noqa: F401

            return True, None
        except Exception as exc:
            return False, f"paddleocr unavailable: {exc}"

    def loaded_models(self) -> list[str]:
        return list(self._engines.keys())

    @staticmethod
    def _resolve_lang(lang_hint: str) -> str:
        code = OcrProvider.normalize_lang(lang_hint)
        return "en" if code == "en" else "ar"

    def get_engine(self, lang_hint: str = "ar", options: Optional[dict[str, Any]] = None) -> Any:
        lang_code = self._resolve_lang(lang_hint)
        options = options or {}

        # Cache default engine instances by lang_code unless custom init options are passed
        custom_det_keys = ("text_det_unclip_ratio", "text_det_box_thresh", "text_rec_score_thresh")
        has_custom = any(k in options for k in custom_det_keys)
        cache_key = lang_code if not has_custom else f"{lang_code}:{hash(frozenset(options.items()))}"

        with self._lock:
            if cache_key in self._engines:
                return self._engines[cache_key]

            try:
                if importlib.util.find_spec("torch") is not None:
                    import torch  # noqa: F401
                from paddleocr import PaddleOCR
            except Exception as exc:
                raise ProviderUnavailableError(f"Failed to import paddleocr: {exc}") from exc

            try:
                kwargs: dict[str, Any] = {
                    "lang": lang_code,
                    "use_doc_orientation_classify": False,
                    "use_doc_unwarping": False,
                    "use_textline_orientation": True,
                    "enable_mkldnn": False,
                }
                for k in custom_det_keys:
                    if k in options:
                        kwargs[k] = options[k]
                engine = PaddleOCR(**kwargs)
            except (TypeError, ValueError):
                engine = PaddleOCR(
                    lang=lang_code,
                    use_angle_cls=True,
                    show_log=False,
                )

            self._engines[cache_key] = engine
            return engine

    def warmup(
        self, lang: str = "ar", options: Optional[dict[str, Any]] = None
    ) -> dict[str, Any]:
        lang_code = self._resolve_lang(lang)
        self.get_engine(lang_code, options=options)
        return {"status": "ready", "provider": self.provider_id, "lang": lang_code}

    @staticmethod
    def _extract_lines(result: Any) -> tuple[str, list[OcrLine], Optional[float]]:
        lines: list[OcrLine] = []
        scores: list[float] = []

        if not result:
            return "", lines, None

        # PaddleOCR 3.x dict/object output
        first = result[0] if isinstance(result, list) and result else result
        if isinstance(first, dict) and "rec_texts" in first:
            rec_texts = first.get("rec_texts") or []
            rec_scores = first.get("rec_scores") or []
            rec_polys = first.get("rec_polys") or first.get("dt_polys") or []

            for idx, raw_text in enumerate(rec_texts):
                t = str(raw_text).strip()
                score: Optional[float] = None
                if idx < len(rec_scores):
                    try:
                        score = float(rec_scores[idx])
                        scores.append(score)
                    except (TypeError, ValueError):
                        score = None
                bbox: Optional[list[list[float]]] = None
                if idx < len(rec_polys):
                    try:
                        bbox = [[float(p[0]), float(p[1])] for p in rec_polys[idx]]
                    except Exception:
                        bbox = None
                if t:
                    lines.append(OcrLine(text=t, confidence=score, bbox=bbox))
        elif isinstance(result, list):
            # PaddleOCR 2.x nested list: [[[box], (text, score)], ...]
            for block in result:
                if not block:
                    continue
                for item in block:
                    if (
                        isinstance(item, (list, tuple))
                        and len(item) >= 2
                        and isinstance(item[1], (list, tuple))
                        and len(item[1]) >= 1
                    ):
                        t = str(item[1][0]).strip()
                        score = None
                        if len(item[1]) >= 2:
                            try:
                                score = float(item[1][1])
                                scores.append(score)
                            except (TypeError, ValueError):
                                score = None
                        bbox = None
                        if isinstance(item[0], (list, tuple)):
                            try:
                                bbox = [[float(p[0]), float(p[1])] for p in item[0]]
                            except Exception:
                                bbox = None
                        if t:
                            lines.append(OcrLine(text=t, confidence=score, bbox=bbox))

        joined = " ".join(line.text for line in lines).strip()
        avg_conf = round(sum(scores) / len(scores), 4) if scores else None
        return joined, lines, avg_conf

    def recognize(self, image: Image.Image, request: OcrRequest) -> OcrResult:
        started = time.perf_counter()
        lang_code = self._resolve_lang(request.lang)
        engine = self.get_engine(lang_code, options=request.options)
        img_np = np.array(image)

        try:
            if hasattr(engine, "predict"):
                raw_result = engine.predict(img_np)
            else:
                raw_result = engine.ocr(img_np, cls=True)
        except TypeError:
            raw_result = engine.ocr(img_np)

        text, lines, confidence = self._extract_lines(raw_result)
        duration_ms = int((time.perf_counter() - started) * 1000)
        model_label = "PP-OCRv6_en" if lang_code == "en" else "arabic_PP-OCRv5_mobile_rec"

        return OcrResult(
            text=text,
            lines=lines,
            confidence=confidence,
            durationMs=duration_ms,
            lang=lang_code,
            provider=self.provider_id,
            model=model_label,
            engine="paddleocr",
        )

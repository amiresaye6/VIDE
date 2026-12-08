import io
import os
import time
from pathlib import Path
from typing import Optional

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from PIL import Image

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = Path(os.environ.get("OCR_MODELS_DIR", BASE_DIR / "models")).resolve()
MODELS_DIR.mkdir(parents=True, exist_ok=True)

# Keep all Paddle / PaddleOCR / PaddleX cached models inside local project directory
os.environ.setdefault("PADDLE_HOME", str(MODELS_DIR))
os.environ.setdefault("PADDLEOCR_HOME", str(MODELS_DIR))
os.environ.setdefault("PADDLE_PDX_CACHE_HOME", str(MODELS_DIR))
os.environ.setdefault("DISABLE_MODEL_SOURCE_CHECK", "True")
os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")

from paddleocr import PaddleOCR  # noqa: E402

app = FastAPI(title="VIDE Local PaddleOCR Service", version="1.0.0")

_ocr_engines: dict[str, PaddleOCR] = {}


def _map_lang(lang_hint: str) -> str:
    hint = (lang_hint or "ara+eng").lower().strip()
    if hint in ("eng", "en"):
        return "en"
    # PaddleOCR's 'ar' recognition model handles Arabic script + Latin/digits
    return "ar"


def get_engine(lang_code: str) -> PaddleOCR:
    if lang_code not in _ocr_engines:
        # Support PaddleOCR 3.x first (disable doc unwarping/orientation for cropped regions,
        # and disable mkldnn to avoid Paddle 3.3 oneDNN PIR attribute error on Windows).
        try:
            _ocr_engines[lang_code] = PaddleOCR(
                lang=lang_code,
                use_doc_orientation_classify=False,
                use_doc_unwarping=False,
                use_textline_orientation=True,
                enable_mkldnn=False,
            )
        except (TypeError, ValueError):
            _ocr_engines[lang_code] = PaddleOCR(
                lang=lang_code,
                use_angle_cls=True,
                show_log=False,
            )
    return _ocr_engines[lang_code]


def _extract_lines(result) -> tuple[str, Optional[float]]:
    texts: list[str] = []
    scores: list[float] = []

    if not result:
        return "", None

    # PaddleOCR 3.x dict/object output handling
    first = result[0] if isinstance(result, list) and result else result
    if isinstance(first, dict) and "rec_texts" in first:
        rec_texts = first.get("rec_texts") or []
        rec_scores = first.get("rec_scores") or []
        for t in rec_texts:
            if str(t).strip():
                texts.append(str(t).strip())
        for s in rec_scores:
            try:
                scores.append(float(s))
            except (TypeError, ValueError):
                pass
    elif isinstance(result, list):
        # PaddleOCR 2.x nested list output: [[[box], (text, score)], ...]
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
                    text_val = str(item[1][0]).strip()
                    if text_val:
                        texts.append(text_val)
                    if len(item[1]) >= 2:
                        try:
                            scores.append(float(item[1][1]))
                        except (TypeError, ValueError):
                            pass

    avg_conf = round(sum(scores) / len(scores), 4) if scores else None
    return " ".join(texts).strip(), avg_conf


@app.get("/health")
def health():
    return {
        "status": "ok",
        "engine": "paddleocr",
        "models_dir": str(MODELS_DIR),
        "loaded_languages": list(_ocr_engines.keys()),
    }


@app.post("/warmup")
def warmup(lang: str = Form("ar")):
    code = _map_lang(lang)
    get_engine(code)
    return {"status": "ready", "lang": code}


@app.post("/ocr")
async def recognize_region(
    image: UploadFile = File(...),
    lang: str = Form("ara+eng"),
):
    started = time.perf_counter()
    raw = await image.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty image payload")

    try:
        pil_img = Image.open(io.BytesIO(raw)).convert("RGB")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image: {exc}") from exc

    img_np = np.array(pil_img)
    lang_code = _map_lang(lang)
    engine = get_engine(lang_code)

    try:
        if hasattr(engine, "predict"):
            result = engine.predict(img_np)
        else:
            result = engine.ocr(img_np, cls=True)
    except TypeError:
        result = engine.ocr(img_np)

    text, confidence = _extract_lines(result)
    duration_ms = int((time.perf_counter() - started) * 1000)
    return {
        "text": text,
        "confidence": confidence,
        "durationMs": duration_ms,
        "lang": lang_code,
        "engine": "paddleocr",
    }


if __name__ == "__main__":
    import uvicorn

    host = os.environ.get("OCR_HOST", "127.0.0.1")
    port = int(os.environ.get("OCR_PORT", "8001"))
    uvicorn.run(app, host=host, port=port, log_level="info")

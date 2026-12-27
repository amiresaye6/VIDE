from __future__ import annotations

import base64
import binascii
import hmac
import io
import json
import logging
from contextlib import asynccontextmanager
from typing import Any, Optional

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image

from .config import Settings
from .preprocessing import preprocess_image
from .providers.base import ProviderUnavailableError
from .registry import ProviderNotFoundError, ProviderRegistry, build_default_registry
from .schemas import (
    HealthResponse,
    OcrBase64Payload,
    OcrMode,
    OcrRequest,
    OcrResult,
    PreprocessOptions,
    ProviderInfo,
    WarmupPayload,
)


def _parse_json_dict(raw: Optional[str], field_name: str) -> dict[str, Any]:
    if not raw or not raw.strip():
        return {}
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid JSON in '{field_name}': {exc}") from exc
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=400, detail=f"'{field_name}' must be a JSON object")
    return parsed


def _decode_image_bytes(raw: bytes) -> Image.Image:
    if not raw:
        raise HTTPException(status_code=400, detail="Empty image payload")
    try:
        return Image.open(io.BytesIO(raw)).convert("RGB")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image: {exc}") from exc


def create_app(
    settings: Optional[Settings] = None,
    registry: Optional[ProviderRegistry] = None,
) -> FastAPI:
    cfg = settings or Settings.from_env()
    reg = registry or build_default_registry(cfg)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        logger = logging.getLogger("uvicorn.error")
        logger.info(
            "OCR Service ready | defaultProvider=%s | offlineOnly=%s | modelsDir=%s",
            reg.default_provider,
            cfg.offline_only,
            cfg.models_dir,
        )
        yield

    app = FastAPI(
        title="Standalone Modular OCR Service",
        version="2.0.0",
        description="Decoupled OCR microservice supporting interchangeable model adapters.",
        lifespan=lifespan,
    )
    app.state.settings = cfg
    app.state.registry = reg

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origins,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def verify_api_key(authorization: Optional[str] = Header(default=None)) -> None:
        if not cfg.api_key:
            return
        expected = f"Bearer {cfg.api_key}"
        if not authorization or not hmac.compare_digest(authorization.strip(), expected):
            raise HTTPException(status_code=401, detail="Unauthorized: invalid or missing API key")

    def _run_ocr(pil_img: Image.Image, req: OcrRequest) -> OcrResult:
        try:
            provider = reg.get(req.provider)
        except ProviderNotFoundError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except ProviderUnavailableError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

        prepared = preprocess_image(pil_img, req.preprocess)
        try:
            return provider.recognize(prepared, req)
        except ProviderUnavailableError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    @app.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        providers = reg.list_providers()
        return HealthResponse(
            status="ok",
            defaultProvider=reg.default_provider,
            engine=reg.default_provider,
            models_dir=str(cfg.models_dir),
            loaded_languages=reg.loaded_languages(),
            providers=providers,
        )

    @app.get("/providers", response_model=list[ProviderInfo], dependencies=[Depends(verify_api_key)])
    def list_providers() -> list[ProviderInfo]:
        return reg.list_providers()

    @app.post("/warmup", dependencies=[Depends(verify_api_key)])
    def warmup(
        lang: Optional[str] = Form(default=None),
        provider: Optional[str] = Form(default=None),
        options: Optional[str] = Form(default=None),
    ) -> dict[str, Any]:
        target_lang = lang or "ar"
        parsed_opts = _parse_json_dict(options, "options")
        try:
            adapter = reg.get(provider)
            return adapter.warmup(target_lang, options=parsed_opts)
        except ProviderNotFoundError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except ProviderUnavailableError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    @app.post("/warmup/json", dependencies=[Depends(verify_api_key)])
    def warmup_json(payload: WarmupPayload) -> dict[str, Any]:
        try:
            adapter = reg.get(payload.provider)
            return adapter.warmup(payload.lang, options=payload.options)
        except ProviderNotFoundError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except ProviderUnavailableError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    @app.post("/ocr", response_model=OcrResult, dependencies=[Depends(verify_api_key)])
    async def recognize_multipart(
        image: UploadFile = File(...),
        lang: str = Form("ara+eng"),
        provider: Optional[str] = Form(None),
        mode: OcrMode = Form("auto"),
        preprocess: Optional[str] = Form(None),
        options: Optional[str] = Form(None),
    ) -> OcrResult:
        raw = await image.read()
        pil_img = _decode_image_bytes(raw)
        prep_dict = _parse_json_dict(preprocess, "preprocess")
        opts_dict = _parse_json_dict(options, "options")
        prep_opts = PreprocessOptions(enabled=cfg.enable_preprocessing, **prep_dict)
        req = OcrRequest(
            lang=lang,
            provider=provider or None,
            mode=mode,
            preprocess=prep_opts,
            options=opts_dict,
        )
        return _run_ocr(pil_img, req)

    @app.post("/ocr/base64", response_model=OcrResult, dependencies=[Depends(verify_api_key)])
    def recognize_base64(payload: OcrBase64Payload) -> OcrResult:
        encoded = payload.image_base64.strip()
        if "," in encoded and encoded.lower().startswith("data:"):
            encoded = encoded.split(",", 1)[1]
        try:
            raw = base64.b64decode(encoded, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise HTTPException(status_code=400, detail=f"Invalid base64 image: {exc}") from exc

        pil_img = _decode_image_bytes(raw)
        prep_opts = payload.preprocess or PreprocessOptions(enabled=cfg.enable_preprocessing)
        req = OcrRequest(
            lang=payload.lang,
            provider=payload.provider or None,
            mode=payload.mode,
            preprocess=prep_opts,
            options=payload.options,
        )
        return _run_ocr(pil_img, req)

    return app


app = create_app()

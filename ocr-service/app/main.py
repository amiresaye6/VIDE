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
from .providers.base import ProviderUnavailableError
from .queue import JobNotFoundError, QueueFullError, QueueService, build_queue_backend
from .registry import ProviderNotFoundError, ProviderRegistry, build_default_registry
from .schemas import (
    HealthResponse,
    JobStatusResponse,
    JobSubmitResponse,
    OcrBase64Payload,
    OcrMode,
    OcrRequest,
    OcrResult,
    PreprocessOptions,
    ProviderInfo,
    QueueStats,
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


def _decode_image_bytes(raw: bytes) -> bytes:
    if not raw:
        raise HTTPException(status_code=400, detail="Empty image payload")
    try:
        with Image.open(io.BytesIO(raw)) as img:
            img.verify()
        return raw
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image: {exc}") from exc


def _decode_base64_payload(encoded_raw: str) -> bytes:
    encoded = encoded_raw.strip()
    if "," in encoded and encoded.lower().startswith("data:"):
        encoded = encoded.split(",", 1)[1]
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid base64 image: {exc}") from exc
    return _decode_image_bytes(raw)


def create_app(
    settings: Optional[Settings] = None,
    registry: Optional[ProviderRegistry] = None,
    queue_service: Optional[QueueService] = None,
) -> FastAPI:
    cfg = settings or Settings.from_env()
    reg = registry or build_default_registry(cfg)
    q_service = queue_service or QueueService(
        backend=build_queue_backend(cfg),
        registry=reg,
        workers=cfg.queue_workers,
        job_ttl_seconds=cfg.job_ttl_seconds,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        q_service.start()
        q_stats = q_service.stats()
        logger = logging.getLogger("uvicorn.error")
        logger.info(
            "OCR Service ready | defaultProvider=%s | offlineOnly=%s | queue=%s (workers=%d, max=%d) | modelsDir=%s",
            reg.default_provider,
            cfg.offline_only,
            q_stats.backend,
            q_stats.workers,
            q_stats.maxSize,
            cfg.models_dir,
        )
        try:
            yield
        finally:
            q_service.stop()

    app = FastAPI(
        title="Standalone Modular OCR Service",
        version="2.1.0",
        description="Decoupled OCR microservice supporting interchangeable model adapters and queued multi-user execution.",
        lifespan=lifespan,
    )
    app.state.settings = cfg
    app.state.registry = reg
    app.state.queue = q_service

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

    def _enqueue_job(raw_bytes: bytes, req: OcrRequest, priority: int = 0) -> JobSubmitResponse:
        try:
            return q_service.submit(raw_bytes, req, priority=priority)
        except ProviderNotFoundError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except ProviderUnavailableError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except QueueFullError as exc:
            raise HTTPException(
                status_code=429,
                detail=str(exc),
                headers={"Retry-After": "2"},
            ) from exc

    def _run_queued_sync(raw_bytes: bytes, req: OcrRequest) -> OcrResult:
        submitted = _enqueue_job(raw_bytes, req)
        final_status = q_service.wait_for_job(submitted.jobId, timeout_sec=cfg.sync_wait_timeout_sec)
        if final_status is None:
            raise HTTPException(
                status_code=504,
                detail=f"OCR job timed out waiting in queue (jobId={submitted.jobId})",
            )
        if final_status.status == "completed" and final_status.result is not None:
            return final_status.result
        if final_status.status == "cancelled":
            raise HTTPException(status_code=409, detail="OCR job was cancelled")
        raise HTTPException(
            status_code=503,
            detail=final_status.error or "OCR job failed",
        )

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
            queue=q_service.stats(),
        )

    @app.get("/queue/stats", response_model=QueueStats, dependencies=[Depends(verify_api_key)])
    def queue_stats() -> QueueStats:
        return q_service.stats()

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
        raw = _decode_image_bytes(await image.read())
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
        return _run_queued_sync(raw, req)

    @app.post("/ocr/base64", response_model=OcrResult, dependencies=[Depends(verify_api_key)])
    def recognize_base64(payload: OcrBase64Payload) -> OcrResult:
        raw = _decode_base64_payload(payload.image_base64)
        prep_opts = payload.preprocess or PreprocessOptions(enabled=cfg.enable_preprocessing)
        req = OcrRequest(
            lang=payload.lang,
            provider=payload.provider or None,
            mode=payload.mode,
            preprocess=prep_opts,
            options=payload.options,
        )
        return _run_queued_sync(raw, req)

    @app.post(
        "/ocr/jobs",
        status_code=202,
        response_model=JobSubmitResponse,
        dependencies=[Depends(verify_api_key)],
    )
    async def submit_job_multipart(
        image: UploadFile = File(...),
        lang: str = Form("ara+eng"),
        provider: Optional[str] = Form(None),
        mode: OcrMode = Form("auto"),
        priority: int = Form(0),
        preprocess: Optional[str] = Form(None),
        options: Optional[str] = Form(None),
    ) -> JobSubmitResponse:
        raw = _decode_image_bytes(await image.read())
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
        return _enqueue_job(raw, req, priority=priority)

    @app.post(
        "/ocr/jobs/base64",
        status_code=202,
        response_model=JobSubmitResponse,
        dependencies=[Depends(verify_api_key)],
    )
    def submit_job_base64(payload: OcrBase64Payload) -> JobSubmitResponse:
        raw = _decode_base64_payload(payload.image_base64)
        prep_opts = payload.preprocess or PreprocessOptions(enabled=cfg.enable_preprocessing)
        req = OcrRequest(
            lang=payload.lang,
            provider=payload.provider or None,
            mode=payload.mode,
            preprocess=prep_opts,
            options=payload.options,
        )
        return _enqueue_job(raw, req)

    @app.get(
        "/ocr/jobs/{job_id}",
        response_model=JobStatusResponse,
        dependencies=[Depends(verify_api_key)],
    )
    def get_job_status(job_id: str) -> JobStatusResponse:
        try:
            return q_service.get_status(job_id)
        except JobNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.delete(
        "/ocr/jobs/{job_id}",
        response_model=JobStatusResponse,
        dependencies=[Depends(verify_api_key)],
    )
    def cancel_job(job_id: str) -> JobStatusResponse:
        try:
            return q_service.cancel(job_id)
        except JobNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    return app


app = create_app()

from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field

OcrMode = Literal["printed", "handwriting", "auto"]
JobStatus = Literal["queued", "processing", "completed", "failed", "cancelled"]


class PreprocessOptions(BaseModel):
    enabled: bool = True
    pad_px: int = Field(default=8, ge=0, le=64)
    min_height: int = Field(default=64, ge=0, le=512)
    grayscale: bool = False
    normalize_contrast: bool = False


class OcrRequest(BaseModel):
    lang: str = "ara+eng"
    provider: Optional[str] = None
    mode: OcrMode = "auto"
    preprocess: PreprocessOptions = Field(default_factory=PreprocessOptions)
    options: dict[str, Any] = Field(default_factory=dict)


class OcrBase64Payload(BaseModel):
    image_base64: str = Field(..., min_length=1)
    lang: str = "ara+eng"
    provider: Optional[str] = None
    mode: OcrMode = "auto"
    preprocess: Optional[PreprocessOptions] = None
    options: dict[str, Any] = Field(default_factory=dict)


class OcrLine(BaseModel):
    text: str
    confidence: Optional[float] = None
    bbox: Optional[list[list[float]]] = None


class OcrResult(BaseModel):
    text: str
    lines: list[OcrLine] = Field(default_factory=list)
    confidence: Optional[float] = None
    durationMs: int = 0
    lang: str
    provider: str
    model: Optional[str] = None
    engine: str
    meta: dict[str, Any] = Field(default_factory=dict)


class ProviderInfo(BaseModel):
    id: str
    name: str
    available: bool
    isDefault: bool
    supportsHandwriting: bool = False
    languages: list[str] = Field(default_factory=list)
    loadedModels: list[str] = Field(default_factory=list)
    error: Optional[str] = None


class WarmupPayload(BaseModel):
    lang: str = "ar"
    provider: Optional[str] = None
    options: dict[str, Any] = Field(default_factory=dict)


class QueueStats(BaseModel):
    backend: str
    workers: int
    queuedCount: int
    processingCount: int
    maxSize: int


class JobSubmitResponse(BaseModel):
    jobId: str
    status: JobStatus
    queuePosition: int = 0
    provider: str
    createdAt: str


class JobStatusResponse(BaseModel):
    jobId: str
    status: JobStatus
    queuePosition: int = 0
    provider: str
    createdAt: str
    startedAt: Optional[str] = None
    completedAt: Optional[str] = None
    result: Optional[OcrResult] = None
    error: Optional[str] = None


class HealthResponse(BaseModel):
    status: str = "ok"
    defaultProvider: str
    engine: str
    models_dir: str
    loaded_languages: list[str] = Field(default_factory=list)
    providers: list[ProviderInfo] = Field(default_factory=list)
    queue: Optional[QueueStats] = None

from __future__ import annotations

import io
import logging
import threading
import time
import uuid
from datetime import datetime
from typing import Optional

from PIL import Image

from ..config import Settings
from ..preprocessing import preprocess_image
from ..providers.base import ProviderUnavailableError
from ..registry import ProviderRegistry
from ..schemas import (
    JobStatusResponse,
    JobSubmitResponse,
    OcrRequest,
    OcrResult,
    PreprocessOptions,
    QueueStats,
)
from .base import JobNotFoundError, QueueBackend, QueuedJob

logger = logging.getLogger("uvicorn.error")


class QueueService:
    """Manages queued OCR jobs, bounded background workers, and per-provider concurrency."""

    def __init__(
        self,
        backend: QueueBackend,
        registry: ProviderRegistry,
        workers: int = 1,
        job_ttl_seconds: int = 600,
    ) -> None:
        self.backend = backend
        self.registry = registry
        self.workers_count = max(1, workers)
        self.job_ttl_seconds = max(30, job_ttl_seconds)

        self._cv = threading.Condition()
        self._stop_event = threading.Event()
        self._workers: list[threading.Thread] = []
        self._started = False

        self._events_lock = threading.Lock()
        self._job_events: dict[str, threading.Event] = {}

        # Guard local GPU/CPU providers so concurrent workers never oversubscribe VRAM/state
        self._provider_locks_guard = threading.Lock()
        self._provider_locks: dict[str, threading.Semaphore] = {}

    def _get_provider_semaphore(self, provider_id: str) -> threading.Semaphore:
        with self._provider_locks_guard:
            if provider_id not in self._provider_locks:
                # Local inference providers (nuqta, paddle, fallback) run strictly 1 at a time
                limit = 2 if provider_id == "vlm" else 1
                self._provider_locks[provider_id] = threading.Semaphore(limit)
            return self._provider_locks[provider_id]

    def start(self) -> None:
        with self._cv:
            if self._started:
                return
            self._stop_event.clear()
            recovered = self.backend.recover_stale()
            if recovered:
                logger.info("Recovered %d interrupted OCR job(s) into queue", recovered)
            for idx in range(self.workers_count):
                t = threading.Thread(
                    target=self._worker_loop,
                    name=f"ocr-queue-worker-{idx + 1}",
                    daemon=True,
                )
                t.start()
                self._workers.append(t)
            self._started = True

    def stop(self) -> None:
        with self._cv:
            if not self._started:
                return
            self._stop_event.set()
            self._cv.notify_all()
        for t in self._workers:
            t.join(timeout=3.0)
        self._workers.clear()
        with self._events_lock:
            for ev in self._job_events.values():
                ev.set()
            self._job_events.clear()
        self.backend.close()
        self._started = False

    def _signal_job(self, job_id: str) -> None:
        with self._events_lock:
            ev = self._job_events.get(job_id)
            if ev is not None:
                ev.set()

    def _worker_loop(self) -> None:
        last_purge = time.monotonic()
        while not self._stop_event.is_set():
            job = self.backend.claim_next()
            if job is None:
                if time.monotonic() - last_purge >= 30.0:
                    self._cleanup_expired()
                    last_purge = time.monotonic()
                with self._cv:
                    if not self._stop_event.is_set():
                        self._cv.wait(timeout=0.5)
                continue

            self._execute_job(job)

            if time.monotonic() - last_purge >= 30.0:
                self._cleanup_expired()
                last_purge = time.monotonic()

    def _cleanup_expired(self) -> None:
        try:
            removed = self.backend.purge_expired(self.job_ttl_seconds)
            if removed > 0:
                with self._events_lock:
                    for jid in list(self._job_events.keys()):
                        try:
                            self.backend.get_job(jid)
                        except JobNotFoundError:
                            self._job_events.pop(jid, None)
        except Exception as exc:
            logger.warning("Queue purge failed: %s", exc)

    def _execute_job(self, job: QueuedJob) -> None:
        try:
            if not job.image_bytes:
                raise RuntimeError("Missing image payload for queued job")

            pil_img = Image.open(io.BytesIO(job.image_bytes)).convert("RGB")
            prep_opts = PreprocessOptions(**job.preprocess_dict)
            req = OcrRequest(
                lang=job.lang,
                provider=job.provider,
                mode=job.mode,  # type: ignore[arg-type]
                preprocess=prep_opts,
                options=job.options_dict,
            )

            provider = self.registry.get(job.provider)
            sem = self._get_provider_semaphore(provider.provider_id)
            with sem:
                prepared = preprocess_image(pil_img, req.preprocess)
                result = provider.recognize(prepared, req)

            queue_wait_ms = 0
            try:
                created_dt = datetime.fromisoformat(job.created_at)
                if job.started_at:
                    started_dt = datetime.fromisoformat(job.started_at)
                    queue_wait_ms = max(0, int((started_dt - created_dt).total_seconds() * 1000))
            except ValueError:
                pass

            result.meta["jobId"] = job.job_id
            result.meta["queueWaitMs"] = queue_wait_ms
            self.backend.complete(job.job_id, result.model_dump())
        except ProviderUnavailableError as exc:
            self.backend.fail(job.job_id, str(exc))
        except Exception as exc:
            self.backend.fail(job.job_id, str(exc))
        finally:
            self._signal_job(job.job_id)

    def submit(
        self,
        image_bytes: bytes,
        req: OcrRequest,
        priority: int = 0,
    ) -> JobSubmitResponse:
        if not self._started:
            self.start()
        # Resolve target provider synchronously so unknown/unavailable errors fail fast
        provider = self.registry.get(req.provider)
        target_provider_id = (req.provider or self.registry.default_provider).strip().lower()

        job_id = uuid.uuid4().hex
        ev = threading.Event()
        with self._events_lock:
            self._job_events[job_id] = ev

        job = QueuedJob(
            job_id=job_id,
            provider=target_provider_id or provider.provider_id,
            lang=req.lang,
            mode=req.mode,
            preprocess_dict=req.preprocess.model_dump(),
            options_dict=req.options,
            image_bytes=image_bytes,
            priority=priority,
        )
        try:
            stored = self.backend.enqueue(job)
        except Exception:
            with self._events_lock:
                self._job_events.pop(job_id, None)
            raise

        with self._cv:
            self._cv.notify()

        return JobSubmitResponse(
            jobId=stored.job_id,
            status=stored.status,
            queuePosition=stored.queue_position,
            provider=stored.provider,
            createdAt=stored.created_at,
        )

    def get_status(self, job_id: str) -> JobStatusResponse:
        job = self.backend.get_job(job_id)
        result = OcrResult(**job.result_dict) if job.result_dict else None
        return JobStatusResponse(
            jobId=job.job_id,
            status=job.status,
            queuePosition=job.queue_position,
            provider=job.provider,
            createdAt=job.created_at,
            startedAt=job.started_at,
            completedAt=job.completed_at,
            result=result,
            error=job.error,
        )

    def wait_for_job(self, job_id: str, timeout_sec: float) -> Optional[JobStatusResponse]:
        """Block until the queued job reaches a terminal state or timeout expires."""
        status = self.get_status(job_id)
        if status.status in ("completed", "failed", "cancelled"):
            return status

        with self._events_lock:
            ev = self._job_events.get(job_id)

        if ev is not None:
            ev.wait(timeout=timeout_sec)
        else:
            deadline = time.monotonic() + timeout_sec
            while time.monotonic() < deadline:
                status = self.get_status(job_id)
                if status.status in ("completed", "failed", "cancelled"):
                    return status
                time.sleep(0.05)

        final_status = self.get_status(job_id)
        if final_status.status in ("completed", "failed", "cancelled"):
            return final_status
        return None

    def cancel(self, job_id: str) -> JobStatusResponse:
        job = self.backend.cancel(job_id)
        if job.status in ("cancelled", "completed", "failed"):
            self._signal_job(job_id)
        result = OcrResult(**job.result_dict) if job.result_dict else None
        return JobStatusResponse(
            jobId=job.job_id,
            status=job.status,
            queuePosition=job.queue_position,
            provider=job.provider,
            createdAt=job.created_at,
            startedAt=job.started_at,
            completedAt=job.completed_at,
            result=result,
            error=job.error,
        )

    def stats(self) -> QueueStats:
        return self.backend.stats(workers=self.workers_count)


def build_queue_backend(settings: Settings) -> QueueBackend:
    backend_name = (settings.queue_backend or "sqlite").strip().lower()
    if backend_name == "memory":
        from .memory_backend import MemoryQueueBackend

        return MemoryQueueBackend(max_size=settings.queue_max_size)
    if backend_name == "redis":
        from .redis_backend import RedisQueueBackend

        return RedisQueueBackend(
            redis_url=settings.redis_url,
            max_size=settings.queue_max_size,
        )
    if backend_name == "sqlite":
        from .sqlite_backend import SqliteQueueBackend

        return SqliteQueueBackend(
            db_path=settings.queue_db_path,
            max_size=settings.queue_max_size,
        )
    raise ValueError(
        f"Unsupported OCR_QUEUE_BACKEND '{backend_name}'. Expected 'sqlite', 'memory', or 'redis'."
    )

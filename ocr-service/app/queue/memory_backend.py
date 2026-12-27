from __future__ import annotations

import threading
from datetime import datetime, timezone
from typing import Any, Optional

from ..schemas import QueueStats
from .base import JobNotFoundError, QueueBackend, QueueFullError, QueuedJob, utc_now_iso


class MemoryQueueBackend(QueueBackend):
    """Thread-safe in-memory queue backend (ideal for unit tests or stateless setups)."""

    backend_name = "memory"

    def __init__(self, max_size: int = 100) -> None:
        self.max_size = max_size
        self._lock = threading.RLock()
        self._jobs: dict[str, QueuedJob] = {}
        self._pending_ids: list[str] = []

    def _active_count(self) -> int:
        return sum(1 for j in self._jobs.values() if j.status in ("queued", "processing"))

    def _position_of(self, job_id: str) -> int:
        try:
            return self._pending_ids.index(job_id) + 1
        except ValueError:
            return 0

    def enqueue(self, job: QueuedJob) -> QueuedJob:
        with self._lock:
            if self._active_count() >= self.max_size:
                raise QueueFullError(f"OCR queue is full ({self.max_size} active jobs).")

            self._jobs[job.job_id] = job
            self._pending_ids.append(job.job_id)
            if job.priority != 0:
                self._pending_ids.sort(
                    key=lambda jid: -self._jobs[jid].priority
                )
            job.queue_position = self._position_of(job.job_id)
            return job

    def claim_next(self) -> Optional[QueuedJob]:
        with self._lock:
            while self._pending_ids:
                next_id = self._pending_ids.pop(0)
                job = self._jobs.get(next_id)
                if job and job.status == "queued":
                    job.status = "processing"
                    job.started_at = utc_now_iso()
                    job.queue_position = 0
                    return job
            return None

    def complete(self, job_id: str, result_dict: dict[str, Any]) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            job.status = "completed"
            job.completed_at = utc_now_iso()
            job.result_dict = result_dict
            job.image_bytes = None
            job.queue_position = 0

    def fail(self, job_id: str, error: str) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            job.status = "failed"
            job.completed_at = utc_now_iso()
            job.error = error
            job.image_bytes = None
            job.queue_position = 0

    def cancel(self, job_id: str) -> QueuedJob:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                raise JobNotFoundError(f"Job '{job_id}' not found")
            if job.status == "queued":
                job.status = "cancelled"
                job.completed_at = utc_now_iso()
                job.image_bytes = None
                job.queue_position = 0
                if job_id in self._pending_ids:
                    self._pending_ids.remove(job_id)
            else:
                job.queue_position = self._position_of(job_id)
            return job

    def get_job(self, job_id: str) -> QueuedJob:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                raise JobNotFoundError(f"Job '{job_id}' not found")
            job.queue_position = self._position_of(job_id)
            return job

    def stats(self, workers: int) -> QueueStats:
        with self._lock:
            queued = sum(1 for j in self._jobs.values() if j.status == "queued")
            processing = sum(1 for j in self._jobs.values() if j.status == "processing")
            return QueueStats(
                backend=self.backend_name,
                workers=workers,
                queuedCount=queued,
                processingCount=processing,
                maxSize=self.max_size,
            )

    def purge_expired(self, ttl_seconds: int) -> int:
        now = datetime.now(timezone.utc)
        removed = 0
        with self._lock:
            to_delete: list[str] = []
            for jid, job in self._jobs.items():
                if job.status in ("completed", "failed", "cancelled") and job.completed_at:
                    try:
                        completed_dt = datetime.fromisoformat(job.completed_at)
                        if (now - completed_dt).total_seconds() >= ttl_seconds:
                            to_delete.append(jid)
                    except ValueError:
                        pass
            for jid in to_delete:
                self._jobs.pop(jid, None)
                removed += 1
        return removed

    def recover_stale(self) -> int:
        return 0

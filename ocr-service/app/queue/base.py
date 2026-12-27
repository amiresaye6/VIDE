from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Optional

from ..schemas import JobStatus, QueueStats


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class QueueFullError(RuntimeError):
    """Raised when the OCR job queue has reached its configured capacity."""


class JobNotFoundError(KeyError):
    """Raised when a requested job ID does not exist or has expired."""


@dataclass
class QueuedJob:
    job_id: str
    provider: str
    lang: str
    mode: str
    preprocess_dict: dict[str, Any]
    options_dict: dict[str, Any]
    image_bytes: Optional[bytes] = None
    priority: int = 0
    status: JobStatus = "queued"
    created_at: str = field(default_factory=utc_now_iso)
    started_at: Optional[str] = None
    completed_at: Optional[str] = None
    result_dict: Optional[dict[str, Any]] = None
    error: Optional[str] = None
    queue_position: int = 0


class QueueBackend(ABC):
    """Port / abstract interface for interchangeable OCR job queue backends."""

    backend_name: str = "base"

    @abstractmethod
    def enqueue(self, job: QueuedJob) -> QueuedJob:
        """Persist job and return it with initial queue_position. Raises QueueFullError if full."""

    @abstractmethod
    def claim_next(self) -> Optional[QueuedJob]:
        """Atomically transition the next queued job to processing and return it (with image_bytes)."""

    @abstractmethod
    def complete(self, job_id: str, result_dict: dict[str, Any]) -> None:
        """Mark job completed and store canonical result dictionary."""

    @abstractmethod
    def fail(self, job_id: str, error: str) -> None:
        """Mark job failed and store error message."""

    @abstractmethod
    def cancel(self, job_id: str) -> QueuedJob:
        """Cancel a queued job if still queued; raises JobNotFoundError if missing."""

    @abstractmethod
    def get_job(self, job_id: str) -> QueuedJob:
        """Fetch job metadata/result and live queue_position; raises JobNotFoundError if missing."""

    @abstractmethod
    def stats(self, workers: int) -> QueueStats:
        """Return queue depth and worker statistics."""

    @abstractmethod
    def purge_expired(self, ttl_seconds: int) -> int:
        """Delete terminal jobs older than ttl_seconds and return deleted count."""

    @abstractmethod
    def recover_stale(self) -> int:
        """Recover stale processing jobs after an unclean shutdown."""

    def close(self) -> None:
        """Release any open handles or connections."""

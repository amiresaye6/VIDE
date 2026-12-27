from __future__ import annotations

import importlib.util
import json
from typing import Any, Optional

from ..schemas import QueueStats
from .base import JobNotFoundError, QueueBackend, QueueFullError, QueuedJob, utc_now_iso


class RedisQueueBackend(QueueBackend):
    """Optional Redis-backed QueueBackend adapter for multi-host scaling."""

    backend_name = "redis"

    def __init__(self, redis_url: str, max_size: int = 100, key_prefix: str = "ocr:queue") -> None:
        if importlib.util.find_spec("redis") is None:
            raise RuntimeError(
                "OCR_QUEUE_BACKEND=redis requires the 'redis' Python package (pip install redis)."
            )
        if not redis_url:
            raise RuntimeError("OCR_REDIS_URL is required when OCR_QUEUE_BACKEND=redis.")

        import redis

        self.max_size = max_size
        self.key_prefix = key_prefix
        self._client = redis.Redis.from_url(redis_url, decode_responses=False)
        self._pending_key = f"{key_prefix}:pending"
        self._processing_key = f"{key_prefix}:processing"

    def _job_key(self, job_id: str) -> str:
        return f"{self.key_prefix}:job:{job_id}"

    def _blob_key(self, job_id: str) -> str:
        return f"{self.key_prefix}:blob:{job_id}"

    def enqueue(self, job: QueuedJob) -> QueuedJob:
        queued_cnt = int(self._client.llen(self._pending_key))
        proc_cnt = int(self._client.scard(self._processing_key))
        if queued_cnt + proc_cnt >= self.max_size:
            raise QueueFullError(f"OCR queue is full ({self.max_size} active jobs).")

        pipe = self._client.pipeline()
        pipe.set(self._blob_key(job.job_id), job.image_bytes or b"")
        pipe.hset(
            self._job_key(job.job_id),
            mapping={
                "job_id": job.job_id,
                "status": "queued",
                "provider": job.provider,
                "lang": job.lang,
                "mode": job.mode,
                "preprocess_json": json.dumps(job.preprocess_dict),
                "options_json": json.dumps(job.options_dict),
                "priority": str(job.priority),
                "created_at": job.created_at,
            },
        )
        pipe.rpush(self._pending_key, job.job_id)
        results = pipe.execute()
        job.queue_position = int(results[-1])
        return job

    def claim_next(self) -> Optional[QueuedJob]:
        raw_id = self._client.lpop(self._pending_key)
        if not raw_id:
            return None
        job_id = raw_id.decode("utf-8") if isinstance(raw_id, bytes) else str(raw_id)
        data = self._client.hgetall(self._job_key(job_id))
        if not data:
            return None
        decoded = {k.decode("utf-8"): v.decode("utf-8") for k, v in data.items()}
        if decoded.get("status") != "queued":
            return None

        started = utc_now_iso()
        pipe = self._client.pipeline()
        pipe.hset(self._job_key(job_id), mapping={"status": "processing", "started_at": started})
        pipe.sadd(self._processing_key, job_id)
        pipe.execute()

        blob = self._client.get(self._blob_key(job_id))
        return QueuedJob(
            job_id=job_id,
            provider=decoded["provider"],
            lang=decoded["lang"],
            mode=decoded["mode"],
            preprocess_dict=json.loads(decoded["preprocess_json"]),
            options_dict=json.loads(decoded["options_json"]),
            image_bytes=blob,
            priority=int(decoded.get("priority", "0")),
            status="processing",
            created_at=decoded["created_at"],
            started_at=started,
            queue_position=0,
        )

    def complete(self, job_id: str, result_dict: dict[str, Any]) -> None:
        pipe = self._client.pipeline()
        pipe.hset(
            self._job_key(job_id),
            mapping={
                "status": "completed",
                "completed_at": utc_now_iso(),
                "result_json": json.dumps(result_dict),
            },
        )
        pipe.srem(self._processing_key, job_id)
        pipe.delete(self._blob_key(job_id))
        pipe.execute()

    def fail(self, job_id: str, error: str) -> None:
        pipe = self._client.pipeline()
        pipe.hset(
            self._job_key(job_id),
            mapping={
                "status": "failed",
                "completed_at": utc_now_iso(),
                "error": error,
            },
        )
        pipe.srem(self._processing_key, job_id)
        pipe.delete(self._blob_key(job_id))
        pipe.execute()

    def cancel(self, job_id: str) -> QueuedJob:
        job = self.get_job(job_id)
        if job.status == "queued":
            pipe = self._client.pipeline()
            pipe.lrem(self._pending_key, 0, job_id)
            pipe.hset(
                self._job_key(job_id),
                mapping={"status": "cancelled", "completed_at": utc_now_iso()},
            )
            pipe.delete(self._blob_key(job_id))
            pipe.execute()
            return self.get_job(job_id)
        return job

    def get_job(self, job_id: str) -> QueuedJob:
        data = self._client.hgetall(self._job_key(job_id))
        if not data:
            raise JobNotFoundError(f"Job '{job_id}' not found")
        decoded = {k.decode("utf-8"): v.decode("utf-8") for k, v in data.items()}
        pos = 0
        if decoded["status"] == "queued":
            raw_list = self._client.lrange(self._pending_key, 0, -1)
            ids = [x.decode("utf-8") if isinstance(x, bytes) else str(x) for x in raw_list]
            if job_id in ids:
                pos = ids.index(job_id) + 1
        return QueuedJob(
            job_id=job_id,
            provider=decoded["provider"],
            lang=decoded["lang"],
            mode=decoded["mode"],
            preprocess_dict=json.loads(decoded["preprocess_json"]),
            options_dict=json.loads(decoded["options_json"]),
            priority=int(decoded.get("priority", "0")),
            status=decoded["status"],  # type: ignore[arg-type]
            created_at=decoded["created_at"],
            started_at=decoded.get("started_at"),
            completed_at=decoded.get("completed_at"),
            result_dict=json.loads(decoded["result_json"]) if decoded.get("result_json") else None,
            error=decoded.get("error"),
            queue_position=pos,
        )

    def stats(self, workers: int) -> QueueStats:
        return QueueStats(
            backend=self.backend_name,
            workers=workers,
            queuedCount=int(self._client.llen(self._pending_key)),
            processingCount=int(self._client.scard(self._processing_key)),
            maxSize=self.max_size,
        )

    def purge_expired(self, ttl_seconds: int) -> int:
        return 0

    def recover_stale(self) -> int:
        return 0

    def close(self) -> None:
        try:
            self._client.close()
        except Exception:
            pass

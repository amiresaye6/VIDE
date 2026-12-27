from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

from ..schemas import QueueStats
from .base import JobNotFoundError, QueueBackend, QueueFullError, QueuedJob, utc_now_iso


class SqliteQueueBackend(QueueBackend):
    """100% offline persistent SQLite (WAL) job queue with filesystem blob cleanup."""

    backend_name = "sqlite"

    def __init__(self, db_path: Path, max_size: int = 100) -> None:
        self.db_path = Path(db_path).resolve()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.blobs_dir = self.db_path.parent / "queue_blobs"
        self.blobs_dir.mkdir(parents=True, exist_ok=True)
        self.max_size = max_size
        self._lock = threading.RLock()

        self._conn = sqlite3.connect(
            str(self.db_path),
            timeout=15.0,
            check_same_thread=False,
        )
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL;")
            self._conn.execute("PRAGMA synchronous=NORMAL;")
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS ocr_jobs (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,
                    job_id TEXT NOT NULL UNIQUE,
                    status TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    lang TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    preprocess_json TEXT NOT NULL,
                    options_json TEXT NOT NULL,
                    blob_path TEXT,
                    priority INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    started_at TEXT,
                    completed_at TEXT,
                    result_json TEXT,
                    error TEXT
                )
                """
            )
            self._conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_ocr_jobs_status_prio_seq ON ocr_jobs(status, priority DESC, seq ASC)"
            )
            self._conn.commit()

    def _blob_file(self, job_id: str) -> Path:
        return self.blobs_dir / f"{job_id}.png"

    @staticmethod
    def _delete_blob(blob_path: Optional[str]) -> None:
        if not blob_path:
            return
        try:
            Path(blob_path).unlink(missing_ok=True)
        except OSError:
            pass

    def _position_locked(self, seq: int, priority: int) -> int:
        row = self._conn.execute(
            """
            SELECT COUNT(*) AS pos
            FROM ocr_jobs
            WHERE status = 'queued'
              AND (priority > ? OR (priority = ? AND seq <= ?))
            """,
            (priority, priority, seq),
        ).fetchone()
        return int(row["pos"]) if row else 0

    def _row_to_job(self, row: sqlite3.Row, include_blob: bool = False) -> QueuedJob:
        img_bytes: Optional[bytes] = None
        if include_blob and row["blob_path"]:
            p = Path(row["blob_path"])
            if p.is_file():
                img_bytes = p.read_bytes()

        pos = 0
        if row["status"] == "queued":
            pos = self._position_locked(int(row["seq"]), int(row["priority"]))

        return QueuedJob(
            job_id=row["job_id"],
            provider=row["provider"],
            lang=row["lang"],
            mode=row["mode"],
            preprocess_dict=json.loads(row["preprocess_json"]),
            options_dict=json.loads(row["options_json"]),
            image_bytes=img_bytes,
            priority=int(row["priority"]),
            status=row["status"],
            created_at=row["created_at"],
            started_at=row["started_at"],
            completed_at=row["completed_at"],
            result_dict=json.loads(row["result_json"]) if row["result_json"] else None,
            error=row["error"],
            queue_position=pos,
        )

    def enqueue(self, job: QueuedJob) -> QueuedJob:
        if job.image_bytes is None:
            raise ValueError("QueuedJob.image_bytes is required")

        blob_path = self._blob_file(job.job_id)
        blob_path.write_bytes(job.image_bytes)

        with self._lock:
            try:
                active_row = self._conn.execute(
                    "SELECT COUNT(*) AS cnt FROM ocr_jobs WHERE status IN ('queued', 'processing')"
                ).fetchone()
                if active_row and int(active_row["cnt"]) >= self.max_size:
                    self._delete_blob(str(blob_path))
                    raise QueueFullError(f"OCR queue is full ({self.max_size} active jobs).")

                cur = self._conn.execute(
                    """
                    INSERT INTO ocr_jobs (
                        job_id, status, provider, lang, mode,
                        preprocess_json, options_json, blob_path,
                        priority, created_at
                    )
                    VALUES (?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        job.job_id,
                        job.provider,
                        job.lang,
                        job.mode,
                        json.dumps(job.preprocess_dict),
                        json.dumps(job.options_dict),
                        str(blob_path),
                        job.priority,
                        job.created_at,
                    ),
                )
                self._conn.commit()
                seq = int(cur.lastrowid)
                job.queue_position = self._position_locked(seq, job.priority)
                return job
            except Exception:
                if not isinstance(blob_path, type(None)):
                    # Only clean up if insert failed; QueueFullError already deleted it
                    if not self._conn.execute(
                        "SELECT 1 FROM ocr_jobs WHERE job_id = ?", (job.job_id,)
                    ).fetchone():
                        self._delete_blob(str(blob_path))
                raise

    def claim_next(self) -> Optional[QueuedJob]:
        with self._lock:
            row = self._conn.execute(
                """
                SELECT * FROM ocr_jobs
                WHERE status = 'queued'
                ORDER BY priority DESC, seq ASC
                LIMIT 1
                """
            ).fetchone()
            if not row:
                return None

            started = utc_now_iso()
            self._conn.execute(
                "UPDATE ocr_jobs SET status = 'processing', started_at = ? WHERE seq = ?",
                (started, row["seq"]),
            )
            self._conn.commit()

            updated = self._conn.execute(
                "SELECT * FROM ocr_jobs WHERE seq = ?", (row["seq"],)
            ).fetchone()
            return self._row_to_job(updated, include_blob=True)

    def complete(self, job_id: str, result_dict: dict[str, Any]) -> None:
        with self._lock:
            row = self._conn.execute(
                "SELECT blob_path FROM ocr_jobs WHERE job_id = ?", (job_id,)
            ).fetchone()
            self._conn.execute(
                """
                UPDATE ocr_jobs
                SET status = 'completed', completed_at = ?, result_json = ?, blob_path = NULL
                WHERE job_id = ?
                """,
                (utc_now_iso(), json.dumps(result_dict), job_id),
            )
            self._conn.commit()
            if row:
                self._delete_blob(row["blob_path"])

    def fail(self, job_id: str, error: str) -> None:
        with self._lock:
            row = self._conn.execute(
                "SELECT blob_path FROM ocr_jobs WHERE job_id = ?", (job_id,)
            ).fetchone()
            self._conn.execute(
                """
                UPDATE ocr_jobs
                SET status = 'failed', completed_at = ?, error = ?, blob_path = NULL
                WHERE job_id = ?
                """,
                (utc_now_iso(), error, job_id),
            )
            self._conn.commit()
            if row:
                self._delete_blob(row["blob_path"])

    def cancel(self, job_id: str) -> QueuedJob:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM ocr_jobs WHERE job_id = ?", (job_id,)
            ).fetchone()
            if not row:
                raise JobNotFoundError(f"Job '{job_id}' not found")
            if row["status"] == "queued":
                self._conn.execute(
                    """
                    UPDATE ocr_jobs
                    SET status = 'cancelled', completed_at = ?, blob_path = NULL
                    WHERE job_id = ?
                    """,
                    (utc_now_iso(), job_id),
                )
                self._conn.commit()
                self._delete_blob(row["blob_path"])
                row = self._conn.execute(
                    "SELECT * FROM ocr_jobs WHERE job_id = ?", (job_id,)
                ).fetchone()
            return self._row_to_job(row, include_blob=False)

    def get_job(self, job_id: str) -> QueuedJob:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM ocr_jobs WHERE job_id = ?", (job_id,)
            ).fetchone()
            if not row:
                raise JobNotFoundError(f"Job '{job_id}' not found")
            return self._row_to_job(row, include_blob=False)

    def stats(self, workers: int) -> QueueStats:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT status, COUNT(*) AS cnt
                FROM ocr_jobs
                WHERE status IN ('queued', 'processing')
                GROUP BY status
                """
            ).fetchall()
            counts = {r["status"]: int(r["cnt"]) for r in rows}
            return QueueStats(
                backend=self.backend_name,
                workers=workers,
                queuedCount=counts.get("queued", 0),
                processingCount=counts.get("processing", 0),
                maxSize=self.max_size,
            )

    def purge_expired(self, ttl_seconds: int) -> int:
        cutoff = (datetime.now(timezone.utc) - timedelta(seconds=ttl_seconds)).isoformat()
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT job_id, blob_path
                FROM ocr_jobs
                WHERE status IN ('completed', 'failed', 'cancelled')
                  AND completed_at IS NOT NULL
                  AND completed_at <= ?
                """,
                (cutoff,),
            ).fetchall()
            if not rows:
                return 0
            for r in rows:
                self._delete_blob(r["blob_path"])
            self._conn.execute(
                """
                DELETE FROM ocr_jobs
                WHERE status IN ('completed', 'failed', 'cancelled')
                  AND completed_at IS NOT NULL
                  AND completed_at <= ?
                """,
                (cutoff,),
            )
            self._conn.commit()
            return len(rows)

    def recover_stale(self) -> int:
        """Re-queue leftover 'processing' jobs from an interrupted run if their blob still exists."""
        with self._lock:
            rows = self._conn.execute(
                "SELECT job_id, blob_path FROM ocr_jobs WHERE status = 'processing'"
            ).fetchall()
            recovered = 0
            for r in rows:
                blob = r["blob_path"]
                if blob and Path(blob).is_file():
                    self._conn.execute(
                        "UPDATE ocr_jobs SET status = 'queued', started_at = NULL WHERE job_id = ?",
                        (r["job_id"],),
                    )
                    recovered += 1
                else:
                    self._conn.execute(
                        """
                        UPDATE ocr_jobs
                        SET status = 'failed', completed_at = ?, error = 'Interrupted before completion'
                        WHERE job_id = ?
                        """,
                        (utc_now_iso(), r["job_id"]),
                    )
            self._conn.commit()
            return recovered

    def close(self) -> None:
        with self._lock:
            try:
                self._conn.close()
            except sqlite3.Error:
                pass

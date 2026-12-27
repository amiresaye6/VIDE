import base64
import concurrent.futures
import io
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

SERVICE_ROOT = Path(__file__).resolve().parent.parent
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402
from app.providers.base import OcrProvider  # noqa: E402
from app.queue import MemoryQueueBackend, QueueService, SqliteQueueBackend  # noqa: E402
from app.queue.base import QueuedJob  # noqa: E402
from app.registry import ProviderRegistry  # noqa: E402
from app.schemas import OcrRequest, OcrResult  # noqa: E402


def _make_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 24), color=(255, 255, 255)).save(buf, format="PNG")
    return buf.getvalue()


class SlowSerializedProvider(OcrProvider):
    provider_id = "slow"
    display_name = "Slow Test Provider"

    def __init__(self, delay_sec: float = 0.05) -> None:
        self.delay_sec = delay_sec
        self._lock = threading.Lock()
        self.active = 0
        self.max_active = 0
        self.calls: list[str] = []

    def is_available(self):
        return True, None

    def loaded_models(self):
        return ["slow-v1"]

    def warmup(self, lang="ar", options=None):
        return {"status": "ready", "provider": self.provider_id, "lang": lang}

    def recognize(self, image, request: OcrRequest) -> OcrResult:
        with self._lock:
            self.active += 1
            if self.active > self.max_active:
                self.max_active = self.active
        try:
            time.sleep(self.delay_sec)
            label = str(request.options.get("label", "OK"))
            with self._lock:
                self.calls.append(label)
            return OcrResult(
                text=label,
                confidence=0.95,
                durationMs=int(self.delay_sec * 1000),
                lang="ar",
                provider=self.provider_id,
                model="slow-v1",
                engine=self.provider_id,
            )
        finally:
            with self._lock:
                self.active -= 1


class QueueTests(unittest.TestCase):
    def test_concurrent_sync_requests_are_serialized_by_worker(self):
        slow = SlowSerializedProvider(delay_sec=0.05)
        reg = ProviderRegistry(default_provider="slow")
        reg.register("slow", slow)
        settings = Settings(default_provider="slow", queue_backend="memory", queue_workers=1)
        q = QueueService(backend=MemoryQueueBackend(max_size=20), registry=reg, workers=1)
        app = create_app(settings=settings, registry=reg, queue_service=q)
        png = _make_png_bytes()

        with TestClient(app) as client:
            def call_one(idx: int):
                return client.post(
                    "/ocr",
                    files={"image": ("crop.png", png, "image/png")},
                    data={"lang": "ara", "options": f'{{"label": "JOB_{idx}"}}'},
                )

            with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
                responses = list(pool.map(call_one, range(6)))

        self.assertTrue(all(r.status_code == 200 for r in responses))
        self.assertEqual(slow.max_active, 1)
        self.assertEqual(len(slow.calls), 6)

    def test_async_job_lifecycle_and_cancellation(self):
        slow = SlowSerializedProvider(delay_sec=0.12)
        reg = ProviderRegistry(default_provider="slow")
        reg.register("slow", slow)
        settings = Settings(default_provider="slow", queue_backend="memory", queue_workers=1)
        q = QueueService(backend=MemoryQueueBackend(max_size=10), registry=reg, workers=1)
        app = create_app(settings=settings, registry=reg, queue_service=q)
        png = _make_png_bytes()

        with TestClient(app) as client:
            j1 = client.post(
                "/ocr/jobs",
                files={"image": ("crop.png", png, "image/png")},
                data={"lang": "ara", "options": '{"label": "FIRST"}'},
            )
            self.assertEqual(j1.status_code, 202)
            j1_id = j1.json()["jobId"]

            j2 = client.post(
                "/ocr/jobs",
                files={"image": ("crop.png", png, "image/png")},
                data={"lang": "ara", "options": '{"label": "SECOND"}'},
            )
            self.assertEqual(j2.status_code, 202)
            j2_id = j2.json()["jobId"]

            cancel_res = client.delete(f"/ocr/jobs/{j2_id}")
            self.assertEqual(cancel_res.status_code, 200)
            self.assertEqual(cancel_res.json()["status"], "cancelled")

            deadline = time.time() + 5.0
            final = None
            while time.time() < deadline:
                st = client.get(f"/ocr/jobs/{j1_id}")
                self.assertEqual(st.status_code, 200)
                if st.json()["status"] == "completed":
                    final = st.json()
                    break
                time.sleep(0.03)

            self.assertIsNotNone(final)
            self.assertEqual(final["result"]["text"], "FIRST")
            self.assertNotIn("SECOND", slow.calls)

            b64 = base64.b64encode(png).decode("ascii")
            j3 = client.post(
                "/ocr/jobs/base64",
                json={"image_base64": b64, "lang": "eng", "options": {"label": "B64"}},
            )
            self.assertEqual(j3.status_code, 202)

    def test_queue_full_returns_429(self):
        slow = SlowSerializedProvider(delay_sec=0.15)
        reg = ProviderRegistry(default_provider="slow")
        reg.register("slow", slow)
        settings = Settings(default_provider="slow", queue_backend="memory", queue_workers=1)
        q = QueueService(backend=MemoryQueueBackend(max_size=1), registry=reg, workers=1)
        app = create_app(settings=settings, registry=reg, queue_service=q)
        png = _make_png_bytes()

        with TestClient(app) as client:
            first = client.post(
                "/ocr/jobs",
                files={"image": ("crop.png", png, "image/png")},
                data={"lang": "ara"},
            )
            self.assertEqual(first.status_code, 202)

            second = client.post(
                "/ocr/jobs",
                files={"image": ("crop.png", png, "image/png")},
                data={"lang": "ara"},
            )
            self.assertEqual(second.status_code, 429)

            health = client.get("/health").json()
            self.assertEqual(health["queue"]["maxSize"], 1)

    def test_sqlite_backend_persists_and_recovers_stale_jobs(self):
        png = _make_png_bytes()
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "queue.db"
            backend = SqliteQueueBackend(db_path=db_path, max_size=10)
            job = QueuedJob(
                job_id="job-1",
                provider="slow",
                lang="ara",
                mode="auto",
                preprocess_dict={},
                options_dict={},
                image_bytes=png,
            )
            backend.enqueue(job)
            claimed = backend.claim_next()
            self.assertIsNotNone(claimed)
            self.assertEqual(claimed.status, "processing")
            backend.close()

            # Simulate restart after unclean shutdown
            backend2 = SqliteQueueBackend(db_path=db_path, max_size=10)
            recovered = backend2.recover_stale()
            self.assertEqual(recovered, 1)
            reclaimed = backend2.claim_next()
            self.assertIsNotNone(reclaimed)
            self.assertEqual(reclaimed.job_id, "job-1")
            backend2.complete("job-1", {"text": "DONE", "lang": "ar", "provider": "slow", "engine": "slow"})
            done = backend2.get_job("job-1")
            self.assertEqual(done.status, "completed")
            self.assertEqual(done.result_dict["text"], "DONE")
            backend2.close()


if __name__ == "__main__":
    unittest.main()

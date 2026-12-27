const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

test('ocrService HTTP client communicates with decoupled ocr-service endpoints', async () => {
  const received = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bodyText = Buffer.concat(chunks).toString('utf8');
    received.push({ method: req.method, url: req.url, auth: req.headers.authorization, bodyText });

    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/health') {
      res.end(
        JSON.stringify({
          status: 'ok',
          defaultProvider: 'mock',
          engine: 'mock',
          models_dir: '/tmp/models',
          loaded_languages: ['ar'],
          providers: [{ id: 'mock', name: 'Mock OCR', available: true, isDefault: true }],
          queue: { backend: 'sqlite', workers: 1, queuedCount: 0, processingCount: 0, maxSize: 100 },
        })
      );
      return;
    }
    if (req.url === '/queue/stats') {
      res.end(JSON.stringify({ backend: 'sqlite', workers: 1, queuedCount: 1, processingCount: 1, maxSize: 100 }));
      return;
    }
    if (req.url === '/ocr/jobs' && req.method === 'POST') {
      res.statusCode = 202;
      res.end(JSON.stringify({ jobId: 'job-123', status: 'queued', queuePosition: 2, provider: 'mock', createdAt: '2026-12-27T00:00:00Z' }));
      return;
    }
    if (req.url === '/ocr/jobs/job-123' && req.method === 'GET') {
      res.end(JSON.stringify({ jobId: 'job-123', status: 'completed', queuePosition: 0, provider: 'mock', createdAt: '2026-12-27T00:00:00Z', result: { text: 'QUEUED_TEXT', provider: 'mock', engine: 'mock', durationMs: 15, lang: 'ar' } }));
      return;
    }
    if (req.url === '/ocr/jobs/job-123' && req.method === 'DELETE') {
      res.end(JSON.stringify({ jobId: 'job-123', status: 'cancelled', queuePosition: 0, provider: 'mock', createdAt: '2026-12-27T00:00:00Z' }));
      return;
    }
    if (req.url === '/providers') {
      res.end(JSON.stringify([{ id: 'mock', name: 'Mock OCR', available: true, isDefault: true }]));
      return;
    }
    if (req.url === '/warmup') {
      res.end(JSON.stringify({ status: 'ready', provider: 'mock', lang: 'ar' }));
      return;
    }
    if (req.url === '/ocr') {
      res.end(
        JSON.stringify({
          text: 'EXTRACTED',
          provider: 'vlm',
          engine: 'vlm',
          durationMs: 12,
          lang: 'ar',
        })
      );
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const prevUrl = process.env.OCR_SERVICE_URL;
  const prevKey = process.env.OCR_API_KEY;
  process.env.OCR_SERVICE_URL = `http://127.0.0.1:${port}`;
  process.env.OCR_API_KEY = 'test-key';

  // Clear cached modules so config picks up env vars
  delete require.cache[require.resolve('../config')];
  delete require.cache[require.resolve('../services/ocrService')];
  const ocrService = require('../services/ocrService');

  try {
    const health = await ocrService.checkOcrHealth();
    assert.equal(health.ok, true);
    assert.equal(health.provider, 'mock');
    assert.equal(health.providers.length, 1);
    assert.equal(health.queue.backend, 'sqlite');

    const qStats = await ocrService.getQueueStats();
    assert.equal(qStats.queuedCount, 1);

    const submitted = await ocrService.submitOcrJob(Buffer.from('png'), 'ara+eng', { provider: 'mock' });
    assert.equal(submitted.jobId, 'job-123');
    assert.equal(submitted.queuePosition, 2);

    const polled = await ocrService.getOcrJobStatus('job-123');
    assert.equal(polled.status, 'completed');
    assert.equal(polled.result.text, 'QUEUED_TEXT');

    const cancelled = await ocrService.cancelOcrJob('job-123');
    assert.equal(cancelled.status, 'cancelled');

    const providers = await ocrService.getOcrProviders();
    assert.equal(providers[0].id, 'mock');

    const warm = await ocrService.warmupOcr('ar', 'mock');
    assert.equal(warm.status, 'ready');

    const ocrRes = await ocrService.recognizePngBuffer(Buffer.from('png'), 'ara+eng', {
      provider: 'vlm',
      mode: 'handwriting',
    });
    assert.equal(ocrRes.text, 'EXTRACTED');
    assert.equal(ocrRes.provider, 'vlm');

    assert.ok(received.every((r) => r.auth === 'Bearer test-key'));
    const ocrReq = received.find((r) => r.url === '/ocr');
    assert.ok(ocrReq.bodyText.includes('vlm'));
    assert.ok(ocrReq.bodyText.includes('handwriting'));
  } finally {
    if (prevUrl === undefined) delete process.env.OCR_SERVICE_URL;
    else process.env.OCR_SERVICE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.OCR_API_KEY;
    else process.env.OCR_API_KEY = prevKey;
    delete require.cache[require.resolve('../config')];
    delete require.cache[require.resolve('../services/ocrService')];
    await new Promise((resolve) => server.close(resolve));
  }
});

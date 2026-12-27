const config = require('../config');

function buildAuthHeaders() {
  if (!config.ocrApiKey) return {};
  return {
    Authorization: `Bearer ${config.ocrApiKey}`,
  };
}

function buildOcrFormData(pngBuffer, ocrLang = 'ara+eng', options = {}) {
  const formData = new FormData();
  const blob = new Blob([pngBuffer], { type: 'image/png' });
  formData.append('image', blob, 'crop.png');
  formData.append('lang', ocrLang || 'ara+eng');

  const targetProvider = options.provider || config.ocrProvider;
  if (targetProvider) {
    formData.append('provider', targetProvider);
  }
  if (options.mode) {
    formData.append('mode', options.mode);
  }
  if (options.priority !== undefined && options.priority !== null) {
    formData.append('priority', String(options.priority));
  }
  return formData;
}

async function parseErrorResponse(res, fallbackPrefix) {
  let detail = '';
  try {
    const text = await res.text();
    if (text) {
      try {
        const parsed = JSON.parse(text);
        detail = parsed?.detail || parsed?.error || text;
      } catch {
        detail = text;
      }
    }
  } catch {
    // ignore read error
  }
  const err = new Error(`${fallbackPrefix} (${res.status})${detail ? `: ${detail}` : ''}`);
  err.statusCode = res.status;
  return err;
}

async function checkOcrHealth() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${config.ocrServiceUrl}/health`, {
      headers: buildAuthHeaders(),
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        provider: config.ocrProvider || config.ocrEngine,
        engine: config.ocrEngine,
        error: `HTTP ${res.status}`,
      };
    }
    const data = await res.json();
    const activeProvider =
      data.defaultProvider || data.engine || config.ocrProvider || config.ocrEngine;
    return {
      ok: true,
      provider: activeProvider,
      engine: data.engine || activeProvider,
      modelsDir: data.models_dir,
      loadedLanguages: data.loaded_languages || [],
      providers: Array.isArray(data.providers) ? data.providers : [],
      queue: data.queue || null,
    };
  } catch (err) {
    return {
      ok: false,
      provider: config.ocrProvider || config.ocrEngine,
      engine: config.ocrEngine,
      error: err.message || 'OCR service unreachable',
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function getOcrProviders() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${config.ocrServiceUrl}/providers`, {
      headers: buildAuthHeaders(),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw await parseErrorResponse(res, 'OCR providers error');
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function getQueueStats() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${config.ocrServiceUrl}/queue/stats`, {
      headers: buildAuthHeaders(),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw await parseErrorResponse(res, 'OCR queue stats error');
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function warmupOcr(lang = 'ar', provider = null) {
  const formData = new FormData();
  formData.append('lang', lang || 'ar');
  const targetProvider = provider || config.ocrProvider;
  if (targetProvider) {
    formData.append('provider', targetProvider);
  }

  const res = await fetch(`${config.ocrServiceUrl}/warmup`, {
    method: 'POST',
    headers: buildAuthHeaders(),
    body: formData,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res, 'OCR warmup failed');
  }
  return await res.json();
}

async function recognizePngBuffer(pngBuffer, ocrLang = 'ara+eng', options = {}) {
  const formData = buildOcrFormData(pngBuffer, ocrLang, options);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.ocrTimeoutMs);

  try {
    const res = await fetch(`${config.ocrServiceUrl}/ocr`, {
      method: 'POST',
      headers: buildAuthHeaders(),
      body: formData,
      signal: controller.signal,
    });

    if (!res.ok) {
      throw await parseErrorResponse(res, 'OCR service error');
    }

    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function submitOcrJob(pngBuffer, ocrLang = 'ara+eng', options = {}) {
  const formData = buildOcrFormData(pngBuffer, ocrLang, options);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(`${config.ocrServiceUrl}/ocr/jobs`, {
      method: 'POST',
      headers: buildAuthHeaders(),
      body: formData,
      signal: controller.signal,
    });

    if (!res.ok) {
      throw await parseErrorResponse(res, 'OCR job submission error');
    }

    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function getOcrJobStatus(jobId) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(
      `${config.ocrServiceUrl}/ocr/jobs/${encodeURIComponent(jobId)}`,
      {
        headers: buildAuthHeaders(),
        signal: controller.signal,
      }
    );

    if (!res.ok) {
      throw await parseErrorResponse(res, 'OCR job status error');
    }

    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function cancelOcrJob(jobId) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(
      `${config.ocrServiceUrl}/ocr/jobs/${encodeURIComponent(jobId)}`,
      {
        method: 'DELETE',
        headers: buildAuthHeaders(),
        signal: controller.signal,
      }
    );

    if (!res.ok) {
      throw await parseErrorResponse(res, 'OCR job cancel error');
    }

    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  checkOcrHealth,
  getOcrProviders,
  getQueueStats,
  warmupOcr,
  recognizePngBuffer,
  submitOcrJob,
  getOcrJobStatus,
  cancelOcrJob,
};

const config = require('../config');

function buildAuthHeaders() {
  if (!config.ocrApiKey) return {};
  return {
    Authorization: `Bearer ${config.ocrApiKey}`,
  };
}

async function checkOcrHealth() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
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
    const activeProvider = data.defaultProvider || data.engine || config.ocrProvider || config.ocrEngine;
    return {
      ok: true,
      provider: activeProvider,
      engine: data.engine || activeProvider,
      modelsDir: data.models_dir,
      loadedLanguages: data.loaded_languages || [],
      providers: Array.isArray(data.providers) ? data.providers : [],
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
      const detail = await res.text().catch(() => '');
      throw new Error(`OCR providers error (${res.status}): ${detail}`);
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
    const detail = await res.text().catch(() => '');
    throw new Error(`OCR warmup failed: HTTP ${res.status}${detail ? ` - ${detail}` : ''}`);
  }
  return await res.json();
}

async function recognizePngBuffer(pngBuffer, ocrLang = 'ara+eng', options = {}) {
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
      const detail = await res.text().catch(() => '');
      throw new Error(`OCR service error (${res.status}): ${detail}`);
    }

    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  checkOcrHealth,
  getOcrProviders,
  warmupOcr,
  recognizePngBuffer,
};

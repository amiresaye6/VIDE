const config = require('../config');

async function checkOcrHealth() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${config.ocrServiceUrl}/health`, {
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, engine: config.ocrEngine, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return {
      ok: true,
      engine: data.engine || config.ocrEngine,
      modelsDir: data.models_dir,
      loadedLanguages: data.loaded_languages || [],
    };
  } catch (err) {
    return {
      ok: false,
      engine: config.ocrEngine,
      error: err.message || 'OCR service unreachable',
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function recognizePngBuffer(pngBuffer, ocrLang = 'ara+eng') {
  const formData = new FormData();
  const blob = new Blob([pngBuffer], { type: 'image/png' });
  formData.append('image', blob, 'crop.png');
  formData.append('lang', ocrLang || 'ara+eng');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.ocrTimeoutMs);

  try {
    const res = await fetch(`${config.ocrServiceUrl}/ocr`, {
      method: 'POST',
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
  recognizePngBuffer,
};

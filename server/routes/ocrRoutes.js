const express = require('express');
const fs = require('fs');
const { getSafeImagePath } = require('../services/fsScanner');
const { cropRegionToPng } = require('../services/imageCropper');
const { recognizePngBuffer } = require('../services/ocrService');

const router = express.Router();

router.post('/region', async (req, res, next) => {
  try {
    const { project, filmId, filename, box, ocrLang, rotation, provider, mode } = req.body || {};
    if (!project || !filmId || !filename || !box) {
      return res.status(400).json({ error: 'project, filmId, filename, and box are required' });
    }

    const imagePath = getSafeImagePath(project, filmId, filename);
    if (!fs.existsSync(imagePath)) {
      return res.status(404).json({ error: 'Source scan image not found' });
    }

    const pngBuffer = await cropRegionToPng(imagePath, box, rotation);
    const ocrResult = await recognizePngBuffer(pngBuffer, ocrLang || 'ara+eng', {
      provider,
      mode,
    });
    res.json(ocrResult);
  } catch (err) {
    if (err.name === 'AbortError' || String(err.message).includes('fetch failed')) {
      return res.status(503).json({
        error: 'OCR service is unreachable. Ensure ocr-service is running and OCR_SERVICE_URL is reachable.',
      });
    }
    next(err);
  }
});

module.exports = router;

const express = require('express');
const fs = require('fs');
const { getSafeImagePath } = require('../services/fsScanner');
const { cropRegionToPng } = require('../services/imageCropper');
const {
  cancelOcrJob,
  getOcrJobStatus,
  recognizePngBuffer,
  submitOcrJob,
} = require('../services/ocrService');

const router = express.Router();

function handleOcrError(err, res, next) {
  if (err.name === 'AbortError' || String(err.message).includes('fetch failed')) {
    return res.status(503).json({
      error: 'OCR service is unreachable. Ensure ocr-service is running and OCR_SERVICE_URL is reachable.',
    });
  }
  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  return next(err);
}

async function prepareRegionPng(body) {
  const { project, filmId, filename, box, rotation } = body || {};
  if (!project || !filmId || !filename || !box) {
    const err = new Error('project, filmId, filename, and box are required');
    err.statusCode = 400;
    throw err;
  }

  const imagePath = getSafeImagePath(project, filmId, filename);
  if (!fs.existsSync(imagePath)) {
    const err = new Error('Source scan image not found');
    err.statusCode = 404;
    throw err;
  }

  return cropRegionToPng(imagePath, box, rotation);
}

router.post('/region', async (req, res, next) => {
  try {
    const { ocrLang, provider, mode } = req.body || {};
    const pngBuffer = await prepareRegionPng(req.body);
    const ocrResult = await recognizePngBuffer(pngBuffer, ocrLang || 'ara+eng', {
      provider,
      mode,
    });
    res.json(ocrResult);
  } catch (err) {
    handleOcrError(err, res, next);
  }
});

router.post('/jobs', async (req, res, next) => {
  try {
    const { ocrLang, provider, mode, priority } = req.body || {};
    const pngBuffer = await prepareRegionPng(req.body);
    const job = await submitOcrJob(pngBuffer, ocrLang || 'ara+eng', {
      provider,
      mode,
      priority,
    });
    res.status(202).json(job);
  } catch (err) {
    handleOcrError(err, res, next);
  }
});

router.get('/jobs/:jobId', async (req, res, next) => {
  try {
    const status = await getOcrJobStatus(req.params.jobId);
    res.json(status);
  } catch (err) {
    handleOcrError(err, res, next);
  }
});

router.delete('/jobs/:jobId', async (req, res, next) => {
  try {
    const status = await cancelOcrJob(req.params.jobId);
    res.json(status);
  } catch (err) {
    handleOcrError(err, res, next);
  }
});

module.exports = router;

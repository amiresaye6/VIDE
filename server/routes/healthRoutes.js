const express = require('express');
const os = require('os');
const fs = require('fs');
const config = require('../config');
const { getDb } = require('../db/database');
const { checkArchiveRootAccessible, listProjectsFromDisk } = require('../services/fsScanner');
const { checkOcrHealth, getOcrProviders, getQueueStats, warmupOcr } = require('../services/ocrService');

const router = express.Router();

function getLanUrls(port) {
  const urls = [];
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

router.get('/', async (req, res, next) => {
  try {
    const db = getDb();
    const archiveOk = checkArchiveRootAccessible();
    const projects = archiveOk ? listProjectsFromDisk() : [];
    const ocr = await checkOcrHealth();

    const stats = db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM projects) AS projectCount,
           (SELECT COUNT(*) FROM films) AS filmCount,
           (SELECT COUNT(*) FROM chapter_entries) AS chapterCount,
           (SELECT COUNT(*) FROM chapter_entries WHERE status = 'confirmed') AS confirmedCount`
      )
      .get();

    const dbExists = fs.existsSync(config.dbPath);
    const dbSizeBytes = dbExists ? fs.statSync(config.dbPath).size : 0;

    res.json({
      status: 'ok',
      archiveRoot: config.archiveRoot,
      archiveRootAccessible: archiveOk,
      diskProjectCount: projects.length,
      dbPath: config.dbPath,
      dbSizeBytes,
      stats,
      ocr,
      lanUrls: getLanUrls(config.port),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/ocr-providers', async (req, res, next) => {
  try {
    const providers = await getOcrProviders();
    res.json({ providers });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

router.get('/ocr-queue', async (req, res) => {
  try {
    const queue = await getQueueStats();
    res.json({ queue });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

router.post('/ocr-warmup', async (req, res) => {
  try {
    const lang = req.body?.lang || 'ar';
    const provider = req.body?.provider || null;
    const data = await warmupOcr(lang, provider);
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

module.exports = router;

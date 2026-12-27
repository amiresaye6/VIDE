const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const rootDir = path.resolve(__dirname, '..');

function resolveFromRoot(targetPath, fallback) {
  const raw = targetPath || fallback;
  return path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(rootDir, raw);
}

let currentArchiveRoot = resolveFromRoot(process.env.ARCHIVE_ROOT, './sample_archive');

const configuredOcrProvider = (process.env.OCR_PROVIDER || process.env.OCR_ENGINE || '').trim();

const config = {
  rootDir,
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  get archiveRoot() {
    return currentArchiveRoot;
  },
  setArchiveRoot(newPath) {
    if (newPath && String(newPath).trim()) {
      currentArchiveRoot = resolveFromRoot(String(newPath).trim(), './sample_archive');
    }
    return currentArchiveRoot;
  },
  dbPath: resolveFromRoot(process.env.DB_PATH, './data/vide.db'),
  ocrEngine: configuredOcrProvider || 'service-default',
  ocrProvider: configuredOcrProvider,
  ocrServiceUrl: (process.env.OCR_SERVICE_URL || 'http://127.0.0.1:8001').replace(/\/+$/, ''),
  ocrTimeoutMs: Number(process.env.OCR_TIMEOUT_MS || 20000),
  ocrApiKey: (process.env.OCR_API_KEY || '').trim(),
};

module.exports = config;

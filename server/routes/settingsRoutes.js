const express = require('express');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { setAppSetting } = require('../db/database');
const { listProjectsFromDisk } = require('../services/fsScanner');

const router = express.Router();

function persistArchiveRootToEnv(newRoot) {
  const envPath = path.join(config.rootDir, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const content = fs.readFileSync(envPath, 'utf8');
    const lines = content.split(/\r?\n/);
    let replaced = false;
    const updated = lines.map((line) => {
      if (/^\s*ARCHIVE_ROOT\s*=/.test(line)) {
        replaced = true;
        return `ARCHIVE_ROOT=${newRoot}`;
      }
      return line;
    });
    if (!replaced) updated.push(`ARCHIVE_ROOT=${newRoot}`);
    fs.writeFileSync(envPath, updated.join('\n'), 'utf8');
  } catch {
    // Non-fatal if .env is read-only
  }
}

function getWindowsDrives() {
  const drives = [];
  for (let code = 65; code <= 90; code++) {
    const drivePath = `${String.fromCharCode(code)}:\\`;
    try {
      if (fs.existsSync(drivePath)) {
        drives.push({ name: drivePath, path: drivePath });
      }
    } catch {
      // ignore inaccessible drive
    }
  }
  return drives;
}

router.get('/archive-root', (req, res) => {
  let accessible = false;
  try {
    fs.accessSync(config.archiveRoot, fs.constants.R_OK);
    accessible = fs.statSync(config.archiveRoot).isDirectory();
  } catch {
    accessible = false;
  }
  res.json({
    archiveRoot: config.archiveRoot,
    accessible,
    projectCount: accessible ? listProjectsFromDisk().length : 0,
  });
});

router.put('/archive-root', (req, res) => {
  const rawPath = String(req.body?.archiveRoot || '').trim();
  if (!rawPath) {
    return res.status(400).json({ error: 'يرجى إدخال مسار مجلد المشاريع' });
  }

  const resolved = path.isAbsolute(rawPath)
    ? path.normalize(rawPath)
    : path.resolve(config.rootDir, rawPath);

  try {
    fs.accessSync(resolved, fs.constants.R_OK);
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      return res.status(400).json({ error: 'المسار المحدد ليس مجلداً صالحاً' });
    }
  } catch {
    return res.status(400).json({
      error: `تعذر الوصول إلى المسار "${resolved}" أو أنه غير موجود`,
    });
  }

  config.setArchiveRoot(resolved);
  setAppSetting('archive_root', resolved);
  persistArchiveRootToEnv(resolved);

  const projects = listProjectsFromDisk();
  res.json({
    archiveRoot: config.archiveRoot,
    accessible: true,
    projectCount: projects.length,
  });
});

router.get('/browse', (req, res) => {
  const target = String(req.query.path || '').trim();

  if (!target) {
    if (process.platform === 'win32') {
      return res.json({
        currentPath: '',
        parentPath: null,
        directories: getWindowsDrives(),
      });
    }
    return res.json({
      currentPath: '/',
      parentPath: null,
      directories: [],
    });
  }

  const resolved = path.resolve(target);
  try {
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      return res.status(400).json({ error: 'المسار المحدد ليس مجلداً' });
    }
    const entries = fs.readdirSync(resolved, { withFileTypes: true });
    const directories = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => ({
        name: e.name,
        path: path.join(resolved, e.name),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

    const parsed = path.parse(resolved);
    const isDriveRoot = parsed.root.toLowerCase() === resolved.toLowerCase();
    const parentPath = isDriveRoot ? '' : path.dirname(resolved);

    res.json({
      currentPath: resolved,
      parentPath,
      directories,
    });
  } catch (err) {
    res.status(400).json({ error: `تعذر استعراض المسار: ${err.message}` });
  }
});

module.exports = router;

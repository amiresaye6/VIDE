const fs = require('fs');
const path = require('path');
const config = require('../config');
const { parseFilmChapters } = require('./chapterParser');

function isPathInside(parentPath, childPath) {
  const resolvedParent = path.resolve(parentPath);
  const resolvedChild = path.resolve(childPath);
  if (resolvedParent === resolvedChild) return false;
  const rel = path.relative(resolvedParent, resolvedChild);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function getSafeProjectPath(projectName) {
  if (!projectName || projectName.includes('/') || projectName.includes('\\')) {
    throw Object.assign(new Error('Invalid project name'), { statusCode: 400 });
  }
  const projectPath = path.resolve(config.archiveRoot, projectName);
  if (!isPathInside(config.archiveRoot, projectPath)) {
    throw Object.assign(new Error('Access denied: invalid project path'), { statusCode: 403 });
  }
  return projectPath;
}

function getSafeFilmPath(projectName, filmId) {
  const filmStr = String(filmId || '').trim();
  if (!/^\d+$/.test(filmStr)) {
    throw Object.assign(new Error('Invalid film number'), { statusCode: 400 });
  }
  const projectPath = getSafeProjectPath(projectName);
  const filmPath = path.resolve(projectPath, filmStr);
  if (!isPathInside(projectPath, filmPath)) {
    throw Object.assign(new Error('Access denied: invalid film path'), { statusCode: 403 });
  }
  return filmPath;
}

function getSafeImagePath(projectName, filmId, filename) {
  if (!filename || filename.includes('/') || filename.includes('\\')) {
    throw Object.assign(new Error('Invalid image filename'), { statusCode: 400 });
  }
  const filmPath = getSafeFilmPath(projectName, filmId);
  const imagePath = path.resolve(filmPath, filename);
  if (!isPathInside(filmPath, imagePath)) {
    throw Object.assign(new Error('Access denied: invalid image path'), { statusCode: 403 });
  }
  return imagePath;
}

function checkArchiveRootAccessible() {
  try {
    fs.accessSync(config.archiveRoot, fs.constants.R_OK);
    const stat = fs.statSync(config.archiveRoot);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

function listProjectsFromDisk() {
  if (!checkArchiveRootAccessible()) {
    return [];
  }
  const entries = fs.readdirSync(config.archiveRoot, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

function listFilmsFromDisk(projectName) {
  const projectPath = getSafeProjectPath(projectName);
  if (!fs.existsSync(projectPath)) {
    throw Object.assign(new Error(`Project "${projectName}" not found`), { statusCode: 404 });
  }
  const entries = fs.readdirSync(projectPath, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && /^\d+$/.test(entry.name))
    .map((entry) => Number(entry.name))
    .sort((a, b) => a - b);
}

function scanFilmChaptersFromDisk(projectName, filmId) {
  const filmPath = getSafeFilmPath(projectName, filmId);
  if (!fs.existsSync(filmPath)) {
    throw Object.assign(new Error(`Film ${filmId} not found in project "${projectName}"`), {
      statusCode: 404,
    });
  }
  const entries = fs.readdirSync(filmPath, { withFileTypes: true });
  const files = entries.filter((e) => e.isFile()).map((e) => e.name);
  return parseFilmChapters(files);
}

module.exports = {
  isPathInside,
  getSafeProjectPath,
  getSafeFilmPath,
  getSafeImagePath,
  checkArchiveRootAccessible,
  listProjectsFromDisk,
  listFilmsFromDisk,
  scanFilmChaptersFromDisk,
};

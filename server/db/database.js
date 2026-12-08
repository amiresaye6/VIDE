const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config');

const FIXED_FIELD_COLORS = [
  '#EF4444', // 1st: Red
  '#22C55E', // 2nd: Green
  '#A855F7', // 3rd: Purple
  '#EAB308', // 4th: Yellow
  '#3B82F6', // 5th: Blue
  '#F97316', // 6th: Orange
  '#06B6D4', // 7th: Cyan
  '#EC4899', // 8th: Pink
  '#14B8A6', // 9th: Teal
  '#6366F1', // 10th: Indigo
];

function getFieldColor(index) {
  return FIXED_FIELD_COLORS[index % FIXED_FIELD_COLORS.length];
}

function slugifyFieldKey(label, index) {
  const cleaned = String(label || '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || `field_${index + 1}`;
}

let dbInstance = null;

function getDb() {
  if (dbInstance) return dbInstance;

  const dbDir = path.dirname(config.dbPath);
  fs.mkdirSync(dbDir, { recursive: true });

  dbInstance = new DatabaseSync(config.dbPath);
  const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  dbInstance.exec(schemaSql);
  return dbInstance;
}

function withTransaction(fn) {
  const db = getDb();
  db.exec('BEGIN');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch (_) {
      // Ignore rollback error if transaction wasn't active
    }
    throw err;
  }
}

function ensureProject(projectName) {
  const db = getDb();
  let row = db.prepare('SELECT * FROM projects WHERE name = ?').get(projectName);
  if (!row) {
    const res = db
      .prepare('INSERT INTO projects (name) VALUES (?)')
      .run(projectName);
    row = db.prepare('SELECT * FROM projects WHERE id = ?').get(res.lastInsertRowid);
  }
  return row;
}

function ensureFilm(projectId, filmNumber) {
  const db = getDb();
  let row = db
    .prepare('SELECT * FROM films WHERE project_id = ? AND film_number = ?')
    .get(projectId, filmNumber);
  if (!row) {
    const res = db
      .prepare('INSERT INTO films (project_id, film_number, status) VALUES (?, ?, ?)')
      .run(projectId, filmNumber, 'not_started');
    row = db.prepare('SELECT * FROM films WHERE id = ?').get(res.lastInsertRowid);
  }
  return row;
}

function getProjectFields(projectName) {
  const db = getDb();
  const project = db.prepare('SELECT * FROM projects WHERE name = ?').get(projectName);
  if (!project) return [];
  return db
    .prepare(
      `SELECT id, field_key AS fieldKey, label, sort_order AS sortOrder,
              color_hex AS colorHex, ocr_lang AS ocrLang, is_required AS isRequired
       FROM contract_fields
       WHERE project_id = ?
       ORDER BY sort_order ASC, id ASC`
    )
    .all(project.id)
    .map((f) => ({ ...f, isRequired: Boolean(f.isRequired) }));
}

function saveProjectFields(projectName, fields) {
  return withTransaction((db) => {
    const project = ensureProject(projectName);
    const existing = db
      .prepare('SELECT id FROM contract_fields WHERE project_id = ?')
      .all(project.id);
    const existingIds = new Set(existing.map((r) => r.id));

    const keptIds = new Set();
    const usedKeys = new Set();

    fields.forEach((field, idx) => {
      const label = String(field.label || '').trim();
      if (!label) return;

      let key = slugifyFieldKey(field.fieldKey || label, idx);
      let suffix = 2;
      while (usedKeys.has(key)) {
        key = `${slugifyFieldKey(field.fieldKey || label, idx)}_${suffix++}`;
      }
      usedKeys.add(key);

      const colorHex = getFieldColor(idx);
      const ocrLang = ['ara+eng', 'ara', 'eng'].includes(field.ocrLang)
        ? field.ocrLang
        : 'ara+eng';
      const isRequired = field.isRequired ? 1 : 0;

      if (field.id && existingIds.has(Number(field.id))) {
        const fid = Number(field.id);
        keptIds.add(fid);
        db.prepare(
          `UPDATE contract_fields
           SET field_key = ?, label = ?, sort_order = ?, color_hex = ?, ocr_lang = ?, is_required = ?
           WHERE id = ? AND project_id = ?`
        ).run(key, label, idx, colorHex, ocrLang, isRequired, fid, project.id);
      } else {
        const res = db
          .prepare(
            `INSERT INTO contract_fields (project_id, field_key, label, sort_order, color_hex, ocr_lang, is_required)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(project.id, key, label, idx, colorHex, ocrLang, isRequired);
        keptIds.add(Number(res.lastInsertRowid));
      }
    });

    for (const oldId of existingIds) {
      if (!keptIds.has(oldId)) {
        db.prepare('DELETE FROM contract_fields WHERE id = ? AND project_id = ?').run(
          oldId,
          project.id
        );
      }
    }

    db.prepare('UPDATE projects SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(project.id);
    return getProjectFields(projectName);
  });
}

module.exports = {
  FIXED_FIELD_COLORS,
  getFieldColor,
  getDb,
  withTransaction,
  ensureProject,
  ensureFilm,
  getProjectFields,
  saveProjectFields,
};

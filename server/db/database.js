const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config');
const { VALID_FIELD_TYPES } = require('../services/fieldValidator');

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

  // Safe migration for existing databases created prior to field_type
  const cols = dbInstance.prepare('PRAGMA table_info(contract_fields)').all();
  if (!cols.some((c) => c.name === 'field_type')) {
    dbInstance.exec(
      "ALTER TABLE contract_fields ADD COLUMN field_type TEXT NOT NULL DEFAULT 'text'"
    );
  }

  // Safe migration for existing databases with single-box-per-field constraint
  const boxCols = dbInstance.prepare('PRAGMA table_info(chapter_ocr_boxes)').all();
  if (!boxCols.some((c) => c.name === 'selection_order')) {
    dbInstance.exec(`
      BEGIN;
      CREATE TABLE chapter_ocr_boxes_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chapter_entry_id INTEGER NOT NULL REFERENCES chapter_entries(id) ON DELETE CASCADE,
        field_id INTEGER NOT NULL REFERENCES contract_fields(id) ON DELETE CASCADE,
        selection_order INTEGER NOT NULL DEFAULT 1,
        page_filename TEXT NOT NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        width REAL NOT NULL,
        height REAL NOT NULL
      );
      INSERT INTO chapter_ocr_boxes_new (
        id, chapter_entry_id, field_id, selection_order, page_filename, x, y, width, height
      )
      SELECT id, chapter_entry_id, field_id, 1, page_filename, x, y, width, height
      FROM chapter_ocr_boxes;
      DROP TABLE chapter_ocr_boxes;
      ALTER TABLE chapter_ocr_boxes_new RENAME TO chapter_ocr_boxes;
      COMMIT;
    `);
  }

  // Hydrate persisted archive_root if saved in SQLite
  const savedRoot = dbInstance
    .prepare("SELECT value FROM app_settings WHERE key = 'archive_root'")
    .get();
  if (savedRoot && savedRoot.value) {
    config.setArchiveRoot(savedRoot.value);
  }

  return dbInstance;
}

function getAppSetting(key) {
  const db = getDb();
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

function setAppSetting(key, value) {
  const db = getDb();
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
  ).run(key, String(value));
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
              color_hex AS colorHex, field_type AS fieldType,
              ocr_lang AS ocrLang, is_required AS isRequired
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
      const fieldType = VALID_FIELD_TYPES.has(field.fieldType) ? field.fieldType : 'text';
      const ocrLang = ['ara+eng', 'ara', 'eng'].includes(field.ocrLang)
        ? field.ocrLang
        : 'ara+eng';
      const isRequired = field.isRequired ? 1 : 0;

      if (field.id && existingIds.has(Number(field.id))) {
        const fid = Number(field.id);
        keptIds.add(fid);
        db.prepare(
          `UPDATE contract_fields
           SET field_key = ?, label = ?, sort_order = ?, color_hex = ?,
               field_type = ?, ocr_lang = ?, is_required = ?
           WHERE id = ? AND project_id = ?`
        ).run(key, label, idx, colorHex, fieldType, ocrLang, isRequired, fid, project.id);
      } else {
        const res = db
          .prepare(
            `INSERT INTO contract_fields (
               project_id, field_key, label, sort_order, color_hex, field_type, ocr_lang, is_required
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(project.id, key, label, idx, colorHex, fieldType, ocrLang, isRequired);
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
  getAppSetting,
  setAppSetting,
  withTransaction,
  ensureProject,
  ensureFilm,
  getProjectFields,
  saveProjectFields,
};

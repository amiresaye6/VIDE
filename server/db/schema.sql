PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS contract_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  field_key TEXT NOT NULL,
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  color_hex TEXT NOT NULL,
  field_type TEXT NOT NULL DEFAULT 'text',
  ocr_lang TEXT NOT NULL DEFAULT 'ara+eng',
  is_required INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS films (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  film_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'not_started',
  last_exported_at DATETIME,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(project_id, film_number)
);

CREATE TABLE IF NOT EXISTS chapter_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  film_id INTEGER NOT NULL REFERENCES films(id) ON DELETE CASCADE,
  chapter_index INTEGER NOT NULL,
  start_filename TEXT NOT NULL,
  end_filename TEXT NOT NULL,
  page_count INTEGER NOT NULL,
  reference_filename TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(film_id, chapter_index)
);

CREATE TABLE IF NOT EXISTS chapter_field_values (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chapter_entry_id INTEGER NOT NULL REFERENCES chapter_entries(id) ON DELETE CASCADE,
  field_id INTEGER NOT NULL REFERENCES contract_fields(id) ON DELETE CASCADE,
  value TEXT NOT NULL DEFAULT '',
  UNIQUE(chapter_entry_id, field_id)
);

CREATE TABLE IF NOT EXISTS chapter_ocr_boxes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chapter_entry_id INTEGER NOT NULL REFERENCES chapter_entries(id) ON DELETE CASCADE,
  field_id INTEGER NOT NULL REFERENCES contract_fields(id) ON DELETE CASCADE,
  page_filename TEXT NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  width REAL NOT NULL,
  height REAL NOT NULL,
  UNIQUE(chapter_entry_id, field_id)
);

CREATE TABLE IF NOT EXISTS export_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  film_id INTEGER REFERENCES films(id) ON DELETE SET NULL,
  filename TEXT NOT NULL,
  row_count INTEGER NOT NULL,
  exported_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

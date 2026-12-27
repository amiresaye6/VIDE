const express = require('express');
const fs = require('fs');
const {
  getDb,
  withTransaction,
  ensureProject,
  ensureFilm,
  getProjectFields,
} = require('../db/database');
const {
  scanFilmChaptersFromDisk,
  getSafeImagePath,
} = require('../services/fsScanner');
const { getNormalizedImageStream } = require('../services/imageCropper');
const { validateChapterFields } = require('../services/fieldValidator');

const router = express.Router();

router.get('/:project/films/:filmId/chapters', (req, res, next) => {
  try {
    const projectName = req.params.project;
    const filmNumber = Number(req.params.filmId);
    const parsed = scanFilmChaptersFromDisk(projectName, filmNumber);

    const db = getDb();
    const project = ensureProject(projectName);
    const film = ensureFilm(project.id, filmNumber);
    const fields = getProjectFields(projectName);

    const entries = db
      .prepare('SELECT * FROM chapter_entries WHERE film_id = ?')
      .all(film.id);
    const entryMap = new Map(entries.map((e) => [e.chapter_index, e]));

    const getValuesStmt = db.prepare(
      'SELECT field_id AS fieldId, value FROM chapter_field_values WHERE chapter_entry_id = ?'
    );
    const getBoxesStmt = db.prepare(
      `SELECT id, field_id AS fieldId, selection_order AS selectionOrder,
              page_filename AS pageFilename, x, y, width, height
       FROM chapter_ocr_boxes
       WHERE chapter_entry_id = ?
       ORDER BY selection_order ASC, id ASC`
    );

    const chapters = parsed.chapters.map((ch) => {
      const saved = entryMap.get(ch.chapterIndex);
      const values = {};
      const boxes = [];

      if (saved) {
        for (const v of getValuesStmt.all(saved.id)) {
          values[v.fieldId] = v.value;
        }
        for (const b of getBoxesStmt.all(saved.id)) {
          boxes.push(b);
        }
      }

      return {
        ...ch,
        pages: ch.pages.map((p) => ({
          ...p,
          imageUrl: `/api/projects/${encodeURIComponent(projectName)}/films/${filmNumber}/image/${encodeURIComponent(p.filename)}`,
        })),
        entry: saved
          ? {
              status: saved.status,
              referenceFilename: saved.reference_filename,
              updatedAt: saved.updated_at,
              values,
              boxes,
            }
          : {
              status: 'empty',
              referenceFilename: ch.startFilename,
              updatedAt: null,
              values: {},
              boxes: [],
            },
      };
    });

    res.json({
      project: projectName,
      filmNumber,
      filmStatus: film.status,
      totalPages: parsed.totalPages,
      chapterCount: parsed.chapterCount,
      fields,
      chapters,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:project/films/:filmId/image/:filename', async (req, res, next) => {
  try {
    const { project, filmId, filename } = req.params;
    const imagePath = getSafeImagePath(project, filmId, filename);

    if (!fs.existsSync(imagePath)) {
      return res.status(404).json({ error: 'Image not found' });
    }

    const { buffer } = await getNormalizedImageStream(imagePath);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

router.put('/:project/films/:filmId/chapters/:chapterIndex', (req, res, next) => {
  try {
    const projectName = req.params.project;
    const filmNumber = Number(req.params.filmId);
    const chapterIndex = Number(req.params.chapterIndex);

    const parsed = scanFilmChaptersFromDisk(projectName, filmNumber);
    const targetChapter = parsed.chapters.find((c) => c.chapterIndex === chapterIndex);
    if (!targetChapter) {
      return res.status(404).json({ error: `Chapter ${chapterIndex} not found` });
    }

    const status = req.body?.status === 'confirmed' ? 'confirmed' : 'draft';
    const referenceFilename = req.body?.referenceFilename || targetChapter.startFilename;
    const values = req.body?.values || {};
    const boxes = Array.isArray(req.body?.boxes) ? req.body.boxes : [];

    if (status === 'confirmed') {
      const fields = getProjectFields(projectName);
      const validationErrors = validateChapterFields(fields, values);
      const errorMessages = Object.values(validationErrors);
      if (errorMessages.length > 0) {
        return res.status(400).json({
          error: errorMessages[0],
          validationErrors,
        });
      }
    }

    const result = withTransaction((db) => {
      const project = ensureProject(projectName);
      const film = ensureFilm(project.id, filmNumber);

      const validFieldIds = new Set(
        db
          .prepare('SELECT id FROM contract_fields WHERE project_id = ?')
          .all(project.id)
          .map((r) => r.id)
      );

      db.prepare(
        `INSERT INTO chapter_entries (
           film_id, chapter_index, start_filename, end_filename, page_count, reference_filename, status, updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(film_id, chapter_index) DO UPDATE SET
           start_filename = excluded.start_filename,
           end_filename = excluded.end_filename,
           page_count = excluded.page_count,
           reference_filename = excluded.reference_filename,
           status = excluded.status,
           updated_at = CURRENT_TIMESTAMP`
      ).run(
        film.id,
        chapterIndex,
        targetChapter.startFilename,
        targetChapter.endFilename,
        targetChapter.pageCount,
        referenceFilename,
        status
      );

      const entry = db
        .prepare('SELECT id, updated_at FROM chapter_entries WHERE film_id = ? AND chapter_index = ?')
        .get(film.id, chapterIndex);

      const upsertVal = db.prepare(
        `INSERT INTO chapter_field_values (chapter_entry_id, field_id, value)
         VALUES (?, ?, ?)
         ON CONFLICT(chapter_entry_id, field_id) DO UPDATE SET value = excluded.value`
      );

      for (const [rawFieldId, rawVal] of Object.entries(values)) {
        const fid = Number(rawFieldId);
        if (!validFieldIds.has(fid)) continue;
        upsertVal.run(entry.id, fid, String(rawVal ?? ''));
      }

      db.prepare('DELETE FROM chapter_ocr_boxes WHERE chapter_entry_id = ?').run(entry.id);
      const insertBox = db.prepare(
        `INSERT INTO chapter_ocr_boxes (
           chapter_entry_id, field_id, selection_order, page_filename, x, y, width, height
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );

      const orderByField = new Map();
      for (const b of boxes) {
        const fid = Number(b.fieldId);
        if (!validFieldIds.has(fid) || !b.pageFilename) continue;
        const nextOrder = (orderByField.get(fid) || 0) + 1;
        const selectionOrder =
          Number.isInteger(b.selectionOrder) && b.selectionOrder > 0
            ? b.selectionOrder
            : nextOrder;
        orderByField.set(fid, Math.max(nextOrder, selectionOrder));
        insertBox.run(
          entry.id,
          fid,
          selectionOrder,
          String(b.pageFilename),
          Number(b.x) || 0,
          Number(b.y) || 0,
          Number(b.width) || 0,
          Number(b.height) || 0
        );
      }

      const nextFilmStatus = 'in_progress';
      db.prepare(
        'UPDATE films SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      ).run(nextFilmStatus, film.id);

      return {
        chapterIndex,
        entryStatus: status,
        filmStatus: nextFilmStatus,
        updatedAt: entry.updated_at,
      };
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;

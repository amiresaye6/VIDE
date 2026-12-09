const express = require('express');
const {
  getDb,
  ensureProject,
  getProjectFields,
  saveProjectFields,
} = require('../db/database');
const {
  listProjectsFromDisk,
  listFilmsFromDisk,
  scanFilmChaptersFromDisk,
} = require('../services/fsScanner');

const router = express.Router();

router.get('/', (req, res, next) => {
  try {
    const db = getDb();
    const projectNames = listProjectsFromDisk();

    const projects = projectNames.map((name) => {
      const filmNumbers = listFilmsFromDisk(name);
      const dbProject = db.prepare('SELECT * FROM projects WHERE name = ?').get(name);

      let fieldCount = 0;
      let exportedFilms = 0;
      let inProgressFilms = 0;

      if (dbProject) {
        fieldCount = db
          .prepare('SELECT COUNT(*) AS cnt FROM contract_fields WHERE project_id = ?')
          .get(dbProject.id).cnt;

        const filmRows = db
          .prepare('SELECT film_number, status FROM films WHERE project_id = ?')
          .all(dbProject.id);
        const filmStatusMap = new Map(filmRows.map((f) => [f.film_number, f.status]));

        for (const fn of filmNumbers) {
          const st = filmStatusMap.get(fn) || 'not_started';
          if (st === 'exported') exportedFilms += 1;
          else if (st === 'in_progress') inProgressFilms += 1;
        }
      }

      return {
        name,
        filmCount: filmNumbers.length,
        fieldCount,
        exportedFilms,
        inProgressFilms,
        notStartedFilms: Math.max(0, filmNumbers.length - exportedFilms - inProgressFilms),
      };
    });

    res.json({ projects });
  } catch (err) {
    next(err);
  }
});

router.get('/:project/fields', (req, res, next) => {
  try {
    const projectName = req.params.project;
    const fields = getProjectFields(projectName);
    res.json({ project: projectName, fields });
  } catch (err) {
    next(err);
  }
});

router.put('/:project/fields', (req, res, next) => {
  try {
    const projectName = req.params.project;
    const diskProjects = listProjectsFromDisk();
    if (!diskProjects.includes(projectName)) {
      return res.status(404).json({ error: `Project "${projectName}" not found on disk` });
    }
    const fields = Array.isArray(req.body?.fields) ? req.body.fields : [];
    const saved = saveProjectFields(projectName, fields);
    res.json({ project: projectName, fields: saved });
  } catch (err) {
    next(err);
  }
});

router.post('/:project/fields/copy', (req, res, next) => {
  try {
    const targetProject = req.params.project;
    const sourceProject = req.body?.sourceProject;
    if (!sourceProject) {
      return res.status(400).json({ error: 'sourceProject is required' });
    }
    const sourceFields = getProjectFields(sourceProject);
    const copied = saveProjectFields(
      targetProject,
      sourceFields.map((f) => ({
        label: f.label,
        fieldKey: f.fieldKey,
        fieldType: f.fieldType || 'text',
        ocrLang: f.ocrLang,
        isRequired: f.isRequired,
      }))
    );
    res.json({ project: targetProject, fields: copied });
  } catch (err) {
    next(err);
  }
});

router.get('/:project/films', (req, res, next) => {
  try {
    const projectName = req.params.project;
    const filmNumbers = listFilmsFromDisk(projectName);
    const db = getDb();
    const dbProject = ensureProject(projectName);

    const dbFilms = db
      .prepare('SELECT * FROM films WHERE project_id = ?')
      .all(dbProject.id);
    const filmMap = new Map(dbFilms.map((f) => [f.film_number, f]));

    const films = filmNumbers.map((filmNumber) => {
      const parsed = scanFilmChaptersFromDisk(projectName, filmNumber);
      const dbFilm = filmMap.get(filmNumber);

      let confirmedChapters = 0;
      let draftChapters = 0;
      if (dbFilm) {
        const entryStats = db
          .prepare(
            `SELECT status, COUNT(*) AS cnt
             FROM chapter_entries
             WHERE film_id = ?
             GROUP BY status`
          )
          .all(dbFilm.id);
        for (const st of entryStats) {
          if (st.status === 'confirmed') confirmedChapters = st.cnt;
          if (st.status === 'draft') draftChapters = st.cnt;
        }
      }

      return {
        filmNumber,
        status: dbFilm ? dbFilm.status : 'not_started',
        chapterCount: parsed.chapterCount,
        totalPages: parsed.totalPages,
        confirmedChapters,
        draftChapters,
        lastExportedAt: dbFilm ? dbFilm.last_exported_at : null,
      };
    });

    res.json({ project: projectName, films });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

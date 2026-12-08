const express = require('express');
const { getDb } = require('../db/database');
const { buildProjectExcelBuffer } = require('../services/excelExporter');

const router = express.Router();

router.get('/:project/export', async (req, res, next) => {
  try {
    const projectName = req.params.project;
    const filmId = req.query.filmId ? Number(req.query.filmId) : null;
    const includeDrafts = req.query.includeDrafts !== 'false';
    const previewOnly = req.query.preview === '1';

    if (previewOnly) {
      const db = getDb();
      const project = db.prepare('SELECT * FROM projects WHERE name = ?').get(projectName);
      if (!project) {
        return res.json({ project: projectName, totalRows: 0, confirmedRows: 0, draftRows: 0 });
      }
      let sql = `
        SELECT ce.status, COUNT(*) AS cnt
        FROM chapter_entries ce
        JOIN films f ON f.id = ce.film_id
        WHERE f.project_id = ?
      `;
      const params = [project.id];
      if (filmId) {
        sql += ' AND f.film_number = ?';
        params.push(filmId);
      }
      sql += ' GROUP BY ce.status';
      const rows = db.prepare(sql).all(...params);
      let confirmedRows = 0;
      let draftRows = 0;
      for (const r of rows) {
        if (r.status === 'confirmed') confirmedRows = r.cnt;
        else if (r.status === 'draft') draftRows = r.cnt;
      }
      const totalRows = includeDrafts ? confirmedRows + draftRows : confirmedRows;
      return res.json({
        project: projectName,
        filmId,
        confirmedRows,
        draftRows,
        totalRows,
      });
    }

    const { buffer, filename } = await buildProjectExcelBuffer({
      projectName,
      filmId,
      includeDrafts,
    });

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
});

module.exports = router;

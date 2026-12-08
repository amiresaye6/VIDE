const ExcelJS = require('exceljs');
const { getDb, getProjectFields } = require('../db/database');

async function buildProjectExcelBuffer({ projectName, filmId = null, includeDrafts = true }) {
  const db = getDb();
  const project = db.prepare('SELECT * FROM projects WHERE name = ?').get(projectName);
  const fields = getProjectFields(projectName);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'VIDE v1';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('البيانات المستخرجة', {
    views: [{ state: 'frozen', ySplit: 1, rightToLeft: true }],
  });

  const baseColumns = [
    { header: 'الفيلم', key: 'filmNumber', width: 10 },
    { header: 'الفصل', key: 'chapterIndex', width: 10 },
    { header: 'نطاق الصفحات', key: 'pageRange', width: 24 },
    { header: 'عدد الصفحات', key: 'pageCount', width: 12 },
    { header: 'الملف المرجعي', key: 'referenceFilename', width: 20 },
  ];

  const dynamicColumns = fields.map((f) => ({
    header: f.label,
    key: `field_${f.id}`,
    width: Math.max(18, Math.min(40, f.label.length + 6)),
  }));

  const tailColumns = [
    { header: 'الحالة', key: 'status', width: 14 },
    { header: 'تاريخ التحديث', key: 'updatedAt', width: 22 },
  ];

  sheet.columns = [...baseColumns, ...dynamicColumns, ...tailColumns];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E293B' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
  headerRow.height = 24;

  let rows = [];
  if (project) {
    let query = `
      SELECT ce.id AS entryId, f.id AS filmDbId, f.film_number AS filmNumber,
             ce.chapter_index AS chapterIndex, ce.start_filename AS startFilename,
             ce.end_filename AS endFilename, ce.page_count AS pageCount,
             ce.reference_filename AS referenceFilename, ce.status, ce.updated_at AS updatedAt
      FROM chapter_entries ce
      JOIN films f ON f.id = ce.film_id
      WHERE f.project_id = ?
    `;
    const params = [project.id];

    if (filmId !== null && filmId !== undefined && filmId !== '') {
      query += ' AND f.film_number = ?';
      params.push(Number(filmId));
    }

    if (!includeDrafts) {
      query += " AND ce.status = 'confirmed'";
    }

    query += ' ORDER BY f.film_number ASC, ce.chapter_index ASC';
    rows = db.prepare(query).all(...params);
  }

  const getValuesStmt = db.prepare(
    'SELECT field_id AS fieldId, value FROM chapter_field_values WHERE chapter_entry_id = ?'
  );

  let confirmedCount = 0;
  let draftCount = 0;
  const touchedFilmDbIds = new Set();

  for (const row of rows) {
    touchedFilmDbIds.add(row.filmDbId);
    if (row.status === 'confirmed') confirmedCount += 1;
    else draftCount += 1;

    const valueRows = getValuesStmt.all(row.entryId);
    const valueMap = new Map(valueRows.map((v) => [v.fieldId, v.value]));

    const excelRow = {
      filmNumber: row.filmNumber,
      chapterIndex: row.chapterIndex,
      pageRange: `${row.startFilename} - ${row.endFilename}`,
      pageCount: row.pageCount,
      referenceFilename: row.referenceFilename || row.startFilename,
      status: row.status === 'confirmed' ? 'مؤكد' : 'مسودة',
      updatedAt: row.updatedAt,
    };

    for (const f of fields) {
      excelRow[`field_${f.id}`] = valueMap.get(f.id) || '';
    }

    const added = sheet.addRow(excelRow);
    added.alignment = { vertical: 'middle', wrapText: true };
  }

  // Summary Sheet
  const summarySheet = workbook.addWorksheet('ملخص التصدير', {
    views: [{ rightToLeft: true }],
  });
  summarySheet.columns = [
    { header: 'البند', key: 'metric', width: 28 },
    { header: 'القيمة', key: 'value', width: 40 },
  ];
  summarySheet.getRow(1).font = { bold: true };
  summarySheet.addRows([
    { metric: 'المشروع', value: projectName },
    { metric: 'النطاق', value: filmId ? `فيلم ${filmId}` : 'جميع الأفلام' },
    { metric: 'تضمين الفصول المسودة', value: includeDrafts ? 'نعم' : 'لا (المؤكدة فقط)' },
    { metric: 'إجمالي الفصول المصدرة', value: rows.length },
    { metric: 'الفصول المؤكدة', value: confirmedCount },
    { metric: 'الفصول المسودة', value: draftCount },
    { metric: 'تاريخ التصدير', value: new Date().toISOString() },
  ]);

  const dateTag = new Date().toISOString().slice(0, 10);
  const safeProject = projectName.replace(/[^\p{L}\p{N}_-]+/gu, '_');
  const scopeTag = filmId ? `Film_${filmId}` : 'All_Films';
  const filename = `${safeProject}_${scopeTag}_${dateTag}.xlsx`;

  // Mark exported films & record export log
  if (project && rows.length > 0) {
    const updateFilmStmt = db.prepare(
      "UPDATE films SET status = 'exported', last_exported_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
    );
    for (const fDbId of touchedFilmDbIds) {
      updateFilmStmt.run(fDbId);
    }

    const targetFilmDbId =
      filmId && touchedFilmDbIds.size === 1 ? Array.from(touchedFilmDbIds)[0] : null;
    db.prepare(
      'INSERT INTO export_logs (project_id, film_id, filename, row_count) VALUES (?, ?, ?, ?)'
    ).run(project.id, targetFilmDbId, filename, rows.length);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return { buffer, filename, rowCount: rows.length };
}

module.exports = { buildProjectExcelBuffer };

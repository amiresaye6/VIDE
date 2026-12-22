const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const ExcelJS = require('exceljs');

const ROOT = path.resolve(__dirname, '..', '..');
const TEST_PORT = 3499;
const TEST_DB = path.join(ROOT, 'data', 'test_vide.db');

test('Express API end-to-end: projects, dynamic fields, chapters, save, and xlsx export', async () => {
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(TEST_DB + suffix)) fs.unlinkSync(TEST_DB + suffix);
  }

  const serverProc = spawn('node', ['server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      HOST: '127.0.0.1',
      ARCHIVE_ROOT: path.join(ROOT, 'sample_archive'),
      DB_PATH: TEST_DB,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    // Wait for server to bind
    const baseUrl = `http://127.0.0.1:${TEST_PORT}`;
    let ready = false;
    for (let i = 0; i < 30; i++) {
      try {
        const r = await fetch(`${baseUrl}/api/health`);
        if (r.ok) {
          ready = true;
          break;
        }
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.equal(ready, true, 'Express server did not start in time');

    // 1. Health
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const health = await healthRes.json();
    assert.equal(health.archiveRootAccessible, true);
    assert.ok(health.diskProjectCount >= 1);

    // 2. Projects
    const projRes = await fetch(`${baseUrl}/api/projects`);
    const projData = await projRes.json();
    assert.ok(projData.projects.some((p) => p.name === 'Contract_2026_Alpha'));

    // 3. Configure dynamic fields with types
    const fieldsPut = await fetch(
      `${baseUrl}/api/projects/Contract_2026_Alpha/fields`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: [
            { label: 'Project ID', fieldType: 'code', ocrLang: 'eng', isRequired: true },
            { label: 'Project Name', fieldType: 'text', ocrLang: 'ara+eng', isRequired: true },
            { label: 'Engineer Count', fieldType: 'number', ocrLang: 'eng', isRequired: false },
            { label: 'Project Date', fieldType: 'date', ocrLang: 'eng', isRequired: false },
          ],
        }),
      }
    );
    const savedFields = await fieldsPut.json();
    assert.equal(savedFields.fields.length, 4);
    assert.equal(savedFields.fields[0].colorHex, '#EF4444');
    assert.equal(savedFields.fields[0].fieldType, 'code');
    assert.equal(savedFields.fields[1].colorHex, '#22C55E');
    assert.equal(savedFields.fields[2].colorHex, '#A855F7');
    assert.equal(savedFields.fields[3].fieldType, 'date');

    // 4. Parse chapters for Film 1
    const chRes = await fetch(
      `${baseUrl}/api/projects/Contract_2026_Alpha/films/1/chapters`
    );
    const chData = await chRes.json();
    assert.equal(chData.chapterCount, 2);
    assert.equal(chData.totalPages, 4);

    // 5. Fetch scan image
    const imgRes = await fetch(
      `${baseUrl}/api/projects/Contract_2026_Alpha/films/1/image/0001.jpg`
    );
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get('content-type'), 'image/jpeg');

    // 6a. Reject invalid numeric/date data when confirming
    const f0 = savedFields.fields[0].id;
    const f1 = savedFields.fields[1].id;
    const f2 = savedFields.fields[2].id;
    const f3 = savedFields.fields[3].id;
    const badConfirm = await fetch(
      `${baseUrl}/api/projects/Contract_2026_Alpha/films/1/chapters/1`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'confirmed',
          referenceFilename: '0001.jpg',
          values: {
            [f0]: 'PRJ-2026-104',
            [f1]: 'Cairo Metro Phase 4',
            [f2]: 'not-a-number',
            [f3]: '2026-02-30',
          },
          boxes: [],
        }),
      }
    );
    assert.equal(badConfirm.status, 400);

    // 6b. Save Chapter 1 with valid typed data
    const saveRes = await fetch(
      `${baseUrl}/api/projects/Contract_2026_Alpha/films/1/chapters/1`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'confirmed',
          referenceFilename: '0001.jpg',
          values: {
            [f0]: 'PRJ-2026-104',
            [f1]: 'Cairo Metro Phase 4 - المرحلة الرابعة',
            [f2]: '12',
            [f3]: '2026-03-15',
          },
          boxes: [
            { fieldId: f0, selectionOrder: 1, pageFilename: '0001.jpg', x: 0.1, y: 0.12, width: 0.4, height: 0.04 },
            { fieldId: f1, selectionOrder: 1, pageFilename: '0001.jpg', x: 0.1, y: 0.2, width: 0.3, height: 0.04 },
            { fieldId: f1, selectionOrder: 2, pageFilename: '0001.jpg', x: 0.45, y: 0.2, width: 0.3, height: 0.04 },
          ],
        }),
      }
    );
    const saveJson = await saveRes.json();
    assert.equal(saveJson.entryStatus, 'confirmed');

    // Verify multiple boxes per field persist in selection order
    const chAfterSave = await fetch(
      `${baseUrl}/api/projects/Contract_2026_Alpha/films/1/chapters`
    );
    const chAfterSaveData = await chAfterSave.json();
    const savedCh1Boxes = chAfterSaveData.chapters[0].entry.boxes;
    const f1Boxes = savedCh1Boxes.filter((b) => b.fieldId === f1);
    assert.equal(f1Boxes.length, 2);
    assert.deepEqual(
      f1Boxes.map((b) => b.selectionOrder),
      [1, 2]
    );

    // 6c. Settings API: get & browse archive root
    const rootRes = await fetch(`${baseUrl}/api/settings/archive-root`);
    const rootJson = await rootRes.json();
    assert.equal(rootJson.accessible, true);
    const browseRes = await fetch(`${baseUrl}/api/settings/browse`);
    assert.equal(browseRes.status, 200);

    // 7. Export Excel (.xlsx) and verify workbook content
    const expRes = await fetch(
      `${baseUrl}/api/projects/Contract_2026_Alpha/export?filmId=1`
    );
    assert.equal(expRes.status, 200);
    const buf = Buffer.from(await expRes.arrayBuffer());
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const sheet = wb.getWorksheet('البيانات المستخرجة');
    assert.ok(sheet);
    assert.equal(sheet.getRow(1).getCell(6).value, 'Project ID');
    assert.equal(sheet.getRow(2).getCell(6).value, 'PRJ-2026-104');
    assert.equal(
      sheet.getRow(2).getCell(7).value,
      'Cairo Metro Phase 4 - المرحلة الرابعة'
    );
  } finally {
    serverProc.kill();
    await new Promise((r) => setTimeout(r, 300));
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(TEST_DB + suffix)) {
        try {
          fs.unlinkSync(TEST_DB + suffix);
        } catch {
          // ignore
        }
      }
    }
  }
});

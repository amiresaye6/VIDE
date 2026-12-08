const test = require('node:test');
const assert = require('node:assert/strict');
const { parseFilmChapters } = require('../services/chapterParser');

test('groups .jpg and .jpeg pages using .jpgx and .jpegx dividers without duplicating divider files', () => {
  const files = [
    'Thumbs.db',
    '0001.jpg',
    '0002.jpg',
    '0003.jpg',
    '0003.jpgx',
    '0004.jpeg',
    '0005.jpeg',
    '0005.JPEGX',
    '0006.JPG',
  ];

  const result = parseFilmChapters(files);
  assert.equal(result.totalPages, 6);
  assert.equal(result.chapterCount, 3);

  assert.deepEqual(
    result.chapters[0].pages.map((p) => p.filename),
    ['0001.jpg', '0002.jpg', '0003.jpg']
  );
  assert.equal(result.chapters[0].dividerFilename, '0003.jpgx');
  assert.equal(result.chapters[0].startPage, 1);
  assert.equal(result.chapters[0].endPage, 3);

  assert.deepEqual(
    result.chapters[1].pages.map((p) => p.filename),
    ['0004.jpeg', '0005.jpeg']
  );
  assert.equal(result.chapters[1].dividerFilename, '0005.JPEGX');

  assert.deepEqual(
    result.chapters[2].pages.map((p) => p.filename),
    ['0006.JPG']
  );
  assert.equal(result.chapters[2].dividerFilename, null);
});

test('sorts filenames naturally (2.jpg before 10.jpg) and ignores consecutive dividers', () => {
  const files = ['10.jpg', '1.jpg', '2.jpg', '2.jpgx', '2b.jpgx', '10.jpgx'];
  const result = parseFilmChapters(files);

  assert.equal(result.chapterCount, 2);
  assert.deepEqual(
    result.chapters[0].pages.map((p) => p.filename),
    ['1.jpg', '2.jpg']
  );
  assert.deepEqual(
    result.chapters[1].pages.map((p) => p.filename),
    ['10.jpg']
  );
});

test('handles film with no divider markers as a single chapter', () => {
  const result = parseFilmChapters(['0001.jpg', '0002.jpg', '0003.jpg']);
  assert.equal(result.chapterCount, 1);
  assert.equal(result.totalPages, 3);
  assert.equal(result.chapters[0].pageCount, 3);
});

test('groups .png pages using .pngx dividers', () => {
  const files = ['1.png', '2.png', '3.png', '3.pngx', '4.png', '5.png', '6.png', '7.png', '7.pngx', '8.png'];
  const result = parseFilmChapters(files);
  assert.equal(result.totalPages, 8);
  assert.equal(result.chapterCount, 3);
  assert.deepEqual(
    result.chapters.map((c) => c.pages.map((p) => p.filename)),
    [
      ['1.png', '2.png', '3.png'],
      ['4.png', '5.png', '6.png', '7.png'],
      ['8.png'],
    ]
  );
  assert.equal(result.chapters[0].dividerFilename, '3.pngx');
  assert.equal(result.chapters[1].dividerFilename, '7.pngx');
  assert.equal(result.chapters[2].dividerFilename, null);
});

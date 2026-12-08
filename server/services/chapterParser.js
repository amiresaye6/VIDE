const path = require('path');

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

const STANDARD_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png']);
const DIVIDER_IMAGE_EXTS = new Set(['.jpgx', '.jpegx', '.pngx']);

function classifyFile(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (STANDARD_IMAGE_EXTS.has(ext)) return 'image';
  if (DIVIDER_IMAGE_EXTS.has(ext)) return 'divider';
  return 'ignore';
}

function compareNaturalFilenames(a, b) {
  const primary = naturalCollator.compare(a, b);
  if (primary !== 0) return primary;
  return a.localeCompare(b);
}

/**
 * Parses a flat list of filenames inside a Film folder into ordered Chapters.
 * Divider files (*.jpgx, *.jpegx) mark the end of the active chapter and are excluded
 * from viewer pages.
 */
function parseFilmChapters(filenames) {
  const relevant = filenames
    .filter((name) => classifyFile(name) !== 'ignore')
    .sort(compareNaturalFilenames);

  const chapters = [];
  let currentPages = [];
  let globalPageNumber = 0;

  function flushChapter(dividerFilename = null) {
    if (currentPages.length === 0) return;
    const chapterIndex = chapters.length + 1;
    chapters.push({
      chapterIndex,
      startPage: currentPages[0].pageNumber,
      endPage: currentPages[currentPages.length - 1].pageNumber,
      startFilename: currentPages[0].filename,
      endFilename: currentPages[currentPages.length - 1].filename,
      pageCount: currentPages.length,
      dividerFilename,
      pages: currentPages.map((p, idx) => ({
        ...p,
        chapterPageNumber: idx + 1,
      })),
    });
    currentPages = [];
  }

  for (const filename of relevant) {
    const kind = classifyFile(filename);
    if (kind === 'image') {
      globalPageNumber += 1;
      currentPages.push({
        pageNumber: globalPageNumber,
        filename,
      });
    } else if (kind === 'divider') {
      flushChapter(filename);
    }
  }

  // Remaining pages after the last divider (or films without any divider)
  flushChapter(null);

  return {
    totalPages: globalPageNumber,
    chapterCount: chapters.length,
    chapters,
  };
}

module.exports = {
  classifyFile,
  compareNaturalFilenames,
  parseFilmChapters,
};

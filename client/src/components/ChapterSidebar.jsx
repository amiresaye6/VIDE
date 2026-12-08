import React from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Circle, Clock } from 'lucide-react';

export default function ChapterSidebar({
  chapters,
  activeChapterIndex,
  onSelectChapter,
  collapsed,
  onToggleCollapse,
}) {
  if (collapsed) {
    return (
      <aside className="chapter-rail collapsed">
        <div style={{ padding: 6, display: 'flex', justifyContent: 'center' }}>
          <button
            className="btn btn-ghost btn-icon"
            onClick={onToggleCollapse}
            title="إظهار قائمة الفصول"
          >
            <ChevronLeft size={16} />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="chapter-rail">
      <div className="card-header" style={{ padding: '10px 12px' }}>
        <span style={{ fontSize: 13, fontWeight: 700 }}>
          الفصول ({chapters.length})
        </span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          onClick={onToggleCollapse}
          title="طي قائمة الفصول"
        >
          <ChevronRight size={15} />
        </button>
      </div>

      <div className="chapter-rail-list">
        {chapters.map((ch) => {
          const isActive = ch.chapterIndex === activeChapterIndex;
          const status = ch.entry?.status || 'empty';

          return (
            <button
              key={ch.chapterIndex}
              className={`chapter-item ${isActive ? 'active' : ''}`}
              onClick={() => onSelectChapter(ch.chapterIndex)}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>
                  الفصل {ch.chapterIndex}
                </span>
                {status === 'confirmed' ? (
                  <CheckCircle2 size={14} color="#16a34a" />
                ) : status === 'draft' ? (
                  <Clock size={14} color="#d97706" />
                ) : (
                  <Circle size={13} color="#94a3b8" />
                )}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
                الصفحات {ch.startPage}–{ch.endPage} ({ch.pageCount}{' '}
                {ch.pageCount === 1 ? 'صفحة' : 'صفحات'})
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }} dir="ltr">
                {ch.startFilename} → {ch.endFilename}
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}

import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, RotateCcw, Save, Settings } from 'lucide-react';

function formatLangLabel(ocrLang) {
  if (ocrLang === 'ara') return 'عربي';
  if (ocrLang === 'eng') return 'إنجليزي/أرقام';
  return 'عربي + إنجليزي';
}

export default function DynamicEntryForm({
  projectName,
  chapter,
  currentFilename,
  fields,
  values,
  boxes,
  activeFieldIndex,
  focusTick,
  onSelectFieldIndex,
  onChangeValue,
  onConfirmFieldAndAdvance,
  onSaveDraft,
  onConfirmChapter,
  onClearChapter,
  ocrLoadingFieldId,
  ocrMessage,
  saving,
  autoAdvanceChapter,
  onToggleAutoAdvance,
}) {
  const inputRefs = useRef([]);

  useEffect(() => {
    const el = inputRefs.current[activeFieldIndex];
    if (el) {
      el.focus();
    }
  }, [activeFieldIndex, chapter?.chapterIndex, focusTick]);

  const entryStatus = chapter?.entry?.status || 'empty';

  if (!fields.length) {
    return (
      <aside className="form-pane">
        <div className="card-header">
          <h3 className="card-title">حقول العقد</h3>
        </div>
        <div className="card-body">
          <div className="alert alert-warning" style={{ flexDirection: 'column' }}>
            <div>
              لم يتم إعداد حقول العقد لمشروع <strong>{projectName}</strong> بعد.
            </div>
            <Link
              to={`/projects/${encodeURIComponent(projectName)}/fields`}
              className="btn btn-primary btn-sm"
            >
              <Settings size={14} /> إعداد الحقول الآن
            </Link>
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className="form-pane">
      <div className="card-header">
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>
            الفصل {chapter?.chapterIndex}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
            الصفحات {chapter?.startPage}–{chapter?.endPage} · المرجع:{' '}
            <span dir="ltr">{currentFilename}</span>
          </div>
        </div>
        <span
          className={`badge ${
            entryStatus === 'confirmed'
              ? 'badge-green'
              : entryStatus === 'draft'
              ? 'badge-amber'
              : 'badge-gray'
          }`}
        >
          {entryStatus === 'confirmed'
            ? 'مؤكد'
            : entryStatus === 'draft'
            ? 'مسودة'
            : 'جديد'}
        </span>
      </div>

      <div className="form-pane-body">
        {ocrLoadingFieldId !== null && (
          <div
            className="alert"
            style={{
              background: '#eff6ff',
              border: '1px solid #93c5fd',
              color: '#1e3a8a',
              padding: '8px 11px',
              fontSize: 12,
              fontWeight: 700,
              alignItems: 'center',
            }}
          >
            <Loader2 size={15} className="spin" />
            <span>جاري تشغيل نموذج القراءة التلقائية (PaddleOCR)...</span>
          </div>
        )}

        {ocrMessage && ocrLoadingFieldId === null && (
          <div
            className={`alert ${ocrMessage.type === 'error' ? 'alert-danger' : 'alert-success'}`}
            style={{ padding: '7px 10px', fontSize: 12 }}
          >
            {ocrMessage.text}
          </div>
        )}

        {fields.map((field, idx) => {
          const isActive = idx === activeFieldIndex;
          const isOcrBusy = ocrLoadingFieldId === field.id;
          const box = boxes.find((b) => b.fieldId === field.id);

          return (
            <div
              key={field.id}
              className={`field-card ${isActive ? 'active' : ''}`}
              style={{
                borderColor: isActive ? field.colorHex : undefined,
              }}
              onClick={() => onSelectFieldIndex(idx)}
            >
              <div className="field-card-head">
                <div className="field-label-wrap">
                  <span
                    className="color-swatch"
                    style={{ background: field.colorHex }}
                    title={`لون التحديد #${idx + 1}`}
                  />
                  <span>
                    {idx + 1}. {field.label}
                  </span>
                  {field.isRequired && <span style={{ color: 'var(--danger)' }}>*</span>}
                </div>
                <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
                  {isOcrBusy
                    ? 'جاري القراءة...'
                    : box
                    ? `من: ${box.pageFilename}`
                    : formatLangLabel(field.ocrLang)}
                </span>
              </div>

              <div style={{ position: 'relative' }}>
                <input
                  ref={(el) => {
                    inputRefs.current[idx] = el;
                  }}
                  type="text"
                  dir="auto"
                  className="input"
                  value={values[field.id] ?? ''}
                  placeholder={
                    isOcrBusy
                      ? 'جاري استخراج النص...'
                      : `اكتب القيمة أو حدد مربعاً لـ ${field.label}...`
                  }
                  onFocus={() => onSelectFieldIndex(idx)}
                  onChange={(e) => onChangeValue(field.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      e.stopPropagation();
                      onConfirmFieldAndAdvance(idx);
                    }
                  }}
                  style={{ paddingInlineEnd: isOcrBusy ? 32 : 10 }}
                />
                {isOcrBusy && (
                  <Loader2
                    size={15}
                    className="spin"
                    style={{
                      position: 'absolute',
                      insetInlineEnd: 9,
                      top: '50%',
                      marginTop: -7,
                      color: field.colorHex,
                    }}
                  />
                )}
              </div>
            </div>
          );
        })}

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            fontSize: 12,
            color: 'var(--text-muted)',
            cursor: 'pointer',
            marginTop: 2,
          }}
        >
          <input
            type="checkbox"
            checked={autoAdvanceChapter}
            onChange={(e) => onToggleAutoAdvance(e.target.checked)}
          />
          الانتقال تلقائياً للفصل التالي عند الضغط على Enter في الحقل الأخير
        </label>
      </div>

      <div
        style={{
          padding: '12px 14px',
          borderTop: '1px solid var(--border)',
          background: 'var(--surface-muted)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn" style={{ flex: 1 }} disabled={saving} onClick={onSaveDraft}>
            <Save size={14} /> حفظ مسودة
          </button>
          <button
            className="btn btn-success"
            style={{ flex: 1.4 }}
            disabled={saving}
            onClick={onConfirmChapter}
          >
            <Check size={15} /> تأكيد الفصل (Enter)
          </button>
        </div>
        <button className="btn btn-danger-ghost btn-sm" onClick={onClearChapter}>
          <RotateCcw size={13} /> تفريغ حقول الفصل
        </button>
      </div>
    </aside>
  );
}

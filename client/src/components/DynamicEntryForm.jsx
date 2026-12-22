import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Calendar, Check, Copy, Loader2, RotateCcw, Save, Settings } from 'lucide-react';
import {
  getFieldTypeLabel,
  parseCalendarDate,
  validateFieldValue,
} from '../utils/fieldValidator';

export default function DynamicEntryForm({
  projectName,
  chapter,
  currentFilename,
  fields,
  values,
  boxes,
  activeFieldIndex,
  focusTick,
  validationErrors = {},
  onSelectFieldIndex,
  onChangeValue,
  onClearField,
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
  const [copiedFieldId, setCopiedFieldId] = useState(null);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    const el = inputRefs.current[activeFieldIndex];
    if (el) {
      el.focus();
    }
  }, [activeFieldIndex, chapter?.chapterIndex, focusTick]);

  useEffect(() => {
    setCopiedFieldId(null);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [chapter?.chapterIndex]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyField = async (e, fieldId, value) => {
    e.stopPropagation();
    const text = String(value ?? '');
    if (!text.trim()) return;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        textarea.remove();
      }
      setCopiedFieldId(fieldId);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedFieldId((curr) => (curr === fieldId ? null : curr));
      }, 1500);
    } catch {
      // Ignore clipboard write errors
    }
  };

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
          const fieldBoxes = boxes.filter((b) => b.fieldId === field.id);
          const fType = field.fieldType || 'text';
          const rawVal = values[field.id] ?? '';
          const hasValue = String(rawVal).trim().length > 0;
          const hasBoxes = fieldBoxes.length > 0;
          const isCopied = copiedFieldId === field.id;

          // Live format validation + confirm-time required validation
          const liveTypeError = validateFieldValue(field, rawVal, false);
          const fieldError = liveTypeError || validationErrors[field.id] || null;
          const isoDateValue = fType === 'date' ? parseCalendarDate(rawVal) || '' : '';

          return (
            <div
              key={field.id}
              className={`field-card ${isActive ? 'active' : ''}`}
              style={{
                borderColor: fieldError
                  ? 'var(--danger)'
                  : isActive
                  ? field.colorHex
                  : undefined,
                background: fieldError ? '#fef2f2' : undefined,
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
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  {isCopied && (
                    <span className="badge badge-green" style={{ fontSize: 10, padding: '1px 6px' }}>
                      تم النسخ
                    </span>
                  )}
                  {fType !== 'text' && (
                    <span className="badge badge-gray" style={{ fontSize: 10, padding: '1px 6px' }}>
                      {fType === 'date'
                        ? 'تاريخ'
                        : fType === 'number'
                        ? 'رقم'
                        : fType === 'code'
                        ? 'كود'
                        : 'نص طويل'}
                    </span>
                  )}
                  <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
                    {isOcrBusy
                      ? 'جاري القراءة...'
                      : fieldBoxes.length === 1
                      ? `من: ${fieldBoxes[0].pageFilename}`
                      : fieldBoxes.length > 1
                      ? `${fieldBoxes.length} تحديدات`
                      : getFieldTypeLabel(fType)}
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  {fType === 'textarea' ? (
                    <textarea
                      ref={(el) => {
                        inputRefs.current[idx] = el;
                      }}
                      rows={2}
                      dir="auto"
                      className="input"
                      value={rawVal}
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
                      style={{
                        resize: 'vertical',
                        paddingInlineEnd: isOcrBusy ? 32 : 10,
                        borderColor: fieldError ? 'var(--danger)' : undefined,
                      }}
                    />
                  ) : (
                    <input
                      ref={(el) => {
                        inputRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode={fType === 'number' ? 'decimal' : 'text'}
                      dir={fType === 'number' || fType === 'date' || fType === 'code' ? 'ltr' : 'auto'}
                      className="input"
                      value={rawVal}
                      placeholder={
                        isOcrBusy
                          ? 'جاري استخراج النص...'
                          : fType === 'date'
                          ? 'YYYY-MM-DD أو DD/MM/YYYY...'
                          : fType === 'number'
                          ? 'أدخل أرقاماً فقط...'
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
                      style={{
                        paddingInlineEnd: isOcrBusy ? 32 : 10,
                        borderColor: fieldError ? 'var(--danger)' : undefined,
                      }}
                    />
                  )}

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

                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!hasValue}
                  onClick={(e) => handleCopyField(e, field.id, rawVal)}
                  title={isCopied ? 'تم النسخ!' : 'نسخ قيمة الحقل'}
                  aria-label={isCopied ? 'تم النسخ' : `نسخ ${field.label}`}
                  style={{
                    padding: '7px 9px',
                    flexShrink: 0,
                    ...(isCopied
                      ? {
                          borderColor: '#86efac',
                          background: '#f0fdf4',
                          color: '#16a34a',
                        }
                      : {}),
                  }}
                >
                  {isCopied ? <Check size={15} /> : <Copy size={15} />}
                </button>

                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!hasValue && !hasBoxes}
                  onClick={(e) => {
                    e.stopPropagation();
                    onClearField?.(field.id);
                  }}
                  title="مسح الحقل وإزالة التحديدات"
                  aria-label={`مسح ${field.label}`}
                  style={{
                    padding: '7px 9px',
                    flexShrink: 0,
                  }}
                >
                  <RotateCcw size={14} />
                </button>

                {fType === 'date' && (
                  <label
                    className="btn btn-sm"
                    style={{
                      position: 'relative',
                      padding: '7px 9px',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                    title="اختيار التاريخ من التقويم"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Calendar size={15} color="#2563eb" />
                    <input
                      type="date"
                      value={isoDateValue}
                      onChange={(e) => {
                        if (e.target.value) {
                          onChangeValue(field.id, e.target.value);
                        }
                      }}
                      style={{
                        position: 'absolute',
                        inset: 0,
                        opacity: 0,
                        cursor: 'pointer',
                        width: '100%',
                        height: '100%',
                      }}
                    />
                  </label>
                )}
              </div>

              {fieldError && (
                <div
                  style={{
                    marginTop: 5,
                    fontSize: 11,
                    color: 'var(--danger)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    fontWeight: 600,
                  }}
                >
                  <AlertCircle size={12} style={{ flexShrink: 0 }} />
                  <span>{fieldError}</span>
                </div>
              )}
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

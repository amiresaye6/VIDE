import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, FileSpreadsheet, HelpCircle, Settings } from 'lucide-react';
import { api } from '../api/client';
import { validateChapterFields } from '../utils/fieldValidator';
import ChapterSidebar from '../components/ChapterSidebar';
import ImageCanvasViewer from '../components/ImageCanvasViewer';
import DynamicEntryForm from '../components/DynamicEntryForm';
import ExportModal from '../components/ExportModal';

function normalizeBoxes(rawBoxes = []) {
  const countsByField = new Map();
  return rawBoxes.map((b) => {
    const nextOrder = (countsByField.get(b.fieldId) || 0) + 1;
    const selectionOrder =
      Number.isInteger(b.selectionOrder) && b.selectionOrder > 0
        ? b.selectionOrder
        : nextOrder;
    countsByField.set(b.fieldId, Math.max(nextOrder, selectionOrder));
    return {
      ...b,
      selectionOrder,
    };
  });
}

export default function WorkspacePage() {
  const { projectName, filmId } = useParams();
  const navigate = useNavigate();
  const decodedProject = decodeURIComponent(projectName || '');
  const filmNumber = Number(filmId);

  const [filmsList, setFilmsList] = useState([]);
  const [fields, setFields] = useState([]);
  const [chapters, setChapters] = useState([]);
  const [activeChapterIdx, setActiveChapterIdx] = useState(1);
  const [chapterPageIdx, setChapterPageIdx] = useState(0);
  const [activeFieldIdx, setActiveFieldIdx] = useState(0);
  const [focusTick, setFocusTick] = useState(0);

  const [formValues, setFormValues] = useState({});
  const [formBoxes, setFormBoxes] = useState([]);
  const formValuesRef = useRef({});
  const formBoxesRef = useRef([]);
  const [validationErrors, setValidationErrors] = useState({});
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ocrLoadingFieldId, setOcrLoadingFieldId] = useState(null);
  const [ocrQueueState, setOcrQueueState] = useState(null);
  const activeOcrJobRef = useRef(null);
  const [ocrMessage, setOcrMessage] = useState(null);
  const [error, setError] = useState('');
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [autoAdvanceChapter, setAutoAdvanceChapter] = useState(true);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [filmData, allFilmsData] = await Promise.all([
        api.getFilmChapters(decodedProject, filmNumber),
        api.getFilms(decodedProject),
      ]);
      setFields(filmData.fields || []);
      setChapters(filmData.chapters || []);
      setFilmsList(allFilmsData.films || []);

      const firstPending = (filmData.chapters || []).find(
        (c) => c.entry?.status !== 'confirmed'
      );
      const initialCh = firstPending
        ? firstPending.chapterIndex
        : filmData.chapters?.[0]?.chapterIndex || 1;
      setActiveChapterIdx(initialCh);
      setChapterPageIdx(0);
      setActiveFieldIdx(0);
      setFocusTick((t) => t + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [decodedProject, filmNumber]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const activeChapter =
    chapters.find((c) => c.chapterIndex === activeChapterIdx) || chapters[0] || null;
  const currentPage = activeChapter?.pages?.[chapterPageIdx] || activeChapter?.pages?.[0] || null;

  const cancelPendingOcrJob = useCallback((onlyFieldId = null) => {
    const active = activeOcrJobRef.current;
    if (!active) return;
    if (onlyFieldId !== null && active.fieldId !== onlyFieldId) return;
    const jobIdToCancel = active.jobId;
    activeOcrJobRef.current = null;
    setOcrLoadingFieldId(null);
    setOcrQueueState(null);
    if (jobIdToCancel) {
      api.cancelOcrJob(jobIdToCancel).catch(() => {});
    }
  }, []);

  useEffect(() => {
    return () => cancelPendingOcrJob();
  }, [cancelPendingOcrJob]);

  useEffect(() => {
    if (!activeChapter) return;
    cancelPendingOcrJob();
    const nextValues = { ...(activeChapter.entry?.values || {}) };
    const nextBoxes = normalizeBoxes(activeChapter.entry?.boxes || []);
    formValuesRef.current = nextValues;
    formBoxesRef.current = nextBoxes;
    setFormValues(nextValues);
    setFormBoxes(nextBoxes);
    setValidationErrors({});
    setOcrMessage(null);
  }, [activeChapterIdx, activeChapter?.chapterIndex, cancelPendingOcrJob]);

  const selectChapter = useCallback(
    (nextChapterIndex) => {
      if (nextChapterIndex < 1 || nextChapterIndex > chapters.length) return;
      setActiveChapterIdx(nextChapterIndex);
      setChapterPageIdx(0);
      setActiveFieldIdx(0);
      setFocusTick((t) => t + 1);
    },
    [chapters.length]
  );

  const persistChapter = useCallback(
    async (status, valuesOverride = null, boxesOverride = null) => {
      if (!activeChapter) return null;
      setSaving(true);
      try {
        const vals = valuesOverride || formValuesRef.current;
        const bxs = boxesOverride || formBoxesRef.current;
        const refFile = currentPage?.filename || activeChapter.startFilename;
        const res = await api.saveChapterEntry(
          decodedProject,
          filmNumber,
          activeChapter.chapterIndex,
          {
            status,
            referenceFilename: refFile,
            values: vals,
            boxes: bxs,
          }
        );

        setChapters((prev) =>
          prev.map((ch) =>
            ch.chapterIndex === activeChapter.chapterIndex
              ? {
                  ...ch,
                  entry: {
                    status: res.entryStatus,
                    referenceFilename: refFile,
                    updatedAt: res.updatedAt,
                    values: { ...vals },
                    boxes: [...bxs],
                  },
                }
              : ch
          )
        );
        return res;
      } catch (err) {
        setOcrMessage({ type: 'error', text: `فشل الحفظ: ${err.message}` });
        return null;
      } finally {
        setSaving(false);
      }
    },
    [activeChapter, formValues, formBoxes, currentPage, decodedProject, filmNumber]
  );

  const handleBoxDrawn = async (box) => {
    if (!currentPage || !activeChapter) return;
    const field = fields.find((f) => f.id === box.fieldId);
    if (!field) return;

    cancelPendingOcrJob();

    const { rotation = 0, ...canonicalBox } = box;
    const currentBoxes = formBoxesRef.current;
    const existingForField = currentBoxes.filter((b) => b.fieldId === canonicalBox.fieldId);
    const selectionOrder =
      existingForField.reduce((max, b) => Math.max(max, b.selectionOrder || 0), 0) + 1;

    const newBox = { ...canonicalBox, selectionOrder };
    const nextBoxes = [...currentBoxes, newBox];
    formBoxesRef.current = nextBoxes;
    setFormBoxes(nextBoxes);

    const token = Symbol('ocr-job');
    activeOcrJobRef.current = { token, jobId: null, fieldId: field.id };
    setOcrLoadingFieldId(field.id);
    setOcrQueueState({ status: 'queued', queuePosition: 0 });
    setOcrMessage(null);

    try {
      const submitted = await api.submitOcrJob({
        project: decodedProject,
        filmId: filmNumber,
        filename: currentPage.filename,
        fieldId: field.id,
        ocrLang: field.ocrLang || 'ara+eng',
        rotation,
        box: {
          x: canonicalBox.x,
          y: canonicalBox.y,
          width: canonicalBox.width,
          height: canonicalBox.height,
        },
      });

      if (activeOcrJobRef.current?.token !== token) {
        api.cancelOcrJob(submitted.jobId).catch(() => {});
        return;
      }

      activeOcrJobRef.current = { token, jobId: submitted.jobId, fieldId: field.id };
      setOcrQueueState({
        status: submitted.status,
        queuePosition: submitted.queuePosition || 0,
      });

      let finalJob = null;
      const deadline = Date.now() + 180000;
      while (Date.now() < deadline) {
        if (activeOcrJobRef.current?.token !== token) return;
        const statusRes = await api.getOcrJobStatus(submitted.jobId);
        if (activeOcrJobRef.current?.token !== token) return;

        setOcrQueueState({
          status: statusRes.status,
          queuePosition: statusRes.queuePosition || 0,
        });

        if (['completed', 'failed', 'cancelled'].includes(statusRes.status)) {
          finalJob = statusRes;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 450));
      }

      if (!finalJob) {
        throw new Error('انتهت مهلة انتظار طلب OCR في قائمة الانتظار.');
      }
      if (finalJob.status === 'cancelled') {
        const revertedBoxes = formBoxesRef.current.filter((b) => b !== newBox);
        formBoxesRef.current = revertedBoxes;
        setFormBoxes(revertedBoxes);
        return;
      }
      if (finalJob.status === 'failed' || !finalJob.result) {
        throw new Error(finalJob.error || 'فشلت عملية OCR.');
      }

      const res = finalJob.result;
      const extracted = String(res.text || '').trim();
      const currentRaw = String(formValuesRef.current[field.id] ?? '');
      const currentTrimmed = currentRaw.trim();
      const nextFieldValue = extracted
        ? currentTrimmed
          ? `${currentTrimmed} - ${extracted}`
          : extracted
        : currentRaw;

      const nextValues = { ...formValuesRef.current, [field.id]: nextFieldValue };
      formValuesRef.current = nextValues;
      setFormValues(nextValues);
      if (extracted) {
        setValidationErrors((prev) => {
          if (!prev[field.id]) return prev;
          const copy = { ...prev };
          delete copy[field.id];
          return copy;
        });
      }
      setOcrMessage({
        type: 'success',
        text: extracted
          ? `تمت الإضافة (#${selectionOrder} · ${res.durationMs}ms): "${extracted}" — حدد منطقة أخرى للإلحاق أو اضغط Enter للتأكيد`
          : `انتهت القراءة (${res.durationMs}ms) — لم يتم اكتشاف نص، يمكنك الكتابة يدوياً.`,
      });
      setFocusTick((t) => t + 1);

      await persistChapter('draft', nextValues, formBoxesRef.current);
    } catch (err) {
      if (activeOcrJobRef.current?.token !== token) return;
      const revertedBoxes = formBoxesRef.current.filter((b) => b !== newBox);
      formBoxesRef.current = revertedBoxes;
      setFormBoxes(revertedBoxes);
      setOcrMessage({ type: 'error', text: err.message });
    } finally {
      if (activeOcrJobRef.current?.token === token) {
        activeOcrJobRef.current = null;
        setOcrLoadingFieldId(null);
        setOcrQueueState(null);
        setFocusTick((t) => t + 1);
      }
    }
  };

  const handleClearActiveBox = async (fieldId) => {
    cancelPendingOcrJob(fieldId);
    const nextBoxes = formBoxesRef.current.filter((b) => b.fieldId !== fieldId);
    formBoxesRef.current = nextBoxes;
    setFormBoxes(nextBoxes);
    if (activeChapter && activeChapter.entry?.status !== 'empty') {
      await persistChapter('draft', formValuesRef.current, nextBoxes);
    }
  };

  const handleClearField = async (fieldId) => {
    cancelPendingOcrJob(fieldId);
    const nextValues = { ...formValuesRef.current, [fieldId]: '' };
    const nextBoxes = formBoxesRef.current.filter((b) => b.fieldId !== fieldId);
    formValuesRef.current = nextValues;
    formBoxesRef.current = nextBoxes;
    setFormValues(nextValues);
    setFormBoxes(nextBoxes);
    setValidationErrors((prev) => {
      if (!prev[fieldId]) return prev;
      const copy = { ...prev };
      delete copy[fieldId];
      return copy;
    });
    setOcrMessage(null);
    if (activeChapter && activeChapter.entry?.status !== 'empty') {
      await persistChapter('draft', nextValues, nextBoxes);
    }
  };

  const handleConfirmChapter = useCallback(async () => {
    const errs = validateChapterFields(fields, formValues, true);
    if (Object.keys(errs).length > 0) {
      setValidationErrors(errs);
      const firstBadIdx = fields.findIndex((f) => Boolean(errs[f.id]));
      if (firstBadIdx !== -1) {
        setActiveFieldIdx(firstBadIdx);
        setFocusTick((t) => t + 1);
      }
      setOcrMessage({
        type: 'error',
        text: Object.values(errs)[0],
      });
      return;
    }

    setValidationErrors({});
    const res = await persistChapter('confirmed');
    if (res && autoAdvanceChapter && activeChapterIdx < chapters.length) {
      selectChapter(activeChapterIdx + 1);
    } else if (res) {
      setOcrMessage({ type: 'success', text: `تم تأكيد الفصل ${activeChapterIdx}.` });
    }
  }, [
    fields,
    formValues,
    persistChapter,
    autoAdvanceChapter,
    activeChapterIdx,
    chapters.length,
    selectChapter,
  ]);

  const handleConfirmFieldAndAdvance = useCallback(
    async (idx) => {
      if (!fields.length) return;
      if (idx < fields.length - 1) {
        setActiveFieldIdx(idx + 1);
        setFocusTick((t) => t + 1);
        persistChapter('draft');
      } else {
        await handleConfirmChapter();
      }
    },
    [fields.length, persistChapter, handleConfirmChapter]
  );

  const handleClearChapter = () => {
    cancelPendingOcrJob();
    formValuesRef.current = {};
    formBoxesRef.current = [];
    setFormValues({});
    setFormBoxes([]);
    setValidationErrors({});
    setOcrMessage(null);
    setActiveFieldIdx(0);
    setFocusTick((t) => t + 1);
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleConfirmChapter();
        return;
      }

      const tag = e.target?.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(tag)) return;

      if (e.key === 'Enter' && fields.length > 0) {
        e.preventDefault();
        handleConfirmFieldAndAdvance(activeFieldIdx);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setChapterPageIdx((p) => Math.max(0, p - 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setChapterPageIdx((p) =>
          Math.min((activeChapter?.pages?.length || 1) - 1, p + 1)
        );
      } else if (e.key === 'Home') {
        e.preventDefault();
        setChapterPageIdx(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setChapterPageIdx(Math.max(0, (activeChapter?.pages?.length || 1) - 1));
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        selectChapter(activeChapterIdx - 1);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        selectChapter(activeChapterIdx + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeChapter,
    activeChapterIdx,
    activeFieldIdx,
    fields.length,
    selectChapter,
    handleConfirmChapter,
    handleConfirmFieldAndAdvance,
  ]);

  const confirmedCount = chapters.filter((c) => c.entry?.status === 'confirmed').length;
  const boxesOnCurrentPage = formBoxes.filter(
    (b) => b.pageFilename === currentPage?.filename
  );

  if (loading) {
    return (
      <div className="page-container" style={{ color: 'var(--text-subtle)' }}>
        جاري تحميل فصول الفيلم والصور الممسوحة...
      </div>
    );
  }

  if (error) {
    return (
      <div className="page-container">
        <div className="alert alert-danger" style={{ marginBottom: 12 }}>
          {error}
        </div>
        <Link to="/" className="btn">
          <ArrowRight size={14} /> العودة للرئيسية
        </Link>
      </div>
    );
  }

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {/* Workspace Subbar */}
      <div className="workspace-subbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Link to="/" className="btn btn-sm">
            <ArrowRight size={13} /> المشاريع
          </Link>
          <span style={{ fontSize: 13, fontWeight: 700 }}>{decodedProject}</span>
          <span style={{ color: 'var(--text-subtle)' }}>/</span>
          <select
            className="input"
            style={{ width: 125, padding: '4px 8px', fontSize: 13, fontWeight: 600 }}
            value={filmNumber}
            onChange={(e) =>
              navigate(
                `/projects/${encodeURIComponent(decodedProject)}/films/${e.target.value}`
              )
            }
          >
            {filmsList.map((f) => (
              <option key={f.filmNumber} value={f.filmNumber}>
                فيلم {f.filmNumber}
              </option>
            ))}
          </select>
          <span className="badge badge-blue">
            {confirmedCount} / {chapters.length} فصل مؤكد
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Link
            to={`/projects/${encodeURIComponent(decodedProject)}/fields`}
            className="btn btn-sm"
          >
            <Settings size={13} /> الحقول
          </Link>
          <button className="btn btn-sm" onClick={() => setShowShortcuts((s) => !s)}>
            <HelpCircle size={13} /> الاختصارات
          </button>
          <button className="btn btn-success btn-sm" onClick={() => setShowExport(true)}>
            <FileSpreadsheet size={13} /> تصدير (.xlsx)
          </button>
        </div>
      </div>

      {showShortcuts && (
        <div
          style={{
            background: '#eff6ff',
            borderBottom: '1px solid #bfdbfe',
            padding: '7px 16px',
            fontSize: 12,
            color: '#1e3a8a',
            display: 'flex',
            gap: 18,
            flexWrap: 'wrap',
          }}
        >
          <span><strong>Enter</strong>: حفظ الحقل والانتقال للحقل التالي (يؤكد الفصل في الحقل الأخير)</span>
          <span><strong>Ctrl+Enter</strong>: تأكيد الفصل فوراً</span>
          <span><strong>عجلة الفأرة</strong>: تكبير/تصغير عند المؤشر</span>
          <span><strong>Space + سحب / زر أيمن</strong>: تحريك الصورة</span>
          <span><strong>→ / ←</strong>: الصفحة السابقة / التالية (خارج حقول الإدخال)</span>
          <span><strong>Home / End</strong>: أول / آخر صفحة بالفصل</span>
          <span><strong>PgUp / PgDn</strong>: الفصل السابق / التالي</span>
        </div>
      )}

      {/* Split Screen */}
      <div className="workspace-main">
        <ChapterSidebar
          chapters={chapters}
          activeChapterIndex={activeChapter?.chapterIndex}
          onSelectChapter={selectChapter}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        />

        <ImageCanvasViewer
          filmNumber={filmNumber}
          imageUrl={currentPage?.imageUrl}
          filename={currentPage?.filename || ''}
          chapterIndex={activeChapter?.chapterIndex || 1}
          totalChapters={chapters.length}
          chapterPageIndex={chapterPageIdx}
          chapterTotalPages={activeChapter?.pages?.length || 0}
          onFirstPage={() => setChapterPageIdx(0)}
          onPrevPage={() => setChapterPageIdx((p) => Math.max(0, p - 1))}
          onNextPage={() =>
            setChapterPageIdx((p) =>
              Math.min((activeChapter?.pages?.length || 1) - 1, p + 1)
            )
          }
          onLastPage={() =>
            setChapterPageIdx(Math.max(0, (activeChapter?.pages?.length || 1) - 1))
          }
          onPrevChapter={() => selectChapter((activeChapter?.chapterIndex || 1) - 1)}
          onNextChapter={() => selectChapter((activeChapter?.chapterIndex || 1) + 1)}
          fields={fields}
          activeFieldIndex={activeFieldIdx}
          boxesOnPage={boxesOnCurrentPage}
          onSelectFieldIndex={(idx) => {
            setActiveFieldIdx(idx);
            setFocusTick((t) => t + 1);
          }}
          onBoxDrawn={handleBoxDrawn}
          onClearActiveBox={handleClearActiveBox}
          ocrBusy={ocrLoadingFieldId !== null}
          ocrQueueState={ocrQueueState}
        />

        <DynamicEntryForm
          projectName={decodedProject}
          chapter={activeChapter}
          currentFilename={currentPage?.filename || ''}
          fields={fields}
          values={formValues}
          boxes={formBoxes}
          activeFieldIndex={activeFieldIdx}
          focusTick={focusTick}
          validationErrors={validationErrors}
          onSelectFieldIndex={setActiveFieldIdx}
          onChangeValue={(fieldId, val) => {
            const nextValues = { ...formValuesRef.current, [fieldId]: val };
            formValuesRef.current = nextValues;
            setFormValues(nextValues);
            if (val === '') {
              const nextBoxes = formBoxesRef.current.filter((b) => b.fieldId !== fieldId);
              if (nextBoxes.length !== formBoxesRef.current.length) {
                formBoxesRef.current = nextBoxes;
                setFormBoxes(nextBoxes);
              }
            }
            setValidationErrors((prev) => {
              if (!prev[fieldId]) return prev;
              const copy = { ...prev };
              delete copy[fieldId];
              return copy;
            });
          }}
          onClearField={handleClearField}
          onConfirmFieldAndAdvance={handleConfirmFieldAndAdvance}
          onSaveDraft={() => persistChapter('draft')}
          onConfirmChapter={handleConfirmChapter}
          onClearChapter={handleClearChapter}
          ocrLoadingFieldId={ocrLoadingFieldId}
          ocrQueueState={ocrQueueState}
          ocrMessage={ocrMessage}
          saving={saving}
          autoAdvanceChapter={autoAdvanceChapter}
          onToggleAutoAdvance={setAutoAdvanceChapter}
        />
      </div>

      <ExportModal
        isOpen={showExport}
        onClose={() => setShowExport(false)}
        projectName={decodedProject}
        filmNumber={filmNumber}
      />
    </div>
  );
}

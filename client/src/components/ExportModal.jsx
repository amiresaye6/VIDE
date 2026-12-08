import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, X } from 'lucide-react';
import { api } from '../api/client';

export default function ExportModal({
  isOpen,
  onClose,
  projectName,
  filmNumber = null,
  onExported,
}) {
  const [scope, setScope] = useState(filmNumber ? 'film' : 'project');
  const [includeDrafts, setIncludeDrafts] = useState(true);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setScope(filmNumber ? 'film' : 'project');
  }, [isOpen, filmNumber]);

  useEffect(() => {
    if (!isOpen || !projectName) return;
    let active = true;
    setLoading(true);
    setError('');

    const targetFilm = scope === 'film' && filmNumber ? filmNumber : null;
    api
      .getExportPreview(projectName, targetFilm, includeDrafts)
      .then((data) => {
        if (active) setPreview(data);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, projectName, filmNumber, scope, includeDrafts]);

  if (!isOpen) return null;

  const targetFilm = scope === 'film' && filmNumber ? filmNumber : null;
  const downloadUrl = api.getExportDownloadUrl(projectName, targetFilm, includeDrafts);

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (onExported) {
      setTimeout(onExported, 400);
    }
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileSpreadsheet size={18} color="#16a34a" />
            <h3 className="card-title">تصدير ملف Excel (.xlsx)</h3>
          </div>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="إغلاق">
            <X size={16} />
          </button>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginBottom: 4 }}>المشروع</div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{projectName}</div>
          </div>

          {filmNumber && (
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginBottom: 6 }}>
                نطاق التصدير
              </div>
              <div style={{ display: 'flex', gap: 14 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name="exportScope"
                    checked={scope === 'film'}
                    onChange={() => setScope('film')}
                  />
                  فيلم {filmNumber} فقط
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name="exportScope"
                    checked={scope === 'project'}
                    onChange={() => setScope('project')}
                  />
                  المشروع بالكامل (جميع الأفلام)
                </label>
              </div>
            </div>
          )}

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={includeDrafts}
              onChange={(e) => setIncludeDrafts(e.target.checked)}
            />
            تضمين الفصول المحفوظة كمسودة (بالإضافة إلى الفصول المؤكدة)
          </label>

          {error && <div className="alert alert-danger">{error}</div>}

          <div
            style={{
              background: 'var(--surface-muted)',
              border: '1px solid var(--border)',
              borderRadius: 6,
              padding: 12,
              fontSize: 13,
            }}
          >
            {loading ? (
              <span>جاري حساب عدد الصفوف...</span>
            ) : preview ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <span>
                  الصفوف الجاهزة للتصدير: <strong>{preview.totalRows}</strong>
                </span>
                <span style={{ color: 'var(--text-subtle)' }}>
                  {preview.confirmedRows} مؤكد · {preview.draftRows} مسودة
                </span>
              </div>
            ) : null}
          </div>

          {preview && preview.totalRows === 0 && (
            <div className="alert alert-warning">
              لا توجد إدخالات محفوظة مطابقة لهذا النطاق بعد. قم بحفظ فصل واحد على الأقل أولاً.
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button className="btn" onClick={onClose}>
              إلغاء
            </button>
            <button
              className="btn btn-success"
              disabled={!preview || preview.totalRows === 0}
              onClick={handleDownload}
            >
              <Download size={15} />
              تنزيل ملف .xlsx
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

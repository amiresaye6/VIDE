import React, { useEffect, useState } from 'react';
import { ArrowUp, Check, Folder, FolderOpen, HardDrive, X } from 'lucide-react';
import { api } from '../api/client';

export default function ArchiveRootModal({ isOpen, onClose, currentRoot, onUpdated }) {
  const [inputPath, setInputPath] = useState(currentRoot || '');
  const [browsePath, setBrowsePath] = useState('');
  const [parentPath, setParentPath] = useState(null);
  const [directories, setDirectories] = useState([]);
  const [browsing, setBrowsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadDir = async (dirPath) => {
    setBrowsing(true);
    setError('');
    try {
      const data = await api.browseDirectory(dirPath);
      setBrowsePath(data.currentPath || '');
      setParentPath(data.parentPath);
      setDirectories(data.directories || []);
      if (data.currentPath) {
        setInputPath(data.currentPath);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBrowsing(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setInputPath(currentRoot || '');
    setError('');
    loadDir(currentRoot || '');
  }, [isOpen, currentRoot]);

  if (!isOpen) return null;

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await api.setArchiveRoot(inputPath);
      if (onUpdated) onUpdated(res);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 620 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FolderOpen size={18} color="#2563eb" />
            <h3 className="card-title">تحديد المجلد الرئيسي للمشاريع (Archive Root)</h3>
          </div>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="إغلاق">
            <X size={16} />
          </button>
        </div>

        <form
          onSubmit={handleSave}
          className="card-body"
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div>
            <label
              style={{ display: 'block', fontSize: 12, color: 'var(--text-subtle)', marginBottom: 5 }}
            >
              أدخل المسار مباشرة أو اختر مجلداً من المستعرض أدناه (يدعم المسارات المحلية ومسارات الشبكة UNC):
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                dir="ltr"
                className="input"
                value={inputPath}
                onChange={(e) => setInputPath(e.target.value)}
                placeholder="D:\ARCHIVE_ROOT"
              />
              <button
                type="button"
                className="btn"
                onClick={() => loadDir(inputPath)}
                disabled={browsing}
              >
                فتح
              </button>
            </div>
          </div>

          {/* Directory Browser */}
          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: 7,
              overflow: 'hidden',
              background: 'var(--surface-muted)',
            }}
          >
            <div
              style={{
                padding: '8px 10px',
                borderBottom: '1px solid var(--border)',
                background: 'var(--surface)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={parentPath === null || browsing}
                  onClick={() => loadDir(parentPath || '')}
                  title="المجلد الأعلى"
                >
                  <ArrowUp size={13} /> للأعلى
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={browsing}
                  onClick={() => loadDir('')}
                  title="عرض الأقراص"
                >
                  <HardDrive size={13} /> الأقراص
                </button>
              </div>
              <span
                dir="ltr"
                style={{
                  fontSize: 12,
                  color: 'var(--text-subtle)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {browsePath || 'الأقراص المتاحة'}
              </span>
            </div>

            <div
              style={{
                maxHeight: 220,
                overflowY: 'auto',
                padding: 6,
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
              }}
            >
              {browsing ? (
                <div style={{ padding: 12, fontSize: 12, color: 'var(--text-subtle)' }}>
                  جاري قراءة المجلدات...
                </div>
              ) : directories.length === 0 ? (
                <div style={{ padding: 12, fontSize: 12, color: 'var(--text-subtle)' }}>
                  لا توجد مجلدات فرعية داخل هذا المسار.
                </div>
              ) : (
                directories.map((dir) => (
                  <button
                    key={dir.path}
                    type="button"
                    className="project-item"
                    style={{
                      padding: '6px 10px',
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                    }}
                    onClick={() => loadDir(dir.path)}
                  >
                    <Folder size={15} color="#2563eb" />
                    <span dir="auto" style={{ fontSize: 13, fontWeight: 600 }}>
                      {dir.name}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>

          {error && <div className="alert alert-danger">{error}</div>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button type="button" className="btn" onClick={onClose}>
              إلغاء
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving || !inputPath.trim()}
            >
              <Check size={15} /> {saving ? 'جاري الحفظ...' : 'حفظ وتطبيق المسار'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  FileSpreadsheet,
  FolderCog,
  FolderOpen,
  Play,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { api } from '../api/client';
import ExportModal from '../components/ExportModal';
import ArchiveRootModal from '../components/ArchiveRootModal';

function renderFilmStatusBadge(status) {
  if (status === 'exported') return <span className="badge badge-green">تم التصدير</span>;
  if (status === 'in_progress') return <span className="badge badge-amber">قيد العمل</span>;
  return <span className="badge badge-gray">لم يبدأ</span>;
}

export default function DashboardPage({ onRefreshHealth }) {
  const [projects, setProjects] = useState([]);
  const [selectedProject, setSelectedProject] = useState('');
  const [films, setFilms] = useState([]);
  const [folderFilter, setFolderFilter] = useState('');
  const [archiveRoot, setArchiveRoot] = useState('');
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingFilms, setLoadingFilms] = useState(false);
  const [error, setError] = useState('');
  const [exportModal, setExportModal] = useState({ open: false, filmNumber: null });
  const [rootModalOpen, setRootModalOpen] = useState(false);

  const loadProjects = async (keepSelection = true) => {
    setLoadingProjects(true);
    setError('');
    try {
      const [projData, rootData] = await Promise.all([
        api.getProjects(),
        api.getArchiveRoot(),
      ]);
      const list = projData.projects || [];
      setArchiveRoot(rootData.archiveRoot || '');
      setProjects(list);
      if (list.length > 0) {
        if (!keepSelection || !list.some((p) => p.name === selectedProject)) {
          setSelectedProject(list[0].name);
        }
      } else {
        setSelectedProject('');
      }
      if (onRefreshHealth) onRefreshHealth();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingProjects(false);
    }
  };

  const loadFilms = async (projectName) => {
    if (!projectName) {
      setFilms([]);
      return;
    }
    setLoadingFilms(true);
    setError('');
    try {
      const data = await api.getFilms(projectName);
      setFilms(data.films || []);
    } catch (err) {
      setError(err.message);
      setFilms([]);
    } finally {
      setLoadingFilms(false);
    }
  };

  useEffect(() => {
    loadProjects(false);
  }, []);

  useEffect(() => {
    loadFilms(selectedProject);
  }, [selectedProject]);

  const filteredProjects = useMemo(() => {
    const q = folderFilter.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.name.toLowerCase().includes(q));
  }, [projects, folderFilter]);

  const activeProjectMeta = projects.find((p) => p.name === selectedProject) || null;

  return (
    <main className="page-container">
      {error && (
        <div className="alert alert-danger" style={{ marginBottom: 16 }}>
          <AlertTriangle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Archive Root Bar */}
      <div
        className="card"
        style={{
          marginBottom: 16,
          padding: '10px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <FolderOpen size={16} color="#2563eb" />
          <span style={{ color: 'var(--text-subtle)' }}>المجلد الرئيسي للمشاريع:</span>
          <code
            dir="ltr"
            style={{
              background: 'var(--surface-muted)',
              padding: '3px 8px',
              borderRadius: 5,
              border: '1px solid var(--border)',
              fontWeight: 600,
            }}
          >
            {archiveRoot || '...'}
          </code>
        </div>
        <button className="btn btn-sm" onClick={() => setRootModalOpen(true)}>
          <FolderCog size={14} /> تغيير مسار المشاريع
        </button>
      </div>

      <div className="dashboard-grid">
        {/* Project Selector */}
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">المشاريع ({projects.length})</h2>
            <button
              className="btn btn-sm"
              onClick={() => loadProjects(true)}
              disabled={loadingProjects}
              title="إعادة فحص مجلدات الأرشيف"
            >
              <RefreshCw size={13} className={loadingProjects ? 'spin' : ''} /> تحديث
            </button>
          </div>

          <div style={{ padding: '10px 10px 4px' }}>
            <input
              type="text"
              className="input"
              placeholder="تصفية مجلدات المشاريع..."
              value={folderFilter}
              onChange={(e) => setFolderFilter(e.target.value)}
            />
          </div>

          <div className="project-list">
            {loadingProjects ? (
              <div style={{ padding: 16, fontSize: 13, color: 'var(--text-subtle)' }}>
                جاري فحص مجلدات الأرشيف...
              </div>
            ) : filteredProjects.length === 0 ? (
              <div style={{ padding: 16, fontSize: 13, color: 'var(--text-subtle)' }}>
                لم يتم العثور على مجلدات مشاريع داخل مسار الأرشيف الحالي.
              </div>
            ) : (
              filteredProjects.map((proj) => {
                const isSelected = proj.name === selectedProject;
                return (
                  <button
                    key={proj.name}
                    className={`project-item ${isSelected ? 'active' : ''}`}
                    onClick={() => setSelectedProject(proj.name)}
                  >
                    <div className="project-item-title">
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <FolderOpen size={15} color={isSelected ? '#2563eb' : '#64748b'} />
                        {proj.name}
                      </span>
                      {proj.fieldCount === 0 && (
                        <span className="badge badge-amber">بدون حقول</span>
                      )}
                    </div>
                    <div className="project-item-meta">
                      <span>{proj.filmCount} فيلم</span>
                      <span>{proj.fieldCount} حقل</span>
                      <span>{proj.exportedFilms} مُصدَّر</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Films List */}
        <section className="card">
          <div className="card-header" style={{ flexWrap: 'wrap' }}>
            <div>
              <h2 className="card-title">
                {selectedProject ? `المشروع: ${selectedProject}` : 'اختر مشروعاً'}
              </h2>
              {activeProjectMeta && (
                <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 2 }}>
                  {activeProjectMeta.filmCount} مجلد فيلم · {activeProjectMeta.fieldCount} حقول عقد
                  مُعرفة
                </div>
              )}
            </div>

            {selectedProject && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Link
                  to={`/projects/${encodeURIComponent(selectedProject)}/fields`}
                  className="btn"
                >
                  <Settings size={14} /> إعداد حقول العقد
                </Link>
                <button
                  className="btn btn-success"
                  onClick={() => setExportModal({ open: true, filmNumber: null })}
                >
                  <FileSpreadsheet size={14} /> تصدير المشروع (.xlsx)
                </button>
              </div>
            )}
          </div>

          {activeProjectMeta && activeProjectMeta.fieldCount === 0 && (
            <div style={{ padding: '12px 16px 0' }}>
              <div className="alert alert-warning">
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  لم يتم تعريف حقول ديناميكية لهذا العقد بعد. قم بإعداد المفاتيح المطلوبة بالترتيب
                  (مثل: رقم المشروع، اسم المشروع، تاريخ العقد) قبل بدء الفهرسة.{' '}
                  <Link
                    to={`/projects/${encodeURIComponent(selectedProject)}/fields`}
                    style={{ fontWeight: 700, color: '#92400e' }}
                  >
                    إعداد الحقول ←
                  </Link>
                </div>
              </div>
            </div>
          )}

          <div className="table-wrap" style={{ marginTop: 6 }}>
            {!selectedProject ? (
              <div className="card-body" style={{ color: 'var(--text-subtle)', fontSize: 13 }}>
                اختر مجلد مشروع من القائمة لعرض الأفلام المرقمة بداخله.
              </div>
            ) : loadingFilms ? (
              <div className="card-body" style={{ color: 'var(--text-subtle)', fontSize: 13 }}>
                جاري فحص مجلدات الأفلام وتقسيم الفصول عبر ملفات (*x)...
              </div>
            ) : films.length === 0 ? (
              <div className="card-body" style={{ color: 'var(--text-subtle)', fontSize: 13 }}>
                لا توجد مجلدات أفلام مرقمة (1، 2، 3...) داخل هذا المشروع.
              </div>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>الفيلم</th>
                    <th>الفصول</th>
                    <th>الصفحات</th>
                    <th>التقدم</th>
                    <th>الحالة</th>
                    <th style={{ textAlign: 'end' }}>الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {films.map((film) => (
                    <tr key={film.filmNumber}>
                      <td>
                        <strong>فيلم {film.filmNumber}</strong>
                      </td>
                      <td>{film.chapterCount}</td>
                      <td>{film.totalPages}</td>
                      <td>
                        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {film.confirmedChapters} / {film.chapterCount} مؤكد
                          {film.draftChapters > 0 ? ` · ${film.draftChapters} مسودة` : ''}
                        </span>
                      </td>
                      <td>{renderFilmStatusBadge(film.status)}</td>
                      <td style={{ textAlign: 'end' }}>
                        <div style={{ display: 'inline-flex', gap: 8 }}>
                          <button
                            className="btn btn-sm"
                            onClick={() =>
                              setExportModal({ open: true, filmNumber: film.filmNumber })
                            }
                            title="تصدير هذا الفيلم إلى Excel"
                          >
                            <FileSpreadsheet size={13} /> .xlsx
                          </button>
                          <Link
                            to={`/projects/${encodeURIComponent(selectedProject)}/films/${film.filmNumber}`}
                            className="btn btn-primary btn-sm"
                          >
                            <Play size={13} /> فتح مساحة العمل
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>

      <ExportModal
        isOpen={exportModal.open}
        onClose={() => setExportModal({ open: false, filmNumber: null })}
        projectName={selectedProject}
        filmNumber={exportModal.filmNumber}
        onExported={() => {
          loadFilms(selectedProject);
          loadProjects(true);
        }}
      />

      <ArchiveRootModal
        isOpen={rootModalOpen}
        onClose={() => setRootModalOpen(false)}
        currentRoot={archiveRoot}
        onUpdated={() => loadProjects(false)}
      />
    </main>
  );
}

import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Cpu,
  Database,
  FolderCog,
  HardDrive,
  Loader2,
  Network,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api/client';
import ArchiveRootModal from '../components/ArchiveRootModal';

export default function SystemStatusPage({ onRefreshHealth }) {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [warming, setWarming] = useState(false);
  const [warmupMsg, setWarmupMsg] = useState('');
  const [rootModalOpen, setRootModalOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.getHealth();
      setHealth(data);
      if (onRefreshHealth) onRefreshHealth();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleWarmup = async () => {
    setWarming(true);
    setWarmupMsg('');
    try {
      const res = await api.warmupOcr('ar');
      const providerLabel = res.provider ? ` (${res.provider})` : '';
      setWarmupMsg(`تمت تهيئة نماذج OCR بنجاح${providerLabel} (${res.lang}).`);
      await load();
    } catch (err) {
      setWarmupMsg(`خطأ في تهيئة النماذج: ${err.message}`);
    } finally {
      setWarming(false);
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: 920 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Link to="/" className="btn btn-sm">
            <ArrowRight size={14} /> الرئيسية
          </Link>
          <h1 style={{ margin: 0, fontSize: 20 }}>تشخيص النظام والتشغيل المحلي</h1>
        </div>
        <button className="btn btn-sm" onClick={load} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'spin' : ''} /> تحديث
        </button>
      </div>

      {loading && !health ? (
        <div className="card card-body">جاري فحص مكونات التشغيل المحلي...</div>
      ) : health ? (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <section className="card">
            <div className="card-header">
              <span className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <HardDrive size={16} /> مجلد الأرشيف (Windows)
              </span>
              <span className={`badge ${health.archiveRootAccessible ? 'badge-green' : 'badge-red'}`}>
                {health.archiveRootAccessible ? 'متاح للقراءة' : 'غير متاح'}
              </span>
            </div>
            <div className="card-body" style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div><strong>المسار:</strong> <span dir="ltr">{health.archiveRoot}</span></div>
              <div><strong>عدد المشاريع المكتشفة:</strong> {health.diskProjectCount}</div>
              <div>
                <button className="btn btn-sm" onClick={() => setRootModalOpen(true)}>
                  <FolderCog size={14} /> تغيير مسار المشاريع
                </button>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <span className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Cpu size={16} /> خدمة OCR المحلية
              </span>
              <span className={`badge ${health.ocr?.ok ? 'badge-green' : 'badge-red'}`}>
                {health.ocr?.ok ? 'متصل' : 'غير متصل'}
              </span>
            </div>
            <div className="card-body" style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div>
                <strong>المزود النشط:</strong>{' '}
                <span dir="ltr">{health.ocr?.provider || health.ocr?.engine || 'ocr'}</span>
              </div>
              {health.ocr?.ok ? (
                <>
                  <div>
                    <strong>النماذج المحملة بالذاكرة:</strong>{' '}
                    {health.ocr.loadedLanguages?.length
                      ? health.ocr.loadedLanguages.join(', ')
                      : 'تحميل كسول (تُحمَّل عند أول تحديد أو بالتهيئة المسبقة)'}
                  </div>
                  {health.ocr.providers?.length > 0 && (
                    <div>
                      <strong>المزودات المسجلة:</strong>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                        {health.ocr.providers.map((p) => (
                          <span
                            key={p.id}
                            className={`badge ${p.available ? (p.isDefault ? 'badge-blue' : 'badge-green') : 'badge-gray'}`}
                            title={p.error || p.name}
                            dir="ltr"
                          >
                            {p.id}
                            {p.isDefault ? ' (default)' : ''}
                            {!p.available ? ' (unavailable)' : ''}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {health.ocr.modelsDir && (
                    <div><strong>مجلد النماذج:</strong> <span dir="ltr">{health.ocr.modelsDir}</span></div>
                  )}
                  {health.ocr.queue && (
                    <div>
                      <strong>صف الانتظار:</strong>{' '}
                      <span dir="ltr">
                        {health.ocr.queue.backend} · workers: {health.ocr.queue.workers} · queued:{' '}
                        {health.ocr.queue.queuedCount} · processing: {health.ocr.queue.processingCount} /{' '}
                        {health.ocr.queue.maxSize}
                      </span>
                    </div>
                  )}
                  <button className="btn btn-sm btn-dark" onClick={handleWarmup} disabled={warming}>
                    {warming && <Loader2 size={14} className="spin" />}
                    {warming ? 'جاري تهيئة نماذج OCR...' : 'تهيئة نماذج OCR مسبقاً'}
                  </button>
                </>
              ) : (
                <div className="alert alert-danger" dir="ltr">{health.ocr?.error}</div>
              )}
              {warmupMsg && <div className="alert alert-success">{warmupMsg}</div>}
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <span className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Database size={16} /> قاعدة بيانات SQLite
              </span>
              <span className="badge badge-green">وضع WAL</span>
            </div>
            <div className="card-body" style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div><strong>الملف:</strong> <span dir="ltr">{health.dbPath}</span></div>
              <div><strong>الحجم:</strong> {(health.dbSizeBytes / 1024).toFixed(1)} كيلوبايت</div>
              <div>
                <strong>الفصول المحفوظة:</strong> {health.stats?.chapterCount || 0} (
                {health.stats?.confirmedCount || 0} مؤكد)
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <span className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Network size={16} /> روابط التشغيل على الشبكة المحلية (LAN)
              </span>
            </div>
            <div className="card-body" style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {health.lanUrls?.length ? (
                health.lanUrls.map((url) => (
                  <code
                    key={url}
                    dir="ltr"
                    style={{
                      background: 'var(--surface-muted)',
                      padding: '5px 8px',
                      borderRadius: 5,
                      border: '1px solid var(--border)',
                    }}
                  >
                    {url}
                  </code>
                ))
              ) : (
                <div>لم يتم اكتشاف واجهة شبكة محلية (استخدم <span dir="ltr">http://localhost:3000</span>)</div>
              )}
            </div>
          </section>
        </div>
      ) : null}

      <ArchiveRootModal
        isOpen={rootModalOpen}
        onClose={() => setRootModalOpen(false)}
        currentRoot={health?.archiveRoot || ''}
        onUpdated={() => load()}
      />
    </main>
  );
}

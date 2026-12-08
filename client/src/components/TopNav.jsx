import React from 'react';
import { Link } from 'react-router-dom';
import { Activity, Layers } from 'lucide-react';

export default function TopNav({ health }) {
  const ocrOk = Boolean(health?.ocr?.ok);

  return (
    <header className="topnav">
      <Link to="/" className="topnav-brand">
        <span className="topnav-brand-badge">VIDE v1</span>
        <Layers size={18} />
        <span>الفهرسة البصرية واستخراج البيانات</span>
        <span className="topnav-sub">تشغيل محلي بدون إنترنت</span>
      </Link>

      <div className="topnav-actions">
        {health?.archiveRoot && (
          <span
            className="topnav-sub"
            dir="ltr"
            title={`مسار الأرشيف: ${health.archiveRoot}`}
            style={{
              maxWidth: 320,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {health.archiveRoot}
          </span>
        )}
        <Link
          to="/system"
          className={`status-pill ${ocrOk ? 'ok' : 'warn'}`}
          title="عرض حالة النظام ومحرك PaddleOCR المحلي"
        >
          <span className="status-dot" />
          <Activity size={13} />
          <span>{ocrOk ? 'PaddleOCR جاهز' : 'محرك OCR غير متصل'}</span>
        </Link>
      </div>
    </header>
  );
}

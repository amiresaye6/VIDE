import React from 'react';
import { Link } from 'react-router-dom';
import { Activity, Layers } from 'lucide-react';

export default function TopNav({ health }) {
  const ocrOk = Boolean(health?.ocr?.ok);
  const ocrProvider = health?.ocr?.provider || health?.ocr?.engine;

  return (
    <header className="topnav">
      <Link to="/" className="topnav-brand">
        <span className="topnav-brand-badge">VIDE v1</span>
        <Layers size={18} />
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
          title="عرض حالة النظام وخدمة OCR المحلية"
        >
          <span className="status-dot" />
          <Activity size={13} />
          <span>
            {ocrOk ? `OCR جاهز${ocrProvider ? ` (${ocrProvider})` : ''}` : 'خدمة OCR غير متصلة'}
          </span>
        </Link>
      </div>
    </header>
  );
}

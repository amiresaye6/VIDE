import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Copy,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import { getFieldColorSpec } from '../constants/colors';
import { FIELD_TYPE_OPTIONS } from '../utils/fieldValidator';

export default function ContractFieldsPage() {
  const { projectName } = useParams();
  const decodedProject = decodeURIComponent(projectName || '');

  const [fields, setFields] = useState([]);
  const [otherProjects, setOtherProjects] = useState([]);
  const [copySource, setCopySource] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState('text');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([api.getProjectFields(decodedProject), api.getProjects()])
      .then(([fieldData, projData]) => {
        if (!active) return;
        setFields(fieldData.fields || []);
        const others = (projData.projects || [])
          .filter((p) => p.name !== decodedProject && p.fieldCount > 0)
          .map((p) => p.name);
        setOtherProjects(others);
        if (others.length > 0) setCopySource(others[0]);
      })
      .catch((err) => {
        if (active) setMessage({ type: 'error', text: err.message });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [decodedProject]);

  const handleAddField = (e) => {
    e.preventDefault();
    const label = newLabel.trim();
    if (!label) return;
    setFields((prev) => [
      ...prev,
      {
        label,
        fieldType: newType,
        ocrLang: newType === 'number' || newType === 'code' ? 'eng' : 'ara+eng',
        isRequired: false,
      },
    ]);
    setNewLabel('');
    setNewType('text');
  };

  const handleMove = (idx, dir) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= fields.length) return;
    setFields((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const handleRemove = (idx) => {
    setFields((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const data = await api.saveProjectFields(decodedProject, fields);
      setFields(data.fields || []);
      setMessage({ type: 'success', text: 'تم حفظ حقول العقد وأنواع التحقق بنجاح.' });
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyFrom = async () => {
    if (!copySource) return;
    setSaving(true);
    setMessage(null);
    try {
      const data = await api.copyProjectFields(decodedProject, copySource);
      setFields(data.fields || []);
      setMessage({ type: 'success', text: `تم نسخ الحقول من مشروع «${copySource}».` });
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: 1060 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Link to="/" className="btn btn-sm">
            <ArrowRight size={14} /> الرئيسية
          </Link>
          <h1 style={{ margin: 0, fontSize: 20 }}>
            حقول العقد — {decodedProject}
          </h1>
        </div>
        <button className="btn btn-primary" onClick={handleSave} disabled={saving || loading}>
          <Save size={15} /> {saving ? 'جاري الحفظ...' : 'حفظ هيكل العقد'}
        </button>
      </div>

      {message && (
        <div
          className={`alert ${message.type === 'error' ? 'alert-danger' : 'alert-success'}`}
          style={{ marginBottom: 16 }}
        >
          {message.text}
        </div>
      )}

      {otherProjects.length > 0 && (
        <section className="card" style={{ marginBottom: 16 }}>
          <div className="card-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 13 }}>
              <strong>إعداد سريع:</strong> نسخ قائمة الحقول المرتبة من مشروع آخر
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <select
                className="input"
                style={{ width: 220 }}
                value={copySource}
                onChange={(e) => setCopySource(e.target.value)}
              >
                {otherProjects.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <button className="btn" onClick={handleCopyFrom} disabled={saving}>
                <Copy size={14} /> نسخ الحقول
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">مفاتيح العقد المرتبة، أنواع البيانات، والألوان الثابتة</h2>
            <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 2 }}>
              حدد نوع كل حقل (نص، رقم، تاريخ، كود) لاكتشاف أخطاء الإدخال تلقائياً أثناء الفهرسة، وتفعيل منتقي التاريخ لحقول التاريخ.
            </div>
          </div>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {loading ? (
            <div style={{ fontSize: 13, color: 'var(--text-subtle)' }}>جاري تحميل الحقول...</div>
          ) : fields.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-subtle)' }}>
              لا توجد حقول بعد. أضف الحقول أدناه (مثل: رقم المشروع، اسم المشروع، اسم المهندس، تاريخ المشروع).
            </div>
          ) : (
            fields.map((field, idx) => {
              const color = getFieldColorSpec(idx);
              return (
                <div
                  key={field.id || `new-${idx}`}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '105px 1fr 165px 170px 75px auto',
                    gap: 10,
                    alignItems: 'center',
                    padding: 10,
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    background: 'var(--surface-muted)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, fontWeight: 700 }}>
                    <span className="color-swatch" style={{ background: color.hex }} />
                    <span>
                      #{idx + 1} {color.name}
                    </span>
                  </div>

                  <input
                    type="text"
                    className="input"
                    dir="auto"
                    value={field.label}
                    placeholder="اسم الحقل"
                    onChange={(e) => {
                      const val = e.target.value;
                      setFields((prev) =>
                        prev.map((f, i) => (i === idx ? { ...f, label: val } : f))
                      );
                    }}
                  />

                  <select
                    className="input"
                    value={field.fieldType || 'text'}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFields((prev) =>
                        prev.map((f, i) => (i === idx ? { ...f, fieldType: val } : f))
                      );
                    }}
                    title="نوع الحقل للتحقق من صحة البيانات"
                  >
                    {FIELD_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  <select
                    className="input"
                    value={field.ocrLang || 'ara+eng'}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFields((prev) =>
                        prev.map((f, i) => (i === idx ? { ...f, ocrLang: val } : f))
                      );
                    }}
                    title="لغة القراءة التلقائية OCR"
                  >
                    <option value="ara+eng">العربية + الإنجليزية</option>
                    <option value="ara">العربية فقط</option>
                    <option value="eng">الإنجليزية / أرقام فقط</option>
                  </select>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(field.isRequired)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setFields((prev) =>
                          prev.map((f, i) => (i === idx ? { ...f, isRequired: checked } : f))
                        );
                      }}
                    />
                    مطلوب
                  </label>

                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      className="btn btn-icon btn-sm"
                      disabled={idx === 0}
                      onClick={() => handleMove(idx, -1)}
                      title="تحريك لأعلى"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      className="btn btn-icon btn-sm"
                      disabled={idx === fields.length - 1}
                      onClick={() => handleMove(idx, 1)}
                      title="تحريك لأسفل"
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      className="btn btn-danger-ghost btn-icon btn-sm"
                      onClick={() => handleRemove(idx)}
                      title="حذف الحقل"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })
          )}

          <form onSubmit={handleAddField} style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            <input
              type="text"
              className="input"
              dir="auto"
              placeholder="أضف اسم حقل جديد (مثل: رقم المشروع، اسم الشركة، تاريخ الترخيص)..."
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
            />
            <select
              className="input"
              style={{ width: 200 }}
              value={newType}
              onChange={(e) => setNewType(e.target.value)}
            >
              {FIELD_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn-dark">
              <Plus size={15} /> إضافة حقل
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}

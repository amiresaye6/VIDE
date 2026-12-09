export const FIELD_TYPE_OPTIONS = [
  { value: 'text', label: 'نص' },
  { value: 'number', label: 'رقم' },
  { value: 'date', label: 'تاريخ (مع منتقي تاريخ)' },
  { value: 'code', label: 'كود / معرف' },
  { value: 'textarea', label: 'نص طويل' },
];

export function getFieldTypeLabel(fieldType) {
  const found = FIELD_TYPE_OPTIONS.find((o) => o.value === fieldType);
  return found ? found.label : 'نص';
}

export function normalizeDigits(str) {
  return String(str ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.');
}

export function parseCalendarDate(raw) {
  const s = normalizeDigits(raw).trim();
  if (!s) return null;

  let y;
  let m;
  let d;

  let match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (match) {
    y = Number(match[1]);
    m = Number(match[2]);
    d = Number(match[3]);
  } else {
    match = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
    if (!match) return null;
    d = Number(match[1]);
    m = Number(match[2]);
    y = Number(match[3]);
  }

  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }

  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function validateFieldValue(field, rawValue, checkRequired = true) {
  const val = String(rawValue ?? '').trim();

  if (!val) {
    if (checkRequired && field.isRequired) {
      return `حقل «${field.label}» مطلوب ولا يمكن تركه فارغاً`;
    }
    return null;
  }

  const fType = field.fieldType || 'text';

  if (fType === 'number') {
    const normalized = normalizeDigits(val).replace(/,/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
      return `قيمة غير صالحة: يجب إدخال أرقام فقط (مثال: 105 أو 45.5)`;
    }
  } else if (fType === 'date') {
    if (!parseCalendarDate(val)) {
      return `تاريخ غير صالح: استخدم YYYY-MM-DD أو DD/MM/YYYY أو منتقي التاريخ`;
    }
  } else if (fType === 'code') {
    if (/\s/.test(val) || !/^[A-Za-z0-9._/-]+$/.test(normalizeDigits(val))) {
      return `كود غير صالح: يُسمح بالأحرف والأرقام والرموز (- _ / .) بدون مسافات`;
    }
  }

  return null;
}

export function validateChapterFields(fields, valuesMap, checkRequired = true) {
  const errors = {};
  for (const field of fields) {
    const err = validateFieldValue(field, valuesMap?.[field.id], checkRequired);
    if (err) errors[field.id] = err;
  }
  return errors;
}

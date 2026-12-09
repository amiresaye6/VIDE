const VALID_FIELD_TYPES = new Set(['text', 'number', 'date', 'code', 'textarea']);

function normalizeDigits(str) {
  return String(str ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.');
}

function parseCalendarDate(raw) {
  const s = normalizeDigits(raw).trim();
  if (!s) return null;

  let y;
  let m;
  let d;

  // YYYY-MM-DD or YYYY/MM/DD
  let match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (match) {
    y = Number(match[1]);
    m = Number(match[2]);
    d = Number(match[3]);
  } else {
    // DD/MM/YYYY or DD-MM-YYYY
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

  const mm = String(m).padStart(2, '0');
  const dd = String(d).padStart(2, '0');
  return `${y}-${mm}-${dd}`;
}

function validateFieldValue(field, rawValue) {
  const val = String(rawValue ?? '').trim();

  if (!val) {
    if (field.isRequired) {
      return `حقل «${field.label}» مطلوب ولا يمكن تركه فارغاً`;
    }
    return null;
  }

  const fType = VALID_FIELD_TYPES.has(field.fieldType) ? field.fieldType : 'text';

  if (fType === 'number') {
    const normalized = normalizeDigits(val).replace(/,/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
      return `قيمة غير صالحة في «${field.label}»: يجب إدخال أرقام صحيحة أو عشرية فقط`;
    }
  } else if (fType === 'date') {
    if (!parseCalendarDate(val)) {
      return `تاريخ غير صالح في «${field.label}»: الصيغة المتوقعة YYYY-MM-DD أو DD/MM/YYYY`;
    }
  } else if (fType === 'code') {
    if (/\s/.test(val) || !/^[A-Za-z0-9._/-]+$/.test(normalizeDigits(val))) {
      return `كود غير صالح في «${field.label}»: يُسمح بالحروف والأرقام والرموز (- _ / .) بدون مسافات`;
    }
  }

  return null;
}

function validateChapterFields(fields, valuesMap) {
  const errors = {};
  for (const field of fields) {
    const err = validateFieldValue(field, valuesMap?.[field.id]);
    if (err) {
      errors[field.id] = err;
    }
  }
  return errors;
}

module.exports = {
  VALID_FIELD_TYPES,
  normalizeDigits,
  parseCalendarDate,
  validateFieldValue,
  validateChapterFields,
};

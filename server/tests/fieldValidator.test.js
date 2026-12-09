const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseCalendarDate,
  validateFieldValue,
  validateChapterFields,
} = require('../services/fieldValidator');

test('validates numeric fields including Arabic-Indic digits and rejects letters', () => {
  const field = { id: 1, label: 'رقم العقد', fieldType: 'number', isRequired: true };
  assert.equal(validateFieldValue(field, '12345'), null);
  assert.equal(validateFieldValue(field, '١٢٣٤٫٥'), null);
  assert.ok(validateFieldValue(field, '12O4'));
  assert.ok(validateFieldValue(field, ''));
});

test('validates date fields and normalizes DD/MM/YYYY and YYYY-MM-DD', () => {
  const field = { id: 2, label: 'تاريخ العقد', fieldType: 'date', isRequired: true };
  assert.equal(parseCalendarDate('15/03/2026'), '2026-03-15');
  assert.equal(parseCalendarDate('2026-03-15'), '2026-03-15');
  assert.equal(parseCalendarDate('١٥/٠٣/٢٠٢٦'), '2026-03-15');
  assert.equal(parseCalendarDate('2026-02-30'), null);

  assert.equal(validateFieldValue(field, '15/03/2026'), null);
  assert.ok(validateFieldValue(field, '2026-02-30'));
  assert.ok(validateFieldValue(field, 'not-a-date'));
});

test('validates code fields without spaces', () => {
  const field = { id: 3, label: 'كود المشروع', fieldType: 'code', isRequired: false };
  assert.equal(validateFieldValue(field, 'PRJ-2026_104'), null);
  assert.ok(validateFieldValue(field, 'PRJ 2026'));
  assert.equal(validateFieldValue(field, ''), null);
});

test('validateChapterFields returns keyed errors for invalid fields', () => {
  const fields = [
    { id: 10, label: 'العدد', fieldType: 'number', isRequired: true },
    { id: 11, label: 'التاريخ', fieldType: 'date', isRequired: false },
  ];
  const errs = validateChapterFields(fields, { 10: 'abc', 11: '2026-13-01' });
  assert.ok(errs[10]);
  assert.ok(errs[11]);
});

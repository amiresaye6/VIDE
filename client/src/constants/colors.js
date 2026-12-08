export const FIXED_FIELD_COLORS = [
  { name: 'أحمر', hex: '#EF4444' },
  { name: 'أخضر', hex: '#22C55E' },
  { name: 'بنفسجي', hex: '#A855F7' },
  { name: 'أصفر', hex: '#EAB308' },
  { name: 'أزرق', hex: '#3B82F6' },
  { name: 'برتقالي', hex: '#F97316' },
  { name: 'سماوي', hex: '#06B6D4' },
  { name: 'وردي', hex: '#EC4899' },
  { name: 'تركوازي', hex: '#14B8A6' },
  { name: 'نيلي', hex: '#6366F1' },
];

export function getFieldColorSpec(index) {
  return FIXED_FIELD_COLORS[index % FIXED_FIELD_COLORS.length];
}

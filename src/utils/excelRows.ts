/**
 * The "Submissions" sheet of the Excel export: one row per screening, the
 * answers first, then one نعم/لا column per screening in the catalogue.
 *
 * Columns follow the current catalogue, so a screening added later reads لا
 * for older rows.
 */
import { RISK_LABEL, type Recommendation } from './recommendationEngine.ts';
import { ageAt, riyadhDay, type StoredSubmission } from './summary.ts';

export const FIXED_HEADERS = [
  'رقم الإرسال', 'التاريخ والوقت', 'معرف الجهاز',
  'تاريخ الميلاد', 'نوع التقويم', 'العمر', 'الجنس', 'الطول (سم)', 'الوزن (كجم)', 'مؤشر كتلة الجسم',
  'التدخين', 'سنوات العلبة', 'سنوات منذ الإقلاع', 'الحمل',
  'عوامل الخطر',
] as const;

export type SheetValue = string | number | null;

function riyadhDateTime(iso: string): string {
  const time = new Date(Date.parse(iso) + 3 * 60 * 60 * 1000).toISOString().slice(11, 16);
  return `${riyadhDay(iso)} ${time}`;
}

export function submissionSheet(
  subs: StoredSubmission[],
  catalogue: Recommendation[],
): { headers: string[]; rows: SheetValue[][] } {
  // 66 service names are shared by 78 entries, so the id keeps headers apart.
  const headers = [...FIXED_HEADERS, ...catalogue.map(r => `${r.service ?? r.population} (${r.id})`)];
  const rows = subs.map(s => {
    const shown = new Set(s.recommendations.filter(r => r.eligibility === 'eligible').map(r => r.id));
    return [
      s.id, riyadhDateTime(s.created_at), s.device_id,
      s.birth_date, s.birth_date_type, s.birth_date ? ageAt(s.birth_date, s.created_at) : null,
      s.gender, s.height, s.weight, s.bmi,
      s.smoking_status, s.pack_years, s.years_since_quit, s.is_pregnant,
      s.risk_factors.map(key => RISK_LABEL[key] ?? key).join('، ') || null,
      ...catalogue.map(r => (shown.has(r.id) ? 'نعم' : 'لا')),
    ];
  });
  return { headers, rows };
}

/**
 * The "Submissions" sheet of the Excel export, in English: one row per
 * screening, the answers first, then one Yes/No column per screening in the
 * catalogue.
 *
 * Columns follow the current catalogue, so a screening added later reads No
 * for older rows.
 */
import type { Recommendation } from './recommendationEngine.ts';
import { ageAt, riyadhDay, type StoredSubmission } from './summary.ts';
import { CALENDAR_EN, GENDER_EN, RISK_EN, SERVICE_EN, SMOKING_EN, YES_NO_EN, en } from './exportEnglish.ts';

export const FIXED_HEADERS = [
  'Submission ID', 'Date and time (Riyadh)', 'Device ID',
  'Birth date', 'Calendar', 'Age', 'Gender', 'Height (cm)', 'Weight (kg)', 'BMI',
  'Smoking', 'Pack-years', 'Years since quitting', 'Pregnant',
  'Risk factors',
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
  const headers = [...FIXED_HEADERS, ...catalogue.map(r => `${SERVICE_EN[r.id] ?? r.service} (${r.id})`)];
  const rows = subs.map(s => {
    const shown = new Set(s.recommendations.filter(r => r.eligibility === 'eligible').map(r => r.id));
    return [
      s.id, riyadhDateTime(s.created_at), s.device_id,
      s.birth_date, en(CALENDAR_EN, s.birth_date_type), s.birth_date ? ageAt(s.birth_date, s.created_at) : null,
      en(GENDER_EN, s.gender), s.height, s.weight, s.bmi,
      en(SMOKING_EN, s.smoking_status), s.pack_years, s.years_since_quit, en(YES_NO_EN, s.is_pregnant),
      s.risk_factors.map(key => RISK_EN[key] ?? key).join(', ') || null,
      ...catalogue.map(r => (shown.has(r.id) ? 'Yes' : 'No')),
    ];
  });
  return { headers, rows };
}

/**
 * The "Submissions" sheet of the Excel export, in English: one row per
 * screening, the answers first, then one Yes/No column per screening in the
 * catalogue.
 *
 * Columns follow the current catalogue, so a screening added later reads No
 * for older rows.
 */
import type { Recommendation } from './recommendationEngine.ts';
import { ageAt, parseDetail, riyadhDay, type StoredEvent, type StoredSubmission } from './summary.ts';
import { CALENDAR_EN, GENDER_EN, RISK_EN, SERVICE_EN, SMOKING_EN, YES_NO_EN, en } from './exportEnglish.ts';

export const FIXED_HEADERS = [
  'Submission ID', 'Date and time (Riyadh)', 'Device ID',
  'Birth date', 'Calendar', 'Age', 'Gender', 'Height (cm)', 'Weight (kg)', 'BMI',
  'Smoking', 'Pack-years', 'Years since quitting', 'Pregnant',
  'Risk factors', 'Book appointment clicked',
] as const;

export type SheetValue = string | number | null;

function riyadhDateTime(iso: string): string {
  const time = new Date(Date.parse(iso) + 3 * 60 * 60 * 1000).toISOString().slice(11, 16);
  return `${riyadhDay(iso)} ${time}`;
}

export function submissionSheet(
  subs: StoredSubmission[],
  catalogue: Recommendation[],
  events: StoredEvent[] = [],
): { headers: string[]; rows: SheetValue[][] } {
  const label = (id: number) => `${SERVICE_EN[id] ?? catalogue.find(r => r.id === id)?.service ?? ''} (${id})`;
  // A click belongs to the device's latest submission at or before it.
  const booked = new Map<number, Set<number>>();
  const latest = [...subs].sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const e of events) {
    if (e.name !== 'book_appointment') continue;
    const id = parseDetail(e.detail).recommendation_id;
    const owner = latest.find(s => s.device_id === e.device_id && s.created_at <= e.created_at);
    if (typeof id !== 'number' || !owner) continue;
    booked.set(owner.id, (booked.get(owner.id) ?? new Set()).add(id));
  }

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
      [...(booked.get(s.id) ?? [])].map(label).join(', ') || null,
      ...catalogue.map(r => (shown.has(r.id) ? 'Yes' : 'No')),
    ];
  });
  return { headers, rows };
}

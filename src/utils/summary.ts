/**
 * Every number the stats dashboard and the sponsor PDF show, computed from
 * the stored rows.
 *
 * Privacy rule: any count tied to a person's answers or results (who filled
 * it, per-screening tallies) that is between 1 and 4 is shown as SMALL, with
 * no percentage, so nobody can pick out an individual from a small group.
 * Headline numbers, the funnel, the trend and click counts carry no personal
 * attribute and stay exact.
 */
import type { SubmissionInput } from './records.ts';

export type StoredEvent = {
  created_at: string;
  device_id: string;
  name: string;
  path: string | null;
  detail: string | null;
};

export type StoredSubmission = { id: number; created_at: string } & SubmissionInput;

export const SMALL = 'أقل من 5';
export type Cell = { count: number | typeof SMALL; percent: number | null };
export type Breakdown = { key: string; value: Cell }[];

export type Summary = {
  headline: { visitors: number; completed: number; recommendations: number };
  /** `fromPrevious`: percent of the step before, null for the first step or after an empty one. */
  funnel: { label: string; devices: number; fromPrevious: number | null }[];
  perScreening: { id: number; received: Cell; book: number; source: number }[];
  avgRecommendations: number | null;
  gender: Breakdown;
  ageBands: Breakdown;
  smoking: Breakdown;
  bmiBands: Breakdown;
  pregnantAmongAsked: Cell;
  daily: { day: string; visitors: number; completed: number }[];
};

/* Saudi Arabia has kept UTC+3 all year since 1980, so a fixed offset is exact. */
const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function riyadhDay(iso: string): string {
  return new Date(Date.parse(iso) + RIYADH_OFFSET_MS).toISOString().slice(0, 10);
}

/** UTC instant of Riyadh midnight at the start of a range of `days` days ending today. */
export function rangeStart(days: number, now: Date = new Date()): string {
  const today = Date.parse(riyadhDay(now.toISOString()));
  return new Date(today - (days - 1) * DAY_MS - RIYADH_OFFSET_MS).toISOString();
}

export function ageAt(birthDate: string, at: string): number | null {
  const born = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate);
  if (!born) return null;
  const [y, m, d] = riyadhDay(at).split('-').map(Number);
  const age = y - Number(born[1]) - (m * 100 + d < Number(born[2]) * 100 + Number(born[3]) ? 1 : 0);
  return age >= 0 ? age : null;
}

export const AGE_BANDS = ['0-17', '18-29', '30-39', '40-49', '50-64', '65+'] as const;
export function ageBand(age: number | null): typeof AGE_BANDS[number] | null {
  if (age === null) return null;
  if (age < 18) return '0-17';
  if (age < 30) return '18-29';
  if (age < 40) return '30-39';
  if (age < 50) return '40-49';
  if (age < 65) return '50-64';
  return '65+';
}

export const BMI_BANDS = ['under 18.5', '18.5-24.9', '25-29.9', '30+'] as const;
export function bmiBand(bmi: number | null): typeof BMI_BANDS[number] | null {
  if (bmi === null) return null;
  if (bmi < 18.5) return 'under 18.5';
  if (bmi < 25) return '18.5-24.9';
  if (bmi < 30) return '25-29.9';
  return '30+';
}

export function cell(count: number, total: number): Cell {
  if (count > 0 && count < 5) return { count: SMALL, percent: null };
  return { count, percent: total > 0 ? (count / total) * 100 : null };
}

function breakdown(keys: readonly string[], values: (string | null)[]): Breakdown {
  const known = values.filter((v): v is string => v !== null);
  const all = [...keys, ...new Set(known.filter(v => !keys.includes(v)))];
  return all.map(key => ({ key, value: cell(known.filter(v => v === key).length, known.length) }));
}

export function parseDetail(detail: string | null): Record<string, unknown> {
  try {
    const value = detail ? JSON.parse(detail) : null;
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

function devices(events: StoredEvent[], keep: (e: StoredEvent) => boolean): number {
  return new Set(events.filter(keep).map(e => e.device_id)).size;
}

function daysBetween(first: string, last: string): string[] {
  const days: string[] = [];
  for (let t = Date.parse(first); t <= Date.parse(last); t += DAY_MS) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

function withShares(steps: { label: string; devices: number }[]): Summary['funnel'] {
  return steps.map((step, i) => {
    const before = i > 0 ? steps[i - 1].devices : 0;
    return { ...step, fromPrevious: before > 0 ? (step.devices / before) * 100 : null };
  });
}

export function summarize(subs: StoredSubmission[], events: StoredEvent[]): Summary {
  const views = events.filter(e => e.name === 'page_view');
  const step = (n: number) => (e: StoredEvent) => e.name === 'screening_step' && parseDetail(e.detail).step === n;
  const eligible = subs.map(s => s.recommendations.filter(r => r.eligibility === 'eligible'));
  const given = eligible.reduce((sum, list) => sum + list.length, 0);

  /* Totals about people use each device's latest screening, so someone who
     corrects an answer and submits again is counted once, as they ended up. */
  const latest = new Map<string, StoredSubmission>();
  for (const s of subs) {
    const seen = latest.get(s.device_id);
    if (!seen || s.created_at >= seen.created_at) latest.set(s.device_id, s);
  }
  const people = [...latest.values()];
  const shownToPeople = people.map(s => s.recommendations.filter(r => r.eligibility === 'eligible'));

  const received = new Map<number, number>();
  for (const id of shownToPeople.flat().map(r => r.id)) received.set(id, (received.get(id) ?? 0) + 1);
  const clicks = (name: string, id: number) => events.filter(e =>
    e.name === name && parseDetail(e.detail).recommendation_id === id).length;

  const days = [...views.map(e => riyadhDay(e.created_at)), ...subs.map(s => riyadhDay(s.created_at))].sort();
  const pregnancyAnswers = people.map(s => s.is_pregnant).filter(p => p !== null);

  return {
    headline: { visitors: devices(views, () => true), completed: subs.length, recommendations: given },
    funnel: withShares([
      { label: 'زوار الموقع', devices: devices(views, () => true) },
      { label: 'زوار صفحة الكشف', devices: devices(views, e => e.path === '/screening') },
      { label: 'بدأوا الكشف', devices: devices(events, e => e.name === 'screening_start') },
      { label: 'وصلوا إلى بيانات إضافية', devices: devices(events, step(2)) },
      { label: 'وصلوا إلى عوامل الخطر', devices: devices(events, step(3)) },
      { label: 'أكملوا الكشف', devices: people.length },
    ]),
    perScreening: [...received.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id, count]) => ({
        id,
        received: cell(count, people.length),
        book: clicks('book_appointment', id),
        source: clicks('open_source', id),
      })),
    avgRecommendations: people.length > 0
      ? shownToPeople.reduce((sum, list) => sum + list.length, 0) / people.length
      : null,
    gender: breakdown(['ذكر', 'أنثى'], people.map(s => s.gender)),
    ageBands: breakdown(AGE_BANDS, people.map(s => ageBand(s.birth_date ? ageAt(s.birth_date, s.created_at) : null))),
    smoking: breakdown(['نعم', 'سابقاً', 'لا'], people.map(s => s.smoking_status)),
    bmiBands: breakdown(BMI_BANDS, people.map(s => bmiBand(s.bmi))),
    pregnantAmongAsked: cell(pregnancyAnswers.filter(p => p === 'نعم').length, pregnancyAnswers.length),
    daily: days.length === 0 ? [] : daysBetween(days[0], days[days.length - 1]).map(day => ({
      day,
      visitors: devices(views, e => riyadhDay(e.created_at) === day),
      completed: subs.filter(s => riyadhDay(s.created_at) === day).length,
    })),
  };
}

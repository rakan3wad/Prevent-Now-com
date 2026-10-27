/**
 * The shape of what the site records, and the checks the write endpoints run
 * before anything reaches the database.
 *
 * Both endpoints are public, so every field is checked for type and size here
 * and anything malformed is refused outright: an accepted bad record corrupts
 * every total built on it. Implausible numbers are the one exception; see
 * optionalNumber.
 */

export const EVENT_NAMES = [
  'page_view',
  'screening_start',
  'screening_step',
  'screening_complete',
  'book_appointment',
  'open_source',
  'contact_sent',
] as const;
export type EventName = typeof EVENT_NAMES[number];

export type EventDetail = Record<string, string | number>;

export type EventInput = {
  device_id: string;
  name: EventName;
  path: string | null;
  detail: EventDetail | null;
};

export type StoredRecommendation = {
  id: number;
  eligibility: 'eligible' | 'conditional';
  missing_facts: string[];
};

export type SubmissionInput = {
  device_id: string;
  birth_date: string | null;
  birth_date_type: string | null;
  gender: string | null;
  height: number | null;
  weight: number | null;
  bmi: number | null;
  is_pregnant: 'نعم' | 'لا' | null;
  smoking_status: string | null;
  pack_years: number | null;
  years_since_quit: number | null;
  risk_factors: string[];
  recommendations: StoredRecommendation[];
};

/** Larger than any real submission by a wide margin, small enough to refuse floods. */
export const MAX_BODY_BYTES = 16_384;

const DEVICE_ID = /^[0-9a-f-]{36}$/;
const MAX_PATH = 200;
const MAX_DETAIL_KEYS = 5;
const MAX_DETAIL_TEXT = 100;
const MAX_TEXT = 60;
const MAX_RISK_FACTORS = 60;
const MAX_RECOMMENDATIONS = 200;

/** Thrown inside the validators and turned into `null` at the edge. */
class Invalid extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deviceId(value: unknown): string {
  if (typeof value !== 'string' || !DEVICE_ID.test(value)) throw new Invalid();
  return value;
}

function optionalText(value: unknown, max = MAX_TEXT): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > max) throw new Invalid();
  return value;
}

/**
 * Form fields arrive as numbers or as the raw input string; blank means
 * unanswered. A value of the wrong type is refused, but an implausible one
 * (a height typed in metres) is only dropped, so one typo does not cost the
 * whole submission.
 */
function optionalNumber(value: unknown, min: number, max: number): number | null {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Invalid();
  return n < min || n > max ? null : n;
}

function optionalDate(value: unknown): string | null {
  const text = optionalText(value, 30);
  if (text !== null && Number.isNaN(Date.parse(text))) throw new Invalid();
  return text;
}

function textList(value: unknown, maxItems: number): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > maxItems) throw new Invalid();
  return value.map(item => {
    if (typeof item !== 'string' || item.length > MAX_TEXT) throw new Invalid();
    return item;
  });
}

function recommendation(value: unknown): StoredRecommendation {
  if (!isObject(value)) throw new Invalid();
  const { id, eligibility } = value;
  if (typeof id !== 'number' || !Number.isInteger(id)) throw new Invalid();
  if (eligibility !== 'eligible' && eligibility !== 'conditional') throw new Invalid();
  return { id, eligibility, missing_facts: textList(value.missing_facts, MAX_RISK_FACTORS) };
}

function detail(value: unknown): EventDetail | null {
  if (value === undefined || value === null) return null;
  if (!isObject(value)) throw new Invalid();
  const entries = Object.entries(value);
  if (entries.length > MAX_DETAIL_KEYS) throw new Invalid();
  for (const [, v] of entries) {
    const ok = (typeof v === 'string' && v.length <= MAX_DETAIL_TEXT)
      || (typeof v === 'number' && Number.isFinite(v));
    if (!ok) throw new Invalid();
  }
  return value as EventDetail;
}

function guarded<T>(build: () => T): T | null {
  try {
    return build();
  } catch (error) {
    if (error instanceof Invalid) return null;
    throw error;
  }
}

export function validateEvent(body: unknown): EventInput | null {
  return guarded(() => {
    if (!isObject(body)) throw new Invalid();
    if (!EVENT_NAMES.includes(body.name as EventName)) throw new Invalid();
    return {
      device_id: deviceId(body.device_id),
      name: body.name as EventName,
      path: optionalText(body.path, MAX_PATH),
      detail: detail(body.detail),
    };
  });
}

export function validateSubmission(body: unknown): SubmissionInput | null {
  return guarded(() => {
    if (!isObject(body)) throw new Invalid();
    const pregnant = optionalText(body.is_pregnant);
    if (pregnant !== null && pregnant !== 'نعم' && pregnant !== 'لا') throw new Invalid();
    const recommendations = body.recommendations ?? [];
    if (!Array.isArray(recommendations) || recommendations.length > MAX_RECOMMENDATIONS) throw new Invalid();
    return {
      device_id: deviceId(body.device_id),
      birth_date: optionalDate(body.birth_date),
      birth_date_type: optionalText(body.birth_date_type),
      gender: optionalText(body.gender),
      height: optionalNumber(body.height, 30, 250),
      weight: optionalNumber(body.weight, 2, 400),
      bmi: optionalNumber(body.bmi, 5, 100),
      is_pregnant: pregnant,
      smoking_status: optionalText(body.smoking_status),
      pack_years: optionalNumber(body.pack_years, 0, 150),
      years_since_quit: optionalNumber(body.years_since_quit, 0, 150),
      risk_factors: textList(body.risk_factors, MAX_RISK_FACTORS),
      recommendations: recommendations.map(recommendation),
    };
  });
}

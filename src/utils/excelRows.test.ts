/**
 * Run with:  npm test
 *
 * The Excel file is the owner's raw data, one row per submission and one
 * yes/no column per screening in the catalogue.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { submissionSheet, FIXED_HEADERS } from './excelRows.ts';
import { SERVICE_EN, RISK_EN, FUNNEL_EN } from './exportEnglish.ts';
import { summarize } from './summary.ts';
import type { StoredSubmission } from './summary.ts';
import { RISK_LABEL, type Recommendation } from './recommendationEngine.ts';

const here = dirname(fileURLToPath(import.meta.url));
const CATALOGUE: Recommendation[] = JSON.parse(
  readFileSync(join(here, '../../public/recommendations.json'), 'utf8'),
);

function sub(over: Partial<StoredSubmission> = {}): StoredSubmission {
  return {
    id: 7, created_at: '2026-10-27T10:00:00.000Z', device_id: '00000000-0000-4000-8000-00000000000a',
    birth_date: '1971-03-04', birth_date_type: 'ميلادي', gender: 'أنثى',
    height: 160, weight: 70, bmi: 27.3, is_pregnant: 'لا', smoking_status: 'لا',
    pack_years: null, years_since_quit: null, risk_factors: ['diabetes'],
    recommendations: [{ id: 8, eligibility: 'eligible', missing_facts: [] }],
    ...over,
  };
}

test('there are 15 fixed columns and one per screening in the catalogue', () => {
  const { headers } = submissionSheet([], CATALOGUE);
  assert.equal(FIXED_HEADERS.length, 15);
  assert.equal(headers.length, 15 + CATALOGUE.length);
  assert.equal(headers[15], `${SERVICE_EN[CATALOGUE[0].id]} (${CATALOGUE[0].id})`);
});

test('every header is in English', () => {
  const { headers } = submissionSheet([], CATALOGUE);
  assert.deepEqual(headers.filter(h => /[\u0600-\u06FF]/.test(h)), []);
});

test('every screening in the catalogue has an English name', () => {
  assert.deepEqual(CATALOGUE.filter(r => !SERVICE_EN[r.id]).map(r => r.id), []);
});

test('every risk factor has an English label', () => {
  assert.deepEqual(Object.keys(RISK_LABEL).filter(k => !RISK_EN[k]), []);
});

test('every funnel step has an English label', () => {
  const { funnel } = summarize([], []);
  assert.deepEqual(funnel.filter(f => !FUNNEL_EN[f.label]).map(f => f.label), []);
});

test('a shown screening is Yes and every other one is No', () => {
  const { rows } = submissionSheet([sub()], CATALOGUE);
  const col = 15 + CATALOGUE.findIndex(r => r.id === 8);
  assert.equal(rows[0][col], 'Yes');
  assert.equal(rows[0].slice(15).filter(v => v === 'Yes').length, 1);
});

test('a conditional screening is No', () => {
  const { rows } = submissionSheet([sub({ recommendations: [{ id: 8, eligibility: 'conditional', missing_facts: ['x'] }] })], CATALOGUE);
  assert.ok(rows[0].slice(15).every(v => v === 'No'));
});

test('a missing height stays empty, never 0', () => {
  const { rows } = submissionSheet([sub({ height: null })], CATALOGUE);
  assert.equal(rows[0][FIXED_HEADERS.indexOf('Height (cm)')], null);
});

test('the date is shown in Riyadh time', () => {
  const { rows } = submissionSheet([sub({ created_at: '2026-10-27T21:30:00.000Z' })], CATALOGUE);
  assert.equal(rows[0][1], '2026-10-28 00:30');
});

test('basic columns carry the stored answers in English and the age at submission', () => {
  const { rows } = submissionSheet([sub({ smoking_status: 'سابقاً' })], CATALOGUE);
  const at = (h: typeof FIXED_HEADERS[number]) => rows[0][FIXED_HEADERS.indexOf(h)];
  assert.equal(at('Submission ID'), 7);
  assert.equal(at('Age'), 55);
  assert.equal(at('Calendar'), 'Gregorian');
  assert.equal(at('Gender'), 'Female');
  assert.equal(at('Smoking'), 'Former smoker');
  assert.equal(at('Pregnant'), 'No');
  assert.equal(at('Risk factors'), 'Diabetes or prediabetes');
});

test('no cell in a full row is in Arabic', () => {
  const { rows } = submissionSheet([sub({ birth_date_type: 'هجري', gender: 'ذكر', smoking_status: 'نعم', is_pregnant: null })], CATALOGUE);
  assert.deepEqual(rows[0].filter(v => typeof v === 'string' && /[\u0600-\u06FF]/.test(v)), []);
});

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
import type { StoredSubmission } from './summary.ts';
import type { Recommendation } from './recommendationEngine.ts';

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
  assert.equal(headers[15], `${CATALOGUE[0].service} (${CATALOGUE[0].id})`);
});

test('a shown screening is نعم and every other one is لا', () => {
  const { rows } = submissionSheet([sub()], CATALOGUE);
  const col = 15 + CATALOGUE.findIndex(r => r.id === 8);
  assert.equal(rows[0][col], 'نعم');
  assert.equal(rows[0].slice(15).filter(v => v === 'نعم').length, 1);
});

test('a conditional screening is لا', () => {
  const { rows } = submissionSheet([sub({ recommendations: [{ id: 8, eligibility: 'conditional', missing_facts: ['x'] }] })], CATALOGUE);
  assert.ok(rows[0].slice(15).every(v => v === 'لا'));
});

test('a missing height stays empty, never 0', () => {
  const { rows } = submissionSheet([sub({ height: null })], CATALOGUE);
  assert.equal(rows[0][FIXED_HEADERS.indexOf('الطول (سم)')], null);
});

test('the date is shown in Riyadh time', () => {
  const { rows } = submissionSheet([sub({ created_at: '2026-10-27T21:30:00.000Z' })], CATALOGUE);
  assert.equal(rows[0][1], '2026-10-28 00:30');
});

test('basic columns carry the stored answers and the age at submission', () => {
  const { rows } = submissionSheet([sub()], CATALOGUE);
  const at = (h: typeof FIXED_HEADERS[number]) => rows[0][FIXED_HEADERS.indexOf(h)];
  assert.equal(at('رقم الإرسال'), 7);
  assert.equal(at('العمر'), 55);
  assert.equal(at('الجنس'), 'أنثى');
  assert.equal(at('الحمل'), 'لا');
  assert.notEqual(at('عوامل الخطر'), 'diabetes', 'risk keys are shown as their Arabic labels');
});

/**
 * Run with:  npm test
 *
 * These guard the two public write endpoints: anything they accept lands in
 * the database, so junk must be refused here rather than cleaned up later.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { validateEvent, validateSubmission } from './records.ts';

const DEVICE = '3f2b8c1e-9a4d-4e7f-b6a2-1c5d8e9f0a7b';

test('an event with only name and path gets a null detail', () => {
  assert.deepEqual(validateEvent({ device_id: DEVICE, name: 'page_view', path: '/' }), {
    device_id: DEVICE, name: 'page_view', path: '/', detail: null,
  });
});

test('an event keeps a small detail object', () => {
  const event = validateEvent({ device_id: DEVICE, name: 'open_source', path: '/screening', detail: { recommendation_id: 12 } });
  assert.deepEqual(event?.detail, { recommendation_id: 12 });
});

test('an unknown event name is refused', () => {
  assert.equal(validateEvent({ device_id: DEVICE, name: 'drop_table', path: '/' }), null);
});

test('a device id that is not a uuid is refused', () => {
  assert.equal(validateEvent({ device_id: 'me', name: 'page_view', path: '/' }), null);
});

test('a path over 200 characters is refused', () => {
  assert.equal(validateEvent({ device_id: DEVICE, name: 'page_view', path: '/' + 'a'.repeat(200) }), null);
});

test('a detail with more than 5 keys is refused', () => {
  const detail = { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 };
  assert.equal(validateEvent({ device_id: DEVICE, name: 'page_view', path: '/', detail }), null);
});

test('a detail value that is an object is refused', () => {
  assert.equal(validateEvent({ device_id: DEVICE, name: 'page_view', path: '/', detail: { a: { b: 1 } } }), null);
});

test('something that is not an object is refused', () => {
  assert.equal(validateEvent('page_view'), null);
  assert.equal(validateSubmission(null), null);
});

const ADULT_WOMAN = {
  device_id: DEVICE,
  birth_date: '1971-03-04',
  birth_date_type: 'ميلادي',
  gender: 'أنثى',
  height: 160,
  weight: 70,
  bmi: 27.3,
  is_pregnant: 'لا',
  smoking_status: 'لا',
  pack_years: null,
  years_since_quit: null,
  risk_factors: ['diabetes'],
  recommendations: [{ id: 8, eligibility: 'eligible', missing_facts: [] }],
};

test('a full adult submission is accepted as given', () => {
  assert.deepEqual(validateSubmission(ADULT_WOMAN), ADULT_WOMAN);
});

test('a child with only birth date and gender gets nulls for the rest', () => {
  const child = validateSubmission({
    device_id: DEVICE, birth_date: '2016-01-01', birth_date_type: 'ميلادي', gender: 'ذكر',
    risk_factors: [], recommendations: [],
  });
  assert.deepEqual(child, {
    device_id: DEVICE, birth_date: '2016-01-01', birth_date_type: 'ميلادي', gender: 'ذكر',
    height: null, weight: null, bmi: null, is_pregnant: null, smoking_status: null,
    pack_years: null, years_since_quit: null, risk_factors: [], recommendations: [],
  });
});

test('an empty height string becomes null', () => {
  assert.equal(validateSubmission({ ...ADULT_WOMAN, height: '' })?.height, null);
});

test('a height that is not a number is refused', () => {
  assert.equal(validateSubmission({ ...ADULT_WOMAN, height: 'abc' }), null);
});

test('a height typed in metres is dropped, and the rest of the submission kept', () => {
  const s = validateSubmission({ ...ADULT_WOMAN, height: 1.7, bmi: 242 });
  assert.equal(s?.height, null);
  assert.equal(s?.bmi, null);
  assert.equal(s?.gender, 'أنثى');
});

test('more than 200 recommendations is refused', () => {
  const recommendations = Array.from({ length: 201 }, (_, i) => ({ id: i, eligibility: 'eligible', missing_facts: [] }));
  assert.equal(validateSubmission({ ...ADULT_WOMAN, recommendations }), null);
});

test('an unparseable birth date is refused', () => {
  assert.equal(validateSubmission({ ...ADULT_WOMAN, birth_date: 'yesterday' }), null);
});

test('a pregnancy answer of no stays distinct from not asked', () => {
  assert.equal(validateSubmission(ADULT_WOMAN)?.is_pregnant, 'لا');
  assert.equal(validateSubmission({ ...ADULT_WOMAN, is_pregnant: undefined })?.is_pregnant, null);
});

test('an unknown pregnancy answer is refused', () => {
  assert.equal(validateSubmission({ ...ADULT_WOMAN, is_pregnant: 'maybe' }), null);
});

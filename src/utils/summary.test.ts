/**
 * Run with:  npm test
 *
 * The dashboard and the sponsor PDF show only what summarize() returns, so
 * these pin both the arithmetic and the privacy rule (counts under 5 hidden).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  summarize, riyadhDay, ageAt, ageBand, bmiBand, cell, rangeStart, SMALL,
  type StoredEvent, type StoredSubmission,
} from './summary.ts';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

let nextDevice = 0;
/** Each call is a different person unless the test passes a device_id. */
function sub(over: Partial<StoredSubmission> = {}): StoredSubmission {
  const device_id = `00000000-0000-4000-9000-${String(nextDevice++).padStart(12, '0')}`;
  return {
    id: 1, created_at: '2026-10-27T10:00:00.000Z', device_id,
    birth_date: '1971-03-04', birth_date_type: 'ميلادي', gender: 'أنثى',
    height: 160, weight: 70, bmi: 27.3, is_pregnant: 'لا', smoking_status: 'لا',
    pack_years: null, years_since_quit: null, risk_factors: [],
    recommendations: [{ id: 8, eligibility: 'eligible', missing_facts: [] }],
    ...over,
  };
}

function ev(name: string, over: Partial<StoredEvent> = {}): StoredEvent {
  return { created_at: '2026-10-27T10:00:00.000Z', device_id: A, name, path: '/', detail: null, ...over };
}

test('an empty database gives zeros and no percentages', () => {
  const s = summarize([], []);
  assert.deepEqual(s.headline, { visitors: 0, completed: 0, recommendations: 0 });
  assert.equal(s.avgRecommendations, null);
  assert.deepEqual(s.daily, []);
  assert.ok(s.funnel.every(step => step.devices === 0));
  assert.ok(s.gender.every(g => g.value.percent === null));
  assert.equal(s.pregnantAmongAsked.percent, null);
});

test('a visit at 21:30 UTC belongs to the next Riyadh day', () => {
  assert.equal(riyadhDay('2026-10-27T21:30:00Z'), '2026-10-28');
  assert.equal(riyadhDay('2026-10-27T20:59:00Z'), '2026-10-27');
});

test('visitors are distinct devices with a page view', () => {
  const s = summarize([], [ev('page_view'), ev('page_view'), ev('page_view', { device_id: B })]);
  assert.equal(s.headline.visitors, 2);
});

test('the funnel counts each step once per device, in order', () => {
  const events = [
    ev('page_view'), ev('page_view', { path: '/screening' }), ev('screening_start'),
    ev('screening_step', { detail: '{"step":2}' }), ev('screening_step', { detail: '{"step":3}' }),
    ev('page_view', { device_id: B }),
  ];
  const s = summarize([sub()], events);
  assert.deepEqual(s.funnel.map(f => f.devices), [2, 1, 1, 1, 1, 1]);
});

test('a count under 5 is hidden along with its percentage', () => {
  assert.deepEqual(cell(4, 14), { count: SMALL, percent: null });
  assert.deepEqual(cell(0, 14), { count: 0, percent: 0 });
  assert.deepEqual(cell(5, 0), { count: 5, percent: null });
});

test('gender with 4 men and 10 women hides the men', () => {
  const subs = [
    ...Array.from({ length: 4 }, () => sub({ gender: 'ذكر' })),
    ...Array.from({ length: 10 }, () => sub({ gender: 'أنثى' })),
  ];
  const g = Object.fromEntries(summarize(subs, []).gender.map(x => [x.key, x.value]));
  assert.deepEqual(g['ذكر'], { count: SMALL, percent: null });
  assert.equal(g['أنثى'].count, 10);
  assert.ok(Math.abs((g['أنثى'].percent ?? 0) - 71.43) < 0.01);
});

test('a submission without a BMI falls in no BMI band', () => {
  const subs = Array.from({ length: 6 }, () => sub({ bmi: null, height: null, weight: null }));
  const s = summarize(subs, []);
  assert.ok(s.bmiBands.every(b => b.value.count === 0));
});

test('pregnancy counts only women who were asked', () => {
  const subs = [
    ...Array.from({ length: 5 }, () => sub({ is_pregnant: 'نعم' })),
    ...Array.from({ length: 5 }, () => sub({ is_pregnant: 'لا' })),
    ...Array.from({ length: 7 }, () => sub({ is_pregnant: null, gender: 'ذكر' })),
  ];
  assert.deepEqual(summarize(subs, []).pregnantAmongAsked, { count: 5, percent: 50 });
});

test('a conditional recommendation is not counted as received', () => {
  const subs = Array.from({ length: 5 }, () => sub({
    recommendations: [{ id: 8, eligibility: 'eligible', missing_facts: [] }, { id: 9, eligibility: 'conditional', missing_facts: ['x'] }],
  }));
  const s = summarize(subs, []);
  assert.deepEqual(s.perScreening.map(p => p.id), [8]);
  assert.equal(s.headline.recommendations, 5);
  assert.equal(s.avgRecommendations, 1);
});

test('book and source clicks are counted per recommendation', () => {
  const events = [
    ev('book_appointment', { detail: '{"recommendation_id":8}' }),
    ev('open_source', { detail: '{"recommendation_id":8}' }),
    ev('open_source', { detail: '{"recommendation_id":8}', device_id: B }),
  ];
  const p = summarize([sub()], events).perScreening.find(x => x.id === 8);
  assert.equal(p?.book, 1);
  assert.equal(p?.source, 2);
});

test('the daily trend fills the days between the first and last', () => {
  const s = summarize(
    [sub({ created_at: '2026-10-25T10:00:00Z' })],
    [ev('page_view', { created_at: '2026-10-27T10:00:00Z' })],
  );
  assert.deepEqual(s.daily, [
    { day: '2026-10-25', visitors: 0, completed: 1 },
    { day: '2026-10-26', visitors: 0, completed: 0 },
    { day: '2026-10-27', visitors: 1, completed: 0 },
  ]);
});

test('age is whole years at the time of submission', () => {
  assert.equal(ageAt('1971-03-04', '2026-03-03T12:00:00Z'), 54);
  assert.equal(ageAt('1971-03-04', '2026-03-04T12:00:00Z'), 55);
  assert.equal(ageAt('nonsense', '2026-03-04T12:00:00Z'), null);
});

test('age and BMI bands use the spec cut-offs', () => {
  assert.equal(ageBand(17), '0-17');
  assert.equal(ageBand(18), '18-29');
  assert.equal(ageBand(64), '50-64');
  assert.equal(ageBand(65), '65+');
  assert.equal(ageBand(null), null);
  assert.equal(bmiBand(18.4), 'under 18.5');
  assert.equal(bmiBand(24.9), '18.5-24.9');
  assert.equal(bmiBand(29.95), '25-29.9');
  assert.equal(bmiBand(30), '30+');
  assert.equal(bmiBand(null), null);
});

test('a 7-day range starts at Riyadh midnight six days before today', () => {
  // 2026-10-27 22:00 UTC is already 28 Oct in Riyadh.
  assert.equal(rangeStart(7, new Date('2026-10-27T22:00:00Z')), '2026-10-21T21:00:00.000Z');
  assert.equal(rangeStart(1, new Date('2026-10-27T10:00:00Z')), '2026-10-26T21:00:00.000Z');
});

test('a device that submits twice counts once, using its latest answers', () => {
  const devices = Array.from({ length: 6 }, (_, i) => `00000000-0000-4000-8000-00000000001${i}`);
  const subs = devices.flatMap((device_id, i) => [
    sub({ id: i * 2, device_id, gender: 'ذكر', created_at: '2026-10-27T10:00:00Z' }),
    sub({ id: i * 2 + 1, device_id, gender: 'أنثى', created_at: '2026-10-27T11:00:00Z' }),
  ]);
  const s = summarize(subs, []);
  assert.equal(s.headline.completed, 12, 'headline counts screenings');
  assert.equal(s.funnel[s.funnel.length - 1].devices, 6, 'funnel counts people');
  const g = Object.fromEntries(s.gender.map(x => [x.key, x.value]));
  assert.deepEqual(g['أنثى'], { count: 6, percent: 100 });
  assert.equal(g['ذكر'].count, 0);
  assert.equal(s.perScreening[0].received.count, 6);
});

test('each funnel step reports its share of the step before', () => {
  const events = [
    ev('page_view'), ev('page_view', { device_id: B }),
    ev('page_view', { path: '/screening' }),
  ];
  const s = summarize([], events);
  assert.equal(s.funnel[0].fromPrevious, null);
  assert.equal(s.funnel[1].fromPrevious, 50);
  assert.equal(s.funnel[2].fromPrevious, 0);
  assert.equal(s.funnel[3].fromPrevious, null, 'no share of an empty step');
});

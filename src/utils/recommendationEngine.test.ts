/**
 * Run with:  npm test
 *
 * Each persona encodes a clinically-expected outcome, so a regression in the
 * matching rules shows up as a named failure rather than a silently wrong
 * list of recommendations.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  matchRecommendations,
  calculateAge,
  calculateBMI,
  isChildBmiHigh,
  type HealthProfile,
  type Recommendation,
} from './recommendationEngine.ts';

const here = dirname(fileURLToPath(import.meta.url));
const RECS: Recommendation[] = JSON.parse(
  readFileSync(join(here, '../../public/recommendations.json'), 'utf8'),
);

const TODAY = new Date(2026, 7, 22); // 22 Aug 2026

const base: HealthProfile = {
  birthDate: null,
  gender: '',
  heightCm: 170,
  weightKg: 70,
  isPregnant: '',
  smokingStatus: 'لا',
  packYears: null,
  yearsSinceQuit: null,
  riskFactors: [],
  riskFactorsAnswered: true,
};

const born = (y: number, m = 6, d = 15) => new Date(y, m - 1, d);
const profile = (over: Partial<HealthProfile>): HealthProfile => ({ ...base, ...over });
const ids = (p: HealthProfile) => matchRecommendations(RECS, p, TODAY).map((r) => r.id);

/* ------------------------------------------------------------------ age */

test('age is computed in completed years, not calendar-year subtraction', () => {
  assert.equal(calculateAge(new Date(1976, 11, 1), TODAY).years, 49, 'birthday not yet reached');
  assert.equal(calculateAge(new Date(1976, 7, 22), TODAY).years, 50, 'birthday is today');
  assert.equal(calculateAge(new Date(1976, 7, 23), TODAY).years, 49, 'birthday is tomorrow');
});

test('colorectal screening (50-75) respects the exact birthday', () => {
  assert.ok(!ids(profile({ birthDate: new Date(1976, 11, 1), gender: 'ذكر' })).includes(26),
    '49-year-old must not be offered colorectal screening');
  assert.ok(ids(profile({ birthDate: new Date(1976, 7, 22), gender: 'ذكر' })).includes(26),
    'on their 50th birthday they must be');
});

test('upper age bounds are inclusive and "120" means no upper bound', () => {
  assert.ok(ids(profile({ birthDate: born(1951), gender: 'ذكر' })).includes(26), '75 is in 50-75');
  assert.ok(!ids(profile({ birthDate: born(1950), gender: 'ذكر' })).includes(26), '76 is not');
  assert.ok(ids(profile({ birthDate: born(1926), gender: 'ذكر' })).includes(31), '100-year-old, adults 18+');
});

/* ------------------------------------------------------------ pregnancy */

test('recommendations that merely MENTION pregnancy still reach men', () => {
  const man = ids(profile({ birthDate: born(1981), gender: 'ذكر' }));
  assert.ok(man.includes(9), 'depression screening (B) must reach a 45-year-old man');
  assert.ok(man.includes(49), 'alcohol-misuse screening (B) must reach him too');
  assert.ok(man.includes(8), 'anxiety screening (B) is for all adults <=64');
});

test('...and non-pregnant women', () => {
  const w = ids(profile({ birthDate: born(1996), gender: 'أنثى', isPregnant: 'لا' }));
  for (const id of [8, 9, 49]) {
    assert.ok(w.includes(id), `id=${id} must reach a non-pregnant woman`);
  }
});

test('pregnancy-only recommendations reach only pregnant women', () => {
  const pregOnly = RECS.filter((r) => r.criteria?.pregnancy === 'only').map((r) => r.id);
  const man = ids(profile({ birthDate: born(1996), gender: 'ذكر' }));
  const notPreg = ids(profile({ birthDate: born(1996), gender: 'أنثى', isPregnant: 'لا' }));
  const preg = ids(profile({ birthDate: born(1996), gender: 'أنثى', isPregnant: 'نعم' }));

  assert.equal(pregOnly.filter((id) => man.includes(id)).length, 0, 'never to men');
  assert.equal(pregOnly.filter((id) => notPreg.includes(id)).length, 0, 'never to non-pregnant women');
  assert.ok(pregOnly.filter((id) => preg.includes(id)).length >= 8, 'but yes to pregnant women');
});

test('pregnancy never bypasses the age band', () => {
  const out = matchRecommendations(
    RECS, profile({ birthDate: born(1968), gender: 'أنثى', isPregnant: 'نعم' }), TODAY,
  );
  const outOfBand = out.filter((r) => {
    const c = r.criteria!;
    return 58 < c.age_min || (c.age_max !== null && 58 > c.age_max);
  });
  assert.deepEqual(outOfBand.map((r) => r.id), [],
    '58-year-old must receive nothing from a 15-49 band');
});

/* ------------------------------------------------------------------ bmi */

test('BMI actually changes the output', () => {
  const obese = ids(profile({ birthDate: born(1971), gender: 'أنثى', isPregnant: 'لا', heightCm: 160, weightKg: 82 }));
  const normal = ids(profile({ birthDate: born(1971), gender: 'أنثى', isPregnant: 'لا', heightCm: 160, weightKg: 54 }));
  assert.notDeepEqual(obese, normal, 'a BMI of 32 must not match a BMI of 21');
  assert.ok(obese.includes(23), 'diabetes screening requires overweight/obesity');
  assert.ok(!normal.includes(23), 'and must not be offered at a normal BMI');
});

test('child obesity uses age- and sex-specific cut-points, not the adult 25', () => {
  assert.equal(calculateBMI(70, 170), 24.2);
  assert.equal(isChildBmiHigh(22.0, 10, 'ذكر'), false, 'boy of 10: 95th pct is 22.1');
  assert.equal(isChildBmiHigh(22.5, 10, 'ذكر'), true);

  const lean = ids(profile({ birthDate: born(2016), gender: 'ذكر', heightCm: 140, weightKg: 33 }));
  const heavy = ids(profile({ birthDate: born(2016), gender: 'ذكر', heightCm: 140, weightKg: 46 }));
  assert.ok(!lean.includes(1), 'BMI 16.8 is not high for a 10-year-old boy');
  assert.ok(heavy.includes(1), 'BMI 23.5 is');
});

/* -------------------------------------------------------------- smoking */

test('lung-cancer CT needs 20 pack-years, not merely "smokes"', () => {
  const light = ids(profile({ birthDate: born(1958), gender: 'ذكر', smokingStatus: 'نعم', packYears: 8 }));
  const heavy = ids(profile({ birthDate: born(1958), gender: 'ذكر', smokingStatus: 'نعم', packYears: 30 }));
  assert.ok(!light.includes(30), '8 pack-years does not qualify');
  assert.ok(heavy.includes(30), '30 pack-years does');
});

test('former smokers are not erased', () => {
  const quitRecently = profile({
    birthDate: born(1958), gender: 'ذكر',
    smokingStatus: 'سابقاً', packYears: 30, yearsSinceQuit: 10,
  });
  const quitLongAgo = profile({ ...quitRecently, yearsSinceQuit: 25 });
  assert.ok(ids(quitRecently).includes(30), 'quit 10 years ago still qualifies for lung CT');
  assert.ok(!ids(quitLongAgo).includes(30), 'quit 25 years ago does not');
  assert.ok(ids(quitLongAgo).includes(39), 'but "ever smoked" still qualifies for AAA screening');
});

test('never-smokers get neither lung CT nor AAA screening', () => {
  const never = ids(profile({ birthDate: born(1958), gender: 'ذكر', smokingStatus: 'لا' }));
  assert.ok(!never.includes(30));
  assert.ok(!never.includes(39));
});

/* --------------------------------------------------------- risk factors */

test('risk-gated recommendations require the risk factor', () => {
  const healthy = ids(profile({ birthDate: born(1981), gender: 'ذكر' }));
  assert.ok(!healthy.includes(14), 'statins require a cardiovascular risk factor');
  assert.ok(!healthy.includes(6), 'HIV screening here is the increased-risk recommendation');
  assert.ok(healthy.includes(16), 'the no-risk-factor recommendation applies instead');

  const atRisk = ids(profile({
    birthDate: born(1981), gender: 'ذكر', riskFactors: ['hypertension', 'diabetes'],
  }));
  assert.ok(atRisk.includes(14), 'with risk factors, statins apply');
  assert.ok(!atRisk.includes(16), 'and the no-risk-factor recommendation drops out');
});

test('hard exclusions beat everything', () => {
  const htn = ids(profile({ birthDate: born(1981), gender: 'ذكر', riskFactors: ['hypertension'] }));
  assert.ok(!htn.includes(29), 'BP screening is for adults with no known hypertension');
});

test('BRCA assessment requires a personal or family history', () => {
  const noHx = ids(profile({ birthDate: born(1990), gender: 'أنثى', isPregnant: 'لا' }));
  const hx = ids(profile({
    birthDate: born(1990), gender: 'أنثى', isPregnant: 'لا',
    riskFactors: ['family_history_breast_ovarian'],
  }));
  assert.ok(!noHx.includes(43));
  assert.ok(hx.includes(43));
});

test('unanswered risk questions yield "conditional", never a silent drop', () => {
  const unknown = matchRecommendations(
    RECS,
    profile({ birthDate: born(1981), gender: 'ذكر', smokingStatus: '', riskFactorsAnswered: false }),
    TODAY,
  );
  const statin = unknown.find((r) => r.id === 14);
  assert.ok(statin, 'statin recommendation is still surfaced');
  assert.equal(statin!.eligibility, 'conditional');
  assert.deepEqual(statin!.missingFacts, ['cvd_risk_factor']);
});

/* --------------------------------------------------------------- output */

test('output is ordered by certainty then USPSTF grade', () => {
  const out = matchRecommendations(
    RECS, profile({ birthDate: born(1971), gender: 'أنثى', isPregnant: 'لا' }), TODAY,
  );
  const rank = { eligible: 0, conditional: 1 } as const;
  const gradeRank: Record<string, number> = { A: 0, B: 1, C: 2 };
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1], b = out[i];
    const key = (r: typeof a) => [rank[r.eligibility], gradeRank[r.grade] ?? 9, r.id];
    assert.ok(
      JSON.stringify(key(a)) <= JSON.stringify(key(b)) || key(a)[0] < key(b)[0] ||
        (key(a)[0] === key(b)[0] && (key(a)[1] as number) <= (key(b)[1] as number)),
      `out of order at ${a.id}(${a.grade}) -> ${b.id}(${b.grade})`,
    );
  }
});

test('matching is deterministic and does not mutate the source data', () => {
  const p = profile({ birthDate: born(1981), gender: 'ذكر' });
  const snapshot = JSON.stringify(RECS);
  const a = ids(p), b = ids(p);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(RECS), snapshot, 'source records must not be mutated');
});

/* ------------------------------------------------- personalised wording */

test('every recommendation has a short service name and an action', () => {
  const noService = RECS.filter(r => !r.service).map(r => r.id);
  const noAction = RECS.filter(r => !r.action).map(r => r.id);
  assert.deepEqual(noService, [], 'missing service name');
  assert.deepEqual(noAction, [], 'missing action line');
  const tooLong = RECS.filter(r => (r.service ?? '').length > 60).map(r => r.id);
  assert.deepEqual(tooLong, [], 'service names must stay short enough for a card title');
});

test('an 18-year-old man is not addressed with pregnancy wording', () => {
  const out = matchRecommendations(
    RECS, profile({ birthDate: born(2008), gender: 'ذكر' }), TODAY,
  );
  const anxiety = out.find(r => r.id === 8);
  assert.ok(anxiety, 'anxiety screening applies to adults 18-64');
  assert.equal(anxiety!.service, 'فحص اضطرابات القلق');
  const text = anxiety!.reasons.join(' ');
  assert.ok(!/حامل|الحوامل|الولادة/.test(text), `pregnancy wording leaked: ${text}`);
  assert.ok(/عمرك 18 سنة/.test(text), text);
  assert.ok(/وأنت /.test(text), 'masculine agreement');
});

test('wording agrees with the person\'s gender', () => {
  const w = matchRecommendations(
    RECS, profile({ birthDate: born(1996), gender: 'أنثى', isPregnant: 'نعم' }), TODAY,
  );
  const pregOnly = w.find(r => r.criteria?.pregnancy === 'only');
  assert.ok(pregOnly!.reasons.some(r => r.includes('لأنكِ حامل')));
  assert.ok(pregOnly!.reasons.some(r => /وأنتِ /.test(r)), 'feminine agreement');
});

test('BMI-gated recommendations show the user their own BMI', () => {
  const out = matchRecommendations(
    RECS,
    profile({ birthDate: born(1981), gender: 'ذكر', heightCm: 170, weightKg: 95 }),
    TODAY,
  );
  const obesity = out.find(r => r.id === 51);
  assert.ok(obesity, 'BMI 32.9 must trigger the adult obesity recommendation');
  const m = obesity!.measurements.find(x => x.label === 'مؤشر كتلة الجسم');
  assert.ok(m, 'the BMI itself must be shown on the card');
  assert.ok(m!.value.includes('32.9') && m!.value.includes('سمنة'), m!.value);
  assert.equal(m!.tone, 'bad');
});

test('a normal BMI hides the obesity recommendations entirely', () => {
  const out = ids(profile({ birthDate: born(1981), gender: 'ذكر', heightCm: 170, weightKg: 65 }));
  assert.ok(!out.includes(51), 'BMI 22.5 must not trigger adult obesity');
  assert.ok(!out.includes(23), 'nor diabetes screening');
});

test('a child card quotes the age- and sex-specific cut-point', () => {
  const out = matchRecommendations(
    RECS,
    profile({ birthDate: born(2016), gender: 'ذكر', heightCm: 140, weightKg: 46 }),
    TODAY,
  );
  const obesity = out.find(r => r.id === 1);
  const m = obesity!.measurements.find(x => x.label === 'مؤشر كتلة الجسم');
  assert.ok(m!.hint?.includes('22.1'), `expected the 95th-percentile cut-point, got ${m!.hint}`);
});

test('smoking cards quote the pack-year history', () => {
  const out = matchRecommendations(
    RECS,
    profile({
      birthDate: born(1958), gender: 'ذكر',
      smokingStatus: 'سابقاً', packYears: 30, yearsSinceQuit: 10,
    }),
    TODAY,
  );
  const lung = out.find(r => r.id === 30);
  const m = lung!.measurements.find(x => x.label === 'تاريخ التدخين');
  assert.ok(m!.value.includes('30'), m!.value);
  assert.ok(m!.hint?.includes('10'), m!.hint);
});

test('every eligible card can explain itself', () => {
  for (const gender of ['ذكر', 'أنثى'] as const) {
    for (const age of [1, 10, 17, 30, 55, 70]) {
      const out = matchRecommendations(RECS, profile({
        birthDate: born(2026 - age), gender,
        isPregnant: gender === 'أنثى' && age >= 18 ? 'نعم' : 'لا',
        heightCm: 160, weightKg: 82, smokingStatus: 'سابقاً',
        packYears: 30, yearsSinceQuit: 5,
        riskFactors: ['hypertension', 'high_risk_preeclampsia', 'increased_risk_hiv'],
      }), TODAY);
      for (const r of out.filter(x => x.eligibility === 'eligible')) {
        assert.ok(r.reasons.length > 0, `id=${r.id} has no reason for ${gender}/${age}`);
        assert.ok(!r.reasons.some(x => x.includes('undefined') || x.includes('null')),
          `id=${r.id} produced a placeholder: ${r.reasons.join(' | ')}`);
      }
    }
  }
});

/* ------------------------------------------------------ de-duplication */

test('an 18-year-old gets the adult version, not both', () => {
  const out = matchRecommendations(
    RECS, profile({ birthDate: born(2008), gender: 'ذكر' }), TODAY,
  );
  const seen = out.map(r => r.id);
  assert.ok(seen.includes(8) && !seen.includes(11), 'anxiety: adult only');
  assert.ok(seen.includes(9) && !seen.includes(12), 'depression: adult only');
  assert.ok(seen.includes(31) && !seen.includes(37), 'tobacco: adult only');
});

test('a 15-year-old still gets the paediatric version', () => {
  const seen = ids(profile({ birthDate: born(2011), gender: 'ذكر' }));
  assert.ok(seen.includes(11) && !seen.includes(8), 'anxiety: paediatric only');
  assert.ok(seen.includes(12) && !seen.includes(9), 'depression: paediatric only');
});

test('pregnancy-specific screening supersedes the general one', () => {
  const preg = ids(profile({
    birthDate: born(1996), gender: 'أنثى', isPregnant: 'نعم',
    riskFactors: ['increased_risk_sti'],
  }));
  assert.ok(preg.includes(52) && !preg.includes(13), 'syphilis: the pregnancy version');
  assert.ok(preg.includes(44) && !preg.includes(33), 'hepatitis B: the pregnancy version');
});

test('no topic ever yields two cards, for anyone', () => {
  for (const age of [8, 12, 15, 17, 18, 19, 25, 40, 60, 80]) {
    for (const gender of ['ذكر', 'أنثى'] as const) {
      for (const preg of ['نعم', 'لا'] as const) {
        if (gender === 'ذكر' && preg === 'نعم') continue;
        const out = matchRecommendations(RECS, profile({
          birthDate: born(2026 - age), gender, isPregnant: preg,
          heightCm: 160, weightKg: 82, smokingStatus: 'سابقاً',
          packYears: 30, yearsSinceQuit: 5,
          riskFactors: ['hypertension', 'increased_risk_sti', 'increased_risk_hiv',
            'increased_risk_tb', 'family_history_breast_ovarian', 'high_risk_preeclampsia'],
        }), TODAY);
        const topics = out.map(r => r.criteria?.topic).filter(Boolean);
        assert.equal(new Set(topics).size, topics.length,
          `duplicate topic for ${gender}/${age}/preg=${preg}: ${topics.join(', ')}`);
      }
    }
  }
});

test('weight-loss intervention is withheld during pregnancy', () => {
  const base2 = { birthDate: born(1996), gender: 'أنثى' as const, heightCm: 160, weightKg: 82 };
  assert.ok(ids(profile({ ...base2, isPregnant: 'لا' })).includes(51));
  assert.ok(!ids(profile({ ...base2, isPregnant: 'نعم' })).includes(51),
    'weight loss must not be recommended to a pregnant woman');
});

test('tobacco-initiation prevention is not offered to a smoker', () => {
  const p = { birthDate: born(2012), gender: 'ذكر' as const };
  assert.ok(ids(profile({ ...p, smokingStatus: 'لا' })).includes(37));
  assert.ok(!ids(profile({ ...p, smokingStatus: 'نعم', packYears: 2 })).includes(37),
    'they have already started');
});

test('every recommendation carries criteria, and none is unreachable', () => {
  assert.equal(RECS.filter((r) => !r.criteria).length, 0, 'all 50 records need criteria');

  // Sweep both extremes: every risk factor ticked, and none — otherwise the
  // "no known risk factor" recommendations are unreachable by construction.
  const allRisks = ['hypertension', 'diabetes', 'family_history_breast_ovarian',
    'increased_risk_hiv', 'increased_risk_sti', 'increased_risk_tb',
    'high_risk_preeclampsia'];
  const personas: HealthProfile[] = [];
  for (const age of [0, 3, 10, 16, 22, 30, 45, 55, 62, 68, 78, 90]) {
    for (const gender of ['ذكر', 'أنثى'] as const) {
      for (const preg of gender === 'أنثى' ? (['نعم', 'لا'] as const) : ([''] as const)) {
        for (const risks of [allRisks, []]) {
          personas.push(profile({
            birthDate: born(2026 - age), gender, isPregnant: preg,
            smokingStatus: risks.length ? 'سابقاً' : 'لا', packYears: 30, yearsSinceQuit: 5,
            heightCm: 160, weightKg: risks.length ? 82 : 54,
            riskFactors: risks,
          }));
        }
      }
    }
  }
  const reachable = new Set(personas.flatMap((p) => ids(p)));
  const orphans = RECS.filter((r) => !reachable.has(r.id)).map((r) => r.id);
  assert.deepEqual(orphans, [], `no persona can ever see: ${orphans.join(', ')}`);
});

test('no profile receives a recommendation outside its own age band', () => {
  for (const age of [0, 5, 12, 19, 25, 40, 52, 64, 70, 85]) {
    for (const gender of ['ذكر', 'أنثى'] as const) {
      const p = profile({
        birthDate: born(2026 - age), gender,
        isPregnant: gender === 'أنثى' ? 'نعم' : '',
        riskFactors: ['hypertension', 'high_risk_preeclampsia'],
      });
      for (const r of matchRecommendations(RECS, p, TODAY)) {
        const c = r.criteria!;
        assert.ok(age >= c.age_min, `age ${age} < min ${c.age_min} for id=${r.id}`);
        assert.ok(c.age_max === null || age <= c.age_max, `age ${age} > max ${c.age_max} for id=${r.id}`);
      }
    }
  }
});

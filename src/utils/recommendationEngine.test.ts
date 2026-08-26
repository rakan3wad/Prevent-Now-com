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
  RISK_LABEL,
  MISSING_FACT_LABEL,
  type HealthProfile,
  type Recommendation,
} from './recommendationEngine.ts';

const here = dirname(fileURLToPath(import.meta.url));
const CATALOGUE: Recommendation[] = JSON.parse(
  readFileSync(join(here, '../../public/recommendations.json'), 'utf8'),
);

/**
 * The personas below exercise the *matching rules*, which are independent of
 * which records happen to be switched on. Records carrying `"disabled": true`
 * are therefore re-enabled here, so that turning a grade back on (or off) in
 * recommendations.json never rewrites this suite. The switch itself is covered
 * by its own test at the bottom of the file.
 */
const RECS: Recommendation[] = CATALOGUE.map((rec) => ({ ...rec, disabled: false }));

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
  assert.ok(!ids(profile({ birthDate: new Date(1976, 11, 1), gender: 'ذكر' })).includes(1013),
    '49-year-old must not be offered colorectal screening');
  assert.ok(ids(profile({ birthDate: new Date(1976, 7, 22), gender: 'ذكر' })).includes(1013),
    'on their 50th birthday they must be');
});

test('upper age bounds are inclusive and "120" means no upper bound', () => {
  assert.ok(ids(profile({ birthDate: born(1951), gender: 'ذكر' })).includes(1013), '75 is in 50-75');
  assert.ok(!ids(profile({ birthDate: born(1950), gender: 'ذكر' })).includes(1013), '76 is not');
  assert.ok(ids(profile({ birthDate: born(1926), gender: 'ذكر', smokingStatus: 'نعم', packYears: 5 })).includes(31),
    '100-year-old, adults 18+');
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
  assert.ok(obese.includes(1003), 'MOH: BMI >=30 triggers the behavioural programme');
  assert.ok(!normal.includes(1003), 'and must not be offered at a normal BMI');
  // MOH screens everyone from 35 regardless of BMI, unlike the USPSTF rule.
  assert.ok(normal.includes(1009), 'MOH diabetes screening is not BMI-gated at 55');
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

test('output is ordered by certainty, then MOH before USPSTF, then grade', () => {
  const out = matchRecommendations(
    RECS, profile({ birthDate: born(1971), gender: 'أنثى', isPregnant: 'لا' }), TODAY,
  );
  const rank = { eligible: 0, conditional: 1 } as const;
  const sourceRank: Record<string, number> = { MOH: 0, USPSTF: 1 };
  const gradeRank: Record<string, number> = { A: 0, B: 1, C: 2 };
  const key = (r: (typeof out)[number]) => [
    rank[r.eligibility],
    sourceRank[r.source ?? 'USPSTF'] ?? 9,
    gradeRank[r.grade] ?? 9,
    r.id,
  ];
  for (let i = 1; i < out.length; i++) {
    const a = key(out[i - 1]), b = key(out[i]);
    const firstDiff = a.findIndex((v, j) => v !== b[j]);
    assert.ok(
      firstDiff === -1 || a[firstDiff] < b[firstDiff],
      `out of order at ${out[i - 1].id}(${out[i - 1].source ?? 'USPSTF'}/${out[i - 1].grade})`
      + ` -> ${out[i].id}(${out[i].source ?? 'USPSTF'}/${out[i].grade})`,
    );
  }
  assert.ok(out.some((r) => r.source === 'MOH'), 'a 55-year-old woman must get MOH cards');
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
  const obesity = out.find(r => r.id === 1003);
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
    RECS, profile({ birthDate: born(2008), gender: 'ذكر', smokingStatus: 'نعم', packYears: 1 }), TODAY,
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
  assert.ok(ids(profile({ ...base2, isPregnant: 'لا' })).includes(1003));
  assert.ok(!ids(profile({ ...base2, isPregnant: 'نعم' })).includes(1003),
    'weight loss must not be recommended to a pregnant woman');
});

test('tobacco-initiation prevention is not offered to a smoker', () => {
  const p = { birthDate: born(2012), gender: 'ذكر' as const };
  assert.ok(ids(profile({ ...p, smokingStatus: 'لا' })).includes(37));
  assert.ok(!ids(profile({ ...p, smokingStatus: 'نعم', packYears: 2 })).includes(37),
    'they have already started');
});

test('every recommendation carries criteria, and none is unreachable', () => {
  assert.equal(RECS.filter((r) => !r.criteria).length, 0, 'every record needs criteria');

  // Sweep both extremes: every risk factor ticked, and none; otherwise the
  // "no known risk factor" recommendations are unreachable by construction.
  const allRisks = [...Object.keys(RISK_LABEL), 'increased_risk_sti_hiv'];
  const personas: HealthProfile[] = [];
  for (const age of [0, 3, 10, 16, 22, 30, 45, 55, 62, 68, 78, 90]) {
    for (const gender of ['ذكر', 'أنثى'] as const) {
      for (const preg of gender === 'أنثى' ? (['نعم', 'لا'] as const) : ([''] as const)) {
        for (const risks of [allRisks, []]) {
          personas.push(profile({
            birthDate: born(2026 - age), gender, isPregnant: preg,
            smokingStatus: risks.length ? 'نعم' : 'لا', packYears: 30, yearsSinceQuit: 5,
            heightCm: 160, weightKg: risks.length ? 105 : 54,
            riskFactors: risks,
          }));
        }
      }
    }
  }
  const reachable = new Set(personas.flatMap((p) => ids(p)));
  const orphans = RECS
    .filter((r) => !r.superseded_by) // an MOH record covers these instead
    .filter((r) => !RETIRED.some((k) => r.criteria!.requires.includes(k)))
    .filter((r) => !reachable.has(r.id))
    .map((r) => r.id);
  assert.deepEqual(orphans, [], `no persona can ever see: ${orphans.join(', ')}`);
});

/**
 * Risk factors whose intake questions were removed. Records gated on them can
 * no longer be reached, which is why each one must be switched off rather than
 * left in the catalogue looking live.
 */
const RETIRED = ['increased_risk_tb', 'high_risk_preeclampsia'];

test('records gated on a retired risk factor are switched off', () => {
  const stranded = CATALOGUE
    .filter((r) => RETIRED.some((k) => r.criteria!.requires.includes(k)))
    .filter((r) => !r.disabled && !r.superseded_by);
  assert.deepEqual(stranded.map((r) => r.id), [],
    'a record needing a question the form no longer asks must not stay live');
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

/* ------------------------------------------------- the "commented out" switch */

test('records marked "disabled" never reach a user', () => {
  const disabled = new Set(CATALOGUE.filter((r) => r.disabled).map((r) => r.id));
  assert.ok(disabled.size > 0, 'this test is only meaningful while something is disabled');

  const leaked = new Set<number>();
  for (const age of [1, 5, 12, 17, 22, 35, 48, 60, 68, 78, 90]) {
    for (const gender of ['ذكر', 'أنثى'] as const) {
      for (const smokingStatus of ['نعم', 'سابقاً', 'لا'] as const) {
        const p = profile({
          birthDate: born(2026 - age), gender, smokingStatus,
          packYears: 40, yearsSinceQuit: 2,
          heightCm: 170, weightKg: 95,
          isPregnant: gender === 'أنثى' ? 'نعم' : '',
          riskFactors: Object.keys(RISK_LABEL),
        });
        // The engine is handed the file exactly as it ships, flags included.
        for (const r of matchRecommendations(CATALOGUE, p, TODAY)) {
          if (disabled.has(r.id)) leaked.add(r.id);
        }
      }
    }
  }
  assert.deepEqual([...leaked], [], `disabled records shown: ${[...leaked].join(', ')}`);
});

test('only grade A survives from USPSTF, and it is fully reversible', () => {
  const off = CATALOGUE.filter((r) => r.disabled);
  const on = CATALOGUE.filter((r) => !r.disabled);

  assert.deepEqual(
    [...new Set(off.map((r) => r.grade))].sort(), ['B', 'C'],
    'only grades B and C should be disabled',
  );
  // Anything weaker than an A is switched off, either by its own flag or
  // because an MOH record replaced it. The two markers are deliberately
  // distinct so re-enabling a grade does not resurrect a superseded record.
  const weak = on.filter((r) => r.source !== 'MOH' && r.grade !== 'A' && !r.superseded_by);
  assert.deepEqual(weak.map((r) => r.id), [],
    'no USPSTF record below grade A may stay live');
  // Nothing but the flag was removed: deleting it restores the whole catalogue.
  assert.equal(off.length + on.length, CATALOGUE.length);
  assert.ok(off.every((r) => r.criteria && r.recommendation), 'disabled records stay intact');
});

/* ------------------------------------------------------ MOH local pathway */

const MOH = CATALOGUE.filter((r) => r.source === 'MOH');

test('every MOH record is switched on and cites the local pathway', () => {
  assert.equal(MOH.length, 27, 'the guide contributes 27 screening records');
  assert.deepEqual(MOH.filter((r) => r.disabled).map((r) => r.id), [],
    'MOH records are not subject to the grade-B switch');
  assert.deepEqual(MOH.filter((r) => r.grade !== 'MOH').map((r) => r.id), [],
    'MOH records carry no USPSTF letter grade');
  assert.deepEqual(MOH.filter((r) => !r.criteria || !r.service || !r.action).map((r) => r.id), []);
});

test('each superseded USPSTF record is switched off and points at its MOH replacement', () => {
  const claimed = new Map<number, number>();
  for (const r of MOH) for (const old of r.supersedes ?? []) claimed.set(old, r.id);
  assert.equal(claimed.size, 6, 'six USPSTF records are replaced');

  for (const [oldId, mohId] of claimed) {
    const old = CATALOGUE.find((r) => r.id === oldId)!;
    assert.equal(old.superseded_by, mohId, `id=${oldId} must point at id=${mohId}`);
    assert.ok(!old.disabled, `id=${oldId} uses superseded_by, not the grade-B flag`);
  }
  // Nothing claims to be superseded without an MOH record saying so.
  for (const r of CATALOGUE.filter((r) => r.superseded_by)) {
    assert.equal(claimed.get(r.id), r.superseded_by, `id=${r.id} has a dangling superseded_by`);
  }
});

test('MOH widens diabetes screening: 35+ regardless of BMI', () => {
  const lean = profile({ birthDate: born(1986), gender: 'ذكر', heightCm: 175, weightKg: 68 });
  assert.ok(ids(lean).includes(1009), 'a lean 40-year-old is screened under MOH');
  assert.ok(!ids(lean).includes(23), 'the USPSTF version it replaced stays hidden');

  const young = profile({ birthDate: born(2000), gender: 'ذكر', heightCm: 170, weightKg: 90 });
  assert.ok(!ids(young).includes(1010), 'under 35 needs a risk factor as well as the BMI');
  assert.ok(ids(profile({ ...young, riskFactors: ['family_history_diabetes'] })).includes(1010),
    'family history plus a raised BMI qualifies a 26-year-old');
  assert.ok(!ids(profile({
    birthDate: born(2000), gender: 'ذكر', heightCm: 175, weightKg: 68,
    riskFactors: ['family_history_diabetes'],
  })).includes(1010), 'the risk factor alone is not enough below 35; BMI must be raised too');

  const w28 = profile({ birthDate: born(1998), gender: 'أنثى', isPregnant: 'لا', heightCm: 160, weightKg: 72 });
  assert.ok(ids(profile({ ...w28, riskFactors: ['pcos'] })).includes(1010),
    'PCOS is one of the qualifying risks MOH lists for women under 35');
});

test('MOH narrows mammography to the local 40-69 band', () => {
  const at72 = ids(profile({ birthDate: born(1954), gender: 'أنثى', isPregnant: 'لا' }));
  assert.ok(!at72.includes(1011), '72 is outside the local 40-69 target');
  assert.ok(!at72.includes(4), 'and the USPSTF 40-74 record it replaced stays hidden');
  assert.ok(ids(profile({ birthDate: born(1960), gender: 'أنثى', isPregnant: 'لا' })).includes(1011),
    '66 is inside the local band');
});

test('MOH osteoporosis screening reaches men, and women a decade earlier', () => {
  const man68 = ids(profile({ birthDate: born(1958), gender: 'ذكر' }));
  assert.ok(man68.includes(1017), 'men 65+ are screened; USPSTF never screened men at all');

  const woman62 = ids(profile({ birthDate: born(1964), gender: 'أنثى', isPregnant: 'لا' }));
  assert.ok(woman62.includes(1016), 'women 60+ are screened, not 65+');
  assert.ok(!woman62.includes(54), 'the USPSTF 65+ record it replaced stays hidden');

  const w55 = { birthDate: born(1971), gender: 'أنثى' as const, isPregnant: 'لا' as const };
  assert.ok(!ids(profile(w55)).includes(1018), '50-59 needs a risk factor');
  assert.ok(ids(profile({ ...w55, riskFactors: ['parental_hip_fracture'] })).includes(1018),
    'any single risk factor is enough; the list is an OR, not an AND');
  assert.ok(ids(profile({ ...w55, heightCm: 165, weightKg: 52 })).includes(1018),
    'BMI under 20 is itself one of the risk factors');
});

test('the bariatric threshold drops from 40 to 35 with a comorbidity', () => {
  const at37 = { birthDate: born(1986), gender: 'ذكر' as const, heightCm: 170, weightKg: 107 };
  assert.ok(!ids(profile(at37)).includes(1004), 'BMI 37 alone does not qualify');
  assert.ok(ids(profile({ ...at37, riskFactors: ['sleep_apnea'] })).includes(1004),
    'BMI 37 with sleep apnoea does');
  assert.ok(ids(profile({ ...at37, weightKg: 120 })).includes(1004), 'BMI 41.5 qualifies alone');
});

test('vaccinations require a chronic condition, and the right one', () => {
  const healthy45 = profile({ birthDate: born(1981), gender: 'ذكر' });
  assert.ok(!ids(healthy45).includes(1020), 'no chronic disease, no influenza card');

  const asthma45 = profile({ ...healthy45, riskFactors: ['chronic_lung_disease'] });
  assert.ok(ids(asthma45).includes(1020), 'influenza for chronic lung disease');
  assert.ok(ids(asthma45).includes(1021), 'PCV for 19-64 with a qualifying condition');
  assert.ok(!ids(asthma45).includes(1025), 'hepatitis B is not indicated by lung disease');

  assert.ok(ids(profile({ ...healthy45, riskFactors: ['chronic_kidney_disease'] })).includes(1025),
    'hepatitis B for chronic kidney disease');
  assert.ok(ids(profile({ ...healthy45, riskFactors: ['diabetes'] })).includes(1025),
    'and for a diabetic under 60');
  assert.ok(!ids(profile({ birthDate: born(1960), gender: 'ذكر', riskFactors: ['diabetes'] })).includes(1025),
    'but not for a diabetic of 66; that is an individual decision');

  const healthy70 = ids(profile({ birthDate: born(1956), gender: 'ذكر' }));
  assert.ok(healthy70.includes(1022), 'PCV at 65+ needs no condition');
  assert.ok(healthy70.includes(1026), 'RSV at 60+ needs no condition');
  assert.ok(healthy70.includes(1023), 'shingles at 50+ needs no condition');
  assert.ok(!healthy70.includes(1020), 'influenza still needs a chronic condition');
});

test('MOH cards are sorted ahead of USPSTF ones', () => {
  const out = matchRecommendations(
    CATALOGUE,
    profile({
      birthDate: born(1958), gender: 'ذكر',
      smokingStatus: 'نعم', packYears: 30, riskFactors: ['diabetes'],
    }),
    TODAY,
  ).filter((r) => r.eligibility === 'eligible');
  const lastMoh = out.map((r) => r.source).lastIndexOf('MOH');
  const firstUspstf = out.findIndex((r) => r.source !== 'MOH');
  assert.ok(lastMoh >= 0 && firstUspstf >= 0, 'this persona should get both kinds');
  assert.ok(lastMoh < firstUspstf, 'every MOH card precedes every USPSTF card');
});

test('MOH records carry a frequency, and no dead source link', () => {
  const withoutFrequency = MOH.filter((r) => !r.frequency).map((r) => r.id);
  // The two "individual decision" records have no fixed interval by design.
  assert.deepEqual(withoutFrequency, [1004, 1012, 1014, 1015],
    'only the referral/individual-decision records omit a frequency');
  assert.deepEqual(MOH.filter((r) => r.url).map((r) => r.id), [],
    'the guide is internal, so no MOH record may claim a public URL');
});

test('the live USPSTF set is exactly grade A', () => {
  const liveUspstf = CATALOGUE
    .filter((r) => r.source !== 'MOH' && !r.disabled && !r.superseded_by);
  assert.deepEqual([...new Set(liveUspstf.map((r) => r.grade))], ['A'],
    'grades B, C, D and I are all withheld');
  assert.equal(liveUspstf.length, 10);

  // The rule is enforced on the data, so a D or I added later is caught here
  // rather than silently reaching a user.
  const forbidden = CATALOGUE.filter(
    (r) => r.source !== 'MOH' && ['D', 'I'].includes(r.grade) && !r.disabled,
  );
  assert.deepEqual(forbidden.map((r) => r.id), [], 'a D or I record must be disabled');
});

test('no internal fact key can leak into a card as raw text', () => {
  // "نحتاج معلومات إضافية" prints MISSING_FACT_LABEL[key] and falls back to
  // the key itself, so an unlabelled key reaches the user as e.g. "bmi_obese".
  const gating = new Set(CATALOGUE.flatMap((r) => r.criteria!.requires));
  const unlabelled = [...gating].filter((k) => !MISSING_FACT_LABEL[k]);
  assert.deepEqual(unlabelled, [], `these keys would print raw: ${unlabelled.join(', ')}`);
});

test('an unanswered gating fact is described in Arabic, not as a key', () => {
  // Height and weight left out, so every BMI-gated card is "may apply".
  const noBmi = matchRecommendations(RECS, profile({
    birthDate: born(1981), gender: 'ذكر', heightCm: null, weightKg: null,
  }), TODAY).filter((r) => r.eligibility === 'conditional');

  assert.ok(noBmi.length > 0, 'this persona should have conditional cards');
  for (const rec of noBmi) {
    for (const key of rec.missingFacts) {
      const shown = MISSING_FACT_LABEL[key];
      assert.ok(shown, `id=${rec.id} would show the raw key "${key}"`);
      assert.ok(!/[a-z]_[a-z]/.test(shown), `id=${rec.id} shows a key-like string: ${shown}`);
    }
  }
  const weightLoss = noBmi.find((r) => r.id === 1003);
  assert.ok(weightLoss, 'the MOH weight-loss card should be conditional without a BMI');
  assert.deepEqual(weightLoss!.missingFacts.map((k) => MISSING_FACT_LABEL[k]), ['الطول والوزن']);
});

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
  relevantRiskFactors,
  calculateAge,
  calculateBMI,
  isChildBmiHigh,
  RISK_LABEL,
  MISSING_FACT_LABEL,
  EXCLUDED_LABEL,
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

test('colorectal screening (45-75) respects the exact birthday', () => {
  assert.ok(!ids(profile({ birthDate: new Date(1981, 11, 1), gender: 'ذكر' })).includes(1013),
    '44-year-old must not be offered colorectal screening');
  assert.ok(ids(profile({ birthDate: new Date(1981, 7, 22), gender: 'ذكر' })).includes(1013),
    'on their 45th birthday they must be');
});

test('upper age bounds are inclusive and "120" means no upper bound', () => {
  assert.ok(ids(profile({ birthDate: born(1951), gender: 'ذكر' })).includes(1013), '75 is in 45-75');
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

test('the breast pathway starts at 40, or at 30 with a listed risk factor', () => {
  const woman = (year: number, riskFactors: string[] = []) =>
    ids(profile({ birthDate: born(year), gender: 'أنثى', isPregnant: 'لا', riskFactors }));

  // Under 40 the card is earned by a risk factor, not by age alone.
  assert.ok(!woman(1991).includes(1012), 'a 35-year-old with no risk factor gets nothing');
  assert.ok(!woman(1991).includes(1011), 'and is below the routine mammogram age');
  for (const factor of ['family_history_breast_ovarian', 'prior_chest_radiation']) {
    assert.ok(woman(1991, [factor]).includes(1012),
      `${factor} alone starts screening at 30`);
  }
  assert.ok(!woman(1997, ['prior_chest_radiation']).includes(1012),
    'but not before 30, even with a risk factor');

  // From 40 the routine card applies to every woman, risk factor or not, and
  // the early-start card steps aside so only one mammogram card is shown.
  const forty = woman(1986);
  assert.ok(forty.includes(1011), 'a 40-year-old is screened without any risk factor');
  const fortyAtRisk = woman(1986, ['family_history_breast_ovarian']);
  assert.ok(fortyAtRisk.includes(1011) && !fortyAtRisk.includes(1012),
    'a risk factor at 40 does not produce a second, conflicting card');
});

test('a composite reason names only the factors that actually feed it', () => {
  // Four unrelated boxes ticked at once. Each card must claim only its own.
  const risks = ['family_history_cvd', 'sickle_cell', 'pcos', 'ibd'];
  const why = (id: number, age: number) => matchRecommendations(
    RECS,
    profile({ birthDate: born(age), gender: 'ذكر', heightCm: 175, weightKg: 70, riskFactors: risks }),
    TODAY,
  ).find((r) => r.id === id)!.reasons.join(' | ');

  const lipids = why(1007, 1996); // early lipid screening, men 18-34
  assert.ok(lipids.includes(RISK_LABEL.family_history_cvd), 'the cardiac history counts');
  for (const k of ['sickle_cell', 'pcos', 'ibd'] as const) {
    assert.ok(!lipids.includes(RISK_LABEL[k]),
      `${k} is not a lipid risk factor and must not be listed as one`);
  }

  const colon = why(1015, 1976); // high-risk colonoscopy, 40-75
  assert.ok(colon.includes(RISK_LABEL.ibd), 'IBD counts for the colon');
  assert.ok(!colon.includes(RISK_LABEL.family_history_cvd), 'the cardiac history does not');
});

test('every risk-factor checkbox changes at least one card', () => {
  // A box that alters nothing is a question asked for no reason. The sweep
  // has to be wide: sleep apnoea only matters in the BMI 35-39.9 window.
  // RISK_LABEL also carries facts the engine derives rather than asks for, plus
  // the HIV/STI question that was withdrawn. None of those is a box to tick.
  const NOT_ASKED = [
    'increased_risk_sti_hiv', 'increased_risk_hiv', 'increased_risk_sti',
    'increased_risk_breast_cancer',
  ];
  const KEYS = Object.keys(RISK_LABEL).filter((k) => !NOT_ASKED.includes(k));
  const personas: HealthProfile[] = [];
  for (const age of [16, 20, 30, 40, 45, 50, 55, 62, 66, 70])
    for (const gender of ['ذكر', 'أنثى'] as const)
      for (const weightKg of [55, 70, 95, 110, 125])
        for (const smokingStatus of ['لا', 'نعم'] as const)
          personas.push(profile({
            birthDate: born(2026 - age), gender, isPregnant: 'لا',
            heightCm: 170, weightKg, smokingStatus, packYears: 30,
          }));

  const cards = (p: HealthProfile) => new Set(ids(p));
  const inert = KEYS.filter((key) => personas.every((p) => {
    const a = cards(p), b = cards(profile({ ...p, riskFactors: [key] }));
    return a.size === b.size && [...b].every((id) => a.has(id));
  }));
  assert.deepEqual(inert, [], `these boxes change nothing: ${inert.join(', ')}`);
});

test('a composite reason lists ticked factors, not their derived synonyms', () => {
  const [card] = matchRecommendations(
    RECS,
    profile({
      birthDate: born(1991), gender: 'أنثى', isPregnant: 'لا',
      riskFactors: ['family_history_breast_ovarian'],
    }),
    TODAY,
  ).filter((r) => r.id === 1012);
  const composite = card.reasons.find((r) => r.includes('عامل خطر مرتفع لسرطان الثدي'))!;
  assert.ok(composite.includes(RISK_LABEL.family_history_breast_ovarian),
    'the box she actually ticked is named');
  assert.ok(!composite.includes(RISK_LABEL.increased_risk_breast_cancer),
    'the fact derived from it is not restated as a second finding');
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
  // The syphilis pair that used to be tested here was removed from the
  // catalogue; hepatitis B still exercises the same rule.
  const preg = ids(profile({
    birthDate: born(1996), gender: 'أنثى', isPregnant: 'نعم',
    riskFactors: ['increased_risk_sti'],
  }));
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
  // A third set sits between the extremes: every risk except the diagnoses
  // that disqualify a record. Without it, a card gated on a risk factor but
  // blocked by the matching disease (kidney screening, say) looks unreachable.
  const disqualifying = new Set(RECS.flatMap((r) => r.criteria!.excludes ?? []));
  const atRiskOnly = allRisks.filter((k) => !disqualifying.has(k));
  const personas: HealthProfile[] = [];
  for (const age of [0, 3, 10, 16, 22, 30, 45, 55, 62, 68, 78, 90]) {
    for (const gender of ['ذكر', 'أنثى'] as const) {
      for (const preg of gender === 'أنثى' ? (['نعم', 'لا'] as const) : ([''] as const)) {
        for (const risks of [allRisks, atRiskOnly, []]) {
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

/**
 * USPSTF grade A is published wholesale; anything weaker reaches a user only by
 * being named here. Each entry is a decision someone made about that specific
 * record, so the list doubles as the record of what was approved and why.
 */
const APPROVED_BELOW_A = [
  1,  // child obesity: behavioural intervention, gated on the child BMI curve
  8,  // anxiety screening, adults to 64
  23, // diabetes: the local pathway was withdrawn in its favour (see below)
  59, // amblyopia vision screening, ages 3-5
  60, // breastfeeding support in pregnancy
];

/**
 * Diabetes is the one place the swap runs the other way: the local pathway was
 * withdrawn in favour of USPSTF, so the MOH record is switched off and the
 * grade-B USPSTF record it used to supersede is the live source. Both halves
 * are asserted below so neither can drift on its own.
 */
const DIABETES_SWAP = { uspstfLive: 23, mohRetired: 1009 };

test('only grade A survives from USPSTF, and it is fully reversible', () => {
  const off = CATALOGUE.filter((r) => r.disabled);
  const on = CATALOGUE.filter((r) => !r.disabled);

  assert.deepEqual(
    [...new Set(off.filter((r) => r.source !== 'MOH').map((r) => r.grade))].sort(), ['B', 'C'],
    'only grades B and C should be disabled',
  );
  // Anything weaker than an A is switched off, either by its own flag or
  // because an MOH record replaced it. The two markers are deliberately
  // distinct so re-enabling a grade does not resurrect a superseded record.
  const weak = on.filter((r) => r.source !== 'MOH' && r.grade !== 'A' && !r.superseded_by);
  assert.deepEqual(weak.map((r) => r.id).sort((a, b) => a - b), APPROVED_BELOW_A,
    'a sub-A record reaches users only by being approved by name');
  assert.ok(APPROVED_BELOW_A.includes(DIABETES_SWAP.uspstfLive),
    'the diabetes swap depends on its record staying approved');
  // Nothing but the flag was removed: deleting it restores the whole catalogue.
  assert.equal(off.length + on.length, CATALOGUE.length);
  assert.ok(off.every((r) => r.criteria && r.recommendation), 'disabled records stay intact');
});

/* ------------------------------------------------------ MOH local pathway */

const MOH = CATALOGUE.filter((r) => r.source === 'MOH');

test('every MOH record is switched on and cites the local pathway', () => {
  assert.equal(MOH.length, 32, 'the guide contributes 32 screening records');
  assert.deepEqual(MOH.filter((r) => r.disabled).map((r) => r.id), [DIABETES_SWAP.mohRetired],
    'diabetes is the only MOH record withdrawn, in favour of USPSTF');
  assert.deepEqual(MOH.filter((r) => r.grade !== 'MOH').map((r) => r.id), [],
    'MOH records carry no USPSTF letter grade');
  assert.deepEqual(MOH.filter((r) => !r.criteria || !r.service || !r.action).map((r) => r.id), []);
});

test('each superseded USPSTF record is switched off and points at its MOH replacement', () => {
  const claimed = new Map<number, number>();
  for (const r of MOH) for (const old of r.supersedes ?? []) claimed.set(old, r.id);
  assert.equal(claimed.size, 6, 'six USPSTF records are replaced');
  assert.ok(!claimed.has(DIABETES_SWAP.uspstfLive),
    'the diabetes record is no longer claimed by any MOH record');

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

test('USPSTF gates diabetes screening on a raised BMI, 35-70', () => {
  // `ids` re-enables switched-off records, so the live diabetes card is
  // pinned by the switch test above, not here. This covers the matching only.
  const lean = profile({ birthDate: born(1986), gender: 'ذكر', heightCm: 175, weightKg: 68 });
  assert.ok(!ids(lean).includes(23), 'a lean 40-year-old is not screened under USPSTF');
  const heavy = profile({ birthDate: born(1986), gender: 'ذكر', heightCm: 175, weightKg: 90 });
  assert.ok(ids(heavy).includes(23), 'the same man at BMI 29.4 is');
  assert.ok(!ids(profile({ ...heavy, birthDate: born(1955) })).includes(23),
    'and 71 is past the upper bound USPSTF sets');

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

test('a current smoker gets both smoking cards, on separate topics', () => {
  const smoker = profile({ birthDate: born(1986), gender: 'ذكر', smokingStatus: 'نعم' });
  const out = ids(smoker);
  assert.ok(out.includes(31), 'the USPSTF cessation card');
  assert.ok(out.includes(1028), 'and the MOH cardiovascular-risk card');

  // Same trigger, different topics: sharing one would collapse them to a
  // single card and silently drop whichever lost the tie.
  const topic = (id: number) => CATALOGUE.find((r) => r.id === id)!.criteria!.topic;
  assert.notEqual(topic(31), topic(1028));

  const quit = ids(profile({ ...smoker, smokingStatus: 'سابقاً' }));
  assert.ok(!quit.includes(1028), 'someone who has already quit is not told to quit');
  const never = ids(profile({ ...smoker, smokingStatus: 'لا' }));
  assert.ok(!never.includes(1028), 'nor is someone who never smoked');
});

test('the newly approved grade-B records reach the right people', () => {
  assert.ok(ids(profile({ birthDate: born(1996), gender: 'ذكر' })).includes(8),
    'anxiety screening reaches a 30-year-old');
  assert.ok(!ids(profile({ birthDate: born(1955), gender: 'ذكر' })).includes(8),
    'but stops at 64');

  assert.ok(ids(profile({ birthDate: born(2022), gender: 'أنثى' })).includes(59),
    'vision screening reaches a 4-year-old');
  assert.ok(ids(profile({
    birthDate: born(1996), gender: 'أنثى', isPregnant: 'نعم',
  })).includes(60), 'breastfeeding support reaches a pregnant woman');

  // Child obesity is gated on the BMI-for-age curve, not the adult 30: at 7
  // the 95th percentile is 19.2, so a flat cut-off would miss almost every
  // obese child.
  const boy7 = { birthDate: born(2019), gender: 'ذكر' as const, heightCm: 122 };
  assert.ok(!ids(profile({ ...boy7, weightKg: 26 })).includes(1), 'BMI 17.5 is not high');
  assert.ok(ids(profile({ ...boy7, weightKg: 30 })).includes(1), 'BMI 20.2 is');

  // Child and adult weight interventions share a topic, so 18 gets one card.
  const at18 = ids(profile({
    birthDate: born(2008), gender: 'ذكر', heightCm: 170, weightKg: 95,
  }));
  assert.ok(at18.includes(1003) && !at18.includes(1),
    'an 18-year-old gets the adult programme, not both');
});

test('the HPV vaccine splits at 15 and stops at 26', () => {
  const girl = (year: number) => ids(profile({ birthDate: born(year), gender: 'أنثى' }));
  assert.ok(girl(2014).includes(1031), 'a 12-year-old gets the two-dose card');
  assert.ok(!girl(2014).includes(1033), 'and not the three-dose one');
  assert.ok(girl(2006).includes(1033), 'a 20-year-old gets the three-dose card');
  assert.ok(!girl(2006).includes(1031), 'and not the two-dose one');

  // MOH caps the recommendation at 26; 27-45 is "less benefit", not advice.
  assert.ok(girl(2000).includes(1033), '26 is the last year offered');
  assert.ok(!girl(1999).includes(1033), '27 is past it');
  assert.ok(!girl(1985).includes(1033), 'and a 41-year-old is nowhere near it');

  // Safety in pregnancy is unproven, so the card steps aside.
  assert.ok(!ids(profile({
    birthDate: born(2006), gender: 'أنثى', isPregnant: 'نعم',
  })).includes(1033), 'not offered while pregnant');

  // The vaccine is female-only here: that is what the source we were given says.
  const boy = ids(profile({ birthDate: born(2014), gender: 'ذكر' }));
  assert.ok(!boy.includes(1031) && !boy.includes(1033), 'no HPV card reaches a boy');
});

test('MOH sets the cervical smear interval, replacing the USPSTF one', () => {
  const w = profile({ birthDate: born(1986), gender: 'أنثى', isPregnant: 'لا' });
  const out = ids(w);
  assert.ok(out.includes(1032), 'a 40-year-old woman gets the local pathway card');
  assert.ok(!out.includes(53), 'and not the USPSTF record it replaced');

  const card = matchRecommendations(RECS, w, TODAY).find((r) => r.id === 1032)!;
  assert.equal(card.frequency, 'كل سنة إلى سنتين', 'the ministry interval, not every 3 years');

  // MOH names no age at all, so the band is inherited and must stay bounded:
  // "every female" taken literally would send a child for a smear.
  assert.ok(!ids(profile({ birthDate: born(2014), gender: 'أنثى' })).includes(1032),
    'a 12-year-old is not sent for a smear');
  assert.ok(!ids(profile({ birthDate: born(1950), gender: 'أنثى', isPregnant: 'لا' })).includes(1032),
    'nor is a 76-year-old');
});

test('the flu vaccine reaches pregnant women, not only the chronically ill', () => {
  const pregnant = profile({
    birthDate: born(1996), gender: 'أنثى', isPregnant: 'نعم', heightCm: 165, weightKg: 62,
  });
  const out = ids(pregnant);
  assert.ok(out.includes(1030), 'pregnancy alone qualifies her');
  assert.ok(!out.includes(1020), 'and she is shown one flu card, not two');

  const notPregnant = ids(profile({ ...pregnant, isPregnant: 'لا' }));
  assert.ok(!notPregnant.includes(1030) && !notPregnant.includes(1020),
    'a healthy non-pregnant woman gets neither');
  assert.ok(ids(profile({ ...pregnant, isPregnant: 'لا', riskFactors: ['diabetes'] })).includes(1020),
    'a chronic condition still qualifies her');
});

test('the shingles vaccine starts at 50, or at 18 when immunocompromised', () => {
  const at = (year: number, risks: string[] = []) =>
    ids(profile({ birthDate: born(year), gender: 'ذكر', riskFactors: risks }));

  assert.ok(at(1970).includes(1023), 'a 56-year-old qualifies on age alone');
  assert.ok(!at(1990).includes(1023) && !at(1990).includes(1024),
    'a healthy 36-year-old does not');
  assert.ok(at(1990, ['immunocompromised']).includes(1024), 'but does once immunocompromised');
  // MOH sets the floor at 18; ACIP's 19 used to cut off a year of eligibility.
  assert.ok(at(2008, ['immunocompromised']).includes(1024), '18 is inside the band');
  assert.ok(!at(2009, ['immunocompromised']).includes(1024), '17 is not');

  // One topic, so an immunocompromised 60-year-old sees a single card.
  const older = at(1960, ['immunocompromised']);
  assert.ok(older.includes(1023) && !older.includes(1024), 'age card wins past 50');
});

test('obesity pulls lipid screening below the 35/45 starting age', () => {
  // A man under 35 is outside the routine band, so only a risk factor gets
  // him the early card. Obesity is the one MOH lists that we were missing.
  const young = { birthDate: born(1996), gender: 'ذكر' as const, heightCm: 175 };
  assert.ok(!ids(profile({ ...young, weightKg: 75 })).includes(1007), 'BMI 24.5 does not');
  assert.ok(!ids(profile({ ...young, weightKg: 88 })).includes(1007),
    'nor does merely overweight (BMI 28.7): MOH lists السمنة');
  assert.ok(ids(profile({ ...young, weightKg: 95 })).includes(1007), 'BMI 31.0 does');

  // The other two the ministry lists still work on their own.
  for (const p of [
    profile({ ...young, weightKg: 75, riskFactors: ['diabetes'] }),
    profile({ ...young, weightKg: 75, smokingStatus: 'نعم' }),
  ]) assert.ok(ids(p).includes(1007), 'diabetes and smoking each qualify alone');

  // Obesity must say so on the card; it comes from the BMI, not a checkbox,
  // so without this it would qualify him and then go unnamed.
  const why = matchRecommendations(RECS, profile({ ...young, weightKg: 95 }), TODAY)
    .find((r) => r.id === 1007)!.reasons.join(' | ');
  assert.ok(why.includes('السمنة') && why.includes('31'), why);

  // Women keep their own band: 45, not 35.
  const w = { birthDate: born(1986), gender: 'أنثى' as const, isPregnant: 'لا' as const, heightCm: 165 };
  assert.ok(ids(profile({ ...w, weightKg: 90 })).includes(1008), 'a 40-year-old woman is early');
  assert.ok(!ids(profile({ ...w, weightKg: 90 })).includes(1006), 'and not yet in the routine band');
});

test('kidney screening fires on any one of the four MOH risk factors', () => {
  const adult = { birthDate: born(1981), gender: 'ذكر' as const, heightCm: 175, weightKg: 75 };
  assert.ok(!ids(profile(adult)).includes(1029), 'no risk factor, no kidney card');

  for (const factor of ['hypertension', 'diabetes', 'chronic_heart_disease']) {
    assert.ok(ids(profile({ ...adult, riskFactors: [factor] })).includes(1029),
      `${factor} alone is enough`);
  }
  // Obesity is the fourth, and comes from the BMI rather than a checkbox.
  assert.ok(ids(profile({ ...adult, weightKg: 95 })).includes(1029), 'BMI 31.0 is enough');
  assert.ok(!ids(profile({ ...adult, weightKg: 85 })).includes(1029),
    'but merely overweight (BMI 27.8) is not: MOH lists السمنة');

  // Screening is for finding the disease, so it steps aside once it is known.
  assert.ok(!ids(profile({ ...adult, riskFactors: ['diabetes', 'chronic_kidney_disease'] })).includes(1029),
    'someone already diagnosed is not sent for screening');

  const why = matchRecommendations(RECS, profile({
    ...adult, riskFactors: ['hypertension', 'pcos'],
  }), TODAY).find((r) => r.id === 1029)!.reasons.join(' | ');
  assert.ok(why.includes(RISK_LABEL.hypertension), 'the qualifying factor is named');
  assert.ok(!why.includes(RISK_LABEL.pcos),
    'an unrelated ticked factor is not credited with the kidney risk');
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

  const woman66 = ids(profile({ birthDate: born(1960), gender: 'أنثى', isPregnant: 'لا' }));
  assert.ok(woman66.includes(1016), 'women are screened on age alone from 65');
  assert.ok(!woman66.includes(54), 'the USPSTF 65+ record it replaced stays hidden');
  assert.ok(!ids(profile({ birthDate: born(1964), gender: 'أنثى', isPregnant: 'لا' })).includes(1016),
    'a 62-year-old needs a reason beyond her age');

  // Under 65 the trigger is menopause or any one risk factor, from 40 up.
  const w55 = { birthDate: born(1971), gender: 'أنثى' as const, isPregnant: 'لا' as const };
  assert.ok(!ids(profile(w55)).includes(1018), 'neither on its own, no card');
  assert.ok(ids(profile({ ...w55, riskFactors: ['menopause'] })).includes(1018),
    'menopause alone qualifies her');
  assert.ok(ids(profile({ ...w55, riskFactors: ['parental_hip_fracture'] })).includes(1018),
    'any single risk factor is enough; the list is an OR, not an AND');
  assert.ok(ids(profile({ ...w55, heightCm: 165, weightKg: 52 })).includes(1018),
    'BMI under 20 is itself one of the risk factors');

  const w45 = { birthDate: born(1981), gender: 'أنثى' as const, isPregnant: 'لا' as const };
  assert.ok(ids(profile({ ...w45, riskFactors: ['menopause'] })).includes(1018),
    'the band now starts at 40, where the menopause question starts');
  assert.ok(!ids(profile({
    birthDate: born(1990), gender: 'أنثى', isPregnant: 'لا', riskFactors: ['menopause'],
  })).includes(1018), 'but not below 40, where the question is never asked');

  // Men keep their own band; the MOH page does not cover them.
  assert.ok(!ids(profile({ ...w45, gender: 'ذكر', riskFactors: ['parental_hip_fracture'] })).includes(1019),
    'a 45-year-old man is still outside the male 50-64 band');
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

test('MOH records carry a frequency, and cite only moh.gov.sa', () => {
  const withoutFrequency = MOH.filter((r) => !r.frequency).map((r) => r.id);
  // The "individual decision" records have no fixed interval by design, and
  // 1028 is lifestyle advice rather than a service that is repeated on a clock.
  assert.deepEqual(withoutFrequency, [1004, 1012, 1014, 1028],
    'only the referral, individual-decision and lifestyle records omit a frequency');
  // Most of the guide is internal and so has no link. Where a record does cite
  // a public page, it must be the ministry's own, never a third party's.
  const foreign = MOH.filter((r) => r.url && !r.url.startsWith('https://www.moh.gov.sa/'));
  assert.deepEqual(foreign.map((r) => r.id), [],
    'an MOH record may only link to moh.gov.sa');
});

test('the colorectal pathway splits average risk from high risk', () => {
  // MOH scopes FIT to 45-75 "with no symptoms and no family history"; anyone
  // high risk goes straight to colonoscopy instead, at any screening age.
  const averageRisk = ids(profile({ birthDate: born(1971), gender: 'ذكر' }));
  assert.ok(averageRisk.includes(1013), 'a 55-year-old at average risk is offered FIT');
  assert.ok(!averageRisk.includes(1015), 'and not the high-risk colonoscopy card');

  const highRisk = ids(profile({
    birthDate: born(1971), gender: 'ذكر', riskFactors: ['family_history_crc'],
  }));
  assert.ok(!highRisk.includes(1013), 'a family history rules FIT out');
  assert.ok(highRisk.includes(1015), 'and routes the same 55-year-old to colonoscopy');

  // The exclusion must not open a gap: every age FIT covers stays covered.
  for (const year of [1981, 1971, 1951]) {
    const covered = ids(profile({
      birthDate: born(year), gender: 'أنثى', riskFactors: ['ibd'],
    }));
    assert.ok(covered.includes(1015),
      `a high-risk person born ${year} still gets a colorectal recommendation`);
  }
});

test('the live USPSTF set is grade A, plus the approved exceptions', () => {
  const liveUspstf = CATALOGUE
    .filter((r) => r.source !== 'MOH' && !r.disabled && !r.superseded_by);
  assert.equal(liveUspstf.length, 10);
  assert.deepEqual(
    liveUspstf.filter((r) => r.grade !== 'A').map((r) => r.id).sort((a, b) => a - b),
    APPROVED_BELOW_A,
    'grades B, C, D and I are withheld unless the record is approved by name',
  );

  // The rule is enforced on the data, so a D or I added later is caught here
  // rather than silently reaching a user.
  const forbidden = CATALOGUE.filter(
    (r) => r.source !== 'MOH' && ['D', 'I'].includes(r.grade) && !r.disabled,
  );
  assert.deepEqual(forbidden.map((r) => r.id), [], 'a D or I record must be disabled');
});

/**
 * A screening test looks for a condition nobody has found yet. Handing it to
 * someone who has just told us they were diagnosed years ago reads as the app
 * not listening, and it is the wrong advice besides: what they need is
 * follow-up of a known diagnosis, not a first look for it.
 *
 * Each case pairs the persona the record is written for with the same persona
 * carrying the diagnosis, so the record has to stay reachable to pass. An
 * `excludes` entry that silently orphans its own card fails here too.
 */
const DIAGNOSED_CASES: { id: number; why: string; diagnosis: string; p: Partial<HealthProfile> }[] = [
  {
    id: 23, why: 'فحص السكري (USPSTF 35-70)', diagnosis: 'diabetes',
    p: { birthDate: born(1971), gender: 'ذكر', weightKg: 85 },
  },
  {
    id: 1010, why: 'فحص السكري المبكر (MOH، دون 35)', diagnosis: 'diabetes',
    p: { birthDate: born(2001), gender: 'ذكر', weightKg: 85, riskFactors: ['family_history_diabetes'] },
  },
  {
    id: 1001, why: 'فحص ضغط الدم', diagnosis: 'hypertension',
    p: { birthDate: born(1971), gender: 'ذكر' },
  },
  {
    id: 1016, why: 'هشاشة العظام، نساء 65+', diagnosis: 'has_osteoporosis',
    p: { birthDate: born(1956), gender: 'أنثى' },
  },
  {
    id: 1017, why: 'هشاشة العظام، رجال 65+', diagnosis: 'has_osteoporosis',
    p: { birthDate: born(1956), gender: 'ذكر' },
  },
  {
    id: 1018, why: 'هشاشة العظام المبكر، نساء 40-64', diagnosis: 'has_osteoporosis',
    p: { birthDate: born(1976), gender: 'أنثى', riskFactors: ['prior_fragility_fracture'] },
  },
  {
    id: 1019, why: 'هشاشة العظام المبكر، رجال 50-64', diagnosis: 'has_osteoporosis',
    p: { birthDate: born(1971), gender: 'ذكر', riskFactors: ['prior_fragility_fracture'] },
  },
];

test('a diagnosed condition is never handed back as a screening recommendation', () => {
  for (const { id, why, diagnosis, p } of DIAGNOSED_CASES) {
    assert.ok(ids(profile(p)).includes(id),
      `${why} (id=${id}) must still reach the persona it was written for`);
    const withDx = profile({ ...p, riskFactors: [...(p.riskFactors ?? []), diagnosis] });
    assert.ok(!ids(withDx).includes(id),
      `${why} (id=${id}) was offered to someone who ticked "${diagnosis}"`);
  }
});

test('a screening card does not claim the reader is free of what it screens for', () => {
  // The reason line is the one place the exclusion becomes visible. It must
  // say "no diagnosis on record", not "you do not have it": the card exists
  // precisely because nobody has looked yet.
  const fiftyYearOld = matchRecommendations(
    RECS, profile({ birthDate: born(1976), gender: 'ذكر' }), TODAY,
  );
  const colon = fiftyYearOld.find((r) => r.id === 1013);
  assert.ok(colon, 'a 50-year-old should be offered colorectal screening');
  assert.deepEqual(
    colon!.reasons.filter((line) => /[a-z]_[a-z]/.test(line)), [],
    `a raw fact key reached the card: ${colon!.reasons.join(' | ')}`,
  );

  const bp = fiftyYearOld.find((r) => r.id === 1001);
  assert.ok(bp, 'a 50-year-old should be offered blood-pressure screening');
  assert.ok(
    bp!.reasons.some((line) => line.includes('تشخيص سابق بارتفاع ضغط الدم')),
    `the blood-pressure card should cite the absent diagnosis: ${bp!.reasons.join(' | ')}`,
  );
});

test('no internal fact key can leak into a card as raw text', () => {
  // "نحتاج معلومات إضافية" prints MISSING_FACT_LABEL[key] and falls back to
  // the key itself, so an unlabelled key reaches the user as e.g. "bmi_obese".
  const gating = new Set(CATALOGUE.flatMap((r) => r.criteria!.requires));
  const unlabelled = [...gating].filter((k) => !MISSING_FACT_LABEL[k]);
  assert.deepEqual(unlabelled, [], `these keys would print raw: ${unlabelled.join(', ')}`);

  // The exclusion reason line falls back the same way, and used to print
  // "لا يوجد لديك crc_high_risk" on every average-risk colorectal card.
  // cvd_risk_factor is the one key with a hand-written sentence of its own, so
  // it never reaches either map and listing it in one would be dead data.
  const blocking = new Set(CATALOGUE.flatMap((r) => r.criteria!.excludes));
  blocking.delete('cvd_risk_factor');
  const unnamed = [...blocking].filter((k) => !EXCLUDED_LABEL[k] && !RISK_LABEL[k]);
  assert.deepEqual(unnamed, [], `these keys would print raw when absent: ${unnamed.join(', ')}`);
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

/* ------------------------------- which risk questions are worth asking ---- */

/**
 * A hand-built catalogue, so each case states one rule and nothing else. The
 * real file is exercised by the persona above it.
 */
const rec = (over: Partial<Recommendation> & { id: number }): Recommendation => ({
  population: `test ${over.id}`,
  recommendation: '',
  grade: 'A',
  url: '',
  ...over,
  criteria: {
    age_min: 0, age_max: null, gender: 'both', pregnancy: 'any',
    requires: [], excludes: [],
    ...(over.criteria ?? {}),
  },
});

const adult = (over: Partial<HealthProfile> = {}) =>
  profile({ birthDate: born(1986), gender: 'ذكر', ...over });

test('a risk factor no record reacts to is not worth asking about', () => {
  const recs = [rec({ id: 1, criteria: { requires: ['diabetes'] } as never })];
  const relevant = relevantRiskFactors(recs, adult(), ['diabetes', 'ibd'], TODAY);

  assert.ok(relevant.has('diabetes'), 'diabetes gates record 1');
  assert.ok(!relevant.has('ibd'), 'nothing in this catalogue reads ibd');
});

test('a risk factor that would add a card is worth asking about', () => {
  const recs = [rec({ id: 1, criteria: { requires: ['pcos'] } as never })];

  assert.deepEqual([...matchRecommendations(recs, adult(), TODAY)], []);
  assert.ok(relevantRiskFactors(recs, adult(), ['pcos'], TODAY).has('pcos'));
});

test('a risk factor that would take a card away is worth asking about', () => {
  // "Screen adults who are not known to have hypertension": saying yes removes
  // the card rather than adding one, and the question still has to be asked.
  const recs = [rec({ id: 1, criteria: { excludes: ['hypertension'] } as never })];

  assert.deepEqual(matchRecommendations(recs, adult(), TODAY).map((r) => r.id), [1]);
  assert.ok(relevantRiskFactors(recs, adult(), ['hypertension'], TODAY).has('hypertension'));
});

test('a risk factor that only settles a "may apply" card is worth asking about', () => {
  const recs = [rec({ id: 1, criteria: { requires: ['hypertension'] } as never })];
  // riskFactorsAnswered false is what puts hypertension into the unknown set.
  const unanswered = adult({ riskFactorsAnswered: false });

  const before = matchRecommendations(recs, unanswered, TODAY);
  assert.equal(before[0].eligibility, 'conditional', 'unanswered means "may apply"');
  assert.ok(relevantRiskFactors(recs, unanswered, ['hypertension'], TODAY).has('hypertension'));
});

test('a factor that only counts alongside another appears once that one is ticked', () => {
  const recs = [rec({ id: 1, criteria: { requires: ['diabetes', 'sleep_apnea'] } as never })];
  const keys = ['diabetes', 'sleep_apnea'];

  // Neither alone reaches the record, so neither question earns its place yet.
  const cold = relevantRiskFactors(recs, adult(), keys, TODAY);
  assert.deepEqual([...cold], [], 'nothing to ask before either is known');

  // Once one is ticked the other decides the card, so it is offered.
  const warm = relevantRiskFactors(recs, adult({ riskFactors: ['diabetes'] }), keys, TODAY);
  assert.ok(warm.has('sleep_apnea'), 'the partner question now matters');
  // Unticking diabetes would not change anything either, since the card stays
  // out of reach while sleep_apnea is unanswered. The form keeps a ticked box
  // on screen regardless of this answer, so it can always be undone.
  assert.ok(!warm.has('diabetes'), 'removing it alone still reaches no record');
});

test('age and BMI decide which questions the real catalogue asks', () => {
  const keys = Object.keys(RISK_LABEL);
  const young = relevantRiskFactors(RECS, profile({
    birthDate: born(2004), gender: 'ذكر', heightCm: 175, weightKg: 68,
  }), keys, TODAY);
  const older = relevantRiskFactors(RECS, profile({
    birthDate: born(1970), gender: 'ذكر', heightCm: 175, weightKg: 110,
  }), keys, TODAY);

  assert.ok(young.size > 0, 'a 22-year-old still has some questions worth asking');
  assert.ok(older.size > young.size,
    `a 56-year-old with a BMI of 36 should be asked more, not fewer ` +
    `(young=${young.size}, older=${older.size})`);

  // Early DEXA is offered to a man of 50 to 64 who carries a risk factor, so
  // the question decides the card and has to be asked.
  assert.ok(older.has('parental_hip_fracture'), 'asked of a 56-year-old man');
  assert.ok(!young.has('parental_hip_fracture'), 'not asked of a 22-year-old');

  // Past 65 age alone qualifies him, so the same question stops mattering.
  const past65 = relevantRiskFactors(RECS, profile({
    birthDate: born(1960), gender: 'ذكر', heightCm: 175, weightKg: 110,
  }), keys, TODAY);
  assert.ok(!past65.has('parental_hip_fracture'), 'age already settles it at 66');
});

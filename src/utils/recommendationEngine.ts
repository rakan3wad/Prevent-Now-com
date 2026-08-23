/**
 * Matching engine for USPSTF preventive-service recommendations.
 *
 * Kept pure and free of React/DOM so it can be exercised directly by tests.
 * Every eligibility rule lives in the `criteria` block of each record in
 * public/recommendations.json — nothing here parses Arabic prose to guess
 * who a recommendation is for.
 */

export type Gender = 'ذكر' | 'أنثى' | '';
export type SmokingStatus = 'نعم' | 'سابقاً' | 'لا' | '';
export type YesNo = 'نعم' | 'لا' | '';

export interface Criteria {
  age_min: number;
  age_max: number | null;
  gender: 'both' | 'male' | 'female';
  pregnancy: 'only' | 'included' | 'excluded' | 'any';
  requires: string[];
  excludes: string[];
  /**
   * Recommendations that cover the same ground. Only the best-fitting member
   * of a topic is shown, so an 18-year-old is not handed both the paediatric
   * and the adult version of the same screening.
   */
  topic?: string;
  note?: string;
}

export interface Recommendation {
  id: number;
  population: string;
  recommendation: string;
  grade: string;
  url: string;
  /** Short name of the preventive service, used as the card title. */
  service?: string;
  /** What the person is advised to do, phrased for a reader. */
  action?: string;
  age_years?: string[];
  gender?: string;
  pregnancy?: string;
  criteria?: Criteria;
}

/** A number of the user's own that this recommendation turns on. */
export interface Measurement {
  label: string;
  value: string;
  /** 'ok' = within range, 'warn' = borderline, 'bad' = the trigger. */
  tone: 'ok' | 'warn' | 'bad';
  hint?: string;
}

export interface HealthProfile {
  birthDate: Date | null;
  gender: Gender;
  heightCm?: number | null;
  weightKg?: number | null;
  isPregnant: YesNo;
  smokingStatus: SmokingStatus;
  packYears?: number | null;
  yearsSinceQuit?: number | null;
  /** Checked risk-factor keys, e.g. 'hypertension', 'diabetes'. */
  riskFactors: string[];
  /** True once the adult risk-factor section has been shown to the user. */
  riskFactorsAnswered: boolean;
}

export type Eligibility = 'eligible' | 'conditional';

export interface MatchedRecommendation extends Recommendation {
  eligibility: Eligibility;
  /** Facts that gate this recommendation but that the user never supplied. */
  missingFacts: string[];
  /** Why this reached this particular person, in their own terms. */
  reasons: string[];
  /** The user's own numbers behind those reasons. */
  measurements: Measurement[];
}

/* ------------------------------------------------------------------ age */

/**
 * Exact completed years. The previous implementation subtracted calendar
 * years only, which reported people as a year older than they are for the
 * whole stretch between Jan 1 and their birthday.
 */
export function calculateAge(
  birthDate: Date,
  today: Date = new Date(),
): { years: number; months: number; days: number } {
  let years = today.getFullYear() - birthDate.getFullYear();
  let months = today.getMonth() - birthDate.getMonth();
  let days = today.getDate() - birthDate.getDate();

  if (days < 0) {
    months--;
    // days in the month preceding `today`
    const prevMonth = new Date(today.getFullYear(), today.getMonth(), 0).getDate();
    days += prevMonth;
  }
  if (months < 0) {
    years--;
    months += 12;
  }
  return { years: Math.max(0, years), months, days };
}

export function calculateBMI(weightKg: number, heightCm: number): number | null {
  if (!weightKg || !heightCm || heightCm <= 0 || weightKg <= 0) return null;
  const m = heightCm / 100;
  return Math.round((weightKg / (m * m)) * 10) / 10;
}

/**
 * CDC BMI-for-age 95th percentile cut-points (2000 growth charts), rounded to
 * one decimal. Used to approximate "high BMI" for ages 2-19, where a flat
 * adult cut-off of 25 would be badly wrong.
 */
const BMI95_BOYS: Record<number, number> = {
  2: 19.3, 3: 18.2, 4: 17.8, 5: 17.9, 6: 18.4, 7: 19.2, 8: 20.1, 9: 21.1,
  10: 22.1, 11: 23.2, 12: 24.2, 13: 25.1, 14: 26.0, 15: 26.8, 16: 27.5,
  17: 28.2, 18: 28.9, 19: 29.6,
};
const BMI95_GIRLS: Record<number, number> = {
  2: 19.1, 3: 18.3, 4: 18.0, 5: 18.3, 6: 18.8, 7: 19.7, 8: 20.7, 9: 21.8,
  10: 22.9, 11: 24.1, 12: 25.2, 13: 26.2, 14: 27.2, 15: 28.1, 16: 28.9,
  17: 29.6, 18: 30.3, 19: 30.9,
};

/** The 95th-percentile BMI cut-point for this age and sex, or null. */
export function childBmi95(ageYears: number, gender: Gender): number | null {
  if (ageYears < 2 || ageYears > 19) return null;
  const table = gender === 'أنثى' ? BMI95_GIRLS : gender === 'ذكر' ? BMI95_BOYS : null;
  if (!table) return null;
  return table[Math.floor(ageYears)] ?? null;
}

export function isChildBmiHigh(bmi: number, ageYears: number, gender: Gender): boolean | null {
  const cut = childBmi95(ageYears, gender);
  return cut === null ? null : bmi >= cut;
}

export function classifyBMI(bmi: number): { text: string; color: string } {
  if (bmi < 18.5) return { text: 'نقص في الوزن', color: 'text-blue-400' };
  if (bmi < 25) return { text: 'وزن طبيعي', color: 'text-green-400' };
  if (bmi < 30) return { text: 'زيادة في الوزن', color: 'text-yellow-400' };
  return { text: 'سمنة', color: 'text-red-400' };
}

/* ----------------------------------------------------------------- facts */

/** Risk factors that together constitute "a cardiovascular risk factor". */
const CVD_COMPONENTS = ['hypertension', 'diabetes', 'dyslipidemia', 'family_history_cvd'];

export interface DerivedFacts {
  age: number;
  bmi: number | null;
  facts: Set<string>;
  unknown: Set<string>;
}

export function deriveFacts(profile: HealthProfile, today: Date = new Date()): DerivedFacts {
  const age = profile.birthDate ? calculateAge(profile.birthDate, today).years : 0;
  const bmi =
    profile.heightCm && profile.weightKg
      ? calculateBMI(profile.weightKg, profile.heightCm)
      : null;

  const facts = new Set<string>(profile.riskFactors);
  const unknown = new Set<string>();

  // --- BMI ---------------------------------------------------------------
  if (bmi === null) {
    unknown.add('bmi_overweight_or_obese');
    unknown.add('bmi_obese');
    unknown.add('bmi_high_child');
  } else {
    if (bmi >= 25) facts.add('bmi_overweight_or_obese');
    if (bmi >= 30) facts.add('bmi_obese');
    if (age < 20) {
      const high = isChildBmiHigh(bmi, age, profile.gender);
      if (high === null) unknown.add('bmi_high_child');
      else if (high) facts.add('bmi_high_child');
    }
  }

  // --- smoking -----------------------------------------------------------
  const isCurrentSmoker = profile.smokingStatus === 'نعم';
  const isFormerSmoker = profile.smokingStatus === 'سابقاً';
  if (profile.smokingStatus === '') {
    unknown.add('smoker_ever');
    unknown.add('smoker_20py_recent');
  } else {
    if (isCurrentSmoker) facts.add('smoker_current');
    if (isCurrentSmoker || isFormerSmoker) facts.add('smoker_ever');

    // Lung-cancer CT: >=20 pack-years AND currently smoking or quit <15y ago.
    if (isCurrentSmoker || isFormerSmoker) {
      if (profile.packYears == null || Number.isNaN(profile.packYears)) {
        unknown.add('smoker_20py_recent');
      } else if (profile.packYears >= 20) {
        if (isCurrentSmoker) {
          facts.add('smoker_20py_recent');
        } else if (profile.yearsSinceQuit == null) {
          unknown.add('smoker_20py_recent');
        } else if (profile.yearsSinceQuit <= 15) {
          facts.add('smoker_20py_recent');
        }
      }
    }
  }

  // --- cardiovascular ----------------------------------------------------
  const hasCvdComponent = CVD_COMPONENTS.some((k) => facts.has(k));
  if (hasCvdComponent || facts.has('smoker_current')) {
    facts.add('cvd_risk_factor');
  } else if (!profile.riskFactorsAnswered || profile.smokingStatus === '') {
    unknown.add('cvd_risk_factor');
  }
  if (!profile.riskFactorsAnswered) {
    unknown.add('hypertension');
  }

  // --- risk-factor checkboxes the user never saw -------------------------
  if (!profile.riskFactorsAnswered) {
    ['increased_risk_hiv', 'increased_risk_sti', 'increased_risk_tb',
     'family_history_breast_ovarian', 'increased_risk_breast_cancer',
     'high_risk_preeclampsia'].forEach((k) => unknown.add(k));
  }

  // A personal/family history of breast or ovarian cancer is itself what
  // "increased risk of breast cancer" means for the chemoprevention rec.
  if (facts.has('family_history_breast_ovarian')) facts.add('increased_risk_breast_cancer');

  return { age, bmi, facts, unknown };
}

/* ---------------------------------------------------------------- match */

const GRADE_RANK: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, I: 4 };

export const GRADE_LABEL: Record<string, string> = {
  A: 'يوصى به بشدة — فائدة مؤكدة',
  B: 'يوصى به — فائدة متوسطة إلى كبيرة',
  C: 'قرار فردي — ناقش الأمر مع طبيبك',
  D: 'لا يوصى به',
  I: 'الأدلة غير كافية',
};

function matchesAge(c: Criteria, age: number): boolean {
  if (age < c.age_min) return false;
  if (c.age_max !== null && age > c.age_max) return false;
  return true;
}

function matchesGender(c: Criteria, gender: Gender): boolean {
  if (c.gender === 'both') return true;
  if (c.gender === 'male') return gender === 'ذكر';
  if (c.gender === 'female') return gender === 'أنثى';
  return true;
}

/**
 * `only`     - pregnancy is the whole point of the recommendation.
 * `included` - a general adult recommendation whose text happens to mention
 *              pregnancy. It must NOT be restricted to pregnant people.
 * `excluded` - does not apply during pregnancy (e.g. weight-loss programmes).
 * `any`      - pregnancy is irrelevant.
 */
function matchesPregnancy(c: Criteria, profile: HealthProfile): boolean {
  if (c.pregnancy === 'excluded') return profile.isPregnant !== 'نعم';
  if (c.pregnancy !== 'only') return true;
  if (profile.gender === 'ذكر') return false;
  return profile.isPregnant === 'نعم';
}

/**
 * Of two recommendations covering the same topic, pick the one the person
 * actually belongs in: the pregnancy-specific version while pregnant,
 * otherwise the band they are moving *into* rather than ageing out of.
 */
function betterFit(
  a: MatchedRecommendation,
  b: MatchedRecommendation,
  profile: HealthProfile,
  age: number,
): MatchedRecommendation {
  const pregnant = profile.isPregnant === 'نعم';
  if (pregnant) {
    const ap = a.criteria!.pregnancy === 'only';
    const bp = b.criteria!.pregnancy === 'only';
    if (ap !== bp) return ap ? a : b;
  }
  // Headroom: how many years remain in each band above the person's age.
  const room = (r: MatchedRecommendation) => (r.criteria!.age_max ?? 200) - age;
  if (room(a) !== room(b)) return room(a) > room(b) ? a : b;
  const ga = GRADE_RANK[a.grade] ?? 9;
  const gb = GRADE_RANK[b.grade] ?? 9;
  if (ga !== gb) return ga < gb ? a : b;
  return a.id <= b.id ? a : b;
}

/* ------------------------------------------------------- personalisation */

/** Arabic labels for the risk factors the user ticks. */
export const RISK_LABEL: Record<string, string> = {
  hypertension: 'ارتفاع ضغط الدم',
  diabetes: 'السكري أو مقدمات السكري',
  dyslipidemia: 'ارتفاع الكوليسترول',
  family_history_cvd: 'تاريخ عائلي لأمراض القلب المبكرة',
  increased_risk_hiv: 'عوامل خطر فيروس نقص المناعة',
  increased_risk_sti: 'عوامل خطر الأمراض المنقولة جنسيًا',
  increased_risk_tb: 'عوامل خطر السل',
  family_history_breast_ovarian: 'تاريخ عائلي أو شخصي لسرطان الثدي أو المبيض',
  increased_risk_breast_cancer: 'خطر متزايد للإصابة بسرطان الثدي',
  high_risk_preeclampsia: 'خطر مرتفع لمقدمات الارتعاج',
};

const CVD_COMPONENT_LABELS = CVD_COMPONENTS.concat('smoker_current');

/**
 * Builds the "why does this apply to me?" lines, agreeing with the person's
 * gender and quoting their own numbers back to them. The recommendation text
 * itself is left untouched — it is the official USPSTF wording.
 */
export function explainMatch(
  rec: Recommendation,
  profile: HealthProfile,
  derived: DerivedFacts,
): { reasons: string[]; measurements: Measurement[] } {
  const c = rec.criteria;
  const reasons: string[] = [];
  const measurements: Measurement[] = [];
  if (!c) return { reasons, measurements };

  const { age, bmi, facts } = derived;
  const isF = profile.gender === 'أنثى';
  const g = (male: string, female: string) => (isF ? female : male);

  // --- age -----------------------------------------------------------
  const band = c.age_max === null
    ? `${c.age_min} سنة فأكثر`
    : `${c.age_min}–${c.age_max} سنة`;
  reasons.push(`عمرك ${age} سنة، ${g('وأنت', 'وأنتِ')} ضمن الفئة المستهدفة (${band})`);

  // --- gender --------------------------------------------------------
  if (c.gender !== 'both') {
    reasons.push(g('هذه التوصية مخصصة للرجال', 'هذه التوصية مخصصة للنساء'));
  }

  // --- pregnancy -----------------------------------------------------
  if (c.pregnancy === 'only') reasons.push('لأنكِ حامل');

  // --- the gating facts ----------------------------------------------
  for (const key of c.requires) {
    if (!facts.has(key)) continue;
    switch (key) {
      case 'bmi_high_child': {
        const cut = childBmi95(age, profile.gender);
        reasons.push(
          `مؤشر كتلة جسمك ${bmi} عند أو فوق الشريحة المئوية 95 لعمرك وجنسك` +
          (cut ? ` (الحد ${cut})` : ''),
        );
        break;
      }
      case 'bmi_overweight_or_obese':
        reasons.push(`${g('لديك', 'لديكِ')} ${bmi !== null ? classifyBMI(bmi).text : 'زيادة في الوزن'}`);
        break;
      case 'bmi_obese':
        reasons.push(`مؤشر كتلة جسمك ${bmi} يقع ضمن نطاق السمنة (30 فأكثر)`);
        break;
      case 'cvd_risk_factor': {
        const present = CVD_COMPONENT_LABELS
          .filter((k) => facts.has(k))
          .map((k) => (k === 'smoker_current' ? 'التدخين' : RISK_LABEL[k] ?? k));
        reasons.push(`${g('لديك', 'لديكِ')} عامل خطر قلبي: ${present.join('، ')}`);
        break;
      }
      case 'smoker_20py_recent':
        reasons.push(
          `تاريخ تدخينك ${profile.packYears} علبة/سنة` +
          (profile.smokingStatus === 'سابقاً'
            ? `، ${g('وأقلعت', 'وأقلعتِ')} منذ ${profile.yearsSinceQuit} سنة`
            : `، ${g('وما زلت مدخنًا', 'وما زلتِ مدخنة')}`),
        );
        break;
      case 'smoker_ever':
        reasons.push(g('سبق لك التدخين', 'سبق لكِ التدخين'));
        break;
      default:
        reasons.push(`${g('لديك', 'لديكِ')} ${RISK_LABEL[key] ?? key}`);
    }
  }

  // --- the exclusions the person satisfies ----------------------------
  for (const key of c.excludes) {
    if (facts.has(key)) continue;
    reasons.push(
      key === 'cvd_risk_factor'
        ? `لا توجد ${g('لديك', 'لديكِ')} عوامل خطر قلبية معروفة`
        : `لا يوجد ${g('لديك', 'لديكِ')} ${RISK_LABEL[key] ?? key}`,
    );
  }

  // --- the numbers worth showing --------------------------------------
  const bmiGated = c.requires.some((k) => k.startsWith('bmi_'));
  if (bmiGated && bmi !== null) {
    const cls = classifyBMI(bmi);
    const cut = age < 20 ? childBmi95(age, profile.gender) : null;
    measurements.push({
      label: 'مؤشر كتلة الجسم',
      value: `${bmi} — ${cls.text}`,
      tone: bmi >= 30 ? 'bad' : bmi >= 25 ? 'warn' : 'ok',
      hint: cut ? `الشريحة المئوية 95 لعمرك: ${cut}` : undefined,
    });
  }
  if (c.requires.includes('smoker_20py_recent') && profile.packYears != null) {
    measurements.push({
      label: 'تاريخ التدخين',
      value: `${profile.packYears} علبة/سنة`,
      tone: profile.packYears >= 20 ? 'bad' : 'warn',
      hint: profile.smokingStatus === 'سابقاً' && profile.yearsSinceQuit != null
        ? `أقلعت منذ ${profile.yearsSinceQuit} سنة`
        : undefined,
    });
  }

  return { reasons, measurements };
}

export function matchRecommendations(
  recommendations: Recommendation[],
  profile: HealthProfile,
  today: Date = new Date(),
): MatchedRecommendation[] {
  if (!profile.birthDate) return [];
  const derived = deriveFacts(profile, today);
  const { age, facts, unknown } = derived;

  const matched: MatchedRecommendation[] = [];

  for (const rec of recommendations) {
    const c = rec.criteria;
    if (!c) continue; // a record without criteria is not safe to show

    if (!matchesAge(c, age)) continue;
    if (!matchesGender(c, profile.gender)) continue;
    if (!matchesPregnancy(c, profile)) continue;

    // Hard exclusions always win: "adults with no known hypertension" must
    // not reach someone who told us they have hypertension.
    if (c.excludes.some((k) => facts.has(k))) continue;

    const missing = c.requires.filter((k) => !facts.has(k) && unknown.has(k));
    const unmet = c.requires.filter((k) => !facts.has(k) && !unknown.has(k));
    if (unmet.length > 0) continue; // the user told us they do not qualify

    const { reasons, measurements } = explainMatch(rec, profile, derived);
    matched.push({
      ...rec,
      eligibility: missing.length > 0 ? 'conditional' : 'eligible',
      missingFacts: missing,
      reasons,
      measurements,
    });
  }

  // Collapse same-topic duplicates (paediatric vs adult, general vs pregnancy).
  const byTopic = new Map<string, MatchedRecommendation>();
  const deduped: MatchedRecommendation[] = [];
  for (const rec of matched) {
    const topic = rec.criteria!.topic;
    if (!topic) { deduped.push(rec); continue; }
    const current = byTopic.get(topic);
    byTopic.set(topic, current ? betterFit(current, rec, profile, age) : rec);
  }
  deduped.push(...byTopic.values());

  return deduped.sort((a, b) => {
    // definite matches before "may apply"
    if (a.eligibility !== b.eligibility) return a.eligibility === 'eligible' ? -1 : 1;
    const ga = GRADE_RANK[a.grade] ?? 9;
    const gb = GRADE_RANK[b.grade] ?? 9;
    if (ga !== gb) return ga - gb;
    return a.id - b.id; // stable, reproducible output
  });
}

/**
 * Matching engine for USPSTF preventive-service recommendations.
 *
 * Kept pure and free of React/DOM so it can be exercised directly by tests.
 * Every eligibility rule lives in the `criteria` block of each record in
 * public/recommendations.json; nothing here parses Arabic prose to guess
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
  /**
   * Soft "commented out" switch. JSON has no comment syntax, so a record that
   * should stay in the file but never reach a user carries `"disabled": true`.
   * Deleting that one line puts the record back in circulation; nothing else
   * about the record has to change. Currently set on every grade-B record.
   */
  disabled?: boolean;
  /** Which authority wrote this rule. Absent means USPSTF. */
  source?: 'MOH' | 'USPSTF';
  /** How often to repeat the service, in the user's own words. */
  frequency?: string;
  /** USPSTF ids this MOH record replaces. Those records carry `superseded_by`. */
  supersedes?: number[];
  /**
   * Set on a USPSTF record that an MOH record has replaced. Kept separate from
   * `disabled` on purpose: re-enabling grade B must not resurrect a record the
   * local pathway has overridden, or the user would see two conflicting cards.
   */
  superseded_by?: number;
  /**
   * An interactive panel this card should render. 'bmi' shows the reader their
   * own BMI against the MOH bands, or the height and weight inputs if we do
   * not have them yet.
   */
  widget?: 'bmi';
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

/**
 * MOH obesity banding. Unlike `classifyBMI` this splits obesity into the three
 * classes the guide names, because the class is what decides whether a person
 * is offered a behavioural programme or a surgical opinion.
 */
export const MOH_BMI_BANDS: { label: string; range: string; min: number; max: number | null }[] = [
  { label: 'نقص في الوزن', range: 'أقل من 18.5', min: 0, max: 18.5 },
  { label: 'وزن طبيعي', range: '18.5 إلى 24.9', min: 18.5, max: 25 },
  { label: 'وزن زائد', range: '25 إلى 29.9', min: 25, max: 30 },
  { label: 'سمنة درجة أولى', range: '30 إلى 34.9', min: 30, max: 35 },
  { label: 'سمنة درجة ثانية', range: '35 إلى 39.9', min: 35, max: 40 },
  { label: 'سمنة درجة ثالثة (مفرطة)', range: '40 فأكثر', min: 40, max: null },
];

/** The MOH band a BMI falls in, with a tone for the card to colour it. */
export function classifyBmiMoh(bmi: number): { label: string; range: string; tone: 'ok' | 'warn' | 'bad' } {
  const band = MOH_BMI_BANDS.find((b) => bmi >= b.min && (b.max === null || bmi < b.max))
    ?? MOH_BMI_BANDS[MOH_BMI_BANDS.length - 1];
  const tone = band.min >= 30 ? 'bad' : band.label === 'وزن طبيعي' ? 'ok' : 'warn';
  return { label: band.label, range: band.range, tone };
}

/* ----------------------------------------------------------------- facts */

/** Risk factors that together constitute "a cardiovascular risk factor". */
const CVD_COMPONENTS = ['hypertension', 'diabetes', 'dyslipidemia', 'family_history_cvd'];

/* --- MOH composite facts -------------------------------------------------
 * Several MOH rules fire on ANY ONE of a list of risk factors. `requires` is
 * an AND list, so each OR-list is collapsed here into a single derived fact,
 * the same way `cvd_risk_factor` already works.
 */

/** Chronic conditions that qualify a person for a comorbidity vaccine. */
const CHRONIC_DISEASES = [
  'diabetes', 'chronic_heart_disease', 'chronic_lung_disease',
  'chronic_kidney_disease', 'chronic_liver_disease', 'has_osteoporosis',
];
/** The same list minus osteoporosis, which ACIP does not list for PCV. */
const PCV_CONDITIONS = CHRONIC_DISEASES.filter((k) => k !== 'has_osteoporosis');
/** Comorbidities that lower the bariatric-referral BMI threshold to 35. */
const BARIATRIC_COMORBIDITIES = ['diabetes', 'hypertension', 'sleep_apnea'];
/** Ticked risk factors for osteoporosis; smoking and BMI<20 are derived. */
const OSTEOPOROSIS_RISKS = [
  'prior_fragility_fracture', 'parental_hip_fracture', 'long_term_steroids',
  'sickle_cell', 'early_menopause', 'diabetes',
  // MOH screens a woman under 65 once her periods have stopped, on the same
  // "or" as the rest of the list, so it joins them rather than gating apart.
  'menopause',
];
/** Risks that pull lipid screening below 35 (men) / 45 (women). */
const LIPID_EARLY_RISKS = ['diabetes', 'family_history_cvd'];
/** Risks that pull diabetes screening below 35 when BMI is also raised. */
const DIABETES_EARLY_RISKS = [
  'family_history_diabetes', 'hypertension', 'dyslipidemia',
  'prior_gestational_diabetes', 'pcos',
];
/** Conditions that qualify a person for kidney-function screening. Obesity is
 *  on the MOH list too, but comes from the BMI rather than a checkbox. */
const CKD_RISKS = ['hypertension', 'diabetes', 'chronic_heart_disease'];

/**
 * Facts the engine cannot know until the user has seen the risk-factor
 * section. Listing them as `unknown` is what turns a recommendation into
 * "may apply to you" rather than dropping it silently.
 */
const RISK_GATED_FACTS = [
  'increased_risk_hiv', 'increased_risk_sti',
  'family_history_breast_ovarian', 'increased_risk_breast_cancer',
  'chronic_disease_any', 'pcv_indication', 'hepb_vaccine_indication',
  'immunocompromised', 'osteoporosis_risk_factor', 'diabetes_early_risk',
  'dyslipidemia_early_risk', 'crc_high_risk', 'high_risk_breast',
  'ckd_risk_factor',
];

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
    unknown.add('bmi_under_20');
    unknown.add('bariatric_candidate');
  } else {
    if (bmi >= 25) facts.add('bmi_overweight_or_obese');
    if (bmi >= 30) facts.add('bmi_obese');
    if (bmi < 20) facts.add('bmi_under_20');
    // MOH: BMI >=40, or >=35 with a comorbidity, warrants a surgical opinion.
    const comorbid = BARIATRIC_COMORBIDITIES.some((k) => facts.has(k));
    if (bmi >= 40 || (bmi >= 35 && comorbid)) facts.add('bariatric_candidate');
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
    RISK_GATED_FACTS.forEach((k) => unknown.add(k));
  }

  // A personal/family history of breast or ovarian cancer is itself what
  // "increased risk of breast cancer" means for the chemoprevention rec.
  if (facts.has('family_history_breast_ovarian')) facts.add('increased_risk_breast_cancer');

  // One checkbox now covers both HIV and other STI exposure, so it satisfies
  // the separate keys the USPSTF records were written against.
  if (facts.has('increased_risk_sti_hiv')) {
    facts.add('increased_risk_hiv');
    facts.add('increased_risk_sti');
  }

  // --- MOH composites ----------------------------------------------------
  if (OSTEOPOROSIS_RISKS.some((k) => facts.has(k))
      || facts.has('smoker_ever') || facts.has('bmi_under_20')) {
    facts.add('osteoporosis_risk_factor');
  }
  // Smoking and obesity are on the MOH list too; both are derived rather than
  // ticked, so they sit outside LIPID_EARLY_RISKS.
  if (LIPID_EARLY_RISKS.some((k) => facts.has(k))
      || facts.has('smoker_current') || facts.has('bmi_obese')) {
    facts.add('dyslipidemia_early_risk');
  }
  if (DIABETES_EARLY_RISKS.some((k) => facts.has(k))) facts.add('diabetes_early_risk');
  if (CHRONIC_DISEASES.some((k) => facts.has(k))) facts.add('chronic_disease_any');
  if (PCV_CONDITIONS.some((k) => facts.has(k))) facts.add('pcv_indication');
  if ((facts.has('diabetes') && age < 60)
      || facts.has('chronic_kidney_disease') || facts.has('chronic_liver_disease')) {
    facts.add('hepb_vaccine_indication');
  }
  if (facts.has('family_history_breast_ovarian') || facts.has('prior_chest_radiation')) {
    facts.add('high_risk_breast');
  }
  if (facts.has('family_history_crc') || facts.has('ibd')) facts.add('crc_high_risk');
  if (CKD_RISKS.some((k) => facts.has(k)) || facts.has('bmi_obese')) {
    facts.add('ckd_risk_factor');
  }

  // A derived fact that is now settled must not also be reported as unknown.
  facts.forEach((k) => unknown.delete(k));

  return { age, bmi, facts, unknown };
}

/* ---------------------------------------------------------------- match */

const GRADE_RANK: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, I: 4 };

/** The local pathway outranks USPSTF, so its cards are read first. */
const SOURCE_RANK: Record<string, number> = { MOH: 0, USPSTF: 1 };

export const GRADE_LABEL: Record<string, string> = {
  A: 'يوصى به بشدة: فائدة مؤكدة',
  B: 'يوصى به: فائدة متوسطة إلى كبيرة',
  C: 'قرار فردي: ناقش الأمر مع طبيبك',
  D: 'لا يوصى به',
  I: 'الأدلة غير كافية',
  MOH: 'مسار وزارة الصحة',
};

/** Where a recommendation comes from, for the card's source line. */
export const SOURCE_LABEL: Record<string, string> = {
  MOH: 'وزارة الصحة',
  USPSTF: 'فرقة العمل الأمريكية للخدمات الوقائية (USPSTF)',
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
  increased_risk_sti_hiv: 'عوامل خطر فيروس نقص المناعة أو الأمراض المنقولة جنسيًا',
  increased_risk_hiv: 'عوامل خطر فيروس نقص المناعة',
  increased_risk_sti: 'عوامل خطر الأمراض المنقولة جنسيًا',
  family_history_breast_ovarian: 'إصابة سابقة بسرطان الثدي أو تاريخ عائلي لسرطان الثدي أو المبيض',
  increased_risk_breast_cancer: 'خطر متزايد للإصابة بسرطان الثدي',
  // --- MOH additions ---
  chronic_heart_disease: 'مرض قلب مزمن',
  chronic_lung_disease: 'مرض رئة مزمن',
  chronic_kidney_disease: 'مرض كلى مزمن أو غسيل كلوي',
  chronic_liver_disease: 'مرض كبد مزمن',
  immunocompromised: 'نقص أو كبت المناعة',
  has_osteoporosis: 'تشخيص سابق بهشاشة العظام',
  prior_fragility_fracture: 'كسر سابق غير ناتج عن حادث قوي',
  parental_hip_fracture: 'كسر في ورك أحد الوالدين',
  long_term_steroids: 'استخدام الكورتيزون لأكثر من 3 أشهر',
  sickle_cell: 'فقر الدم المنجلي',
  early_menopause: 'انقطاع الطمث بين 40 و50 سنة',
  menopause: 'انقطاع الطمث (توقف الدورة 12 شهراً متتالياً)',
  sleep_apnea: 'انقطاع النفس النومي',
  family_history_diabetes: 'تاريخ عائلي للإصابة بالسكري',
  family_history_crc: 'تاريخ عائلي لسرطان القولون أو الأورام الغدية',
  ibd: 'مرض التهاب الأمعاء المزمن',
  pcos: 'متلازمة تكيّس المبايض',
  prior_gestational_diabetes: 'سكري حمل سابق',
  prior_chest_radiation: 'علاج إشعاعي على الصدر قبل عمر 30 سنة',
};

/** Arabic for the composite facts, used when one gates a recommendation. */
/**
 * What a person must still tell us before a "may apply to you" card can be
 * settled, phrased as the form question rather than the internal fact key.
 * Every key any record lists in `requires` needs an entry here, or the raw
 * key leaks into the card text; a test enforces that.
 */
export const MISSING_FACT_LABEL: Record<string, string> = {
  cvd_risk_factor: 'عوامل خطر أمراض القلب والأوعية الدموية',
  hypertension: 'حالة ضغط الدم',
  bmi_overweight_or_obese: 'الطول والوزن',
  bmi_obese: 'الطول والوزن',
  bmi_under_20: 'الطول والوزن',
  bmi_high_child: 'الطول والوزن',
  bariatric_candidate: 'الطول والوزن',
  smoker_ever: 'تاريخ التدخين',
  smoker_current: 'تاريخ التدخين',
  smoker_20py_recent: 'عدد علب/سنة التدخين',
  increased_risk_hiv: 'عوامل خطر فيروس نقص المناعة',
  increased_risk_sti: 'عوامل خطر الأمراض المنقولة جنسيًا',
  increased_risk_tb: 'عوامل خطر السل',
  high_risk_preeclampsia: 'خطر مقدمات الارتعاج',
  family_history_breast_ovarian: 'التاريخ العائلي لسرطان الثدي/المبيض',
  increased_risk_breast_cancer: 'خطر الإصابة بسرطان الثدي',
  chronic_disease_any: 'الأمراض المزمنة',
  pcv_indication: 'الأمراض المزمنة',
  hepb_vaccine_indication: 'الأمراض المزمنة',
  immunocompromised: 'حالة المناعة',
  osteoporosis_risk_factor: 'عوامل خطر هشاشة العظام',
  diabetes_early_risk: 'عوامل خطر السكري',
  dyslipidemia_early_risk: 'عوامل خطر أمراض القلب',
  // Both of these are satisfied by more than one ticked factor, so they name
  // the group of questions rather than any single one of them.
  crc_high_risk: 'عوامل خطر سرطان القولون',
  high_risk_breast: 'عوامل خطر سرطان الثدي',
  ckd_risk_factor: 'عوامل خطر أمراض الكلى',
};

/**
 * What each composite is actually made of. The reason line names only these,
 * so a ticked factor is never credited with a risk it has nothing to do with:
 * without it, sickle-cell anaemia turns up as a reason to check your lipids.
 */
const COMPOSITE_COMPONENTS: Record<string, string[]> = {
  chronic_disease_any: CHRONIC_DISEASES,
  pcv_indication: PCV_CONDITIONS,
  hepb_vaccine_indication: ['diabetes', 'chronic_kidney_disease', 'chronic_liver_disease'],
  osteoporosis_risk_factor: OSTEOPOROSIS_RISKS,
  dyslipidemia_early_risk: LIPID_EARLY_RISKS,
  diabetes_early_risk: DIABETES_EARLY_RISKS,
  crc_high_risk: ['family_history_crc', 'ibd'],
  high_risk_breast: ['family_history_breast_ovarian', 'prior_chest_radiation'],
  ckd_risk_factor: CKD_RISKS,
};

/** Components that come from smoking or the BMI rather than a checkbox. */
const COMPOSITE_EXTRAS: Record<string, { fact: string; say: (bmi: number | null) => string }[]> = {
  osteoporosis_risk_factor: [
    { fact: 'smoker_ever', say: () => 'التدخين' },
    { fact: 'bmi_under_20', say: (b) => `مؤشر كتلة جسم منخفض (${b})` },
  ],
  dyslipidemia_early_risk: [
    { fact: 'smoker_current', say: () => 'التدخين' },
    { fact: 'bmi_obese', say: (b) => `السمنة (مؤشر كتلة الجسم ${b})` },
  ],
  ckd_risk_factor: [
    { fact: 'bmi_obese', say: (b) => `السمنة (مؤشر كتلة الجسم ${b})` },
  ],
};

const COMPOSITE_LABEL: Record<string, string> = {
  chronic_disease_any: 'مرض مزمن',
  pcv_indication: 'مرض مزمن يستوجب تطعيم المكورات الرئوية',
  hepb_vaccine_indication: 'حالة تستوجب تطعيم التهاب الكبد B',
  osteoporosis_risk_factor: 'عامل خطر لهشاشة العظام',
  dyslipidemia_early_risk: 'عامل خطر يستدعي فحص الدهون مبكرًا',
  diabetes_early_risk: 'عامل خطر يستدعي فحص السكري مبكرًا',
  crc_high_risk: 'عامل خطر لسرطان القولون',
  high_risk_breast: 'عامل خطر مرتفع لسرطان الثدي',
  ckd_risk_factor: 'عامل خطر لأمراض الكلى المزمنة',
  bariatric_candidate: 'مؤشر كتلة جسم يستوجب تقييمًا جراحيًا',
};

/**
 * Labelled facts the engine derives from a checkbox rather than asking for.
 * Naming one alongside the box the reader actually ticked makes a reason read
 * as two separate findings when it is really one restated, so they are left
 * out of the "factors behind this" list.
 */
/**
 * How to name a disqualifying condition in a "this reaches you because you do
 * not have it" line. RISK_LABEL names the box the reader ticks, which is the
 * wrong phrase under a negation: printing "لا يوجد لديك ارتفاع ضغط الدم" on a
 * card whose whole purpose is to look for it asserts the very thing being
 * screened for. What the record actually knows is that nobody has diagnosed
 * it yet, so that is what these say. Keys absent here fall back to RISK_LABEL.
 */
export const EXCLUDED_LABEL: Record<string, string> = {
  hypertension: 'تشخيص سابق بارتفاع ضغط الدم',
  diabetes: 'تشخيص سابق بالسكري',
  crc_high_risk: 'عامل خطر مرتفع لسرطان القولون',
  smoker_ever: 'تاريخ تدخين',
};

const DERIVED_SYNONYMS = new Set([
  'increased_risk_breast_cancer', // from family_history_breast_ovarian
  'increased_risk_hiv', 'increased_risk_sti', // both from increased_risk_sti_hiv
]);

const CVD_COMPONENT_LABELS = CVD_COMPONENTS.concat('smoker_current');

/**
 * Builds the "why does this apply to me?" lines, agreeing with the person's
 * gender and quoting their own numbers back to them. The recommendation text
 * itself is left untouched; it is the official USPSTF wording.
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
      case 'bariatric_candidate':
        reasons.push(
          bmi !== null && bmi >= 40
            ? `مؤشر كتلة جسمك ${bmi} يقع ضمن نطاق السمنة المفرطة (40 فأكثر)`
            : `مؤشر كتلة جسمك ${bmi} (35 فأكثر) مع مرض مصاحب`,
        );
        break;
      // Composite facts: name the ticked factors behind them, the way the
      // cardiovascular one does, so the reason is specific rather than generic.
      case 'chronic_disease_any':
      case 'pcv_indication':
      case 'hepb_vaccine_indication':
      case 'osteoporosis_risk_factor':
      case 'dyslipidemia_early_risk':
      case 'diabetes_early_risk':
      case 'crc_high_risk':
      case 'high_risk_breast':
      case 'ckd_risk_factor': {
        const behind = (COMPOSITE_COMPONENTS[key] ?? [])
          .filter((k) => facts.has(k) && !DERIVED_SYNONYMS.has(k))
          .map((k) => RISK_LABEL[k])
          .filter(Boolean);
        // Smoking and BMI qualify for some of these too, but neither is a
        // ticked box, so each is spelled out rather than looked up.
        for (const extra of COMPOSITE_EXTRAS[key] ?? []) {
          if (facts.has(extra.fact)) behind.push(extra.say(bmi));
        }
        reasons.push(
          behind.length > 0
            ? `${g('لديك', 'لديكِ')} ${COMPOSITE_LABEL[key]}: ${behind.join('، ')}`
            : `${g('لديك', 'لديكِ')} ${COMPOSITE_LABEL[key]}`,
        );
        break;
      }
      default:
        reasons.push(`${g('لديك', 'لديكِ')} ${COMPOSITE_LABEL[key] ?? RISK_LABEL[key] ?? key}`);
    }
  }

  // --- the exclusions the person satisfies ----------------------------
  for (const key of c.excludes) {
    if (facts.has(key)) continue;
    reasons.push(
      key === 'cvd_risk_factor'
        ? `لا توجد ${g('لديك', 'لديكِ')} عوامل خطر قلبية معروفة`
        : `لا يوجد ${g('لديك', 'لديكِ')} ${EXCLUDED_LABEL[key] ?? RISK_LABEL[key] ?? key}`,
    );
  }

  // --- the numbers worth showing --------------------------------------
  const bmiGated = c.requires.some((k) => k.startsWith('bmi_'));
  if (bmiGated && bmi !== null) {
    const cls = classifyBMI(bmi);
    const cut = age < 20 ? childBmi95(age, profile.gender) : null;
    measurements.push({
      label: 'مؤشر كتلة الجسم',
      value: `${bmi} (${cls.text})`,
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
    if (rec.disabled) continue; // "commented out" in recommendations.json
    if (rec.superseded_by) continue; // an MOH record covers this ground instead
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
    // then the local MOH pathway ahead of USPSTF
    const sa = SOURCE_RANK[a.source ?? 'USPSTF'] ?? 9;
    const sb = SOURCE_RANK[b.source ?? 'USPSTF'] ?? 9;
    if (sa !== sb) return sa - sb;
    const ga = GRADE_RANK[a.grade] ?? 9;
    const gb = GRADE_RANK[b.grade] ?? 9;
    if (ga !== gb) return ga - gb;
    return a.id - b.id; // stable, reproducible output
  });
}

/* ------------------------------------------------- which questions matter */

/**
 * Everything about a person's outcome that a reader would notice: which cards
 * they get, whether each one applies or only may apply, and what each one is
 * still waiting to be told.
 */
function outcomeSignature(matched: MatchedRecommendation[]): string {
  return matched
    .map((r) => `${r.id}:${r.eligibility}:${[...r.missingFacts].sort().join('|')}`)
    .sort()
    .join(',');
}

/**
 * Of `keys`, the risk factors whose answer would change what this person is
 * shown. Asking someone whether they have inflammatory bowel disease is only
 * worth their time if the answer moves something, and at 25 with a normal BMI
 * most of the list moves nothing.
 *
 * The question asked of each key is "would toggling this change the outcome",
 * so it holds in both directions: an unticked factor that would add, remove or
 * qualify a card is relevant, and so is a ticked one whose removal would undo
 * that. Change means any of the three things a reader can see, per
 * `outcomeSignature`: a card appearing, a card disappearing (an `excludes`
 * rule), or a card moving between "applies" and "may apply".
 *
 * Nothing here restates the eligibility rules. It asks the same engine the
 * real match uses, so a new record in recommendations.json starts surfacing
 * its own question with no change to this file or to the form.
 *
 * Returns an empty set for a profile with no birth date, since the matcher
 * cannot place such a person at all.
 */
export function relevantRiskFactors(
  recommendations: Recommendation[],
  profile: HealthProfile,
  keys: string[],
  today: Date = new Date(),
): Set<string> {
  const relevant = new Set<string>();
  if (!profile.birthDate) return relevant;

  const baseline = outcomeSignature(matchRecommendations(recommendations, profile, today));

  for (const key of keys) {
    const toggled = profile.riskFactors.includes(key)
      ? profile.riskFactors.filter((k) => k !== key)
      : [...profile.riskFactors, key];
    const probe = matchRecommendations(
      recommendations,
      { ...profile, riskFactors: toggled },
      today,
    );
    if (outcomeSignature(probe) !== baseline) relevant.add(key);
  }

  return relevant;
}

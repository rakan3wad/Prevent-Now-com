import React, { useState, useEffect, useMemo, useCallback } from 'react';
import "./Screening.css";
import '@fortawesome/fontawesome-free/css/all.css';
import ReactMarkdown from 'react-markdown';
import DatePicker from '../components/DatePicker';
import { supabase } from '../lib/supabase';
import { track } from '../utils/analytics';
import {
  matchRecommendations,
  calculateAge,
  calculateBMI,
  classifyBMI,
  classifyBmiMoh,
  MOH_BMI_BANDS,
  childBmi95,
  relevantRiskFactors,
  SOURCE_LABEL,
  type HealthProfile,
  type MatchedRecommendation,
  type Recommendation,
  type Gender,
  type SmokingStatus,
  type YesNo,
} from '../utils/recommendationEngine';

interface FormData {
  birthDate: Date | null;
  birthDateType: 'ميلادي' | 'هجري';
  gender: Gender;
  weight: string;
  height: string;
  isPregnant: YesNo;
  smokingStatus: SmokingStatus;
  packYears: string;
  yearsSinceQuit: string;
  riskFactors: string[];
}

/* These three are asked as existing diagnoses, not as "you may be at risk":
   under a heading that reads عوامل الخطر the bare condition name invites both
   readings, so each one says whose judgement it is. */
const CVD_RISK_OPTIONS = [
  { key: 'hypertension', label: 'ارتفاع ضغط الدم (مشخّص من طبيب)' },
  { key: 'diabetes', label: 'السكري (مشخّص من طبيب)' },
  { key: 'dyslipidemia', label: 'ارتفاع الكوليسترول (مشخّص من طبيب)' },
  { key: 'family_history_cvd', label: 'تاريخ عائلي للإصابة بأمراض القلب المبكرة' },
];

/* The HIV/STI exposure question used to sit at the top of this group. Every
   recommendation that read it has since been removed or withheld, so ticking
   it changed nothing at all, and it is not worth asking someone about their
   sexual history for an answer nothing acts on. `increased_risk_sti_hiv` and
   the facts it derives are still wired up in the engine: put the option back
   and the question works again. */
const OTHER_RISK_OPTIONS = [
  { key: 'family_history_diabetes', label: 'تاريخ عائلي للإصابة بالسكري' },
  { key: 'family_history_crc', label: 'تاريخ عائلي لسرطان القولون أو الأورام الغدية' },
  { key: 'ibd', label: 'مرض التهاب الأمعاء المزمن (كرون أو التهاب القولون التقرحي)' },
];

/** MOH: chronic conditions that drive the vaccination recommendations. */
const CHRONIC_DISEASE_OPTIONS = [
  { key: 'chronic_heart_disease', label: 'مرض قلب مزمن' },
  { key: 'chronic_lung_disease', label: 'مرض رئة مزمن (كالربو أو الانسداد الرئوي)' },
  { key: 'chronic_kidney_disease', label: 'مرض كلى مزمن أو غسيل كلوي' },
  { key: 'chronic_liver_disease', label: 'مرض كبد مزمن' },
  { key: 'immunocompromised', label: 'نقص أو كبت المناعة (مرض مناعي، أو أدوية مثبطة للمناعة مثل العلاج الكيميائي)' },
  { key: 'has_osteoporosis', label: 'تشخيص سابق بهشاشة العظام' },
];

/** MOH: the osteoporosis risk list, asked only from age 50. */
const OSTEOPOROSIS_RISK_OPTIONS = [
  { key: 'prior_fragility_fracture', label: 'كسر سابق غير ناتج عن حادث قوي' },
  { key: 'parental_hip_fracture', label: 'كسر في ورك أحد الوالدين' },
  { key: 'long_term_steroids', label: 'استخدام الكورتيزون أكثر من 3 أشهر بجرعة 5 ملغ فأكثر' },
  { key: 'sickle_cell', label: 'فقر الدم المنجلي' },
];

/** Asked only when BMI already puts the person in the obese range. */
const OBESITY_RISK_OPTIONS = [
  { key: 'sleep_apnea', label: 'انقطاع النفس النومي (شخير مع نعاس نهاري مفرط)' },
];

const FEMALE_RISK_OPTIONS = [
  { key: 'family_history_breast_ovarian', label: 'إصابة سابقة بسرطان الثدي، أو تاريخ عائلي لسرطان الثدي أو المبيض عند أقارب الدرجة الأولى أو الثانية' },
  { key: 'prior_chest_radiation', label: 'علاج إشعاعي على الصدر قبل عمر 30 سنة' },
  { key: 'pcos', label: 'متلازمة تكيّس المبايض' },
  { key: 'prior_gestational_diabetes', label: 'سكري حمل سابق' },
];

/** Osteoporosis risk that only applies to women, asked alongside the rest. */
const FEMALE_OSTEOPOROSIS_OPTIONS = [
  { key: 'early_menopause', label: 'انقطاع الطمث بين 40 و50 سنة' },
];

/**
 * MOH screens a woman under 65 once her periods have stopped. Asked from 40
 * to 65 only: below that it is rare, and from 65 age alone already qualifies
 * her, so the answer would change nothing.
 */
const MENOPAUSE_OPTION = {
  key: 'menopause',
  label: 'توقف الدورة الشهرية تماماً لمدة 12 شهراً متتالياً',
};

interface RiskGroup {
  title: string;
  options: { key: string; label: string }[];
  /** Shown in full even where the relevance filter would drop its questions. */
  alwaysAsk?: boolean;
}

/** Colour for a measurement the user should read at a glance. */
const TONE_STYLE: Record<string, string> = {
  ok: 'bg-green-500/15 border-green-400/30 text-green-200',
  warn: 'bg-amber-500/15 border-amber-400/30 text-amber-200',
  bad: 'bg-red-500/15 border-red-400/30 text-red-200',
};

/**
 * Booking happens in Sehhaty, the MOH patient app, so every card links there.
 * This is the App Store listing, which is where an iOS user needs to land;
 * Android users reaching it will have to search the Play Store themselves.
 */
const SEHHATY_APP_URL =
  'https://apps.apple.com/sa/app/%D8%B5%D8%AD%D8%AA%D9%8A-sehhaty/id1459266578';

const loadRecommendations = async (): Promise<Recommendation[]> => {
  const response = await fetch('/recommendations.json');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error('Unexpected recommendations payload');
  return data as Recommendation[];
};

/* Every screening starts from here. Nothing about a previous visit (on this
   browser or any other) is allowed to pre-fill it: the answers are health
   data, and a device that has never been used for a screening must show an
   empty form, not someone else's. */
const BLANK_FORM: FormData = {
  birthDate: null,
  birthDateType: 'ميلادي',
  gender: '',
  weight: '',
  height: '',
  isPregnant: '',
  smokingStatus: '',
  packYears: '',
  yearsSinceQuit: '',
  riskFactors: [],
};

const Screening = () => {
  const recommendationsRef = React.useRef<HTMLHeadingElement | null>(null);
  const [formData, setFormData] = useState<FormData>(BLANK_FORM);

  const [results, setResults] = useState<MatchedRecommendation[]>([]);
  /* Kept so that entering a height and weight from inside a result card can
     re-run the match without re-fetching or re-recording the submission. */
  const [catalogue, setCatalogue] = useState<Recommendation[] | null>(null);
  const [showRecommendations, setShowRecommendations] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const age = useMemo(
    () => (formData.birthDate ? calculateAge(formData.birthDate) : null),
    [formData.birthDate],
  );

  const bmi = useMemo(() => {
    const h = Number(formData.height);
    const w = Number(formData.weight);
    if (!h || !w) return null;
    return calculateBMI(w, h);
  }, [formData.height, formData.weight]);

  useEffect(() => {
    if (showRecommendations && recommendationsRef.current) {
      recommendationsRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [showRecommendations, results]);

  const resetScreening = useCallback(() => {
    setFormData(BLANK_FORM);
    setResults([]);
    setCatalogue(null);
    setShowRecommendations(false);
    setLoadError(null);
  }, []);

  /* A normal load already starts blank: component state is the only place
     answers live, and nothing is written to storage. The gap is the
     back/forward cache: returning to the page restores the whole live DOM and
     React tree, answers and result cards included, without ever re-mounting.
     `persisted` is true only on that restore path, so this clears it. */
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) resetScreening();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [resetScreening]);

  /**
   * Height and weight are required, not optional: without a BMI the engine
   * cannot settle any record gated on it, so those recommendations come back
   * as "we need more information" rather than as an answer. Asking up front
   * is better than showing someone a half-finished result.
   */
  const missingField = useMemo(() => {
    if (!formData.gender) return 'يرجى اختيار الجنس للحصول على توصيات دقيقة';
    if (!Number(formData.height)) return 'يرجى إدخال الطول: بعض التوصيات تعتمد على مؤشر كتلة الجسم';
    if (!Number(formData.weight)) return 'يرجى إدخال الوزن: بعض التوصيات تعتمد على مؤشر كتلة الجسم';
    return null;
  }, [formData.gender, formData.height, formData.weight]);

  const canSubmit = !!formData.birthDate && missingField === null;

  /** For under-20s the adult 25/30 cut-offs do not apply; show their own. */
  const childCut = useMemo(
    () => (age && age.years < 20 ? childBmi95(age.years, formData.gender) : null),
    [age, formData.gender],
  );

  const bmiTone = (value: number): 'ok' | 'warn' | 'bad' => {
    if (childCut !== null) return value >= childCut ? 'bad' : 'ok';
    if (value >= 30) return 'bad';
    if (value >= 25 || value < 18.5) return 'warn';
    return 'ok';
  };

  const isAdult = (age?.years ?? 0) >= 18;
  const isFemale = formData.gender === 'أنثى';
  const showPregnancyQuestion = isAdult && isFemale;
  /* Several USPSTF recommendations start at 13 (HIV, syphilis, hepatitis B,
     STI counselling). Asking their risk questions only from 18 would leave a
     14-year-old with cards asking for information the form never offers. */
  const showRiskSection = (age?.years ?? 0) >= 13 && !!formData.gender;

  /* MOH sections, each asked only of the people a rule can actually reach:
     vaccinations start at 18, the osteoporosis risk list at 50, and sleep
     apnoea only matters once BMI is in the obese range that can trigger a
     bariatric referral. */
  const showChronicDiseases = isAdult;
  /* Women are screened from 40 once a risk factor or menopause applies, so
     they must be asked ten years before men are. Hiding the list would drop
     their card silently rather than mark it conditional. */
  const showOsteoporosisRisks = (age?.years ?? 0) >= 50
    || (isFemale && (age?.years ?? 0) >= 40);
  const showMenopauseQuestion = isFemale
    && (age?.years ?? 0) >= 40 && (age?.years ?? 0) <= 65;
  const showObesityRisks = isAdult && bmi !== null && bmi >= 30;
  /* From 20 a woman is always asked the women's health questions, even when
     none of them would change her result today: the section vanishing for a
     normal BMI or from 40 reads as the form forgetting about her. */
  const alwaysAskWomensHealth = isFemale && (age?.years ?? 0) >= 20;

  /* Fetched while the form is still being filled, because the risk questions
     are chosen by asking the engine what each answer would change, and that
     needs the catalogue in hand before submit. */
  useEffect(() => {
    let cancelled = false;
    loadRecommendations()
      .then(recs => { if (!cancelled) setCatalogue(recs); })
      /* Deliberately silent for the user: without the catalogue the form
         simply asks everything, which is the safe direction. Submit fetches
         again and reports the failure there, where it does block a result. */
      .catch(error => console.error('Could not preload the recommendations:', error));
    return () => { cancelled = true; };
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const toggleRiskFactor = (key: string) => {
    setFormData(prev => ({
      ...prev,
      riskFactors: prev.riskFactors.includes(key)
        ? prev.riskFactors.filter(k => k !== key)
        : [...prev.riskFactors, key],
    }));
  };

  const buildProfile = useCallback((): HealthProfile => ({
    birthDate: formData.birthDate,
    gender: formData.gender,
    heightCm: formData.height ? Number(formData.height) : null,
    weightKg: formData.weight ? Number(formData.weight) : null,
    isPregnant: showPregnancyQuestion ? formData.isPregnant : 'لا',
    smokingStatus: showRiskSection ? formData.smokingStatus : 'لا',
    packYears: formData.packYears ? Number(formData.packYears) : null,
    yearsSinceQuit: formData.yearsSinceQuit ? Number(formData.yearsSinceQuit) : null,
    riskFactors: formData.riskFactors,
    // Below 13 the risk section is not rendered at all, so those answers are
    // genuinely unknown rather than "no".
    riskFactorsAnswered: showRiskSection,
  }), [formData, showPregnancyQuestion, showRiskSection]);

  /**
   * The risk questions, narrowed to the ones whose answer would change what
   * this person is shown. At 25 with a normal BMI most of the list decides
   * nothing, and a question that decides nothing is only a longer form.
   *
   * The groups above still say who it is appropriate to ask; this says which
   * of those questions is worth their time. Both have to agree before a
   * checkbox appears.
   */
  const riskGroups = useMemo((): RiskGroup[] => [
    { title: 'أمراض القلب والأوعية الدموية', options: CVD_RISK_OPTIONS },
    ...(showChronicDiseases ? [{ title: 'الأمراض المزمنة', options: CHRONIC_DISEASE_OPTIONS }] : []),
    { title: 'عوامل خطر أخرى', options: OTHER_RISK_OPTIONS },
    ...(showObesityRisks ? [{ title: 'مرتبط بالوزن', options: OBESITY_RISK_OPTIONS }] : []),
    ...(showOsteoporosisRisks ? [{
      title: 'عوامل خطر هشاشة العظام',
      options: isFemale
        ? [
          ...OSTEOPOROSIS_RISK_OPTIONS,
          ...FEMALE_OSTEOPOROSIS_OPTIONS,
          ...(showMenopauseQuestion ? [MENOPAUSE_OPTION] : []),
        ]
        : OSTEOPOROSIS_RISK_OPTIONS,
    }] : []),
    ...(isFemale ? [{
      title: 'صحة المرأة',
      options: FEMALE_RISK_OPTIONS,
      alwaysAsk: alwaysAskWomensHealth,
    }] : []),
  ], [showChronicDiseases, showObesityRisks, showOsteoporosisRisks, showMenopauseQuestion, isFemale, alwaysAskWomensHealth]);

  /* null means "we cannot tell yet", which shows every question rather than
     shortening a medical questionnaire on the strength of a failed fetch. */
  const relevantKeys = useMemo(() => {
    if (!catalogue || !showRiskSection) return null;
    const offered = riskGroups.flatMap(group => group.options.map(opt => opt.key));
    return relevantRiskFactors(catalogue, buildProfile(), offered);
  }, [catalogue, showRiskSection, riskGroups, buildProfile]);

  const visibleRiskGroups = useMemo(() => riskGroups
    .map(group => ({
      ...group,
      /* An answer already given stays on screen whatever the engine says: a
         checkbox that disappears when ticked cannot be undone. */
      options: group.options.filter(opt =>
        group.alwaysAsk
        || relevantKeys === null
        || relevantKeys.has(opt.key)
        || formData.riskFactors.includes(opt.key)),
    }))
    .filter(group => group.options.length > 0),
  [riskGroups, relevantKeys, formData.riskFactors]);

  /* Height and weight can also be entered from inside the BMI result card, so
     the list is re-matched when they change. Deliberately does not re-record
     the submission or fire analytics again: this is the same screening, not a
     new one. */
  useEffect(() => {
    if (!showRecommendations || !catalogue) return;
    setResults(matchRecommendations(catalogue, buildProfile()));
  }, [showRecommendations, catalogue, buildProfile]);

  const storeSubmission = async (profile: HealthProfile, matched: MatchedRecommendation[]) => {
    const insert = supabase.from('screening_submissions').insert([{
      birth_date: formData.birthDate,
      birth_date_type: formData.birthDateType,
      gender: formData.gender,
      weight: formData.weight ? parseFloat(formData.weight) : null,
      height: formData.height ? parseFloat(formData.height) : null,
      bmi,
      is_pregnant: profile.isPregnant === 'نعم',
      smoking_status: formData.smokingStatus,
      pack_years: formData.packYears ? parseFloat(formData.packYears) : null,
      years_since_quit: formData.yearsSinceQuit ? parseFloat(formData.yearsSinceQuit) : null,
      risk_factors: formData.riskFactors,
      recommendations: matched.map(rec => ({
        id: rec.id,
        population: rec.population,
        grade: rec.grade,
        url: rec.url,
        eligibility: rec.eligibility,
        missing_facts: rec.missingFacts,
      })),
    }]);

    // Never let analytics storage delay or block the user's result.
    const timeout = new Promise<void>(resolve => setTimeout(resolve, 3000));
    await Promise.race([
      insert.then(({ error }: { error: unknown }) => {
        if (error) console.error('Error storing data:', error);
      }),
      timeout,
    ]).catch(err => console.error('Failed to store data:', err));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    track('screening_click');

    setIsLoading(true);
    setLoadError(null);
    setShowRecommendations(false);

    try {
      // Normally already in hand from the preload; re-fetched only if that failed.
      const recommendations = catalogue ?? await loadRecommendations();
      setCatalogue(recommendations);
      const profile = buildProfile();
      const matched = matchRecommendations(recommendations, profile);

      setResults(matched);
      setShowRecommendations(true);
      void storeSubmission(profile, matched);
    } catch (error) {
      console.error('Could not produce recommendations:', error);
      // Showing an unfiltered or partly-filtered list would be worse than
      // showing nothing, so fail closed and ask the user to retry.
      setResults([]);
      setShowRecommendations(false);
      setLoadError('تعذّر تحميل التوصيات. يرجى التحقق من الاتصال والمحاولة مرة أخرى.');
    } finally {
      setIsLoading(false);
    }
  };

  /* Only definite matches are shown. The engine still reports "conditional"
     for a recommendation gated on a fact the user never supplied, but a maybe
     is not worth putting in front of someone, so those are filtered out. */
  const eligible = results.filter(r => r.eligibility === 'eligible');

  const inputClass = 'w-full p-2 rounded-lg bg-white/10 text-white border border-white/10 focus:outline-none focus:ring-2 focus:ring-teal-400';


  /** The BMI card's panel: the reader's own number, or the inputs to get it. */
  const renderBmiPanel = () => {
    const band = bmi !== null ? classifyBmiMoh(bmi) : null;
    return (
      <div className="bg-white/5 rounded-lg p-4 space-y-4">
        {bmi !== null && band ? (
          <div className={`rounded-lg border px-4 py-3 ${TONE_STYLE[band.tone]}`}>
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <span className="text-sm opacity-80">مؤشر كتلة جسمك</span>
              <span className="text-3xl font-bold">{bmi.toFixed(1)}</span>
            </div>
            <div className="text-base font-bold mt-1">{band.label}</div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-amber-100 text-sm">
              أدخل طولك ووزنك لحساب مؤشر كتلة جسمك ومعرفة تصنيفك.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-white text-sm mb-1">الطول (سم)</label>
                <input
                  type="number" name="height" value={formData.height}
                  onChange={handleInputChange} className={inputClass}
                  placeholder="170" min="0"
                />
              </div>
              <div>
                <label className="block text-white text-sm mb-1">الوزن (كجم)</label>
                <input
                  type="number" name="weight" value={formData.weight}
                  onChange={handleInputChange} className={inputClass}
                  placeholder="70" min="0"
                />
              </div>
            </div>
          </div>
        )}

        <ul className="space-y-1">
          {MOH_BMI_BANDS.map(b => {
            const current = bmi !== null && bmi >= b.min && (b.max === null || bmi < b.max);
            return (
              <li
                key={b.label}
                className={`flex justify-between gap-3 text-sm rounded px-3 py-1.5 ${
                  current ? 'bg-white/15 text-white font-bold' : 'text-gray-300'
                }`}
              >
                <span>{b.label}</span>
                <span className="opacity-80">{b.range}</span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  const renderCard = (rec: MatchedRecommendation) => (
    <article
      key={rec.id}
      className="bg-white/10 p-6 md:p-8 rounded-xl border border-teal-500/30 hover:border-teal-500/50 transition-colors"
    >
      <div className="flex flex-col gap-5">
        {/* Title: the service itself, not the third-person population string */}
        <h3 className="text-xl font-bold text-white">{rec.service ?? rec.population}</h3>

        {rec.frequency && (
          <p className="text-teal-100/90 text-sm flex gap-2">
            <i className="fas fa-rotate text-teal-400 mt-1 shrink-0 text-xs"></i>
            <span><span className="font-bold">التكرار:</span> {rec.frequency}</span>
          </p>
        )}

        {rec.widget === 'bmi' && renderBmiPanel()}

        {/* The person's own numbers that triggered this */}
        {rec.measurements.length > 0 && (
          <div className="flex flex-wrap gap-3">
            {rec.measurements.map(m => (
              <div key={m.label} className={`rounded-lg border px-4 py-2 ${TONE_STYLE[m.tone]}`}>
                <div className="text-xs opacity-80">{m.label}</div>
                <div className="text-lg font-bold">{m.value}</div>
                {m.hint && <div className="text-xs opacity-70 mt-0.5">{m.hint}</div>}
              </div>
            ))}
          </div>
        )}

        {/* Why it reached this particular person */}
        {rec.reasons.length > 0 && (
          <div className="bg-white/5 rounded-lg p-4">
            <h4 className="text-teal-300 text-sm font-bold mb-2">لماذا تظهر لك هذه التوصية؟</h4>
            <ul className="space-y-1.5">
              {rec.reasons.map((r, i) => (
                <li key={i} className="text-gray-100 text-sm flex gap-2">
                  <i className="fas fa-check text-teal-400 mt-1 shrink-0 text-xs"></i>
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {rec.action && (
          <p className="text-white font-medium flex gap-2">
            <i className="fas fa-stethoscope text-teal-400 mt-1 shrink-0 text-sm"></i>
            <span>{rec.action}</span>
          </p>
        )}

        {/* The card's call to action: book this screening in Sehhaty. */}
        <a
          href={SEHHATY_APP_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => track('book_appointment', { recommendation_id: rec.id })}
          className="self-start bg-teal-500 hover:bg-teal-600 text-white font-bold px-5 py-2.5 rounded-lg transition-colors duration-200 flex items-center gap-2"
        >
          <i className="fas fa-calendar-check"></i>
          حجز موعد
        </a>

        {/* The official wording, kept verbatim but out of the way */}
        <details className="group">
          <summary className="cursor-pointer text-teal-400 hover:text-teal-300 text-sm select-none">
            <i className="fas fa-chevron-left me-2 transition-transform group-open:-rotate-90"></i>
            النص الرسمي للتوصية
          </summary>
          <div className="mt-3 pt-3 border-t border-white/10">
            <p className="text-gray-400 text-xs mb-2">الفئة المستهدفة: {rec.population}</p>
            <ReactMarkdown className="markdown-content text-gray-200 text-sm">
              {rec.recommendation}
            </ReactMarkdown>
          </div>
        </details>

        {rec.url ? (
          <a
            href={rec.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => track('open_source', { recommendation_id: rec.id })}
            className="text-teal-400 hover:text-teal-300 transition-colors text-sm flex items-center gap-2 self-start bg-white/5 px-4 py-2 rounded-lg"
          >
            <i className="fas fa-external-link-alt"></i>
            المصدر: {SOURCE_LABEL[rec.source ?? 'USPSTF']}
          </a>
        ) : (
          /* Some MOH records cite an internal guide with no public page, so
             there is no link to give. */
          <p className="text-gray-300 text-sm flex items-center gap-2 self-start bg-white/5 px-4 py-2 rounded-lg">
            <i className="fas fa-book-medical text-teal-400"></i>
            المصدر: {SOURCE_LABEL[rec.source ?? 'USPSTF']}
          </p>
        )}
      </div>
    </article>
  );

  const renderCheckboxGroup = (
    title: string,
    options: { key: string; label: string }[],
  ) => (
    <div className="mb-4" key={title}>
      <label className="block text-white mb-2">{title}</label>
      <div className="space-y-2">
        {options.map(opt => (
          <label
            key={opt.key}
            className="flex items-center gap-3 bg-white/5 hover:bg-white/10 rounded-lg px-3 py-2 cursor-pointer transition-colors"
          >
            <input
              type="checkbox"
              checked={formData.riskFactors.includes(opt.key)}
              onChange={() => toggleRiskFactor(opt.key)}
              className="w-4 h-4 accent-teal-400 shrink-0"
            />
            <span className="text-white text-sm">{opt.label}</span>
          </label>
        ))}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-700 via-purple-800 to-teal-900 relative">
      {isLoading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-60">
          <div className="flex flex-col items-center">
            <div className="animate-spin rounded-full h-16 w-16 border-t-4 border-b-4 border-teal-400"></div>
            <div className="mt-4 text-white text-xl font-bold">جاري التحميل...</div>
          </div>
        </div>
      )}

      <div className="flex justify-between items-center p-4">
        <div className="flex gap-4">
          <button
            type="button"
            onClick={() => window.location.href = '/contact'}
            className="bg-white text-purple-700 font-bold py-2 px-4 rounded-lg shadow-md hover:bg-gray-100 transition-colors duration-200 flex items-center"
          >
            <i className="fas fa-envelope me-2"></i>
            تواصل معنا
          </button>
          <button
            type="button"
            onClick={() => window.location.href = '/'}
            className="bg-white text-purple-700 font-bold py-2 px-4 rounded-lg shadow-md hover:bg-gray-100 transition-colors duration-200 flex items-center"
          >
            <i className="fas fa-home me-2"></i>
            الصفحة الرئيسية
          </button>
        </div>
      </div>

      <div className="container mx-auto px-4 md:px-8 lg:px-32 xl:px-64 py-8">
        {/* autoComplete="off" throughout: a browser profile synced to a new
            phone or laptop carries saved form values with it, which is the one
            way a "fresh" device could arrive pre-filled. */}
        <form onSubmit={handleSubmit} className="max-w-2xl mx-auto space-y-8" autoComplete="off">
          {/* Basic info */}
          <div className="space-y-4">
            <h2 className="text-2xl text-white font-bold mb-4">المعلومات الأساسية</h2>

            <div>
              <label className="block text-white mb-2">تاريخ الميلاد</label>
              <DatePicker
                value={formData.birthDate}
                onChange={(date) => setFormData(prev => ({ ...prev, birthDate: date }))}
                calendarType={formData.birthDateType}
                onCalendarTypeChange={(type) => setFormData(prev => ({ ...prev, birthDateType: type }))}
              />
              {age && (
                <div className="mt-2 text-teal-300">
                  العمر: {age.years} سنة و {age.months} شهر و {age.days} يوم
                </div>
              )}
            </div>

            <div className="mb-4">
              <label className="block text-white mb-2">الجنس</label>
              <select name="gender" value={formData.gender} onChange={handleInputChange} className={inputClass} autoComplete="off">
                <option value="">اختر</option>
                <option value="ذكر">ذكر</option>
                <option value="أنثى">أنثى</option>
              </select>
            </div>

            <div>
              <label className="block text-white mb-2">الطول (سم)</label>
              <input type="number" name="height" value={formData.height} onChange={handleInputChange}
                className={inputClass} placeholder="170" min="0" autoComplete="off" />
            </div>

            <div>
              <label className="block text-white mb-2">الوزن (كجم)</label>
              <input type="number" name="weight" value={formData.weight} onChange={handleInputChange}
                className={inputClass} placeholder="70" min="0" autoComplete="off" />
              {bmi === null && (formData.height || formData.weight) && (
                <p className="mt-2 text-gray-300 text-sm">
                  أدخل الطول والوزن معًا لحساب مؤشر كتلة الجسم، فبعض التوصيات تعتمد عليه.
                </p>
              )}
              {bmi !== null && (
                <div className={`mt-3 rounded-lg border px-4 py-3 ${TONE_STYLE[bmiTone(bmi)]}`}>
                  <div className="flex items-baseline justify-between gap-3 flex-wrap">
                    <span className="text-sm opacity-80">مؤشر كتلة الجسم</span>
                    <span className="text-2xl font-bold">{bmi.toFixed(1)}</span>
                  </div>
                  <div className="text-sm font-medium mt-1">{classifyBMI(bmi).text}</div>
                  {childCut !== null && (
                    <div className="text-xs opacity-75 mt-1">
                      الشريحة المئوية 95 لعمر {age?.years} سنة: {childCut}
                      {bmi >= childCut ? '، نتيجتك عند أو فوق هذا الحد' : '، نتيجتك دون هذا الحد'}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Adult questions */}
          {showRiskSection && (
            <div className="space-y-4">
              <h2 className="text-2xl text-white font-bold mb-4">بيانات إضافية</h2>

              <div className="mb-4">
                <label className="block text-white mb-2">هل تدخن؟</label>
                <select name="smokingStatus" value={formData.smokingStatus} onChange={handleInputChange} className={inputClass} autoComplete="off">
                  <option value="">اختر</option>
                  <option value="نعم">نعم، مدخن حاليًا</option>
                  <option value="سابقاً">سابقاً، وقد أقلعت</option>
                  <option value="لا">لا، لم أدخن مطلقًا</option>
                </select>
              </div>

              {(formData.smokingStatus === 'نعم' || formData.smokingStatus === 'سابقاً') && (
                <div>
                  <label className="block text-white mb-2">
                    عدد سنوات التدخين × عدد العلب يوميًا (علبة/سنة)
                  </label>
                  <input type="number" name="packYears" value={formData.packYears} onChange={handleInputChange}
                    className={inputClass} placeholder="مثال: 20" min="0" autoComplete="off" />
                </div>
              )}

              {formData.smokingStatus === 'سابقاً' && (
                <div>
                  <label className="block text-white mb-2">كم سنة مضت منذ الإقلاع؟</label>
                  <input type="number" name="yearsSinceQuit" value={formData.yearsSinceQuit} onChange={handleInputChange}
                    className={inputClass} placeholder="مثال: 8" min="0" autoComplete="off" />
                </div>
              )}


              {showPregnancyQuestion && (
                <div className="mb-4">
                  <label className="block text-white mb-2">هل أنتِ حامل؟</label>
                  <select name="isPregnant" value={formData.isPregnant} onChange={handleInputChange} className={inputClass} autoComplete="off">
                    <option value="">اختر</option>
                    <option value="نعم">نعم</option>
                    <option value="لا">لا</option>
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Risk factors */}
          {showRiskSection && visibleRiskGroups.length > 0 && (
            <div className="space-y-4">
              <h2 className="text-2xl text-white font-bold mb-1">عوامل الخطر</h2>
              <p className="text-gray-300 text-sm mb-4">
                اختر ما ينطبق عليك. هذه الإجابات تحدد أي التوصيات تنطبق عليك فعليًا.
              </p>
              {visibleRiskGroups.map(group => renderCheckboxGroup(group.title, group.options))}
            </div>
          )}

          {/* Submit */}
          <div className="flex flex-col items-center mt-8 gap-3">
            <button
              disabled={isLoading || !canSubmit}
              className={`bg-teal-500 hover:bg-teal-600 text-white font-bold py-3 px-8 rounded-lg text-lg transition-colors duration-200 ${
                (isLoading || !canSubmit) ? 'opacity-50 cursor-not-allowed' : ''
              }`}
            >
              {isLoading ? 'جاري التحميل...' : 'فحص'}
            </button>
            {/* Named one at a time, in form order, so the reader is sent to a
                single field rather than handed a list to cross-reference. */}
            {formData.birthDate && missingField && (
              <p className="text-amber-200 text-sm">{missingField}</p>
            )}
            {loadError && <p className="text-red-300 text-sm">{loadError}</p>}
          </div>

          {/* Results */}
          {showRecommendations && (
            <div className="mt-8 mx-auto max-w-4xl px-4">
              <h2 ref={recommendationsRef} className="text-3xl text-white font-bold mb-8 text-center">
                التوصيات المناسبة لك
              </h2>

              {eligible.length === 0 ? (
                <div className="text-center text-white bg-white/10 p-8 rounded-lg">
                  <i className="fas fa-info-circle text-4xl mb-4 text-teal-300"></i>
                  <p className="text-xl">لم نجد توصيات تنطبق على معلوماتك الحالية</p>
                  <p className="text-gray-300 mt-2">يرجى التأكد من إدخال جميع المعلومات المطلوبة بشكل صحيح</p>
                </div>
              ) : (
                <section className="space-y-6">
                  <h3 className="text-xl text-teal-300 font-bold">
                    تنطبق عليك ({eligible.length})
                  </h3>
                  {eligible.map(renderCard)}
                </section>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

export default Screening;

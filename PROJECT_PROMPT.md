# ابدأ الوقاية (Start Preventing) — Project Specification as a Prompt

This document describes the entire project in enough detail to rebuild it from
scratch. Read it as a single, long build prompt: everything below is a
requirement, not a suggestion. Wording of the user-facing strings is Arabic and
deliberate — copy it verbatim unless a section says otherwise.

---

## 1. What you are building

A single-page Arabic web app that turns preventive-service recommendations into a
personalised list for one person.

**The dataset is drawn from exactly two sources, and nothing else:**

1. **وزارة الصحة السعودية (Saudi Ministry of Health)** — national preventive
   programmes and published MOH guidance. This is the *primary* source: it is
   the guidance that actually governs care in the reader's country.
2. **USPSTF — Grade A recommendations only.** Grades B, C, D and I are **out of
   scope** and must not appear in the dataset. Grade A is "recommends the
   service; there is high certainty that the net benefit is substantial", and
   restricting to it means every card the app shows is a settled, high-certainty
   recommendation rather than a judgement call the reader has to weigh.

Anything from any other body (ACS, AHA, WHO, NICE, …) does not belong in this
app, however sensible it looks.

The user enters a small health profile — birth date, sex, height, weight,
pregnancy, smoking history, and a handful of risk factors. On submit, the app
matches that profile against the curated dataset and renders two groups of cards:

1. **تنطبق عليك** — recommendations that definitely apply, each explaining *why*
   it reached this specific person, quoting their own numbers back to them.
2. **قد تنطبق عليك** — recommendations that hinge on a fact the user has not
   supplied yet, naming exactly which fact is missing.

It is a health-awareness tool, not a diagnostic one. Every results view carries
the disclaimer that it does not replace consulting a physician.

### Non-negotiable product principles

- **Arabic-first, RTL-native.** `<html lang="ar" dir="rtl">`. Direction is set
  once on the document; component CSS must not fight it with `!important`.
- **Address the reader personally.** A card is titled with the *service*
  ("فحص ارتفاع ضغط الدم"), never with the raw third-person population string
  from the source guideline. Explanations agree with the reader's gender and
  quote their own age and BMI back to them. The official source text is
  preserved verbatim, but tucked inside a collapsed `<details>` block.
- **Two sources, MOH first.** Every record declares which body it came from.
  Where MOH and USPSTF Grade A cover the same ground, the MOH version wins and
  the USPSTF one is suppressed — see `topic` de-duplication in §4. The reader
  is in Saudi Arabia; the national programme is what they can actually walk into
  a clinic and ask for.
- **Never state an unverified number.** Every age band, interval and cut-off in
  the dataset must be traceable to a line in the cited source document. A
  plausible-sounding cut-off nobody checked is a defect, not a placeholder.
- **Never guess eligibility from prose.** Every eligibility rule lives in a
  machine-readable `criteria` block in the dataset. No code parses Arabic text
  to infer who a recommendation is for.
- **Fail closed.** If the dataset cannot be loaded, show an error and no
  recommendations. A partly-filtered list is worse than an empty one.
- **Unknown ≠ no.** A fact the user was never asked about is `unknown` and makes
  a recommendation *conditional*. A fact the user answered "no" to disqualifies
  it. These two must never be conflated.
- **Analytics and storage must never block or delay the user's result.**

---

## 2. Stack and tooling

| Concern | Choice |
| --- | --- |
| Build | Vite 5, `@vitejs/plugin-react` |
| Language | TypeScript 5.5, strict, React 18.3 |
| Routing | `react-router-dom` v7, `BrowserRouter` |
| Styling | Tailwind CSS 3.4 + PostCSS + Autoprefixer, plus two hand-written CSS files |
| Icons | `lucide-react` (home page cards) and Font Awesome Free classes (`fas fa-*`) inside the screening/contact pages |
| Markdown | `react-markdown` for the official recommendation text |
| Hijri dates | `moment-hijri` (with a local `src/types/moment-hijri.d.ts` shim) |
| Backend | Supabase (`@supabase/supabase-js`) — anonymous inserts only |
| Analytics | Umami cloud, deferred CDN script |
| Font | Tajawal from Google Fonts, imported in `src/index.css` |
| Tests | Node's built-in test runner over TypeScript, no test framework |

`package.json` scripts:

```json
{
  "dev": "vite",
  "build": "vite build",
  "test": "node --experimental-strip-types --test src/utils/*.test.ts",
  "typecheck": "tsc --noEmit -p tsconfig.app.json",
  "lint": "eslint .",
  "preview": "vite preview"
}
```

Vite config specifics: dev server on **port 6001**, HMR overlay on,
`optimizeDeps.exclude: ['lucide-react']`, and
`build.commonjsOptions.transformMixedEsModules: true` (needed by `moment-hijri`).

---

## 3. File layout

```
index.html                  RTL shell, Arabic title, Umami script tag
public/recommendations.json ← THE LIVE DATASET (fetched at runtime)
src/
  main.tsx                  createRoot + StrictMode + BrowserRouter
  App.tsx                   Home page + route table
  index.css                 Tajawal import, Tailwind layers, animations, RTL rules
  pages/
    Screening.tsx           the whole screening form + results (main screen)
    Screening.css           RTL/markdown/date-picker overrides
    Contact.tsx             email + message form
  components/
    DatePicker.tsx          Gregorian/Hijri three-dropdown birth-date picker
  utils/
    recommendationEngine.ts      pure matching engine (no React, no DOM)
    recommendationEngine.test.ts engine tests + dataset validation (see §11)
    analytics.ts                 Umami wrapper that swallows all failures
    translations.ts              UNUSED legacy EN→AR phrase map (dead code)
  lib/
    supabase.ts             Supabase client with an offline mock fallback
  types/moment-hijri.d.ts
supabase/migrations/20250125_create_screening_submissions.sql
```

**Trap to avoid:** three stale copies of the dataset exist at
`recommendations.json`, `src/recommendations.json`, and
`src/pages/recommendations.json`. They hold the old 50-record USPSTF-all-grades
list with **no `criteria` blocks**, so they are dead weight and would silently
produce zero matches if wired up — and worse, they now carry Grade B and C
records this project no longer ships. The app fetches `/recommendations.json`,
which resolves to `public/recommendations.json`. Treat `public/` as the only
source of truth, and delete the copies.

---

## 4. The dataset: `public/recommendations.json`

An array of records from **two sources and no others**. Every record declares its
origin in a `source` field:

| `source` | Body | Admission rule |
| --- | --- | --- |
| `moh` | وزارة الصحة السعودية | Published in an official MOH guideline, national screening/immunisation programme, or MOH clinical guidance |
| `uspstf_a` | USPSTF | **Grade A only.** A record with grade B, C, D or I is a bug, not a judgement call |

### 4.1 The USPSTF Grade A set

Filtering the previous 50-record dataset to Grade A leaves exactly **12**
records. These are the complete USPSTF half of the dataset — do not add to it:

| id | service | band | notes |
| --- | --- | --- | --- |
| 6 | العلاج الوقائي قبل التعرض لفيروس نقص المناعة (PrEP) | 13+ | requires `increased_risk_hiv` |
| 7 | مكمل حمض الفوليك | ♀ 15–49 | |
| 13 | فحص الزهري | 13+ | requires `increased_risk_sti`; topic `syphilis` |
| 26 | فحص سرطان القولون والمستقيم | 50–75 | topic `colorectal` |
| 29 | فحص ارتفاع ضغط الدم | 18+ | topic `blood_pressure` |
| 31 | فحص استخدام التبغ والمساعدة على الإقلاع | 18+ | topic `tobacco` |
| 44 | فحص التهاب الكبد B أثناء الحمل | ♀ حامل 15–49 | topic `hepatitis_b` |
| 45 | فحص فيروس نقص المناعة أثناء الحمل | ♀ حامل 15–49 | |
| 48 | مرهم العين الوقائي لحديثي الولادة | 0 | |
| 52 | فحص الزهري أثناء الحمل | ♀ حامل 15–49 | topic `syphilis` |
| 53 | فحص سرطان عنق الرحم | ♀ 21–65 | topic `cervical` |
| 61 | تحليل فصيلة الدم والعامل الرايزيسي (Rh) | ♀ حامل 15–49 | |

**Consequence to design around:** across all 12, `requires` uses only two facts —
`increased_risk_hiv` and `increased_risk_sti`. Everything the engine derives
about BMI, smoking and cardiovascular risk (lung CT, AAA, obesity interventions,
depression, BRCA, aspirin in pregnancy — all Grade B) is gone with the filter.
Those derivations stay in the code **only because MOH records use them**; if an
MOH record does not consume a derived fact, delete the derivation rather than
leaving dead machinery behind. §4.3 flags which facts survive.

### 4.2 The MOH set — sourcing rule and candidate list

Every MOH record must cite a specific published page or document in
`url`, and its `criteria.note` must name the clause the band came from.
The starting points:

- moh.gov.sa → الخدمات الصحية / البرامج والمبادرات
- The national immunisation schedule (جدول التطعيمات الأساسي)
- The premarital screening programme (الفحص الطبي قبل الزواج)
- Early-detection programmes (الكشف المبكر عن سرطان الثدي / القولون)
- Sehhaty / the periodic health examination (الفحص الدوري)

**Candidate list.** These are the MOH programmes the app should cover. Every age
band, interval and cut-off below is a **placeholder pending verification** —
open the cited MOH source and replace it before shipping. Do not ship a number
from this table on its authority.

| # | service (card title) | Who, roughly | Gate | Verify |
| --- | --- | --- | --- | --- |
| M1 | الفحص الطبي قبل الزواج | adults intending marriage | `planning_marriage` | ✅ mandatory nationally — confirm the tested conditions (الثلاسيميا، فقر الدم المنجلي، وأمراض معدية) |
| M2 | برنامج التطعيمات الوطني للأطفال | 0–18 | — | ⚠️ full schedule + ages from the MOH immunisation table |
| M3 | فحص حديثي الولادة | 0 | — | ⚠️ which conditions the newborn screening panel covers |
| M4 | لقاح الإنفلونزا الموسمي | annual; priority groups | `chronic_disease_any` \| age \| pregnancy | ⚠️ MOH priority-group definition |
| M5 | لقاحات الحج والعمرة | intending pilgrims | `planning_hajj_umrah` | ⚠️ current required vaccines + timing |
| M6 | الكشف المبكر عن سرطان الثدي (الماموغرام) | women, mid-life onward | — | ⚠️ **start age and interval** — MOH's programme differs from USPSTF; USPSTF mammography is Grade B and therefore absent, so this record is the only breast-cancer card |
| M7 | الكشف المبكر عن سرطان القولون والمستقيم | adults | — | ⚠️ start age — topic `colorectal`, competes with USPSTF #26 (50–75) |
| M8 | فحص السكري من النوع الثاني | adults, earlier with risk factors | `bmi_overweight_or_obese`, `family_history_diabetes` | ⚠️ start age and the risk-factor trigger |
| M9 | فحص الدهون في الدم | adults | — | ⚠️ start age and interval |
| M10 | قياس ضغط الدم | adults | — | ⚠️ topic `blood_pressure`, competes with USPSTF #29 (18+) |
| M11 | عيادات مكافحة التدخين | smokers | `smoker_ever` | ⚠️ topic `tobacco`, competes with USPSTF #31 |
| M12 | الرعاية الصحية أثناء الحمل (الفحص الدوري للحوامل) | pregnant women | `pregnancy: only` | ⚠️ visit schedule and included tests |
| M13 | فحص هشاشة العظام | postmenopausal women | `postmenopausal` | ⚠️ whether MOH publishes a screening age at all — **drop the record if it does not** |
| M14 | النشاط البدني والغذاء الصحي | everyone | — | ⚠️ the MOH activity/dietary targets to quote in `action` |

A candidate whose MOH source cannot be found is **dropped**, not softened into a
vaguely-worded card. Fourteen honest records beat twenty invented ones.

### 4.3 Record schema

```jsonc
{
  "id": 26,
  "created_at": "2024-12-28 15:04:59.969456",
  "updated_at": "2024-12-28 15:04:59.969464",

  // Which body this came from. Drives nothing in matching; drives the
  // source line inside the collapsed section and the MOH-first sort.
  "source": "uspstf_a",            // "moh" | "uspstf_a"

  // Official population string, third person, Arabic. Shown only inside the
  // collapsed "official text" section — never as a card title.
  "population": "البالغون ممن هم في سن 50 إلى 75 عامًا",

  // Official recommendation body, Arabic, Markdown. Rendered verbatim.
  "recommendation": "**التوصية الطبية:** ...",

  // "A" on every uspstf_a record (a data-validation handle — the test suite
  // asserts it). null on moh records: MOH does not grade its guidance, and
  // nothing in the UI displays this field.
  "grade": "A",

  "url": "https://www.uspreventiveservicestaskforce.org/uspstf/recommendation/...",

  // Legacy/derived display fields, not used for matching:
  "age_years": ["50", "51", "..."],
  "pregnancy": "False",
  "gender": "both",

  // Short service name — this is the CARD TITLE.
  "service": "فحص سرطان القولون والمستقيم",
  // What the reader should actually do, phrased for a person.
  "action": "يُنصح بإجراء فحص للكشف المبكر عن سرطان القولون والمستقيم",

  // The ONLY thing the engine matches on:
  "criteria": {
    "age_min": 50,
    "age_max": 75,               // null = no upper bound
    "gender": "both",            // both | male | female
    "pregnancy": "any",          // any | included | only | excluded
    "requires": [],
    "excludes": [],
    "note": "USPSTF Grade A, 2021",   // maintainer note + provenance, not shown
    "topic": "colorectal"        // optional; de-duplication key
  }
}
```

### `criteria` field semantics

- **`age_min` / `age_max`** — inclusive band in completed years. `age_max: null`
  means open-ended.
- **`gender`** — `both` matches anyone; `male` requires `ذكر`; `female` requires
  `أنثى`.
- **`pregnancy`**
  - `only` — pregnancy is the point of the recommendation. Reaches only women
    who answered "pregnant: yes". (USPSTF #44, #45, #52, #61, plus MOH M12.)
  - `included` — a general adult recommendation whose *text* happens to mention
    pregnancy. It must **still reach men and non-pregnant women**.
  - `excluded` — does not apply during pregnancy.
  - `any` — pregnancy irrelevant.
- **`requires`** — every listed fact must be *known true* for the card to be
  "eligible"; any that is *unknown* makes it "conditional"; any that is *known
  false* drops the card entirely.
- **`excludes`** — a hard veto. If any listed fact is true, the card is dropped,
  no matter what else matched.
- **`topic`** — records covering the same ground. Only the best-fitting member
  of a topic is ever shown. With two sources, `topic` now does double duty:
  1. **Within a source** — general vs pregnancy-specific (`syphilis`,
     `hepatitis_b`), or paediatric vs adult.
  2. **Across sources** — `colorectal`, `blood_pressure` and `tobacco` each have
     an MOH record *and* a USPSTF Grade A record. **MOH wins outright**, before
     any age-headroom comparison (see `betterFit` in §5).

### The fact vocabulary

Facts are either ticked directly by the user or derived. Keep a fact only if a
record in the shipped dataset actually names it in `requires`/`excludes` —
after the Grade A filter, most of the old vocabulary is MOH-driven or dead.

| Fact key | Meaning | Consumed by |
| --- | --- | --- |
| `increased_risk_hiv` | ticked | USPSTF #6 |
| `increased_risk_sti` | ticked | USPSTF #13 |
| `planning_marriage` | ticked — "أنوي الزواج قريبًا" | MOH M1 |
| `planning_hajj_umrah` | ticked — "أنوي أداء الحج أو العمرة" | MOH M5 |
| `hypertension` | user ticked "ارتفاع ضغط الدم" | component of `chronic_disease_any` |
| `diabetes` | user ticked "السكري" | component of `chronic_disease_any` |
| `dyslipidemia` | user ticked "ارتفاع الكوليسترول" | component of `chronic_disease_any` |
| `family_history_cvd` | early family history of heart disease | component of `cvd_risk_factor` |
| `family_history_diabetes` | ticked — family history of diabetes | MOH M8 |
| `chronic_disease_any` | **derived**: hypertension \| diabetes \| dyslipidemia | MOH M4 |
| `cvd_risk_factor` | **derived**: any CVD component above, or current smoker | MOH M9 (if its band is risk-gated) |
| `bmi_overweight_or_obese` | **derived**: BMI ≥ 25 | MOH M8 |
| `bmi_obese` | **derived**: BMI ≥ 30 | MOH obesity guidance — delete if no verified record uses it |
| `smoker_current` | **derived**: smoking status = نعم | component of `cvd_risk_factor` |
| `smoker_ever` | **derived**: current or former smoker | MOH M11 |
| `postmenopausal` | ticked (women only) | MOH M13 |

**Retired with the Grade A filter** — `bmi_high_child`, `smoker_20py_recent`,
`increased_risk_tb`, `family_history_breast_ovarian`,
`increased_risk_breast_cancer`, `high_risk_preeclampsia`. Their only consumers
were Grade B recommendations. Delete the derivations, the checkboxes and the
label entries unless a verified MOH record brings one back; do not leave the
form asking questions no card can use.

---

## 5. The matching engine — `src/utils/recommendationEngine.ts`

Pure module. **No React, no DOM, no `fetch`.** Every function accepts an
injectable `today: Date = new Date()` so tests are not time-dependent.

### Types

```ts
type Gender = 'ذكر' | 'أنثى' | '';
type SmokingStatus = 'نعم' | 'سابقاً' | 'لا' | '';
type YesNo = 'نعم' | 'لا' | '';
type Eligibility = 'eligible' | 'conditional';
type Source = 'moh' | 'uspstf_a';

interface HealthProfile {
  birthDate: Date | null;
  gender: Gender;
  heightCm?: number | null;
  weightKg?: number | null;
  isPregnant: YesNo;
  smokingStatus: SmokingStatus;
  riskFactors: string[];      // checked keys
  riskFactorsAnswered: boolean; // was the risk section ever shown?
}

interface Measurement { label: string; value: string; tone: 'ok'|'warn'|'bad'; hint?: string }

interface MatchedRecommendation extends Recommendation {
  eligibility: Eligibility;
  missingFacts: string[];   // gating facts the user never supplied
  reasons: string[];        // "why does this apply to me?" lines
  measurements: Measurement[];
}
```

### `calculateAge(birthDate, today?) → {years, months, days}`

Exact **completed** years/months/days. Do not subtract calendar years — that
reports people as a year too old between January 1 and their birthday. Borrow
days from the month preceding `today`, then borrow months from years. Clamp
years at ≥ 0.

### `calculateBMI(weightKg, heightCm) → number | null`

`weight / (height/100)²`, rounded to one decimal. Returns `null` for any
non-positive or missing input.

### `childBmi95(ageYears, gender) → number | null`

CDC BMI-for-age **95th percentile** cut-points from the 2000 growth charts, one
decimal, ages 2–19, indexed by integer age and sex. Returns `null` outside 2–19
or when sex is unknown. Values:

```
boys : 2:19.3 3:18.2 4:17.8 5:17.9 6:18.4 7:19.2 8:20.1 9:21.1 10:22.1
       11:23.2 12:24.2 13:25.1 14:26.0 15:26.8 16:27.5 17:28.2 18:28.9 19:29.6
girls: 2:19.1 3:18.3 4:18.0 5:18.3 6:18.8 7:19.7 8:20.7 9:21.8 10:22.9
       11:24.1 12:25.2 13:26.2 14:27.2 15:28.1 16:28.9 17:29.6 18:30.3 19:30.9
```

Applying the flat adult cut-off of 25 to a child would be badly wrong; that is
the whole reason this table exists. Note that no card is gated on this any more
(`bmi_high_child` retired with the Grade A filter) — the table survives purely
so the live BMI panel in §6 tones a child's reading correctly. If a verified MOH
paediatric-obesity record appears, the fact comes back with it.

`classifyBMI(bmi)` returns Arabic bands: `< 18.5` نقص في الوزن, `< 25` وزن طبيعي,
`< 30` زيادة في الوزن, else سمنة.

### `deriveFacts(profile, today?) → { age, bmi, facts: Set, unknown: Set }`

Builds the two sets that drive everything. Rules:

- **BMI** — if BMI is `null`, add `bmi_overweight_or_obese` and `bmi_obese` to
  `unknown`. Otherwise set the ≥25 / ≥30 facts.
- **Smoking** — if status is `''`, `smoker_ever` is unknown. Otherwise set
  `smoker_current` / `smoker_ever`.
- **Chronic disease** — `chronic_disease_any` is true if hypertension, diabetes
  or dyslipidemia is ticked; *unknown* if the risk section was never answered.
- **Cardiovascular** — `cvd_risk_factor` is true if any CVD component is ticked
  or the person currently smokes; it is *unknown* if the risk section was never
  answered or smoking status is blank.
- **Never-seen checkboxes** — if `riskFactorsAnswered` is false, add
  `hypertension`, `diabetes`, `dyslipidemia`, `family_history_cvd`,
  `family_history_diabetes`, `chronic_disease_any`, `increased_risk_hiv`,
  `increased_risk_sti`, `planning_marriage`, `planning_hajj_umrah` and
  `postmenopausal` to `unknown`.

### `matchRecommendations(recommendations, profile, today?) → MatchedRecommendation[]`

1. No birth date → return `[]`.
2. Derive facts.
3. For each record: skip if it has no `criteria` (unsafe to show). Then check
   age band, gender, pregnancy.
4. **Hard exclusions win**: if any `excludes` key is a known fact, drop it.
5. Split unmet `requires` into `missing` (unknown) and `unmet` (known false).
   Any `unmet` → drop the record. Any `missing` → `eligibility: 'conditional'`.
   Otherwise `'eligible'`.
6. Build `reasons` and `measurements` via `explainMatch`.
7. **De-duplicate by `topic`** using `betterFit`.
8. Sort: eligible before conditional, then `moh` before `uspstf_a`, then by `id`
   for a stable, reproducible order. Grade is **not** a sort key any more —
   every USPSTF record is Grade A and MOH records have no grade, so the old
   `A<B<C<D<I` rank has nothing left to order.

The function must not mutate the input array or any record in it.

### `betterFit(a, b, profile, age)`

Of two same-topic candidates, prefer:
1. the `pregnancy: 'only'` version if the person is pregnant — a
   pregnancy-specific card beats a general one whatever its source;
2. then the **`source: 'moh'`** version — national guidance beats USPSTF on the
   same topic, whatever the age bands say;
3. otherwise the band with more **headroom** — `(age_max ?? 200) - age` — i.e.
   the band the person is moving *into*, not ageing out of. (An 18-year-old gets
   the adult version, a 15-year-old the paediatric one.)
4. tie-break on lowest `id`.

Ordering matters here: MOH-first must be checked **before** headroom, or a
45-year-old whose MOH colorectal band starts at 45 would be handed the USPSTF
50–75 record instead simply because it has more headroom.

### `explainMatch(rec, profile, derived)`

Produces the personalised card copy. Never touches the official
`recommendation` text.

- Always opens with the age line: ``عمرك {age} سنة، وأنت/وأنتِ ضمن الفئة
  المستهدفة ({age_min}–{age_max} سنة | {age_min} سنة فأكثر)``.
- Adds a sex line when `gender !== 'both'`.
- Adds `لأنكِ حامل` when `pregnancy === 'only'`.
- For each satisfied `requires` key, a bespoke Arabic line — `cvd_risk_factor`
  names the specific factors present (with التدخين for current smoking),
  `bmi_overweight_or_obese` quotes the reader's BMI, and everything else falls
  back to `لديك/لديكِ {RISK_LABEL[key]}`.
- For each `excludes` key the person satisfies, an explicit negative line
  ("لا توجد لديك عوامل خطر قلبية معروفة").
- **Gender agreement is mandatory** throughout: a helper `g(male, female)`
  selects the form from `profile.gender`. An 18-year-old man must never see
  pregnancy wording or feminine verb forms.
- `measurements` are added only when the recommendation is actually gated on
  that number — after the Grade A filter that means BMI alone (tone bad ≥ 30,
  warn ≥ 25, else ok). The pack-years tile goes with `smoker_20py_recent`.

### Exported label maps

- `SOURCE_LABEL`: `moh` → `وزارة الصحة السعودية`, `uspstf_a` →
  `USPSTF — توصية من الدرجة A`. Used **only** inside the collapsed official-text
  block and as the external-link text — never as a badge on the card face.
- `RISK_LABEL`: Arabic label per risk-factor key.
- `GRADE_LABEL` is **deleted**. Nothing renders a grade any more.

---

## 6. Screens

### `/` — Home (`src/App.tsx`)

Fixed translucent header (`bg-white/10 backdrop-blur-sm`) with the shield logo
and the title **ابدأ الوقاية**, plus nav buttons الكشف and تواصل معنا.

Hero on a `bg-gradient-to-br from-purple-700 via-purple-800 to-teal-900`
background: headline **الوقاية** with the sub-line **خير من العلاج**, a paragraph
of intro copy, and a teal pill CTA **ابدأ رحلة الوقاية** → `/screening`.

Below it a 1/2/4-column responsive grid of four glass `PreventionCard`s
(lucide icons `Shield`, `Heart`, `Users`, `Brain`): الحماية الشخصية، صحة القلب،
صحة الأسرة، الصحة النفسية. Then a centred تواصل معنا button.

Entrance animations from `index.css`: `animate-slideDown` (hero),
`animate-slideUp` (grid, 0.5s delay), `animate-fadeIn` (cards).

Routes: `/` → Home, `/screening` → Screening, `/contact` → Contact.

### `/screening` — the main screen (`src/pages/Screening.tsx`)

Single form, `max-w-2xl`, on the same gradient. A full-screen spinner overlay
while loading.

**Section 1 — المعلومات الأساسية**
- `تاريخ الميلاد` via the custom `DatePicker`. Once set, show
  `العمر: {years} سنة و {months} شهر و {days} يوم` in teal.
- `الجنس` select: ذكر / أنثى.
- `الطول (سم)` and `الوزن (كجم)` number inputs.
- Live BMI panel as soon as both are present: the value to one decimal, its
  Arabic classification, and a tone-coloured border (`ok` green / `warn` amber /
  `bad` red). For under-20s the tone uses the child 95th-percentile cut-point
  instead of 25/30, and a note states the cut-point and whether the reader is
  above or below it. If only one of height/weight is filled, prompt for both.

**Section 2 — بيانات إضافية** (rendered only when age ≥ 13 **and** sex is chosen)
- `هل تدخن؟` — نعم، مدخن حاليًا / سابقاً، وقد أقلعت / لا، لم أدخن مطلقًا.
- If age ≥ 18 and female: `هل أنتِ حامل؟`.

The pack-years and years-since-quit inputs are **removed**: their only consumer
was `smoker_20py_recent`, which gated the Grade B lung-cancer CT recommendation.
`smoker_ever` is all MOH M11 needs. Put them back only if a verified MOH tobacco
document turns out to define a pack-year threshold.

The **13** threshold is deliberate: PrEP (#6) and syphilis screening (#13) both
start at 13, and gating the risk questions at 18 would leave a 14-year-old
holding cards that ask for information the form never offered.

**Section 3 — عوامل الخطر** (same visibility condition) — checkbox groups:
- أمراض القلب والأوعية الدموية: `hypertension`, `diabetes`, `dyslipidemia`,
  `family_history_cvd`, `family_history_diabetes`.
- عوامل خطر أخرى: `increased_risk_hiv`, `increased_risk_sti`.
- خطط قادمة (MOH-specific gates): `planning_marriage` (أنوي الزواج قريبًا),
  `planning_hajj_umrah` (أنوي أداء الحج أو العمرة). These two are not health
  risks — group and label them as plans, not as diseases.
- صحة المرأة (female only): `postmenopausal` (بلغتُ سن اليأس) — include only if
  MOH M13 survives verification.

Every checkbox must be traceable to a `requires`/`excludes` key that some record
in the shipped dataset actually uses. A checkbox with no consumer is asking a
stranger for a health fact for nothing; delete it.

**Submit** — button labelled **فحص**, disabled without a birth date or sex; a
hint appears if a birth date is set but sex is not.

On submit, in order:
1. `track('screening_click')`.
2. `fetch('/recommendations.json')`; throw on non-OK or a non-array payload.
3. Build the `HealthProfile`. Fields belonging to hidden sections are
   normalised: pregnancy becomes `لا` when the question was not shown, smoking
   becomes `لا` when the risk section was not shown, and
   `riskFactorsAnswered = showRiskSection`.
4. `matchRecommendations(...)`, set results, reveal them, and smooth-scroll to
   the results heading.
5. Fire-and-forget the Supabase insert (never awaited by the UI).
6. On any error: clear results, keep them hidden, and show
   `تعذّر تحميل التوصيات. يرجى التحقق من الاتصال والمحاولة مرة أخرى.`

**Results** — heading التوصيات المناسبة لك plus the disclaimer, which now names
both sources: the recommendations come from وزارة الصحة السعودية and from
USPSTF Grade A guidance, and do not replace consulting a physician. Then the
`تنطبق عليك (n)` section and the `قد تنطبق عليك (n)` section (the latter prefaced
by a note that these depend on unanswered questions). An empty match set shows
an info panel, not a blank area.

**Card anatomy** (teal border for eligible, amber for conditional):
1. Title = `service` (fallback `population`). **No badge** — no grade pill, no
   source pill. Every card in the app is high-certainty guidance, so a badge
   would carry no information and would only compete with the service name for
   attention. Source belongs in step 6, where a reader who wants provenance
   goes looking for it.
2. Tone-coloured measurement tiles (label, big value, optional hint).
3. `لماذا تظهر لك هذه التوصية؟` — the `reasons` list with check icons
   (eligible cards only).
4. `نحتاج معلومات إضافية` — amber panel naming the missing facts through
   `MISSING_FACT_LABEL` (conditional cards only).
5. The `action` line with a stethoscope icon.
6. Collapsed `<details>` labelled `النص الرسمي للتوصية`, containing
   `SOURCE_LABEL[rec.source]`, the target population and the verbatim Markdown
   recommendation.
7. External link inside that same `<details>`, labelled
   `المصدر: {SOURCE_LABEL[rec.source]}` → `rec.url`, `target="_blank"`,
   `rel="noopener noreferrer"`.

### `/contact` — Contact (`src/pages/Contact.tsx`)

Email + message form on the same gradient. On submit it inserts into the
Supabase `contact_messages` table **and** posts a plain-text summary to the
Telegram Bot API using `VITE_TELEGRAM_BOT_TOKEN` / `VITE_TELEGRAM_CHAT_ID`, then
shows an Arabic success or failure banner.

> Note for a rebuild: a Vite `VITE_*` variable is compiled into the client
> bundle, so this exposes the bot token to anyone who opens the page. Move the
> Telegram call behind a server function (e.g. a Supabase Edge Function) rather
> than reproducing it as-is.

---

## 7. `DatePicker` (`src/components/DatePicker.tsx`)

Birth-date entry with **both** Gregorian (ميلادي) and Hijri (هجري) calendars,
via three native `<select>`s — year, month, day — rather than a calendar popup,
because a birth date decades in the past is faster to pick from dropdowns.

- A two-button segmented toggle switches calendar type; the displayed parts are
  re-derived from the same underlying `Date`.
- Years descend from the current year to **1940** (Gregorian) or **1356**
  (Hijri). 
- Months are named in Arabic for both calendars (يناير…ديسمبر,
  محرم…ذو الحجة).
- Day options come from the *actual* length of the selected month
  (`moment.iDaysInMonth` for Hijri, `new Date(y, m, 0).getDate()` for
  Gregorian), so 31 February cannot be selected.
- Changing year or month re-validates the chosen day and clears it if it no
  longer exists.
- The `Date` is built **from the three parts only**, parsed with an explicit
  format and normalised with `startOf('day')`. Never mutate `moment()` (today)
  to build it — that leaks today's time and can roll the date over when today's
  day-of-month does not exist in the target month.

---

## 8. Persistence — `src/lib/supabase.ts` + migration

The client is defensive by design: it starts as an in-memory **mock**, then
tries to upgrade to a real Supabase client in the background. If the env vars
are missing, the host is unreachable, or an insert hits a network error, it
silently degrades to the mock so the screening flow never breaks. Insert results
are always returned as a structured `{ data, error }` rather than throwing.

The screening insert also races against a 3-second timeout — the user's results
are never held up by analytics storage.

Row shape written to `screening_submissions`: `birth_date`, `birth_date_type`,
`gender`, `weight`, `height`, `bmi`, `is_pregnant`, `smoking_status`,
`risk_factors`, and a `recommendations` JSONB array of
`{ id, source, population, url, eligibility, missing_facts }`. `pack_years` and
`years_since_quit` go with the form inputs that fed them; `grade` is replaced by
`source`.

`supabase/migrations/20250125_create_screening_submissions.sql` creates the
table with `BIGSERIAL` id and `created_at DEFAULT NOW()`, enables RLS, and adds
two policies: anonymous `INSERT WITH CHECK (true)` and `SELECT USING (true)`.
The migration still carries several unused legacy columns
(`last_period_date`, `mental_health`, `medical_history`, `dental_health`, …) —
drop them in a clean rebuild, along with `pack_years` / `years_since_quit` if
they were ever added. A rebuild must add a `source` column or keep source inside
the `recommendations` JSONB.

> The `SELECT USING (true)` policy makes every stored submission readable by the
> anon key. Since the rows are health answers, a rebuild should drop the read
> policy and keep inserts only.

Environment variables (`.env`, git-ignored):

```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_TELEGRAM_BOT_TOKEN=
VITE_TELEGRAM_CHAT_ID=
```

---

## 9. Analytics — `src/utils/analytics.ts`

Umami cloud, loaded as a deferred CDN script in `index.html`
(`https://cloud.umami.is/script.js` with a `data-website-id`). Page views are
automatic; the only custom event is `screening_click`, fired when فحص is
pressed.

The `track()` wrapper must swallow every failure — `window.umami` may be absent
because of an ad blocker, a still-downloading script, or no network. **Never
pass health answers or anything identifying**: event names and coarse counts
only.

---

## 10. RTL and styling rules

- Direction is declared once: `<html lang="ar" dir="rtl">`. Text, form controls
  and list markers then flow RTL for free.
- `src/index.css` overrides only the exceptions: numeric/tel/email/url inputs
  get `direction: ltr; text-align: right` so digits read LTR but still align to
  the RTL start edge; anything explicitly `[dir='ltr']` keeps its own alignment;
  `select` aligns right; `.markdown-content` lists get right padding.
- `src/pages/Screening.css` holds card/markdown/`react-multi-date-picker`
  overrides. Its header documents the removed `text-align: right !important`
  rules — those fought the centred date dropdowns and centred headings. Do not
  reintroduce blanket `!important` alignment.
- Palette: purple→teal gradient background, glassmorphism surfaces
  (`bg-white/10`, `border-white/10`, `backdrop-blur`), teal accents
  (`teal-300`/`teal-400`/`teal-500`), and semantic tones green/amber/red for
  measurements and eligibility.

---

## 11. Tests — `src/utils/recommendationEngine.test.ts`

Node's built-in runner, executed straight from TypeScript via
`node --experimental-strip-types --test`. They load the **real**
`public/recommendations.json`, so they are as much data validation as unit
tests. Fixed `today` values are passed in so no test depends on the wall clock.

The properties they lock down — reproduce all of them:

- **Source integrity** (new, and the most important group):
  - every record has a `source` of `moh` or `uspstf_a`, and nothing else;
  - **no record with `source: 'uspstf_a'` has a grade other than `A`** — this is
    the test that keeps B/C creep out of the dataset;
  - every `moh` record has a non-empty `url` and a `criteria.note` that
    cites where its band came from;
  - the `uspstf_a` set is exactly the 12 ids in §4.1 — no additions.
- **MOH precedence**: for every topic carried by both sources, and for every
  profile that matches both, the MOH record is the one returned. In particular a
  45-year-old gets the MOH colorectal record, not USPSTF #26, even though #26
  has more age headroom.
- **Age**: completed years, not calendar subtraction; screening bands respect
  the exact birthday; upper bounds are inclusive and an open band behaves as
  unbounded.
- **Pregnancy**: `included` recommendations still reach men and non-pregnant
  women; `only` recommendations reach pregnant women exclusively; pregnancy
  never bypasses the age band; a pregnant woman gets the pregnancy-specific
  syphilis record (#52), not the general one (#13).
- **BMI**: it changes the output for the MOH records gated on it; a normal BMI
  hides them entirely.
- **Smoking**: `smoker_ever` covers former smokers, so a person who quit still
  gets MOH M11; a never-smoker does not.
- **Risk gating**: risk-gated recommendations require their factor; hard
  exclusions beat everything; unanswered risk questions yield `conditional`,
  never a silent drop.
- **Output contract**: ordered by certainty then source (`moh` first);
  deterministic and non-mutating; every recommendation has a `service` and an
  `action`; every eligible card can explain itself; no topic ever produces two
  cards for anyone; every record carries `criteria` and none is unreachable; no
  profile receives a recommendation outside its own age band.
- **No orphan facts**, both directions:
  - every key named in any `requires`/`excludes` exists in the fact vocabulary;
  - every fact the form collects is named by at least one record **or feeds a
    derived fact that is** (`hypertension` earns its checkbox through
    `chronic_disease_any`, not directly). The second direction is what stops the
    form drifting back into asking strangers for health facts nothing consumes.

The old grade-ordering, lung-CT, AAA, child-BMI, BRCA and
tobacco-initiation tests go away with the recommendations they covered. Do not
keep them passing against a dataset that no longer contains their subjects.

---

## 12. Known debt to clean up in a rebuild

1. **Verify every MOH record against its source before shipping.** The §4.2
   table is a work list, not data. Until a record's band is checked against the
   MOH page cited in its `url`, it does not go in
   `public/recommendations.json`.
2. Purge the 38 non-Grade-A records from the dataset and delete the code paths
   that only existed for them (see the retired-facts list in §4.3).
3. Delete the three `criteria`-less copies of `recommendations.json` outside
   `public/`.
4. Delete `src/utils/translations.ts` — an unused EN→AR phrase map from an
   earlier approach that translated recommendation prose at runtime. The dataset
   is now pre-translated.
5. Move the Telegram call server-side; stop shipping the bot token to the
   browser.
6. Drop the `SELECT` RLS policy on `screening_submissions`; record `source`
   instead of `grade` and remove the unused legacy columns.
7. Home and Contact navigate with `window.location.href` in a few places, which
   forces a full reload inside a SPA — use the router consistently.
8. `src/lib/supabase.ts` is typed with `any` throughout and re-creates a mock
   client on each fallback insert; it deserves a rewrite with real types.

---

## 13. Definition of done

- `npm run typecheck`, `npm run lint`, and `npm test` all pass.
- **Every record in `public/recommendations.json` is either an MOH record with a
  working `url`, or one of the 12 USPSTF Grade A records in §4.1.** Open
  five MOH source links at random and confirm the age band on the page matches
  the band in the file. This is the acceptance criterion the whole change exists
  for; the rest is plumbing.
- No card face shows a grade or source badge; the source is reachable in one
  click through the collapsed official-text block on every card.
- The screening flow works with **no** Supabase credentials configured (mock
  fallback) and with them.
- A 14-year-old, an 18-year-old man, a pregnant 30-year-old woman, and a
  70-year-old former smoker each get a coherent, correctly-worded card set with
  no duplicate topics, no pregnancy wording addressed to men, and no card whose
  reasons contradict what was entered.
- Every card either explains why it applies or names exactly what is missing.
- The results view is **not empty** for a healthy 25-year-old man. Grade A alone
  gives him two cards (ضغط الدم، التبغ); if the MOH set has not filled the gap,
  the dataset is not finished.

# Stats Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record visits, screening events and submissions in Turso, and show them on a password-protected `/dashboard-stats` page with PDF and Excel export.

**Architecture:** The browser never talks to Turso. It POSTs events to `api/track.ts` and submissions to `api/submit.ts`; the dashboard GETs raw rows for a date range from `api/stats.ts` (password header) and computes every total in the browser with a pure, tested `summarize()`. The same rows feed the Excel export. Locally, a small Vite plugin serves `api/*.ts` so the whole flow runs under `npm run dev`.

**Tech Stack:** React 18, Vite 5, TypeScript, Vercel functions, Turso via `@libsql/client`, `write-excel-file` for `.xlsx`, Playwright for the end-to-end check.

**Spec:** `docs/superpowers/specs/2026-10-27-admin-stats-design.md`

## Global Constraints

- Never use the em dash character anywhere: code, copy, comments, commits.
- Commits: author rakan3wad only, no `Co-Authored-By` trailer.
- No new `VITE_` variable. Server env: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `ADMIN_PASSWORD`.
- Dependencies added: `@libsql/client`, `write-excel-file` (dynamic import, dashboard only). Removed: `@supabase/supabase-js`, `supabase`.
- Recording never delays or breaks the site: never awaited on the user path, every failure swallowed.
- Never record name, email, phone, IP or user agent. Only the anonymous device ID.
- Page and PDF: totals only; demographic and per-screening cells under 5 show `أقل من 5`.
- Days and ranges in Asia/Riyadh (fixed UTC+3, no DST).
- Arabic UI, `dir="rtl"`, matching the site's purple/teal look.
- Tests: `node --experimental-strip-types --test src/utils/*.test.ts` (`npm test`). Pure modules import each other with the `.ts` extension, like `recommendationEngine.test.ts` does.

## Decisions made in this plan (not in the spec)

- Totals are computed in the browser from rows returned by `api/stats.ts`, not in SQL. One endpoint, one data shape, fully unit-tested. Only the password holder receives rows, which the Excel export needs anyway. Mark it `shortcut: loads every row in the range, move totals into SQL past ~50k rows`.
- Two Turso databases: `start-preventing` (production, for Vercel) and `start-preventing-dev` (local `.env`, end-to-end tests), both in the existing `mumbai` group.
- "Screening steps": step 1 = basic info (always visible), step 2 = بيانات إضافية shown (`showRiskSection` turns true), step 3 = عوامل الخطر shown.

## Review Focus

1. **Dashboard opened with an empty database** (launch day): every section renders zeros or "no data yet", no `NaN%`, no division by zero. Test in Task 4.
2. **Submission with blank optional fields** (no height/weight, child under 13 with no smoking answer, man with no pregnancy answer): saved with NULLs, Excel cells empty, BMI and age bands skip them. Tests in Tasks 2, 4, 5.
3. **Wrong or missing password**: 401, the page shows the password box again with an error, and no rows are ever cached in `localStorage`. Test in Task 6.
4. **Junk or oversized POST to `/api/track` or `/api/submit`** (unknown event name, 1 MB body, strings where numbers belong): 400, nothing inserted. Tests in Task 2.
5. **Visit just after midnight Riyadh time** (21:30 UTC): counted on the next Riyadh day in the trend and range filters. Test in Task 4.

---

### Task 1: Turso databases, schema, local API server

**Files:**
- Create: `db/schema.sql`
- Create: `api/_db.ts`
- Modify: `vite.config.ts`
- Modify: `.env.example`, `.env` (values only, never committed)
- Modify: `package.json` (add `@libsql/client`)

**Interfaces:**
- Produces: `db(): Client` in `api/_db.ts`, a lazily created `@libsql/client` client from `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN`; throws `Error('turso_not_configured')` if either is missing.
- Produces: tables `events(id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, device_id TEXT NOT NULL, name TEXT NOT NULL, path TEXT, detail TEXT)` and `screening_submissions(id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, device_id TEXT NOT NULL, birth_date TEXT, birth_date_type TEXT, gender TEXT, height REAL, weight REAL, bmi REAL, is_pregnant TEXT, smoking_status TEXT, pack_years REAL, years_since_quit REAL, risk_factors TEXT NOT NULL, recommendations TEXT NOT NULL)`. `created_at` defaults to `strftime('%Y-%m-%dT%H:%M:%fZ','now')`. Indexes on `created_at` for both tables.

- [ ] **Step 1:** Create both databases: `turso db create start-preventing --group mumbai` and `turso db create start-preventing-dev --group mumbai`.
- [ ] **Step 2:** Write `db/schema.sql` (tables above, `CREATE TABLE IF NOT EXISTS`) and apply it to both: `turso db shell <name> < db/schema.sql`. Verify: `turso db shell start-preventing-dev ".tables"` lists `events` and `screening_submissions`.
- [ ] **Step 3:** Fill `.env` with the dev database URL and a fresh token (`turso db tokens create start-preventing-dev`), and `ADMIN_PASSWORD` from `openssl rand -base64 24`. Remove the dead `VITE_SUPABASE_*` lines. Update `.env.example` with the three server variables and a one-line note each.
- [ ] **Step 4:** `npm install @libsql/client`, write `api/_db.ts`. (Vercel does not route files starting with `_`.)
- [ ] **Step 5:** Add a dev-only Vite plugin in `vite.config.ts`: `loadEnv(mode, cwd, '')` copied into `process.env`, and a `configureServer` middleware that maps `/api/<name>` to `server.ssrLoadModule('/api/<name>.ts')`, parses a JSON body, and adapts Node's `res` to the `{ status(code).json(body), setHeader }` shape the handlers use. Unknown name gives 404.
- [ ] **Step 6:** Verify: `npm run dev`, then `curl -s -X POST localhost:6001/api/contact -H 'content-type: application/json' -d '{}'` returns `{"error":"missing_fields"}` (proves the plugin runs existing handlers).
- [ ] **Step 7:** Commit `db/schema.sql api/_db.ts vite.config.ts .env.example package.json package-lock.json`: "Add Turso schema and serve api functions in local dev".

### Task 2: Validate and store events and submissions

**Files:**
- Create: `src/utils/records.ts`, `src/utils/records.test.ts`
- Create: `api/track.ts`, `api/submit.ts`

**Interfaces:**
- Produces in `src/utils/records.ts`:
  - `EVENT_NAMES = ['page_view','screening_start','screening_step','screening_complete','book_appointment','open_source','contact_sent'] as const`; `type EventName`.
  - `type EventInput = { device_id: string; name: EventName; path: string | null; detail: Record<string, string | number> | null }`
  - `validateEvent(body: unknown): EventInput | null`
  - `type SubmissionInput = { device_id: string; birth_date: string | null; birth_date_type: string | null; gender: string | null; height: number | null; weight: number | null; bmi: number | null; is_pregnant: 'نعم' | 'لا' | null; smoking_status: string | null; pack_years: number | null; years_since_quit: number | null; risk_factors: string[]; recommendations: { id: number; eligibility: 'eligible' | 'conditional'; missing_facts: string[] }[] }`
  - `validateSubmission(body: unknown): SubmissionInput | null`
  - `MAX_BODY_BYTES = 16_384`
- Consumes: `db()` from Task 1.

Rules: `device_id` matches `/^[0-9a-f-]{36}$/`. `path` at most 200 chars. `detail` at most 5 keys, values string (≤100 chars) or finite number. Numbers must be finite and in range (height 30 to 250, weight 2 to 400, bmi 5 to 100, pack_years and years_since_quit 0 to 150); empty string or missing becomes `null`; anything else rejects. `birth_date` must parse as an ISO date. At most 60 risk factors of ≤60 chars, at most 200 recommendations.

- [ ] **Step 1: Write the failing tests** in `src/utils/records.test.ts`:
  - `validateEvent` accepts `{device_id: <uuid>, name: 'page_view', path: '/'}` and returns `detail: null`.
  - It rejects an unknown name `'drop_table'`, a non-uuid device ID, a 201-character path, and `detail` with 6 keys.
  - `validateSubmission` accepts a full adult woman and a 10-year-old with only birth date and gender (all optional fields `null`, `risk_factors: []`).
  - It turns `height: ''` into `null`.
  - It rejects `height: 'abc'`, `height: 1000`, and a 201-item `recommendations` array.
  - It keeps `is_pregnant: 'لا'` distinct from missing (`null`).
- [ ] **Step 2:** Run `npm test`. Expected: FAIL, `records.ts` not found.
- [ ] **Step 3:** Implement `src/utils/records.ts`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Write `api/track.ts` and `api/submit.ts` in the style of `api/contact.ts`:
  - POST only (405 otherwise); accept a string or object body.
  - Reject a body over `MAX_BODY_BYTES` with 413, invalid input with 400.
  - Insert with bound parameters. Arrays and objects are stored with `JSON.stringify`.
  - Return 204, or 500 with `{error:'store_failed'}` and a logged error.
  - `api/track.ts` also accepts `text/plain` bodies, because `sendBeacon` sends them.
- [ ] **Step 6:** Verify with curl against the dev server:
  - A valid event returns 204 and appears in `turso db shell start-preventing-dev "select name from events"`.
  - `{"name":"x"}` returns 400.
  - Delete the test rows afterwards.
- [ ] **Step 7:** Commit: "Store visit events and screening submissions through server functions".

### Task 3: Record from the site, remove Supabase

**Files:**
- Create: `src/utils/recorder.ts`
- Modify: `src/App.tsx` (page views)
- Modify: `src/pages/Screening.tsx` (events, submit via API, drop Supabase)
- Modify: `src/pages/Contact.tsx` (drop the Supabase write, record `contact_sent`)
- Delete: `src/lib/supabase.ts`, `supabase/`; uninstall `@supabase/supabase-js` and `supabase`

**Interfaces:**
- Produces in `src/utils/recorder.ts`:
  - `deviceId(): string`: reads or creates `localStorage['sp_device_id']` with `crypto.randomUUID()`. If storage throws, it returns a per-tab ID kept in memory.
  - `record(name: EventName, detail?: Record<string, string | number>): void`: builds `{device_id, name, path: location.pathname, detail}` and sends it with `navigator.sendBeacon('/api/track', JSON string)`, falling back to `fetch` with `keepalive`. It never throws.
  - `saveSubmission(data: Omit<SubmissionInput, 'device_id'>): Promise<void>`: POSTs to `/api/submit`. It resolves after at most 3000 ms and swallows every failure.
- Consumes: `EventName`, `SubmissionInput` from Task 2.

- [ ] **Step 1:** Write `src/utils/recorder.ts`. It needs no unit test: it is browser glue, and Task 8 covers it end to end.
- [ ] **Step 2:** In `App.tsx`, add a component inside `<Routes>`' parent that calls `record('page_view')` in a `useEffect` on `useLocation().pathname`. Do not record `/dashboard-stats`.
- [ ] **Step 3:** In `Screening.tsx`:
  - Call `record('screening_start')` once, on the first `handleInputChange` or birth date change. Use a ref guard.
  - Call `record('screening_step', {step: 2})` the first time `showRiskSection` becomes true.
  - Call `record('screening_step', {step: 3})` the first time the risk section renders with groups.
  - Call `record('screening_complete')` next to `track('screening_click')`.
  - Mirror the existing `track('book_appointment'|'open_source', …)` calls with `record(...)`.
  - Replace `storeSubmission`'s Supabase insert with `saveSubmission`. Store `is_pregnant` as the raw answer when the question was shown, otherwise `null`. Store `birth_date` as `YYYY-MM-DD`. Keep the comment about never blocking the result.
- [ ] **Step 4:** In `Contact.tsx`, delete the Supabase insert block and call `record('contact_sent')` after `deliverMessage` succeeds.
- [ ] **Step 5:** Delete `src/lib/supabase.ts` and `supabase/`, then run `npm uninstall @supabase/supabase-js supabase`. Verify: `grep -ri supabase src api package.json` prints nothing.
- [ ] **Step 6:** Run `npm run typecheck && npm run lint && npm test`. Expected: all pass.
- [ ] **Step 7:** Commit: "Record visits and screenings to Turso and drop Supabase".

### Task 4: Summary totals

**Files:**
- Create: `src/utils/summary.ts`, `src/utils/summary.test.ts`

**Interfaces:**
- Produces in `src/utils/summary.ts`:
  - `type StoredEvent = { created_at: string; device_id: string; name: string; path: string | null; detail: string | null }`
  - `type StoredSubmission = { id: number; created_at: string } & SubmissionInput` (`risk_factors` and `recommendations` already parsed)
  - `riyadhDay(iso: string): string`: returns `YYYY-MM-DD` at UTC+3.
  - `ageAt(birthDate: string, at: string): number | null`
  - `ageBand(age: number | null): '0-17' | '18-29' | '30-39' | '40-49' | '50-64' | '65+' | null`
  - `bmiBand(bmi: number | null): 'under 18.5' | '18.5-24.9' | '25-29.9' | '30+' | null`
  - `SMALL = 'أقل من 5'`; `cell(count: number, total: number): { count: number | typeof SMALL; percent: number | null }`: below 5 (and above 0) gives `SMALL` with a `null` percent; a total of 0 gives a `null` percent.
  - `summarize(subs: StoredSubmission[], events: StoredEvent[]): Summary`, where `Summary` holds:
    - `headline: { visitors, completed, recommendations }`
    - `funnel: { label, devices }[]` in this order: site visitors, screening page visitors, started, step 2, step 3, completed. "Completed" counts submissions.
    - `perScreening: { id, received: cell, book: number, source: number }[]`, sorted by received, descending
    - `avgRecommendations: number | null`
    - `gender`, `ageBands`, `smoking`, `bmiBands`: each `{ key, value: cell }[]`
    - `pregnantAmongAsked: cell`
    - `daily: { day, visitors, completed }[]`, one entry per day from the first to the last day with data
  - `received` counts only `eligibility === 'eligible'`.

- [ ] **Step 1: Write the failing tests:**
  - Empty input gives zeros, `avgRecommendations: null`, every `percent: null`, and `daily: []`.
  - `riyadhDay('2026-10-27T21:30:00Z') === '2026-10-28'`.
  - Visitors count distinct `device_id` values among `page_view` events. The same device twice counts as 1.
  - With 4 men and 10 women, gender gives men `{count: SMALL, percent: null}` and women `{count: 10, percent: 71.4…}`.
  - A submission with `bmi: null` adds to no BMI band. `height: null` is fine.
  - `pregnantAmongAsked` ignores rows with `is_pregnant: null`.
  - A recommendation with `eligibility: 'conditional'` does not count in `received`.
  - `book` and `source` counts come from events whose `detail` JSON holds a `recommendation_id`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `src/utils/summary.ts`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: "Compute dashboard totals from stored rows".

### Task 5: Excel rows

**Files:**
- Create: `src/utils/excelRows.ts`, `src/utils/excelRows.test.ts`

**Interfaces:**
- Consumes: `StoredSubmission`, `ageAt`, `riyadhDay` from Task 4; `Recommendation`, `RISK_LABEL` from `recommendationEngine.ts`.
- Produces: `submissionSheet(subs: StoredSubmission[], catalogue: Recommendation[]): { headers: string[]; rows: (string | number | null)[][] }`

Column order and headers, exactly:

```
رقم الإرسال, التاريخ والوقت, معرف الجهاز,
تاريخ الميلاد, نوع التقويم, العمر, الجنس, الطول (سم), الوزن (كجم), مؤشر كتلة الجسم,
التدخين, سنوات العلبة, سنوات منذ الإقلاع, الحمل,
عوامل الخطر,
<service> (<id>) for each catalogue entry in catalogue order
```

- "التاريخ والوقت" is `YYYY-MM-DD HH:mm` in Riyadh time.
- "عوامل الخطر" holds `RISK_LABEL[key] ?? key`, joined with `، `.
- Each screening cell is `نعم` when the submission has that id as `eligible`, otherwise `لا`.

- [ ] **Step 1: Write the failing tests:**
  - With the real catalogue: there are 15 fixed headers plus `catalogue.length` screening headers (78 today), and the first screening header is `${catalogue[0].service} (${catalogue[0].id})`.
  - A row with recommendation `{id: 8, eligibility: 'eligible'}` has `نعم` under the id-8 column and `لا` elsewhere. A `conditional` recommendation gives `لا`.
  - Null height gives `null` in the cell, never `0`.
  - `created_at: '2026-10-27T21:30:00Z'` shows as `2026-10-28 00:30`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `src/utils/excelRows.ts`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: "Build the per-submission Excel sheet".

### Task 6: Password-protected stats endpoint

**Files:**
- Create: `src/utils/password.ts`, `src/utils/password.test.ts`
- Create: `api/stats.ts`

**Interfaces:**
- Produces in `src/utils/password.ts`: `passwordMatches(given: unknown, expected: string | undefined): boolean`. It compares SHA-256 digests with `crypto.timingSafeEqual`. It returns false when `expected` is missing or empty, so an unset password never opens the dashboard.
- Produces `GET /api/stats?from=<ISO>` with header `x-admin-password`. On success it returns 200 with `{ submissions: StoredSubmission[], events: StoredEvent[] }`, JSON columns already parsed. A bad password returns 401 `{error:'unauthorized'}`. A `from` that isn't a valid date returns 400. If `from` is omitted, it returns all rows.

- [ ] **Step 1: Write the failing tests:**
  - `passwordMatches('a','a')` is true and `('a','b')` is false.
  - `('', '')`, `('a', undefined)` and `(42, '42')` are all false.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `password.ts`, then `api/stats.ts`, with the comment `shortcut: loads every row in the range, move totals into SQL past ~50k rows`. Add the response header `Cache-Control: no-store`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Then verify with curl:
  - No header gives 401.
  - The right header gives 200 with both arrays.
  - `from=nonsense` gives 400.
- [ ] **Step 5:** Commit: "Serve stats rows behind the admin password".

### Task 7: Dashboard page with PDF and Excel export

**Files:**
- Create: `src/pages/DashboardStats.tsx`, `src/pages/DashboardStats.css`
- Modify: `src/App.tsx` (route `/dashboard-stats`), `package.json` (`write-excel-file`)

**Interfaces:**
- Consumes: `summarize`, `SMALL` (Task 4), `submissionSheet` (Task 5), `/api/stats` (Task 6), and `/recommendations.json` for the `service` names.

- [ ] **Step 1:** Build the password gate:
  - A password box keeps the password in `sessionStorage['sp_admin']`.
  - A 401 clears it and shows `كلمة المرور غير صحيحة`.
- [ ] **Step 2:** Add the range selector: 7, 30 and 90 days, plus `كل الفترة`. The default is 30 days. `from` is computed as Riyadh midnight N days ago, converted to UTC ISO.
- [ ] **Step 3:** Add sections in the spec's order: headline numbers, funnel with drop-off percentages, results table, who filled it, daily trend as CSS bars.
  - An empty database shows `لا توجد بيانات بعد` in each section.
  - Show `SMALL` cells as text.
- [ ] **Step 4:** Add the "PDF" button (`window.print()`) and print CSS in `DashboardStats.css`:
  - `@page { size: A4; margin: 15mm }`
  - Hide the buttons, range selector and password UI.
  - Set `break-inside: avoid` on each section.
  - Add a print-only header with the title `تقرير إحصائيات ابدأ الوقاية`, the range, and the generation date.
- [ ] **Step 5:** Add the "Excel" button:
  - `npm install write-excel-file`, then dynamic `import('write-excel-file')`.
  - Write two sheets, `Submissions` (from `submissionSheet`) and `Summary` (headline, funnel and per-screening rows from `summarize`), with `rightToLeft: true`.
  - Name the file `start-preventing-stats-<YYYY-MM-DD>.xlsx`.
  - Next to the button, show `يحتوي هذا الملف على بيانات صحية شخصية، لا تشاركه`.
- [ ] **Step 6:** Run `npm run typecheck && npm run lint && npm test && npm run build`. Expected: all pass, and `write-excel-file` is in its own chunk.
- [ ] **Step 7:** Commit: "Add the stats dashboard with PDF and Excel export".

### Task 8: End-to-end check

**Files:**
- Create: `e2e/stats.e2e.py` (Playwright, run with the webapp-testing skill's tooling; not part of `npm test`)

- [ ] **Step 1:** Clear the dev database: `delete from events; delete from screening_submissions;`.
- [ ] **Step 2:** The script, against `npm run dev` on port 6001:
  1. Open `/` and `/screening`.
  2. Fill a 55-year-old woman, 160 cm, 70 kg, non-smoker, and submit. Wait for results.
  3. Click one "source" link.
  4. In a second browser context (a new device), open `/` only.
  5. Open `/dashboard-stats` with a wrong password and assert the error text.
  6. Enter the right password and assert: visitors `2`, completed `1`, and the funnel's "completed" step `1`.
  7. Click "Excel", save the download, and open it with `openpyxl`. Assert: 1 data row, 15 + 78 columns, gender `أنثى`, and at least one `نعم`.
  8. Emulate print media, save a screenshot, and save `page.pdf()`. Check by eye that the buttons are hidden.
- [ ] **Step 3:** Run it. Expected: all assertions pass. Attach the screenshot and PDF paths in the report.
- [ ] **Step 4:** Clear the dev database again. Commit `e2e/stats.e2e.py`: "Add end-to-end check for the stats dashboard".
- [ ] **Step 5:** Hand the owner the production setup:
  - `turso db show start-preventing --url`
  - `turso db tokens create start-preventing`
  - the three Vercel variables

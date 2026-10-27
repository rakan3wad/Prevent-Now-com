# Stats dashboard: design

## Why

The site owner wants to record everything visitors do, see it on a private
page, and export it: a PDF for a sponsor (totals only) and an Excel file for
their own analysis (one row per submission). Nobody but the owner ever opens
the page.

## Goals

1. Record, in the owner's own Turso database: every page view, the key
   screening events, and every completed screening with all its answers and
   results.
2. A private page at `/dashboard-stats`, behind a password.
3. On the page: headline numbers, a funnel, results, who filled it, a daily
   trend.
4. "PDF" button: a clean, sponsor-ready A4 report of the page (totals only).
5. "Excel" button: an `.xlsx` with one row per submission (layout below).

## Non-goals

- No sponsor login, no second user, no roles.
- No Umami in the dashboard. The Umami script stays on the site untouched,
  but no Umami API key exists and none is used.
- No real-time updates; numbers load when the page opens or the range changes.

## Anti-goals (a failure even if it works)

- Any secret (Turso token, admin password) reaching the browser bundle.
  Nothing new may be `VITE_` prefixed.
- Submission rows or events readable by anyone without the password.
- Any number in the page or the PDF that could identify a single person. The
  PDF and page show totals and percentages only; a breakdown cell under 5
  shows "less than 5". The Excel file is the owner's private raw data and is
  exempt; the page warns next to the Excel button that it contains personal
  health data and is not for sharing.
- Recording a name, email, phone, IP address or full user agent. The only
  identifier is the anonymous device ID.
- Recording ever delaying or breaking the site for a visitor.

## Device ID

On first visit the site creates a random ID (`crypto.randomUUID()`) and keeps
it in `localStorage`. Every event and submission carries it. It counts unique
visitors and groups repeat screenings from the same device. Clearing browser
storage or switching browsers makes a new ID; that is accepted.

## What gets recorded

### Events (table `events`)
`id`, `created_at` (UTC), `device_id`, `name`, `path`, `detail` (small JSON
text, e.g. `{"recommendation_id": 12}` or `{"step": 2}`).

Event names:
- `page_view`: every route change, with `path`
- `screening_start`: first interaction with the screening form
- `screening_step`: each form section reached, with its step number
- `screening_complete`: results shown
- `book_appointment`, `open_source`: with `recommendation_id` (these already
  call `track()` in `src/pages/Screening.tsx`; the same calls also record here)
- `contact_sent`: contact form delivered

The client helper sends events with `navigator.sendBeacon` (falling back to
`fetch` with `keepalive`), never awaits them, and swallows every failure.

### Submissions (table `screening_submissions`)
One row per completed screening: `id`, `created_at`, `device_id`, and every
field the form collects:
- Basic info (المعلومات الأساسية): birth date, birth date type label, gender,
  height, weight, BMI
- Additional info (بيانات إضافية): smoking status, pack years, years since
  quit, pregnancy answer stored as the raw answer (yes / no / not asked), so
  "not asked" is no longer stored as "no"
- Risk factors (عوامل الخطر): the selected keys, as JSON text
- `recommendations`: the matched list as JSON text, each with `id`,
  `eligibility`, `missing_facts`

`birth_date` is already Gregorian on every row (`src/components/DatePicker.tsx`
converts Hijri input before saving); `birth_date_type` is only a label.

## The dashboard page

Arabic, right to left, matching the site. Date range selector: last 7, 30,
90 days, all time (since go-live). Default 30 days. Days use Asia/Riyadh.

1. **Headline numbers:** unique visitors (distinct device IDs with a
   `page_view`), screenings completed, recommendations given.
2. **Funnel:** site visitors, screening page visitors, started, each step
   reached, completed, with the drop-off between each.
3. **Results:** how many people received each screening and the share of all
   completed screenings, using the screening's Arabic `service` name; average
   recommendations per person; "book appointment" and "source" clicks per
   screening.
4. **Who filled it:** gender, age bands (18-29, 30-39, 40-49, 50-64, 65+,
   computed at submission time), smoking status, BMI bands (under 18.5,
   18.5-24.9, 25-29.9, 30+), pregnant among women who were asked.
5. **Daily trend:** visitors and completed screenings per day, plain SVG or
   CSS bars.

"Less than 5" applies per cell to demographics and per-screening tallies. It
does not apply to headline numbers, the funnel, the trend or click counts.

## Excel export

An `.xlsx` for the chosen date range, two sheets:

**Sheet "Submissions"**, one row per submission, columns in this order:
1. Submission ID, date and time (Asia/Riyadh), device ID
2. All basic info fields, plus age at submission
3. All additional info fields
4. Risk factors (one cell, comma separated Arabic labels)
5. One column per screening in `public/recommendations.json` (78 today), in
   catalogue order. Header: the screening's `service` name followed by its id
   in parentheses, because 66 names are shared by 78 entries. Cell: "نعم" if
   that screening was in the person's result as `eligible` (what the person
   was actually shown), otherwise "لا".

**Sheet "Summary"**: the same totals the page shows.

Headers in Arabic, sheet set right to left. Columns are built from the
current catalogue at export time, so a screening added later shows "لا" for
older rows; acceptable.

## How it is built (decided)

- **Database:** Turso (libSQL), decided by the owner. Supabase is removed
  completely: `src/lib/supabase.ts`, `@supabase/supabase-js`, the `supabase`
  dev dependency, the `supabase/` folder, `VITE_SUPABASE_*`. The Contact
  page's write to a Supabase `contact_messages` table is deleted (it never
  worked; Telegram already delivers each message through `api/contact.ts`).
- **Schema:** `db/schema.sql`, run once by the owner:
  `turso db shell <name> < db/schema.sql`.
- **Server functions** (Vercel, same style as `api/contact.ts`: minimal local
  types, no `@vercel/node`), all using `@libsql/client`:
  - `api/track.ts`: validates and inserts one event. Rejects unknown event
    names and oversized bodies.
  - `api/submit.ts`: validates types and sizes, inserts one submission.
    The screening page keeps today's rule: saving never delays or blocks the
    user's result (3 second timeout, failures swallowed).
  - `api/stats.ts`: checks the password, returns the dashboard aggregates
    computed in SQL (totals only), or, with `?format=rows`, the submission
    rows for the Excel export.
- **Login:** one password in `ADMIN_PASSWORD`. The page asks for it, keeps it
  in `sessionStorage`, sends it as a header; `api/stats.ts` compares it in
  constant time and returns 401 otherwise.
- **PDF:** `window.print()` with a print stylesheet: hides navigation, the
  range selector and the buttons, A4 pages, no breaks inside a section, title
  plus date range plus generation date at the top. No library.
- **Excel:** built in the browser from the rows. One small, maintained
  library that writes real `.xlsx` is allowed (builder picks; it must not
  have known vulnerabilities in the write path, and should be loaded only on
  the dashboard page).
- **Server env vars (Vercel, not `VITE_`):** `TURSO_DATABASE_URL`,
  `TURSO_AUTH_TOKEN`, `ADMIN_PASSWORD`. Placeholders are already in the local
  `.env`; document them in `.env.example` and the function headers. The
  unused `UMAMI_API_KEY` and `UMAMI_WEBSITE_ID` placeholders are removed.
- **Route:** `/dashboard-stats` in `src/App.tsx`, not linked from the menu.

## Constraints

- Follow existing code style; comment only the why.
- Never use the em dash character anywhere (code, copy, comments).
- Tests run with `node --test src/utils/*.test.ts`. Pure logic (age bands,
  BMI bands, small-count suppression, tallies, Excel column building, event
  validation) lives in pure modules under `src/utils/` with tests; the
  server functions import them.
- Nothing has ever been stored (Vercel had no Supabase URL, the old project
  no longer exists), so there is no data to migrate. Stats start at go-live.

## Left to the builder

- Layout and visual design within the site's existing look.
- SQL shape of the aggregates.
- Payload limits and validation details.
- The Excel library, within the rule above.

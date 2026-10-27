import { useCallback, useEffect, useMemo, useState } from 'react';
import './DashboardStats.css';
import {
  summarize, rangeStart, SMALL,
  type Breakdown, type Cell, type StoredEvent, type StoredSubmission,
} from '../utils/summary';
import { submissionSheet } from '../utils/excelRows';
import { FUNNEL_EN, SERVICE_EN } from '../utils/exportEnglish';
import type { Recommendation } from '../utils/recommendationEngine';

/* The password lives only for this tab: closing it logs out, and nothing
   about the dashboard survives in localStorage. */
const PASSWORD_KEY = 'sp_admin';

const RANGES = [
  { label: 'آخر 7 أيام', en: 'Last 7 days', days: 7 },
  { label: 'آخر 30 يومًا', en: 'Last 30 days', days: 30 },
  { label: 'آخر 90 يومًا', en: 'Last 90 days', days: 90 },
  { label: 'كل الفترة', en: 'All time', days: null },
] as const;
type Range = typeof RANGES[number];

const BAND_LABEL: Record<string, string> = {
  'ذكر': 'ذكور', 'أنثى': 'إناث',
  'نعم': 'يدخن', 'سابقاً': 'مدخن سابق', 'لا': 'لا يدخن',
  '0-17': 'أقل من 18', 'under 18.5': 'أقل من 18.5',
};

type Rows = { submissions: StoredSubmission[]; events: StoredEvent[] };

const fmt = (n: number) => n.toLocaleString('ar-SA');
const pct = (p: number | null) => (p === null ? '' : `${p.toFixed(1)}%`);
const showCell = (c: Cell) => (c.count === SMALL ? SMALL : fmt(c.count));

function BreakdownTable({ title, rows }: { title: string; rows: Breakdown }) {
  return (
    <div className="stats-card">
      <h3 className="text-lg font-bold mb-3">{title}</h3>
      <table className="stats-table">
        <tbody>
          {rows.map(({ key, value }) => (
            <tr key={key}>
              <td>{BAND_LABEL[key] ?? key}</td>
              <td>{showCell(value)}</td>
              <td className="text-gray-300">{pct(value.percent)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DashboardStats() {
  const [password, setPassword] = useState(() => sessionStorage.getItem(PASSWORD_KEY) ?? '');
  const [typed, setTyped] = useState('');
  const [authError, setAuthError] = useState(false);
  const [range, setRange] = useState<Range>(RANGES[1]);
  const [data, setData] = useState<Rows | null>(null);
  const [catalogue, setCatalogue] = useState<Recommendation[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [generatedAt] = useState(() => new Date());

  useEffect(() => {
    fetch('/recommendations.json')
      .then(r => r.json())
      .then(setCatalogue)
      .catch(error => console.error('Could not load the catalogue:', error));
  }, []);

  useEffect(() => {
    if (!password) return;
    let cancelled = false;
    setLoadError(null);
    const query = range.days === null ? '' : `?from=${encodeURIComponent(rangeStart(range.days))}`;
    fetch(`/api/stats${query}`, { headers: { 'x-admin-password': password } })
      .then(async response => {
        if (cancelled) return;
        if (response.status === 401) {
          sessionStorage.removeItem(PASSWORD_KEY);
          setPassword('');
          setAuthError(true);
          return;
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        setData(await response.json());
      })
      .catch(error => {
        console.error('Could not load stats:', error);
        if (!cancelled) setLoadError('تعذّر تحميل الإحصائيات. حاول مرة أخرى.');
      });
    return () => { cancelled = true; };
  }, [password, range]);

  const summary = useMemo(() => (data ? summarize(data.submissions, data.events) : null), [data]);
  const serviceName = useCallback(
    (id: number) => catalogue.find(r => r.id === id)?.service ?? `#${id}`,
    [catalogue],
  );

  const downloadExcel = () => {
    setLoadError(null);
    buildExcel().catch(error => {
      console.error('Could not build the Excel file:', error);
      setLoadError('تعذّر إنشاء ملف Excel. حاول مرة أخرى.');
    });
  };

  const buildExcel = async () => {
    if (!data || !summary) return;
    const { default: writeXlsxFile } = await import('write-excel-file/browser');
    const sheet = submissionSheet(data.submissions, catalogue, data.events);
    const asCell = (c: Cell) => (c.count === SMALL ? 'Fewer than 5' : c.count);
    const summaryRows = [
      ['Period', range.en],
      ['Site visitors', summary.headline.visitors],
      ['Completed screenings', summary.headline.completed],
      ['Recommendations given', summary.headline.recommendations],
      [],
      ...summary.funnel.map(f => [FUNNEL_EN[f.label] ?? f.label, f.devices]),
      [],
      ['Screening', 'People shown it', 'Book appointment clicks', 'Source clicks'],
      ...summary.perScreening.map(p => [SERVICE_EN[p.id] ?? serviceName(p.id), asCell(p.received), p.book, p.source]),
    ];
    await writeXlsxFile([
      { sheet: 'Submissions', data: [sheet.headers, ...sheet.rows] },
      { sheet: 'Summary', data: summaryRows },
    ]).toFile(`start-preventing-stats-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  if (!password) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-700 via-purple-800 to-teal-900 flex items-center justify-center p-4">
        <form
          className="bg-white/10 p-6 rounded-lg backdrop-blur-sm w-full max-w-sm space-y-4 text-white"
          onSubmit={e => {
            e.preventDefault();
            sessionStorage.setItem(PASSWORD_KEY, typed);
            setAuthError(false);
            setPassword(typed);
          }}
        >
          <h1 className="text-2xl font-bold">لوحة الإحصائيات</h1>
          <label htmlFor="admin-password" className="block">كلمة المرور</label>
          <input
            id="admin-password"
            type="password"
            value={typed}
            onChange={e => setTyped(e.target.value)}
            className="w-full p-3 rounded-lg bg-white/10 border border-white/20 focus:border-teal-300 focus:outline-none"
            dir="ltr"
            autoFocus
          />
          {authError && <p role="alert" className="text-red-200">كلمة المرور غير صحيحة</p>}
          <button type="submit" className="w-full bg-teal-500 hover:bg-teal-600 font-bold py-3 rounded-lg">دخول</button>
        </form>
      </div>
    );
  }

  const empty = summary !== null && summary.headline.visitors === 0 && summary.headline.completed === 0;
  const maxDaily = Math.max(1, ...(summary?.daily ?? []).map(d => Math.max(d.visitors, d.completed)));

  return (
    <div className="stats-page min-h-screen bg-gradient-to-br from-purple-700 via-purple-800 to-teal-900 text-white p-4 md:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="print-only stats-print-header">
          <h1>تقرير إحصائيات ابدأ الوقاية</h1>
          <p>الفترة: {range.label} · تاريخ الإنشاء: {generatedAt.toLocaleDateString('ar-SA')}</p>
        </header>

        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-bold">لوحة الإحصائيات</h1>
          <div className="flex flex-wrap gap-2">
            {RANGES.map(r => (
              <button
                key={r.label}
                onClick={() => setRange(r)}
                className={`px-3 py-2 rounded-lg ${r === range ? 'bg-teal-500' : 'bg-white/10 hover:bg-white/20'}`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="no-print flex flex-wrap items-center gap-3">
          <button onClick={() => window.print()} disabled={!summary} className="bg-white/10 hover:bg-white/20 px-4 py-2 rounded-lg font-bold">PDF</button>
          <button onClick={downloadExcel} disabled={!summary} className="bg-white/10 hover:bg-white/20 px-4 py-2 rounded-lg font-bold">Excel</button>
          <span className="text-sm text-yellow-200">يحتوي ملف Excel على بيانات صحية شخصية، لا تشاركه</span>
        </div>

        {loadError && <p role="alert" className="bg-red-500/20 text-red-100 p-4 rounded-lg">{loadError}</p>}
        {!summary && !loadError && <p>جارٍ التحميل…</p>}
        {empty && <p className="stats-card">لا توجد بيانات بعد في هذه الفترة.</p>}

        {summary && !empty && (
          <>
            <section className="stats-section grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                ['زوار الموقع', summary.headline.visitors],
                ['كشوفات مكتملة', summary.headline.completed],
                ['توصيات قُدّمت', summary.headline.recommendations],
              ].map(([label, value]) => (
                <div key={label} className="stats-card text-center">
                  <div className="text-4xl font-bold">{fmt(value as number)}</div>
                  <div className="text-gray-200 mt-1">{label}</div>
                </div>
              ))}
            </section>

            <section className="stats-section stats-card">
              <h2 className="text-xl font-bold mb-3">مسار الزوار</h2>
              <table className="stats-table">
                <tbody>
                  {summary.funnel.map(step => (
                    <tr key={step.label}>
                      <td>{step.label}</td>
                      <td>{fmt(step.devices)}</td>
                      <td className="text-gray-300">{pct(step.fromPrevious)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-gray-300 mt-2">كل نسبة من عدد الخطوة السابقة. كل شخص يُحسب مرة واحدة حسب جهازه.</p>
            </section>

            <section className="stats-section stats-card">
              <h2 className="text-xl font-bold mb-3">نتائج الكشف</h2>
              <p className="mb-3">
                متوسط التوصيات لكل شخص: {summary.avgRecommendations === null ? '' : summary.avgRecommendations.toFixed(1)}
              </p>
              <table className="stats-table">
                <thead>
                  <tr><th>الفحص</th><th>ظهر لـ</th><th>النسبة</th><th>حجز موعد</th><th>المصدر</th></tr>
                </thead>
                <tbody>
                  {summary.perScreening.map(p => (
                    <tr key={p.id}>
                      <td>{serviceName(p.id)}</td>
                      <td>{showCell(p.received)}</td>
                      <td className="text-gray-300">{pct(p.received.percent)}</td>
                      <td>{fmt(p.book)}</td>
                      <td>{fmt(p.source)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="stats-section">
              <h2 className="text-xl font-bold mb-3">من أكمل الكشف</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <BreakdownTable title="الجنس" rows={summary.gender} />
                <BreakdownTable title="الفئة العمرية" rows={summary.ageBands} />
                <BreakdownTable title="التدخين" rows={summary.smoking} />
                <BreakdownTable title="مؤشر كتلة الجسم" rows={summary.bmiBands} />
                <BreakdownTable title="الحمل (من سُئلن)" rows={[{ key: 'حامل', value: summary.pregnantAmongAsked }]} />
              </div>
            </section>

            <section className="stats-section stats-card">
              <h2 className="text-xl font-bold mb-3">النشاط اليومي</h2>
              <div className="stats-trend">
                {summary.daily.map(d => (
                  <div key={d.day} className="stats-trend-day" title={`${d.day}: ${d.visitors} زائر، ${d.completed} كشف`}>
                    <div className="stats-bar stats-bar-visitors" style={{ height: `${(d.visitors / maxDaily) * 100}%` }} />
                    <div className="stats-bar stats-bar-completed" style={{ height: `${(d.completed / maxDaily) * 100}%` }} />
                  </div>
                ))}
              </div>
              <p className="text-xs text-gray-300 mt-2">
                <span className="stats-key stats-bar-visitors" /> زوار
                <span className="stats-key stats-bar-completed ms-3" /> كشوفات مكتملة
                {summary.daily.length > 0 && ` · ${summary.daily[0].day} إلى ${summary.daily[summary.daily.length - 1].day}`}
              </p>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

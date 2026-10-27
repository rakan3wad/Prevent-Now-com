import { Shield } from 'lucide-react';
import { useEffect } from 'react';
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import Screening from './pages/Screening';
import Contact from './pages/Contact';
import DashboardStats from './pages/DashboardStats';
import { record } from './utils/recorder';

/* Each card is one of the questions the screening answers, so the mark is a
   question glyph rather than a topic icon: the four of them read as a list of
   things the visitor probably cannot answer, which is the point of the page. */
function PreventionCard({ title, description }: {
  title: string,
  description: string
}) {
  return (
    <div className="bg-white/10 backdrop-blur-lg p-6 rounded-2xl hover:transform hover:scale-105 transition-all duration-300 animate-fadeIn">
      <span
        aria-hidden="true"
        className="w-12 h-12 mb-4 rounded-xl bg-teal-300/15 text-teal-300 text-2xl font-bold flex items-center justify-center"
      >
        ؟
      </span>
      <h3 className="text-xl font-bold mb-2 text-white">{title}</h3>
      <p className="text-gray-200">{description}</p>
    </div>
  );
}

function Home() {
  const navigate = useNavigate();

  return (
    <>
      <header className="py-4 px-8 bg-white/10 backdrop-blur-sm fixed top-0 w-full z-50">
        <div className="container mx-auto px-4 flex justify-between items-center">
          <div onClick={() => navigate('/')} className="flex items-center gap-2 text-2xl font-bold text-white cursor-pointer">
            <Shield className="w-6 h-6 text-teal-300" />
            <span>ابدأ الوقاية</span>
          </div>
          <nav className="flex gap-4">
            <button onClick={() => navigate('/screening')} className="text-white hover:text-teal-300 transition">الكشف</button>
            <button onClick={() => navigate('/contact')} className="text-white hover:text-teal-300 transition">تواصل معنا</button>
          </nav>
        </div>
      </header>
      <main className="min-h-screen pt-24 px-8 bg-gradient-to-br from-purple-700 via-purple-800 to-teal-900">
        <div className="container mx-auto px-4 py-16">
          <div className="flex flex-col items-start space-y-8 animate-slideDown">
            {/* Sized down from text-6xl: the headline is a full sentence now,
                and at that size it took four lines on a phone. */}
            <h1 className="text-4xl md:text-5xl font-bold text-white mb-4 leading-tight max-w-3xl">
              هل تعرف الفحوصات التي تحتاجها هذه السنة؟
              <span className="block text-xl md:text-2xl text-teal-300 mt-3">الإجابة تبعد عنك دقيقتين</span>
            </h1>

            <p className="text-xl text-gray-200 max-w-2xl">
              لكل عمر وحالة صحية فحوصات وقائية موصى بها، ومعظمنا لا يعرف أيها يخصه. أجب عن بضعة أسئلة، واحصل على قائمتك أنت.
            </p>

            <button
              onClick={() => navigate('/screening')}
              className="bg-teal-500 hover:bg-teal-400 text-white font-bold py-3 px-8 rounded-full transition-all duration-300 transform hover:scale-105 hover:shadow-lg"
            >
              اعرف الإجابة
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 mt-16 animate-slideUp">
            <PreventionCard
              title="هل أحتاج فحص السكري؟"
              description="يعتمد على عمرك ووزنك وتاريخك العائلي"
            />
            <PreventionCard
              title="متى أبدأ فحص القولون؟"
              description="السن الموصى بها تختلف بحسب عوامل الخطر"
            />
            <PreventionCard
              title="هل التطعيمات تخصني؟"
              description="بعضها موصى به لأصحاب الأمراض المزمنة"
            />
            <PreventionCard
              title="وكم مرة أعيد الفحص؟"
              description="لكل فحص تكراره الخاص، لا قاعدة واحدة"
            />
          </div>

          <div className="mt-16 text-center">
            <button
              onClick={() => navigate('/contact')}
              className="bg-white/10 hover:bg-white/20 text-white font-bold py-3 px-8 rounded-lg transition-all duration-300 backdrop-blur-sm flex items-center mx-auto"
            >
              <i className="fas fa-envelope me-2"></i>
              تواصل معنا
            </button>
          </div>
        </div>
      </main>
    </>
  );
}

/** One page_view per route change. The dashboard's own visits are not visitors. */
function PageViews() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname !== '/dashboard-stats') record('page_view');
  }, [pathname]);
  return null;
}

function App() {
  return (
    <>
      <PageViews />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/screening" element={<Screening />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/dashboard-stats" element={<DashboardStats />} />
      </Routes>
    </>
  );
}

export default App;
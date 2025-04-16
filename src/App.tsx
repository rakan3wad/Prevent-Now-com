import React from 'react';
import { Shield, Heart, Users, Brain } from 'lucide-react';
import { Routes, Route, useNavigate } from 'react-router-dom';
import Screening from './pages/Screening';
import Contact from './pages/Contact';

function PreventionCard({ icon: Icon, title, description }: { 
  icon: React.ElementType, 
  title: string, 
  description: string 
}) {
  return (
    <div className="bg-white/10 backdrop-blur-lg p-6 rounded-2xl hover:transform hover:scale-105 transition-all duration-300 animate-fadeIn">
      <Icon className="w-12 h-12 mb-4 text-teal-300" />
      <h3 className="text-xl font-bold mb-2 text-white">{title}</h3>
      <p className="text-gray-200">{description}</p>
    </div>
  );
}

function Home() {
  const navigate = useNavigate();

  return (
    <>
      <header dir="rtl" className="py-4 px-8 bg-white/10 backdrop-blur-sm fixed top-0 w-full z-50">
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
      <main className="min-h-screen pt-24 px-8 bg-gradient-to-br from-purple-700 via-purple-800 to-teal-900 text-right">
        <div className="container mx-auto px-4 py-16">
          <div className="flex flex-col items-end space-y-8 animate-slideDown">
            <h1 className="text-6xl font-bold text-white mb-4 leading-tight">
              الوقاية
              <span className="block text-2xl text-teal-300 mt-2">خير من العلاج</span>
            </h1>
            
            <p className="text-xl text-gray-200 max-w-2xl">
              نقدم لكم أفضل الممارسات والنصائح للحفاظ على صحتكم وسلامتكم. الوقاية هي أساس الصحة المستدامة والحياة السعيدة.
            </p>

            <button 
              onClick={() => navigate('/screening')}
              className="bg-teal-500 hover:bg-teal-400 text-white font-bold py-3 px-8 rounded-full transition-all duration-300 transform hover:scale-105 hover:shadow-lg"
            >
              ابدأ رحلة الوقاية
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 mt-16 animate-slideUp">
            <PreventionCard
              icon={Shield}
              title="الحماية الشخصية"
              description="اتخاذ التدابير اللازمة لحماية نفسك والآخرين من المخاطر الصحية"
            />
            <PreventionCard
              icon={Heart}
              title="صحة القلب"
              description="الحفاظ على صحة القلب والأوعية الدموية من خلال نمط حياة صحي"
            />
            <PreventionCard
              icon={Users}
              title="صحة الأسرة"
              description="رعاية صحة جميع أفراد الأسرة من خلال التوعية والفحوصات الدورية"
            />
            <PreventionCard
              icon={Brain}
              title="الصحة النفسية"
              description="الاهتمام بالصحة النفسية والعقلية كجزء أساسي من الصحة العامة"
            />
          </div>

          <div className="mt-16 text-center">
            <button
              onClick={() => navigate('/contact')}
              className="bg-white/10 hover:bg-white/20 text-white font-bold py-3 px-8 rounded-lg transition-all duration-300 backdrop-blur-sm flex items-center mx-auto"
            >
              <i className="fas fa-envelope mr-2"></i>
              تواصل معنا
            </button>
          </div>
        </div>
      </main>
    </>
  );
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/screening" element={<Screening />} />
      <Route path="/contact" element={<Contact />} />
    </Routes>
  );
}

export default App;
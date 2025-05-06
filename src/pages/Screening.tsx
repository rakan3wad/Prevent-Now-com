import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import moment from 'moment-hijri';
moment.locale('ar-SA');
import "./Screening.css";
import { CalendarIcon } from '@heroicons/react/24/outline';
import "react-datepicker/dist/react-datepicker.css";
import { registerLocale } from "react-datepicker";
import ar from 'date-fns/locale/ar';
import DatePicker from '../components/DatePicker';
import { translateRecommendation } from '../utils/translations';
import '@fortawesome/fontawesome-free/css/all.css';
import ReactMarkdown from 'react-markdown';
import { supabase } from '../lib/supabase';

registerLocale('ar', ar);

interface Recommendation {
  id: number;
  population: string;
  recommendation: string;
  grade: string;
  url: string;
  conditions?: string[];
  bmiRange?: string;
  priorityScore?: number;
}

interface FormData {
  // Basic Info
  name: string;
  birthDate: Date | null;
  birthDateType: 'ميلادي' | 'هجري';
  gender: string;
  
  // Physical Measurements
  weight: string;
  height: string;
  
  // Pregnancy Info
  isPregnant: string;
  lastPeriodDate: Date | null;
  lastPeriodDateType: 'ميلادي' | 'هجري';
  
  // Smoking History
  smokingStatus: string;
  packYears?: string;
  quitDate?: Date;
  
  // Health Conditions
  cardiovascularRiskFactors: string[];
  mentalHealth: string[];
  physicalActivity: string;
  medicalHistory: string[];
  familyHistory: string[];
  currentMedications: string[];
  
  // Women's Health
  breastCancerScreeningDate?: Date;
  
  // Dental Health
  dentalHealth: string;
}

const Screening = () => {
  const recommendationsRef = React.useRef<HTMLHeadingElement | null>(null);
  const navigate = useNavigate();
  const [formData, setFormData] = useState<FormData>({
    // Basic Info
    name: '',
    birthDate: null,
    birthDateType: 'ميلادي',
    gender: '',
    
    // Physical Measurements
    weight: '',
    height: '',
    
    // Pregnancy Info
    isPregnant: '',
    lastPeriodDate: null,
    lastPeriodDateType: 'ميلادي',
    
    // Smoking History
    smokingStatus: '',
    
    // Health Conditions
    cardiovascularRiskFactors: [],
    mentalHealth: [],
    physicalActivity: '',
    medicalHistory: [],
    familyHistory: [],
    currentMedications: [],
    
    // Dental Health
    dentalHealth: ''
  });

  const [userRecommendations, setUserRecommendations] = useState<Recommendation[]>([]);
  const [showRecommendations, setShowRecommendations] = useState(false);

  // Scroll to recommendations when they appear
  useEffect(() => {
    if (showRecommendations && recommendationsRef.current) {
      recommendationsRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [showRecommendations]);
  const [showNoRecommendations, setShowNoRecommendations] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const [age, setAge] = useState<{ years: number; months: number; days: number } | null>(null);
  const [bmi, setBmi] = useState<number | null>(null);

  useEffect(() => {
    if (formData.birthDate) {
      const birthDate = new Date(formData.birthDate);
      const today = new Date();
      
      let years = today.getFullYear() - birthDate.getFullYear();
      let months = today.getMonth() - birthDate.getMonth();
      let days = today.getDate() - birthDate.getDate();
      
      if (months < 0) {
        years--;
        months += 12;
      }
      
      if (days < 0) {
        months--;
        days += 30;
      }
      
      setAge({ years, months, days });
    }
  }, [formData.birthDate]);

  useEffect(() => {
    if (formData.height && formData.weight) {
      const heightInMeters = Number(formData.height) / 100;
      const weightInKg = Number(formData.weight);
      if (heightInMeters > 0 && weightInKg > 0) {
        const calculatedBmi = weightInKg / (heightInMeters * heightInMeters);
        setBmi(Math.round(calculatedBmi * 10) / 10);
      }
    }
  }, [formData.height, formData.weight]);

  const getBMIClassification = (bmi: number): { text: string; color: string } => {
    if (bmi < 18.5) {
      return { text: 'نقص في الوزن', color: 'text-blue-500' };
    } else if (bmi >= 18.5 && bmi < 25) {
      return { text: 'وزن طبيعي', color: 'text-green-500' };
    } else if (bmi >= 25 && bmi < 30) {
      return { text: 'زيادة في الوزن', color: 'text-yellow-500' };
    } else {
      return { text: 'سمنة', color: 'text-red-500' };
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleMultiSelectChange = (name: keyof FormData, value: string) => {
    setFormData(prev => {
      // Type guard to ensure we're only working with array properties
      if (Array.isArray(prev[name])) {
        const currentArray = prev[name] as string[];
        return {
          ...prev,
          [name]: currentArray.includes(value)
            ? currentArray.filter(item => item !== value)
            : [...currentArray, value]
        };
      }
      return prev;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setShowRecommendations(false);
    setShowNoRecommendations(false);

    try {
      // Fetch recommendations from local JSON file
      let recommendations;
      try {
        // First try to use the static import
        const recommendationsModule = await import('../recommendations.json');
        recommendations = recommendationsModule.default || [];
      } catch (error) {
        console.error('Error importing recommendations:', error);
        // Fallback to fetch
        try {
          const response = await fetch('/recommendations.json');
          if (!response.ok) {
            throw new Error('Failed to fetch recommendations');
          }
          recommendations = await response.json();
        } catch (fetchError) {
          console.error('Error fetching recommendations:', fetchError);
          recommendations = [];
        }
      }

      // Calculate age in years for filtering
      const birthDate = new Date(formData.birthDate!);
      const today = new Date();
      const ageInYears = today.getFullYear() - birthDate.getFullYear();
      // We'll use this variable directly where needed instead
      // const isSmoker = formData.smokingStatus === 'نعم';
      const isPregnant = formData.isPregnant === 'نعم';
      const userGender = formData.gender;

      // Filter recommendations based on user criteria
      let filteredRecommendations = recommendations.filter(rec => {
        // Skip age check since age_years property doesn't exist in the data
        // Instead, we'll use the population field to make basic age-related decisions
        const popLower = (rec.population || '').toLowerCase();
        // Basic age filtering based on population text
        const isChildSpecific = popLower.includes('children') || popLower.includes('adolescents');
        const isAdultSpecific = popLower.includes('adults') || popLower.includes('men') || popLower.includes('women');
        
        // If it's child-specific and user is adult (18+)
        if (isChildSpecific && ageInYears >= 18) return false;
        
        // If it's adult-specific and user is child
        if (isAdultSpecific && ageInYears < 18) return false;
        
        // Check for specific age ranges in population
        if (popLower.includes('years')) {
          const ageRanges = popLower.match(/(\d+)\s*to\s*(\d+)\s*years/g) || [];
          const specificAges = popLower.match(/(\d+)\s*years/g) || [];
          
          if (ageRanges.length > 0 || specificAges.length > 0) {
            let ageMatches = false;
            
            // Check age ranges
            for (const range of ageRanges) {
              const [min, max] = range.match(/(\d+)/g)!.map(Number);
              if (ageInYears >= min && ageInYears <= max) {
                ageMatches = true;
                break;
              }
            }
            
            // Check specific ages
            for (const ageStr of specificAges) {
              // Handle cases like "65 years or older"
              if (ageStr.includes('or older')) {
                const minAge = parseInt(ageStr.match(/(\d+)/)![0]);
                if (ageInYears >= minAge) {
                  ageMatches = true;
                  break;
                }
              } 
              // Handle specific age
              else {
                const age = parseInt(ageStr.match(/(\d+)/)![0]);
                if (ageInYears === age) {
                  ageMatches = true;
                  break;
                }
              }
            }
            
            if (!ageMatches) return false;
          }
        }
        
        // Pregnancy: We'll use population text since pregnancy property may not exist
        const isPregnancyRelated = popLower.includes('pregnant') || popLower.includes('pregnancy');
        
        // If it's pregnancy-related and user is male
        if (isPregnancyRelated && userGender === 'ذكر') return false;
        
        // If it's pregnancy-related and user is female but not pregnant
        if (isPregnancyRelated && userGender === 'أنثى' && formData.isPregnant === 'لا') return false;
        // Gender: Use population text since gender property may not exist
        const isMaleSpecific = popLower.includes('men') && !popLower.includes('women');
        const isFemaleSpecific = popLower.includes('women') && !popLower.includes('men');
        
        if (userGender === 'ذكر' && isFemaleSpecific) return false;
        if (userGender === 'أنثى' && isMaleSpecific) return false;
        
        // 2. Gender and Pregnancy Status with more precise conditions in Arabic text
        const isWomenSpecificArabic = popLower.includes('نساء') || popLower.includes('سيدات');
        const isMenSpecificArabic = popLower.includes('رجال');
        const isPregnancyRelatedArabic = popLower.includes('حامل') || popLower.includes('حوامل');
        const isNonPregnancySpecific = popLower.includes('غير الحوامل');
        
        // Gender-specific checks using Arabic text
        if (userGender === 'ذكر' && isWomenSpecificArabic) return false;
        if (userGender === 'أنثى' && isMenSpecificArabic) return false;
        
        // Pregnancy-specific checks for women with more precise conditions
        if (userGender === 'أنثى') {
          if (isPregnant === 'نعم') {
            // For pregnant women, prioritize pregnancy-specific recommendations
            if (isNonPregnancySpecific) return false;
            if (isPregnancyRelatedArabic) {
              // Check if recommendation mentions specific trimester or pregnancy stage
              const isRelevantStage = true; // Add trimester-specific logic if needed
              return isRelevantStage;
            }
          } else if (isPregnant === 'لا') {
            // For non-pregnant women, exclude pregnancy-specific recommendations
            if (isPregnancyRelatedArabic && !isNonPregnancySpecific) return false;
          }
        }

        // 3. BMI-based recommendations with more specific matching
        if (rec.bmiRange && bmi) {
          const bmiRangeLower = rec.bmiRange.toLowerCase();
          let bmiMatches = false;

          if (bmi < 18.5) {
            bmiMatches = bmiRangeLower.includes('نقص في الوزن');
          } else if (bmi >= 18.5 && bmi < 25) {
            bmiMatches = bmiRangeLower.includes('وزن طبيعي');
          } else if (bmi >= 25 && bmi < 30) {
            bmiMatches = bmiRangeLower.includes('زيادة في الوزن');
          } else {
            bmiMatches = bmiRangeLower.includes('سمنة');
          }
          
          if (!bmiMatches) return false;
        }

        // 4. Medical History and Risk Factors with priority scoring
        if (rec.conditions) {
          // Count how many conditions match
          const matchingConditions = rec.conditions.filter(condition => 
            formData.medicalHistory.includes(condition) ||
            formData.cardiovascularRiskFactors.includes(condition) ||
            formData.familyHistory.includes(condition)
          );
          
          // If there are required conditions but none match, exclude the recommendation
          if (matchingConditions.length === 0) return false;
          
          // Add a priority score based on number of matching conditions
          rec.priorityScore = matchingConditions.length;
        }

        // 5. Smoking Status
        const isSmokingRelated = popLower.includes('مدخن') || popLower.includes('تدخين');
        if (isSmokingRelated) {
          const isSmoker = formData.smokingStatus === 'نعم';
          const isFormerSmoker = formData.smokingStatus === 'سابقاً';
          
          if (!isSmoker && !isFormerSmoker) return false;
          if (popLower.includes('مدخن حالي') && !isSmoker) return false;
          if (popLower.includes('مدخن سابق') && !isFormerSmoker) return false;
        }

        // 6. Physical Activity Level
        const isActivityRelated = popLower.includes('نشاط بدني') || popLower.includes('تمارين');
        if (isActivityRelated) {
          const activityLevel = formData.physicalActivity.toLowerCase();
          const matchesActivity = (
            (activityLevel.includes('قليل') && popLower.includes('قليل النشاط')) ||
            (activityLevel.includes('متوسط') && popLower.includes('متوسط النشاط')) ||
            (activityLevel.includes('عالي') && popLower.includes('عالي النشاط'))
          );
          if (!matchesActivity) return false;
        }

        return true;
      });

      // If user is pregnant, add all pregnancy-specific recommendations
      if (formData.isPregnant === 'نعم') {
        const pregnancyRecommendations = recommendations.filter((rec: any) => {
          const popLower = (rec.population || '').toLowerCase();
          return popLower.includes('pregnant') || popLower.includes('pregnancy');
        });
        pregnancyRecommendations.forEach(rec => {
          if (!filteredRecommendations.some(r => r.id === rec.id)) {
            filteredRecommendations.push(rec);
          }
        });
      }

      // Sort recommendations by priority
      const sortedRecommendations = filteredRecommendations.sort((a, b) => {
        // Sort by priority score (if exists)
        if (a.priorityScore && b.priorityScore) {
          return b.priorityScore - a.priorityScore;
        }
        // Prioritize condition-specific recommendations
        if (a.conditions && !b.conditions) return -1;
        if (!a.conditions && b.conditions) return 1;
        return 0;
      });

      // Store submission in Supabase (with fallback handling)
      try {
        // Attempt to store the screening data in Supabase
        // Use a timeout to prevent long waits if the server is unreachable
        const storeDataPromise = new Promise(async (resolve) => {
          try {
            const { error: submitError, data } = await supabase
              .from('screening_submissions')
              .insert([
                {
                  // Basic Info
                  birth_date: formData.birthDate,
                  birth_date_type: formData.birthDateType,
                  gender: formData.gender,
                  
                  // Physical Measurements
                  weight: formData.weight ? parseFloat(formData.weight) : null,
                  height: formData.height ? parseFloat(formData.height) : null,
                  bmi: bmi,
                  
                  // Pregnancy Info
                  is_pregnant: formData.isPregnant === 'نعم',
                  last_period_date: formData.lastPeriodDate,
                  last_period_date_type: formData.lastPeriodDateType,
                  
                  // Smoking History
                  smoking_status: formData.smokingStatus,
                  
                  // Health Conditions
                  cardiovascular_risk_factors: formData.cardiovascularRiskFactors,
                  mental_health: formData.mentalHealth,
                  physical_activity: formData.physicalActivity,
                  medical_history: formData.medicalHistory,
                  family_history: formData.familyHistory,
                  current_medications: formData.currentMedications,
                  
                  // Dental Health
                  dental_health: formData.dentalHealth,
                  
                  // Recommendations
                  recommendations: sortedRecommendations.map((rec: Recommendation) => ({
                    id: rec.id,
                    population: rec.population,
                    recommendation: rec.recommendation,
                    grade: rec.grade,
                    url: rec.url,
                    priority_score: rec.priorityScore || 0
                  }))
                }
              ]);

            if (submitError) {
              console.error('Error storing data:', submitError);
              // Continue to show recommendations even if storage fails
              console.warn('Continuing with recommendations display despite storage error');
            } else {
              console.log('Successfully stored screening data');
            }
            resolve(true);
          } catch (storageError: any) {
            console.error('Failed to store data:', storageError);
            // Log specific error details for debugging
            if (storageError.message) {
              console.error('Error message:', storageError.message);
            }
            if (storageError.code) {
              console.error('Error code:', storageError.code);
            }
            // Continue to show recommendations even if storage fails completely
            console.warn('Continuing with recommendations display despite storage failure');
            resolve(false);
          }
        });
        
        // Set a timeout for the storage operation
        const timeoutPromise = new Promise(resolve => {
          setTimeout(() => {
            console.warn('Storage operation timed out, continuing with recommendations display');
            resolve(false);
          }, 3000); // 3 second timeout
        });
        
        // Race between the storage operation and the timeout
        await Promise.race([storeDataPromise, timeoutPromise]);
      } catch (error) {
        console.error('Unexpected error during data storage:', error);
        // Continue with recommendations display regardless of errors
        console.warn('Continuing with recommendations display despite unexpected error');
      }

      setUserRecommendations(sortedRecommendations);
      setShowRecommendations(true);
      setShowNoRecommendations(sortedRecommendations.length === 0);
    } catch (error) {
      console.error('Error:', error);
      
      try {
        // Try to get recommendations from local file as a fallback
        const importedRecommendations = await import('../recommendations.json');
        const recommendations = importedRecommendations.default || [];
        
        // Do basic filtering based on user data
        const filteredRecommendations = recommendations.filter((rec: any) => {
          // Basic gender filter based on population text
          const popLower = rec.population?.toLowerCase() || '';
          const isFemaleSpecific = popLower.includes('نساء') || popLower.includes('سيدات');
          const isMaleSpecific = popLower.includes('رجال');
          
          if (formData.gender === 'ذكر' && isFemaleSpecific) return false;
          if (formData.gender === 'أنثى' && isMaleSpecific) return false;
          return true;
        });
        
        if (filteredRecommendations.length > 0) {
          console.warn('Error occurred but we have fallback recommendations to show, continuing...');
          setUserRecommendations(filteredRecommendations);
          setShowRecommendations(true);
          setShowNoRecommendations(false);
        } else {
          // Only show error message if we couldn't get recommendations
          alert('حدث خطأ أثناء معالجة البيانات. يرجى المحاولة مرة أخرى.');
        }
      } catch (fallbackError) {
        console.error('Fallback error:', fallbackError);
        alert('حدث خطأ أثناء معالجة البيانات. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const calculateBMI = (weight: number, height: number): number => {
    if (!weight || !height) return 0;
    const heightInMeters = height / 100;
    return weight / (heightInMeters * heightInMeters);
  };

  // Determine which questions to show based on age
  const showAdultQuestions = age && age.years >= 18;
  const showChildQuestions = age && age.years >= 2 && age.years < 18;
  const showInfantQuestions = age && age.years < 2;

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-700 via-purple-800 to-teal-900 text-right relative">
      {/* Loading Overlay */}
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
            onClick={() => window.location.href = '/contact'}
            className="bg-white text-purple-700 font-bold py-2 px-4 rounded-lg shadow-md hover:bg-gray-100 transition-colors duration-200 flex items-center"
          >
            <i className="fas fa-envelope mr-2"></i>
            تواصل معنا
          </button>
          <button
            onClick={() => window.location.href = '/'}
            className="bg-white text-purple-700 font-bold py-2 px-4 rounded-lg shadow-md hover:bg-gray-100 transition-colors duration-200 flex items-center"
          >
            <i className="fas fa-home mr-2"></i>
            الصفحة الرئيسية
          </button>
        </div>
      </div>
      <div className="container mx-auto px-4 md:px-8 lg:px-32 xl:px-64 py-8">
        <form onSubmit={handleSubmit} className="max-w-2xl mx-auto space-y-8">
          {/* Basic Info - Always show */}
          <div className="space-y-4">
            <h2 className="text-2xl text-white font-bold mb-4">المعلومات الأساسية</h2>
            
            <div className="space-y-4">
              <div>
                <label className="block text-white mb-2">تاريخ الميلاد</label>
                <DatePicker
                  value={formData.birthDate}
                  onChange={(date) => setFormData(prev => ({ ...prev, birthDate: date }))}
                  calendarType={formData.birthDateType}
                  onCalendarTypeChange={(type) => setFormData(prev => ({ ...prev, birthDateType: type }))}
                  locale="ar"
                  dateFormat="dd/MM/yyyy"
                  className="w-full p-2 rounded-lg bg-white/10 text-white"
                  placeholderText="اختر التاريخ"
                />
                {age && (
                  <div className="mt-2 text-teal-300">
                    العمر: {age.years} سنة و {age.months} شهر و {age.days} يوم
                  </div>
                )}
              </div>

              <div className="mb-4">
                <label className="block text-white mb-2">الجنس</label>
                <select
                  name="gender"
                  value={formData.gender}
                  onChange={handleInputChange}
                  className="w-full p-2 rounded-lg bg-white/10 text-white"
                >
                  <option value="">اختر</option>
                  <option value="ذكر">ذكر</option>
                  <option value="أنثى">أنثى</option>
                </select>
              </div>

              {/* Height and Weight - Show for everyone except newborns */}
              {(age?.years ?? 0) >= 1/365 && (
                <>
                  <div>
                    <label className="block text-white mb-2">الطول (سم)</label>
                    <input
                      type="number"
                      name="height"
                      value={formData.height}
                      onChange={handleInputChange}
                      className="w-full p-2 rounded-lg bg-white/10 text-white"
                      placeholder="170"
                      min="0"
                    />
                  </div>

                  <div>
                    <label className="block text-white mb-2">الوزن (كجم)</label>
                    <input
                      type="number"
                      name="weight"
                      value={formData.weight}
                      onChange={handleInputChange}
                      className="w-full p-2 rounded-lg bg-white/10 text-white"
                      placeholder="70"
                      min="0"
                    />
                    {bmi && (
                      <div className="mt-2">
                        <span className="text-teal-300">مؤشر كتلة الجسم: {bmi.toFixed(1)}</span>
                        <span className={`mr-2 ${getBMIClassification(bmi).color}`}>
                          ({getBMIClassification(bmi).text})
                        </span>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Adult Questions */}
          {showAdultQuestions && (
            <div className="space-y-4">
              <h2 className="text-2xl text-white font-bold mb-4">بيانات إضافية</h2>

              {/* Smoking Status */}
              <div className="mb-4">
                <label className="block text-white mb-2">هل تدخن؟</label>
                <select
                  name="smokingStatus"
                  value={formData.smokingStatus}
                  onChange={handleInputChange}
                  className="w-full p-2 rounded-lg bg-white/10 text-white"
                >
                  <option value="">اختر</option>
                  <option value="نعم">نعم</option>
                  <option value="لا">لا</option>
                </select>
              </div>

              {/* Pack Years - Only show if current or former smoker */}
              {(formData.smokingStatus === 'نعم') && (
                <div>
                  <label className="block text-white mb-2">عدد سنوات التدخين × عدد العلب يومياً</label>
                  <input
                    type="number"
                    name="packYears"
                    value={formData.packYears}
                    onChange={handleInputChange}
                    className="w-full p-2 rounded-lg bg-white/10 text-white"
                    placeholder="أدخل عدد سنوات التدخين"
                  />
                </div>
              )}

              {/* Pregnancy Question - Only show for adult females */}
              {formData.gender === 'أنثى' && (
                <div className="mb-4">
                  <label className="block text-white mb-2">هل أنتِ حامل؟</label>
                  <select
                    name="isPregnant"
                    value={formData.isPregnant}
                    onChange={handleInputChange}
                    className="w-full p-2 rounded-lg bg-white/10 text-white"
                  >
                    <option value="">اختر</option>
                    <option value="نعم">نعم</option>
                    <option value="لا">لا</option>
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Child-specific Questions */}
          {showChildQuestions && (
            <div className="space-y-4">
              {/* Add child-specific questions here */}
            </div>
          )}

          {/* Infant-specific Questions */}
          {showInfantQuestions && (
            <div className="space-y-4">
              <h2 className="text-2xl text-white font-bold mb-4">معلومات الرضيع</h2>
              {/* Add infant-specific questions here */}
            </div>
          )}

          {/* Submit Button */}
          <div className="flex justify-center mt-8">
            <button
              disabled={isLoading || !formData.birthDate}
              className={`bg-teal-500 hover:bg-teal-600 text-white font-bold py-3 px-8 rounded-lg text-lg transition-colors duration-200 ${
                (isLoading || !formData.birthDate) ? 'opacity-50 cursor-not-allowed' : ''
              }`}
            >
              {isLoading ? 'جاري التحميل...' : 'فحص'}
            </button>
          </div>

          {/* Recommendations Section */}
          {showRecommendations && (
            <div className="mt-8 mx-auto max-w-4xl px-4">
              <h2
  ref={recommendationsRef}
  className="text-3xl text-white font-bold mb-8 text-center"
>
  التوصيات المناسبة لك
</h2>
              {userRecommendations.length > 0 ? (
                <div className="space-y-8" dir="rtl">
                  {userRecommendations.map((rec) => (
                    <div
                      key={rec.id}
                      className="bg-white/10 p-8 rounded-lg border border-teal-500/30 hover:border-teal-500/50 transition-colors"
                    >
                      <div className="flex flex-col space-y-6">
                        <div className="flex flex-col items-center space-y-4">
                          <h3 className="text-xl font-semibold text-white text-center">{rec.population}</h3>
                          <div className="flex items-center gap-2">
                            <span className="px-4 py-2 text-sm bg-teal-500/20 text-teal-300 rounded-full text-center">
                              درجة التوصية: {rec.grade}
                            </span>
                          </div>
                        </div>
                        <ReactMarkdown className="markdown-content">{rec.recommendation}</ReactMarkdown>
                        <div className="flex justify-center">
                          <a
                            href={rec.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-teal-400 hover:text-teal-300 transition-colors text-sm flex items-center gap-2 group bg-white/5 px-4 py-2 rounded-lg"
                          >
                            <i className="fas fa-external-link-alt ml-2"></i>
                            المزيد من التفاصيل
                          </a>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center text-white bg-white/10 p-8 rounded-lg">
                  <i className="fas fa-info-circle text-4xl mb-4 text-teal-300"></i>
                  <p className="text-xl">لم نجد توصيات مناسبة لمعلوماتك الحالية</p>
                  <p className="text-gray-300 mt-2">يرجى التأكد من إدخال جميع المعلومات المطلوبة بشكل صحيح</p>
                </div>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

export default Screening;

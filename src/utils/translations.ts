// Grade translations
export const gradeTranslations: { [key: string]: string } = {
  'A': 'أ',
  'B': 'ب',
  'C': 'ج',
  'D': 'د',
  'I': 'غير محدد'
};

// Common phrases translations
export const recommendationTranslations: { [key: string]: string } = {
  // Organizations and titles
  'The USPSTF recommends': 'توصي فرقة العمل الأمريكية للخدمات الوقائية',
  'Practice Considerations': 'اعتبارات الممارسة',
  'clinicians': 'الأطباء السريريين',
  'physicians': 'الأطباء',
  'healthcare providers': 'مقدمي الرعاية الصحية',

  // Actions and verbs
  'screening': 'فحص',
  'refer': 'إحالة',
  'offer': 'تقديم',
  'provide': 'توفير',
  'recommend': 'توصي',
  'individualize': 'تخصيص',
  'determine': 'تحديد',
  'promote': 'تعزيز',
  'prevent': 'منع',
  'treat': 'علاج',
  'assess': 'تقييم',
  'evaluate': 'تقييم',
  'monitor': 'مراقبة',
  'identify': 'تحديد',
  'see': 'انظر',
  'consider': 'النظر في',

  // Conjunctions and prepositions
  'for': 'لـ',
  'or': 'أو',
  'and': 'و',
  'in': 'في',
  'with': 'مع',
  'without': 'بدون',
  'who': 'الذين',
  'that': 'أن',
  'to': 'إلى',
  'of': 'من',
  'on': 'على',
  'by': 'بواسطة',
  'through': 'من خلال',
  'between': 'بين',

  // Time-related terms
  'years': 'سنة',
  'months': 'شهر',
  'weeks': 'أسبوع',
  'days': 'يوم',
  'annually': 'سنوياً',
  'monthly': 'شهرياً',
  'weekly': 'أسبوعياً',
  'daily': 'يومياً',

  // Medical conditions and terms
  'high': 'مرتفع',
  'low': 'منخفض',
  'moderate': 'متوسط',
  'risk': 'خطر',
  'body mass index': 'مؤشر كتلة الجسم',
  'blood pressure': 'ضغط الدم',
  'diabetes': 'السكري',
  'cancer': 'السرطان',
  'heart disease': 'أمراض القلب',
  'cardiovascular disease': 'أمراض القلب والأوعية الدموية',
  'cardiovascular': 'القلب والأوعية الدموية',
  'obesity': 'السمنة',
  'overweight': 'زيادة الوزن',
  'depression': 'الاكتئاب',
  'anxiety': 'القلق',
  'hypertension': 'ارتفاع ضغط الدم',
  'cholesterol': 'الكوليسترول',

  // Lifestyle and interventions
  'exercise': 'التمارين الرياضية',
  'physical activity': 'النشاط البدني',
  'diet': 'النظام الغذائي',
  'healthy diet': 'نظام غذائي صحي',
  'smoking': 'التدخين',
  'alcohol': 'الكحول',
  'behavioral': 'السلوكي',
  'counseling': 'المشورة',
  'intervention': 'التدخل العلاجي',
  'interventions': 'التدخلات العلاجية',
  'prevention': 'الوقاية',
  'treatment': 'العلاج',
  'medication': 'الدواء',
  'therapy': 'العلاج',
  'cognitive': 'المعرفي',
  'mental': 'النفسي',

  // Population terms
  'pregnant': 'الحوامل',
  'pregnancy': 'الحمل',
  'women': 'النساء',
  'men': 'الرجال',
  'children': 'الأطفال',
  'adults': 'البالغين',
  'elderly': 'كبار السن',
  'patients': 'المرضى',
  'individuals': 'الأفراد',
  'population': 'السكان',

  // Healthcare terms
  'health': 'الصحة',
  'disease': 'المرض',
  'condition': 'الحالة',
  'symptoms': 'الأعراض',
  'signs': 'العلامات',
  'test': 'فحص',
  'examination': 'معاينة',
  'evaluation': 'تقييم',
  'assessment': 'تقييم',
  'monitoring': 'مراقبة',
  'follow-up': 'متابعة',
  'risk factors': 'عوامل الخطر',
  'benefit': 'فائدة',
  'benefits': 'فوائد',
  'service': 'خدمة',
  'services': 'خدمات',
  'information': 'معلومات',
  'section': 'قسم',
  'decision': 'قرار',
  'the decision': 'القرار',

  // Common phrases
  'may benefit': 'قد يستفيد',
  'may benefit most': 'قد يستفيد أكثر',
  'should receive': 'يجب أن يتلقى',
  'should be offered': 'يجب أن يُقدم له',
  'should be screened': 'يجب أن يخضع للفحص',
  'more information': 'مزيد من المعلومات'
};

export function translateRecommendation(text: string): string {
  let translatedText = text;

  // Replace grade references
  Object.entries(gradeTranslations).forEach(([eng, ar]) => {
    translatedText = translatedText.replace(new RegExp(`Grade ${eng}`, 'g'), `الدرجة ${ar}`);
  });

  // Sort translations by length (longest first) to handle phrases before individual words
  const sortedTranslations = Object.entries(recommendationTranslations).sort(
    (a, b) => b[0].length - a[0].length
  );

  // Replace common phrases
  sortedTranslations.forEach(([eng, ar]) => {
    // Create a case-insensitive regular expression that matches whole words
    const regex = new RegExp(`\\b${eng}\\b`, 'gi');
    translatedText = translatedText.replace(regex, ar);
  });

  return translatedText;
}

import React, { useState } from 'react';
import { supabase } from '../lib/supabase';

const Contact = () => {
  const [formData, setFormData] = useState({
    email: '',
    message: ''
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<{
    type: 'success' | 'error' | null;
    message: string;
  }>({ type: null, message: '' });

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const sendTelegramMessage = async (email: string, message: string) => {
    const botToken = import.meta.env.VITE_TELEGRAM_BOT_TOKEN;
    const chatId = import.meta.env.VITE_TELEGRAM_CHAT_ID;
    
    if (!botToken || !chatId) {
      throw new Error('Telegram configuration is missing');
    }
    
    const text = `New Contact Form Submission\n\nEmail: ${email}\nMessage: ${message}`;
    
    try {
      const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          chat_id: chatId,
          text: text,
        }),
      });
      
      if (!response.ok) {
        throw new Error('Failed to send Telegram message');
      }
    } catch (error) {
      console.error('Error sending Telegram message:', error);
      throw error;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setSubmitStatus({ type: null, message: '' });

    try {
      // Store in Supabase
      const { error: supabaseError } = await supabase
        .from('contact_messages')
        .insert([
          {
            email: formData.email,
            message: formData.message,
            created_at: new Date().toISOString(),
          }
        ]);

      if (supabaseError) throw supabaseError;

      // Send Telegram message
      await sendTelegramMessage(formData.email, formData.message);

      setSubmitStatus({
        type: 'success',
        message: 'تم إرسال رسالتك بنجاح! سنتواصل معك قريباً.'
      });
      setFormData({ email: '', message: '' });
    } catch (error) {
      console.error('Error submitting form:', error);
      setSubmitStatus({
        type: 'error',
        message: 'عذراً، حدث خطأ أثناء إرسال رسالتك. يرجى المحاولة مرة أخرى.'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-700 via-purple-800 to-teal-900 text-right">
      <div className="flex justify-between items-center p-4">
        <button
          onClick={() => window.location.href = '/'}
          className="bg-white text-purple-700 font-bold py-2 px-4 rounded-lg shadow-md hover:bg-gray-100 transition-colors duration-200 flex items-center"
        >
          <i className="fas fa-home mr-2"></i>
          الصفحة الرئيسية
        </button>
      </div>
      
      <div className="container mx-auto px-4 py-8 max-w-2xl">
        <h1 className="text-3xl font-bold text-white mb-8 text-center">تواصل معنا</h1>
        
        <form onSubmit={handleSubmit} className="space-y-6 bg-white/10 p-6 rounded-lg backdrop-blur-sm">
          <div>
            <label htmlFor="email" className="block text-white mb-2">البريد الإلكتروني</label>
            <input
              type="email"
              id="email"
              name="email"
              value={formData.email}
              onChange={handleInputChange}
              required
              className="w-full p-3 rounded-lg bg-white/10 text-white border border-white/20 focus:border-teal-300 focus:outline-none"
              placeholder="your@email.com"
              dir="ltr"
            />
          </div>
          
          <div>
            <label htmlFor="message" className="block text-white mb-2">رسالتك</label>
            <textarea
              id="message"
              name="message"
              value={formData.message}
              onChange={handleInputChange}
              required
              rows={5}
              className="w-full p-3 rounded-lg bg-white/10 text-white border border-white/20 focus:border-teal-300 focus:outline-none"
              placeholder="اكتب رسالتك هنا..."
            />
          </div>

          {submitStatus.type && (
            <div className={`p-4 rounded-lg ${
              submitStatus.type === 'success' ? 'bg-green-500/20 text-green-100' : 'bg-red-500/20 text-red-100'
            }`}>
              {submitStatus.message}
            </div>
          )}
          
          <button
            type="submit"
            disabled={isSubmitting}
            className={`w-full py-3 px-6 rounded-lg font-bold text-white transition-colors duration-200 ${
              isSubmitting
                ? 'bg-gray-500 cursor-not-allowed'
                : 'bg-teal-600 hover:bg-teal-700'
            }`}
          >
            {isSubmitting ? 'جاري الإرسال...' : 'إرسال'}
          </button>
        </form>
      </div>
    </div>
  );
};

export default Contact;

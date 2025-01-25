import React, { useState, useEffect } from 'react';
import moment from 'moment-hijri';
import { CalendarIcon } from '@heroicons/react/24/outline';

interface DatePickerProps {
  label?: string;
  value: Date | null;
  onChange: (date: Date | null) => void;
  calendarType: 'ميلادي' | 'هجري';
  onCalendarTypeChange: (type: 'ميلادي' | 'هجري') => void;
}

interface DateParts {
  year: string;
  month: string;
  day: string;
}

const DatePicker: React.FC<DatePickerProps> = ({
  label = 'التاريخ',
  value,
  onChange,
  calendarType,
  onCalendarTypeChange,
}) => {
  const [dateParts, setDateParts] = useState<DateParts>({ year: '', month: '', day: '' });

  // Update date parts when value changes
  useEffect(() => {
    if (value) {
      const m = moment(value);
      if (calendarType === 'هجري') {
        setDateParts({
          year: m.iYear().toString(),
          month: (m.iMonth() + 1).toString().padStart(2, '0'),
          day: m.iDate().toString().padStart(2, '0')
        });
      } else {
        setDateParts({
          year: m.year().toString(),
          month: (m.month() + 1).toString().padStart(2, '0'),
          day: m.date().toString().padStart(2, '0')
        });
      }
    } else {
      setDateParts({ year: '', month: '', day: '' });
    }
  }, [value, calendarType]);

  const getYearOptions = () => {
    const currentYear = calendarType === 'هجري' ? moment().iYear() : new Date().getFullYear();
    const startYear = calendarType === 'هجري' ? 1356 : 1940;
    const years = [];
    for (let year = currentYear; year >= startYear; year--) {
      years.push(year);
    }
    return years;
  };

  const getMonthOptions = () => {
    if (calendarType === 'هجري') {
      return [
        { value: "01", label: "محرم" },
        { value: "02", label: "صفر" },
        { value: "03", label: "ربيع الأول" },
        { value: "04", label: "ربيع الثاني" },
        { value: "05", label: "جمادى الأولى" },
        { value: "06", label: "جمادى الآخرة" },
        { value: "07", label: "رجب" },
        { value: "08", label: "شعبان" },
        { value: "09", label: "رمضان" },
        { value: "10", label: "شوال" },
        { value: "11", label: "ذو القعدة" },
        { value: "12", label: "ذو الحجة" }
      ];
    }
    return [
      { value: "01", label: "يناير" },
      { value: "02", label: "فبراير" },
      { value: "03", label: "مارس" },
      { value: "04", label: "أبريل" },
      { value: "05", label: "مايو" },
      { value: "06", label: "يونيو" },
      { value: "07", label: "يوليو" },
      { value: "08", label: "أغسطس" },
      { value: "09", label: "سبتمبر" },
      { value: "10", label: "أكتوبر" },
      { value: "11", label: "نوفمبر" },
      { value: "12", label: "ديسمبر" }
    ];
  };

  const getDayOptions = () => {
    const days = [];
    for (let day = 1; day <= 31; day++) {
      const dayStr = day.toString().padStart(2, '0');
      days.push({ value: dayStr, label: dayStr });
    }
    return days;
  };

  const handleDatePartChange = (value: string, part: keyof DateParts) => {
    const newParts = { ...dateParts, [part]: value };
    setDateParts(newParts);

    // Only create date if all parts are filled
    if (newParts.year && newParts.month && newParts.day) {
      try {
        let newDate;
        if (calendarType === 'هجري') {
          const m = moment();
          m.iYear(parseInt(newParts.year));
          m.iMonth(parseInt(newParts.month) - 1);
          m.iDate(parseInt(newParts.day));
          newDate = m.toDate();
        } else {
          const m = moment();
          m.year(parseInt(newParts.year));
          m.month(parseInt(newParts.month) - 1);
          m.date(parseInt(newParts.day));
          newDate = m.toDate();
        }
        onChange(newDate);
      } catch (error) {
        console.error('Invalid date:', error);
        onChange(null);
      }
    } else {
      onChange(null);
    }
  };

  return (
    <div className="date-picker-wrapper space-y-2" dir="rtl">
      {label && (
        <label className="form-label block text-teal-300">{label}</label>
      )}
      <div className="date-picker-container flex flex-col gap-4">
        {/* Calendar Type Toggle */}
        <div className="calendar-type-toggle flex bg-white/5 rounded-lg p-1">
          <button
            type="button"
            onClick={() => onCalendarTypeChange('ميلادي')}
            className={`flex-1 px-4 py-1 rounded-md transition-colors ${
              calendarType === 'ميلادي'
                ? 'bg-teal-400 text-gray-900'
                : 'text-white hover:bg-white/10'
            }`}
          >
            ميلادي
          </button>
          <button
            type="button"
            onClick={() => onCalendarTypeChange('هجري')}
            className={`flex-1 px-4 py-1 rounded-md transition-colors ${
              calendarType === 'هجري'
                ? 'bg-teal-400 text-gray-900'
                : 'text-white hover:bg-white/10'
            }`}
          >
            هجري
          </button>
        </div>

        <div className="date-picker-selects flex flex-col gap-2 w-full">
          {/* Year Dropdown */}
          <select
            value={dateParts.year}
            onChange={(e) => handleDatePartChange(e.target.value, 'year')}
            className="date-select w-full bg-white/5 border border-teal-400/30 rounded-lg px-4 py-2 text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-teal-400 text-center appearance-none"
          >
            <option value="">السنة</option>
            {getYearOptions().map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>

          {/* Month and Day Container */}
          <div className="flex gap-2">
            {/* Month Dropdown */}
            <select
              value={dateParts.month}
              onChange={(e) => handleDatePartChange(e.target.value, 'month')}
              className="date-select flex-1 bg-white/5 border border-teal-400/30 rounded-lg px-4 py-2 text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-teal-400 text-center appearance-none"
            >
              <option value="">الشهر</option>
              {getMonthOptions().map((month) => (
                <option key={month.value} value={month.value}>
                  {month.label}
                </option>
              ))}
            </select>

            {/* Day Dropdown */}
            <select
              value={dateParts.day}
              onChange={(e) => handleDatePartChange(e.target.value, 'day')}
              className="date-select flex-1 bg-white/5 border border-teal-400/30 rounded-lg px-4 py-2 text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-teal-400 text-center appearance-none"
            >
              <option value="">اليوم</option>
              {getDayOptions().map((day) => (
                <option key={day.value} value={day.value}>
                  {day.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DatePicker;

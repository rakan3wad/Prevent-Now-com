import React, { useState, useEffect } from 'react';
import moment from 'moment-hijri';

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

  /**
   * Days actually available in the selected month, so the user cannot pick
   * 31 February and silently end up with a different date than they chose.
   */
  const daysInSelectedMonth = (): number => {
    const year = parseInt(dateParts.year, 10);
    const month = parseInt(dateParts.month, 10);
    if (!year || !month) return calendarType === 'هجري' ? 30 : 31;
    if (calendarType === 'هجري') {
      try {
        return moment.iDaysInMonth(year, month - 1);
      } catch {
        return 30;
      }
    }
    return new Date(year, month, 0).getDate();
  };

  const getDayOptions = () => {
    const max = daysInSelectedMonth();
    const days = [];
    for (let day = 1; day <= max; day++) {
      const dayStr = day.toString().padStart(2, '0');
      days.push({ value: dayStr, label: dayStr });
    }
    return days;
  };

  /**
   * Build the date from the three parts alone. The previous version mutated
   * `moment()` (today), so the resulting date inherited today's time and
   * could roll over when today's day-of-month did not exist in the target
   * month.
   */
  const buildDate = (parts: DateParts): Date | null => {
    const year = parseInt(parts.year, 10);
    const month = parseInt(parts.month, 10);
    const day = parseInt(parts.day, 10);
    if (!year || !month || !day) return null;

    const m = calendarType === 'هجري'
      ? moment(`${year}/${month}/${day}`, 'iYYYY/iM/iD')
      : moment(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, 'YYYY-MM-DD');

    if (!m.isValid()) return null;
    m.startOf('day');
    return m.toDate();
  };

  const handleDatePartChange = (value: string, part: keyof DateParts) => {
    const newParts = { ...dateParts, [part]: value };

    // Changing year or month can shorten the month; drop a now-invalid day.
    if (part !== 'day' && newParts.day) {
      const year = parseInt(newParts.year, 10);
      const month = parseInt(newParts.month, 10);
      if (year && month) {
        const max = calendarType === 'هجري'
          ? (() => { try { return moment.iDaysInMonth(year, month - 1); } catch { return 30; } })()
          : new Date(year, month, 0).getDate();
        if (parseInt(newParts.day, 10) > max) newParts.day = '';
      }
    }

    setDateParts(newParts);
    onChange(buildDate(newParts));
  };

  return (
    <div className="date-picker-wrapper space-y-2">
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
            autoComplete="off"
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
              autoComplete="off"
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
              autoComplete="off"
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

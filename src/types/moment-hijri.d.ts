declare module 'moment-hijri' {
  import { Moment, MomentInput } from 'moment';

  interface HijriMoment extends Moment {
    iYear(): number;
    iYear(y: number): HijriMoment;
    iMonth(): number;
    iMonth(m: number): HijriMoment;
    iDate(): number;
    iDate(d: number): HijriMoment;
  }

  interface HijriStatic {
    (input?: MomentInput, format?: string): HijriMoment;
    locale(l: string): string;
    iDaysInMonth(year: number, month: number): number;
  }

  const momentHijri: HijriStatic;
  export = momentHijri;
}

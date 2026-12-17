import { clock } from './clock';

export const BUSINESS_TIMEZONE = 'Africa/Lagos';

const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});

export function addMonths(date: Date, months: number): Date {
  const result = parseDateString(toDateString(date));
  const day = result.getUTCDate();
  const targetMonth = result.getUTCMonth() + months;
  result.setUTCDate(1);
  result.setUTCMonth(targetMonth);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export function toDateString(date: Date): string {
  return calendar.format(date);
}

export function parseDateString(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function isPastDue(dueDate: string, now: Date = clock.now()): boolean {
  return dueDate < toDateString(now);
}

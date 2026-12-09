import { dateOnlyToUtc, daysInMonth, isYearMonth } from '@expense-tracker/shared';

export function shiftMonth(month: string, delta: number): string | undefined {
  if (!isYearMonth(month)) return undefined;
  const index = (Number(month.slice(0, 4)) - 1) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  if (index < 0 || index >= 9999 * 12) return undefined;
  return `${String(Math.floor(index / 12) + 1).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}
export function monthCells(month: string): (string | null)[] {
  if (!isYearMonth(month)) throw new RangeError('Invalid calendar month.');
  const count = daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
  const offset = (dateOnlyToUtc(`${month}-01`).getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_value, index) =>
    index >= offset && index < offset + count
      ? `${month}-${String(index - offset + 1).padStart(2, '0')}`
      : null,
  );
}
export function dateInMonth(month: string, day: string): string {
  const last = daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
  return `${month}-${String(Math.min(last, Number(day.slice(8, 10)))).padStart(2, '0')}`;
}
export function shiftDate(date: string, amount: number) {
  const value = dateOnlyToUtc(date);
  value.setUTCDate(value.getUTCDate() + amount);
  if (value.getUTCFullYear() < 1 || value.getUTCFullYear() > 9999) return undefined;
  return value.toISOString().slice(0, 10);
}

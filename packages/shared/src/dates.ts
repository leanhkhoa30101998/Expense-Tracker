export function isLeapYear(year: number): boolean {
  if (!Number.isInteger(year) || year < 1 || year > 9999) return false;
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function daysInMonth(year: number, month: number): number {
  if (
    !Number.isInteger(year) ||
    year < 1 ||
    year > 9999 ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    throw new RangeError('Năm hoặc tháng không hợp lệ.');
  }
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function isDateOnly(value: string): boolean {
  if (value.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

export function isYearMonth(value: string): boolean {
  if (value.length !== 7 || !/^\d{4}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  return year >= 1 && month >= 1 && month <= 12;
}

export function monthBounds(value: string): { from: string; to: string } {
  if (!isYearMonth(value)) throw new RangeError('Tháng không hợp lệ.');
  return {
    from: `${value}-01`,
    to: `${value}-${daysInMonth(Number(value.slice(0, 4)), Number(value.slice(5, 7)))}`,
  };
}

/** Converts a supplied calendar date for Prisma DATE; never infers today's date on the server. */
export function dateOnlyToUtc(value: string): Date {
  if (!isDateOnly(value)) throw new RangeError('Ngày không hợp lệ.');
  return new Date(`${value}T00:00:00.000Z`);
}

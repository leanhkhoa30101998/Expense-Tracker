import { describe, expect, it } from 'vitest';

import {
  dateOnlyToUtc,
  daysInMonth,
  isDateOnly,
  isLeapYear,
  isYearMonth,
  monthBounds,
} from './dates.js';

describe('calendar date helpers', () => {
  it.each(['2024-02-29', '2000-02-29', '2026-12-31', '0001-01-01', '9999-12-31'])(
    'accepts a real YYYY-MM-DD date: %s',
    (date) => {
      expect(isDateOnly(date)).toBe(true);
      expect(dateOnlyToUtc(date).toISOString()).toBe(`${date}T00:00:00.000Z`);
    },
  );

  it.each([
    '1900-02-29',
    '2026-02-29',
    '2026-04-31',
    '2026-00-01',
    '2026-13-01',
    '2026-12-00',
    '2026-1-01',
    '0000-01-01',
    '2026-12-31T00:00:00Z',
    '2026-12-31\n',
    ' 2026-12-31',
  ])('rejects an invalid or non-canonical date: %s', (date) => {
    expect(isDateOnly(date)).toBe(false);
    expect(() => dateOnlyToUtc(date)).toThrow();
  });

  it('handles leap-year century rules and inclusive month bounds', () => {
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(0)).toBe(false);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(monthBounds('2024-02')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(monthBounds('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthBounds('9999-12')).toEqual({ from: '9999-12-01', to: '9999-12-31' });
  });

  it.each(['0000-01', '2026-0', '2026-13', '2026-01\n', '2026-01-01'])(
    'rejects invalid month filters: %s',
    (month) => {
      expect(isYearMonth(month)).toBe(false);
      expect(() => monthBounds(month)).toThrow();
    },
  );
});

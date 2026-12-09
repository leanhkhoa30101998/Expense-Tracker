import { describe, expect, it } from 'vitest';
import { todayInTimezone } from './today';

describe('client calendar date', () => {
  it('uses the supplied user timezone at UTC midnight and across year boundaries', () => {
    const instant = new Date('2026-12-31T23:30:00Z');
    expect(todayInTimezone('Asia/Ho_Chi_Minh', instant)).toBe('2027-01-01');
    expect(todayInTimezone('America/Los_Angeles', instant)).toBe('2026-12-31');
    expect(todayInTimezone('UTC', new Date('0001-01-01T00:00:00Z'))).toBe('0001-01-01');
  });
});

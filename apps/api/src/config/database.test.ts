import { describe, expect, it } from 'vitest';

import { testDatabaseUrl } from './database.js';

describe('test database safety guard', () => {
  it('accepts only a dedicated local test database and prefers TEST_DATABASE_URL', () => {
    const url = 'postgresql://user:dummy@127.0.0.1:55432/expense_tracker_test?schema=public';
    expect(
      testDatabaseUrl({ TEST_DATABASE_URL: url, DATABASE_URL: 'postgresql://prod/prod' }),
    ).toBe(url);
    expect(testDatabaseUrl({ DATABASE_URL: url })).toBe(url);
  });

  it.each([
    'postgresql://user:dummy@production.example/expense_tracker_test',
    'postgresql://user:dummy@localhost/expense_tracker',
    'postgresql://user:dummy@localhost/expense_tracker_test?schema=private',
    'postgresql://user:dummy@localhost/expense_tracker_test?schema=public&schema=private',
    'postgresql://user:dummy@localhost/expense_tracker_test?host=production.example',
    'postgresql://user:dummy@localhost/expense_tracker_test?database=production',
    'https://localhost/expense_tracker_test',
  ])('refuses an unsafe target: %s', (TEST_DATABASE_URL) => {
    expect(() => testDatabaseUrl({ TEST_DATABASE_URL })).toThrow('Refusing test DB access');
  });

  it('rejects missing/invalid URLs without logging credentials', () => {
    expect(() => testDatabaseUrl({})).toThrow('Set TEST_DATABASE_URL');
    const secret = 'private-test-db-password';
    try {
      testDatabaseUrl({ TEST_DATABASE_URL: secret });
      expect.fail('Unsafe test URL must be rejected');
    } catch (error) {
      expect(String(error)).not.toContain(secret);
    }
  });
});

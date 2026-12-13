import { describe, expect, it } from 'vitest';

import { databaseDriver } from './connection.js';
import { readEnv } from './env.js';

describe('Prisma connection selection', () => {
  it('keeps local PostgreSQL on pg and uses Neon adapter only for pooled TLS connections', () => {
    expect(databaseDriver('postgresql://local@127.0.0.1/app_test')).toBe('pg');
    expect(
      databaseDriver(
        'postgresql://u:p@ep-sample-pooler.ap-southeast-1.aws.neon.tech/app?sslmode=require',
      ),
    ).toBe('neon');
  });
  it.each([
    'postgresql://u:p@ep-sample.ap-southeast-1.aws.neon.tech/app?sslmode=require',
    'postgresql://u:p@ep-sample-pooler.ap-southeast-1.aws.neon.tech/app',
  ])('blocks unpooled/non-TLS Neon runtime %s', (DATABASE_URL) => {
    expect(() =>
      readEnv({ DATABASE_URL, JWT_SECRET: 'test-only-secret-more-than-32-characters' }),
    ).toThrow('DATABASE_URL');
  });
  it.each([
    '&sslmode=disable',
    '&sslmode=require',
    '&host=production.example',
    '&options=-csearch_path%3Dprivate',
    '&schema=private',
  ])('blocks ambiguous or unsafe Neon parameters %s', (query) => {
    expect(() =>
      databaseDriver(
        'postgresql://u:p@ep-sample-pooler.ap-southeast-1.aws.neon.tech/app?sslmode=require' +
          query,
      ),
    ).toThrow();
  });
});

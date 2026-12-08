import { describe, expect, it } from 'vitest';

import { ConfigurationError, readEnv } from './env.js';

const base = { DATABASE_URL: 'postgresql://ci-user:dummy@127.0.0.1:5432/expense_tracker_test' };

describe('environment configuration', () => {
  it('uses local defaults and falls back to the database URL for direct connections', () => {
    const config = readEnv(base);
    expect(config).toMatchObject({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 3001,
      WEB_ORIGIN: 'http://localhost:5173',
      DIRECT_URL: base.DATABASE_URL,
    });
  });

  it('reads configured values and normalizes the web origin', () => {
    expect(
      readEnv({
        ...base,
        NODE_ENV: 'production',
        PORT: '4001',
        WEB_ORIGIN: 'https://example.com/',
      }),
    ).toMatchObject({ NODE_ENV: 'production', PORT: 4001, WEB_ORIGIN: 'https://example.com' });
  });

  it.each(['0', '-1', '65536', 'not-a-port', '1.5'])('rejects an invalid port: %s', (PORT) => {
    expect(() => readEnv({ ...base, PORT })).toThrow(ConfigurationError);
  });

  it.each([
    'https://example.com/path',
    'https://example.com?query=1',
    'https://user:password@example.com',
    'https://*.example.com',
    'capacitor://localhost',
  ])('rejects a non-web or non-exact configured origin: %s', (WEB_ORIGIN) => {
    expect(() => readEnv({ ...base, WEB_ORIGIN })).toThrow(ConfigurationError);
  });

  it('rejects a non-PostgreSQL database URL', () => {
    expect(() => readEnv({ DATABASE_URL: 'https://example.com/database' })).toThrow('DATABASE_URL');
  });

  it('reports missing fields without including credential values', () => {
    const credential = 'private-database-credential';
    try {
      readEnv({ DATABASE_URL: credential });
      expect.fail('Invalid environment must be rejected');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigurationError);
      expect(String(error)).toContain('DATABASE_URL');
      expect(String(error)).not.toContain(credential);
    }
    expect(() => readEnv({})).toThrow('DATABASE_URL');
  });
});

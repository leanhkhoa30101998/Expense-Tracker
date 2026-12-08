import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export function databaseEnvironment(): Record<string, string | undefined> {
  const path = new URL('../../../../.env', import.meta.url);
  const file = existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {};
  return { ...file, ...process.env };
}

export function testDatabaseUrl(environment = databaseEnvironment()): string {
  const value = environment.TEST_DATABASE_URL ?? environment.DATABASE_URL;
  if (!value || !URL.canParse(value)) {
    throw new Error(
      'Set TEST_DATABASE_URL to a dedicated local PostgreSQL database ending in _test.',
    );
  }
  const url = new URL(value);
  const name = decodeURIComponent(url.pathname.slice(1));
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    !/^[a-zA-Z0-9_]+_test$/.test(name) ||
    [...url.searchParams.keys()].some((key) => key !== 'schema') ||
    url.searchParams.getAll('schema').length > 1 ||
    url.searchParams.getAll('schema').some((schema) => schema !== 'public')
  ) {
    throw new Error(
      'Refusing test DB access: use loopback PostgreSQL, a dedicated *_test DB and public schema.',
    );
  }
  return value;
}

// Shared helpers for DB-backed API tests. Not imported by application code.
import type { LightMyRequestResponse } from 'fastify';

import { buildApp } from '../build-app.js';
import { testDatabaseUrl } from '../config/database.js';
import { readEnv } from '../config/env.js';
import { createPrismaClient, type Database } from '../plugins/prisma.js';
import { AppError } from './errors.js';
import type { GoogleIdentity, GoogleVerifier } from './google-verify.js';

export const WEB_ORIGIN = 'http://localhost:5173';
export const WEB_HEADERS = { origin: WEB_ORIGIN, 'x-client': 'web' } as const;
export const NATIVE_HEADERS = { 'x-client': 'native' } as const;
export const TEST_JWT_SECRET = 'test-only-jwt-secret-with-32-plus-characters';

/** Resolves and validates the dedicated *_test target before any client is constructed. */
export function createTestDatabase(): { db: Database; url: string } {
  const url = testDatabaseUrl();
  return { db: createPrismaClient(url), url };
}

export async function resetDatabase(db: Database, url: string) {
  testDatabaseUrl({ TEST_DATABASE_URL: url });
  const [target] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  if (!target?.name.endsWith('_test')) throw new Error('Refusing to truncate a non-test database');
  await db.$executeRaw`
    TRUNCATE TABLE "IdempotencyRecord", "Session", "Transaction", "Transfer", "Category", "Wallet", "LedgerInvitation", "Membership", "Ledger", "User"
    RESTART IDENTITY CASCADE
  `;
}

export function testConfig(overrides: Record<string, string> = {}) {
  return readEnv({
    NODE_ENV: 'test',
    DATABASE_URL: testDatabaseUrl(),
    WEB_ORIGIN,
    JWT_SECRET: TEST_JWT_SECRET,
    GOOGLE_CLIENT_IDS: 'test-web-client',
    ...overrides,
  });
}

/** Maps fake ID tokens to identities; records calls so tests can prove early rejection. */
export class FakeGoogleVerifier implements GoogleVerifier {
  readonly identities = new Map<string, GoogleIdentity>();
  calls = 0;

  verify(idToken: string): Promise<GoogleIdentity> {
    this.calls += 1;
    const identity = this.identities.get(idToken);
    if (!identity) {
      return Promise.reject(
        new AppError('INVALID_GOOGLE_TOKEN', 401, 'Đăng nhập Google không hợp lệ.'),
      );
    }
    return Promise.resolve(identity);
  }
}

export function createTestApp(
  db: Database,
  options: { verifier?: GoogleVerifier; config?: ReturnType<typeof testConfig> } = {},
) {
  return buildApp({
    config: options.config ?? testConfig(),
    prisma: db,
    googleVerifier: options.verifier ?? new FakeGoogleVerifier(),
  });
}

export function cookiesOf(response: LightMyRequestResponse): Record<string, string> {
  return Object.fromEntries(response.cookies.map((cookie) => [cookie.name, cookie.value]));
}

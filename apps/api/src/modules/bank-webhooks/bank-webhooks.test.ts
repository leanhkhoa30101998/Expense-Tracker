import { createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest';
import {
  createTestApp,
  createTestDatabase,
  NATIVE_HEADERS,
  resetDatabase,
  testConfig,
} from '../../lib/test-app.js';

const { db, url } = createTestDatabase();
const secret = 'local-fixture-only-webhook-secret';
const accountNumber = '000000000001';
const fixture = {
  id: 45001,
  gateway: 'TPBank',
  accountNumber,
  transferType: 'out',
  transferAmount: 150000,
  transactionDate: '2026-12-17 00:01:00',
  content: 'Ăn trưa',
};
let app: ReturnType<typeof createTestApp>;
let actorId: string;
let ledgerId: string;
let walletId: string;
let categoryId: string;

function connectionConfig() {
  return JSON.stringify({
    id: 'trial',
    bank: fixture.gateway,
    accountNumber,
    secret,
    actorId,
    ledgerId,
    walletId,
    categoryId,
  });
}

beforeEach(async () => {
  await resetDatabase(db, url);
  const bootstrap = createTestApp(db);
  try {
    const login = await bootstrap.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      headers: NATIVE_HEADERS,
      payload: { email: 'sepay@example.test' },
    });
    expect(login.statusCode).toBe(200);
    actorId = login.json<{ user: { id: string } }>().user.id;
  } finally {
    await bootstrap.close();
  }
  ledgerId = (await db.membership.findFirstOrThrow({ where: { userId: actorId } })).ledgerId;
  walletId = (await db.wallet.findFirstOrThrow({ where: { ledgerId } })).id;
  categoryId = (await db.category.findFirstOrThrow({ where: { ledgerId, type: 'EXPENSE' } })).id;
  app = createTestApp(db, {
    config: testConfig({
      SEPAY_LOCAL_CONNECTION: connectionConfig(),
    }),
  });
});

afterEach(async () => {
  await app?.close();
});
afterAll(async () => {
  await db.$disconnect();
});

function deliver(payload = fixture, signingKey = secret, age = 0) {
  const raw = JSON.stringify(payload, null, 2);
  const timestamp = String(Math.floor(Date.now() / 1000) - age);
  const signature = createHmac('sha256', signingKey)
    .update(timestamp + '.' + raw)
    .digest('hex');
  return app.inject({
    method: 'POST',
    url: '/api/v1/webhooks/sepay/trial',
    headers: {
      'content-type': 'application/json',
      'x-sepay-signature': 'sha256=' + signature,
      'x-sepay-timestamp': timestamp,
    },
    payload: raw,
  });
}

it('enables the separately configured webhook in UAT with production runtime', async () => {
  await app.close();
  app = createTestApp(db, {
    config: testConfig({
      NODE_ENV: 'production',
      APP_ENV: 'uat',
      SEPAY_UAT_CONNECTION: connectionConfig(),
    }),
  });
  expect((await deliver()).statusCode).toBe(201);
  expect(await db.transaction.count()).toBe(1);
});

it('keeps the pilot route disabled in production', async () => {
  await app.close();
  app = createTestApp(db, {
    config: testConfig({
      NODE_ENV: 'production',
      SEPAY_LOCAL_CONNECTION: connectionConfig(),
      SEPAY_UAT_CONNECTION: connectionConfig(),
    }),
  });
  expect((await deliver()).statusCode).toBe(404);
  expect(await db.transaction.count()).toBe(0);
});

it('records simultaneous and repeated webhook deliveries just once', async () => {
  const results = await Promise.all([deliver(), deliver()]);
  for (const result of [...results, await deliver()]) {
    expect(result.statusCode, result.body).toBe(201);
    expect(result.json()).toEqual({ success: true });
  }
  const rows = await db.transaction.findMany();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    ledgerId,
    walletId,
    categoryId,
    createdById: actorId,
    type: 'EXPENSE',
    amount: 150000n,
    occurredOn: new Date('2026-12-17T00:00:00Z'),
    note: 'Ăn trưa',
  });
  expect(await db.idempotencyRecord.count({ where: { operation: 'BANK_OUTGOING_WEBHOOK' } })).toBe(
    1,
  );
});

it('preserves distinct transaction IDs with identical amounts', async () => {
  expect((await deliver()).statusCode).toBe(201);
  expect((await deliver({ ...fixture, id: fixture.id + 1 })).statusCode).toBe(201);
  expect(await db.transaction.count()).toBe(2);
});

it('ignores inbound events and rejects invalid, expired and wrong-account requests', async () => {
  expect((await deliver({ ...fixture, transferType: 'in' })).statusCode).toBe(201);
  expect((await deliver(fixture, 'wrong-key')).statusCode).toBe(401);
  expect((await deliver(fixture, secret, 301)).statusCode).toBe(401);
  expect((await deliver({ ...fixture, accountNumber: '99999' })).statusCode).toBe(404);
  expect((await deliver({ ...fixture, transferAmount: 0 })).statusCode).toBe(400);
  expect(await db.transaction.count()).toBe(0);
});

it('rejects a connection whose actor is no longer a member of the configured ledger', async () => {
  await db.membership.updateMany({
    where: { userId: actorId, ledgerId },
    data: { leftAt: new Date() },
  });
  expect((await deliver()).statusCode).toBe(404);
  expect(await db.transaction.count()).toBe(0);
  expect(await db.idempotencyRecord.count()).toBe(0);
});

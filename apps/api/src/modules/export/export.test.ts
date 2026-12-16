import { afterAll, afterEach, beforeEach, expect, it } from 'vitest';
import {
  createTestApp,
  createTestDatabase,
  NATIVE_HEADERS,
  resetDatabase,
} from '../../lib/test-app.js';

const { db, url } = createTestDatabase();
let app: ReturnType<typeof createTestApp>;
const base = '/api/v1';
const range = 'from=2026-12-10&to=2026-12-11';

beforeEach(async () => {
  await resetDatabase(db, url);
  app = createTestApp(db);
});
afterEach(async () => app.close());
afterAll(async () => db.$disconnect());

async function login(name: string) {
  const response = await app.inject({
    method: 'POST',
    url: `${base}/auth/dev-login`,
    headers: NATIVE_HEADERS,
    payload: { email: `${name}@example.test`, name },
  });
  expect(response.statusCode, response.body).toBe(200);
  const { accessToken, user } = response.json<{ accessToken: string; user: { id: string } }>();
  const { ledgerId } = await db.membership.findFirstOrThrow({
    where: { userId: user.id, leftAt: null },
  });
  const wallet = await db.wallet.findFirstOrThrow({ where: { ledgerId } });
  const category = await db.category.findFirstOrThrow({ where: { ledgerId, type: 'EXPENSE' } });
  return {
    user,
    data: {
      ownerId: user.id,
      ledgerId,
      createdById: user.id,
      walletId: wallet.id,
      categoryId: category.id,
      type: 'EXPENSE' as const,
    },
    headers: { ...NATIVE_HEADERS, authorization: `Bearer ${accessToken}`, 'x-ledger-id': ledgerId },
  };
}

it('exports inclusive ledger history with BOM, exact VND and safe spreadsheet text', async () => {
  const actor = await login('An');
  const outside = await login('Binh');
  await db.transaction.createMany({
    data: [
      {
        ...actor.data,
        occurredOn: new Date('2026-12-10'),
        amount: 9007199254740993n,
        note: '  =SUM(1,2)',
      },
      {
        ...actor.data,
        occurredOn: new Date('2026-12-11'),
        amount: 5000n,
        note: 'Ghi "chú", có dấu\nxuống dòng',
      },
      { ...actor.data, occurredOn: new Date('2026-12-12'), amount: 9000n, note: 'ngoài khoảng' },
      {
        ...actor.data,
        occurredOn: new Date('2026-12-10'),
        amount: 2000n,
        note: 'đã xoá',
        deletedAt: new Date(),
      },
      {
        ...outside.data,
        occurredOn: new Date('2026-12-10'),
        amount: 3000n,
        note: 'ghi chú sổ khác',
      },
    ],
  });
  await db.wallet.update({ where: { id: actor.data.walletId }, data: { archivedAt: new Date() } });
  await db.category.update({
    where: { id: actor.data.categoryId },
    data: { archivedAt: new Date() },
  });

  const response = await app.inject({ url: `${base}/export.csv?${range}`, headers: actor.headers });
  expect(response.statusCode, response.body).toBe(200);
  expect(response.headers['content-type']).toContain('text/csv');
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.headers['content-disposition']).toContain('giao-dich-2026-12-10-2026-12-11.csv');
  expect([...response.rawPayload.subarray(0, 3)]).toEqual([239, 187, 191]);
  expect(response.body).toContain('"2026-12-10","Chi","9007199254740993"');
  expect(response.body).toContain(`"'  =SUM(1,2)","An"\r\n`);
  expect(response.body).toContain('"Ghi ""chú"", có dấu\nxuống dòng","An"');
  expect(response.body).not.toMatch(/ngoài khoảng|đã xoá|ghi chú sổ khác/);
  const wrongScope = await app.inject({
    url: `${base}/export.csv?${range}`,
    headers: { ...actor.headers, 'x-ledger-id': outside.data.ledgerId },
  });
  expect(wrongScope.statusCode, wrongScope.body).toBe(409);
});

it('requires authentication and a valid forward date range', async () => {
  const actor = await login('An');
  expect((await app.inject({ url: `${base}/export.csv?${range}` })).statusCode).toBe(401);
  for (const query of [
    'from=2026-12-10',
    'from=2026-12-11&to=2026-12-10',
    'from=2026-02-30&to=2026-03-01',
  ]) {
    const response = await app.inject({
      url: `${base}/export.csv?${query}`,
      headers: actor.headers,
    });
    expect(response.statusCode, response.body).toBe(400);
  }
});

it('rejects a range above the row limit instead of downloading a partial CSV', async () => {
  const actor = await login('An');
  await db.$executeRaw`
    INSERT INTO "Transaction" (id, "ownerId", "ledgerId", "createdById", "walletId", "categoryId", type, amount, "occurredOn", "updatedAt")
    SELECT 'export-limit-' || n, ${actor.data.ownerId}, ${actor.data.ledgerId},
      ${actor.data.createdById}, ${actor.data.walletId}, ${actor.data.categoryId},
      'EXPENSE'::"TxType", 1, DATE '2026-12-10', CURRENT_TIMESTAMP
    FROM generate_series(1, 5001) AS n
  `;
  const response = await app.inject({ url: `${base}/export.csv?${range}`, headers: actor.headers });
  expect(response.statusCode, response.body).toBe(422);
  expect(response.json()).toMatchObject({ error: { code: 'EXPORT_TOO_LARGE' } });
  expect(response.headers['content-disposition']).toBeUndefined();
});

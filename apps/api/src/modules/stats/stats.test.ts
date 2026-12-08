import {
  calendarResponseSchema,
  overviewResponseSchema,
  walletsResponseSchema,
} from '@expense-tracker/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cookiesOf,
  createTestApp,
  createTestDatabase,
  NATIVE_HEADERS,
  resetDatabase,
  WEB_HEADERS,
} from '../../lib/test-app.js';

const { db, url } = createTestDatabase();
let app: ReturnType<typeof createTestApp>,
  headers: Record<string, string>,
  ownerId: string,
  walletId: string,
  expenseId: string,
  incomeId: string;
beforeEach(async () => {
  await resetDatabase(db, url);
  app = createTestApp(db);
  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/dev-login',
    headers: NATIVE_HEADERS,
    payload: { email: 'alice@example.test' },
  });
  const body = login.json<{ accessToken: string; user: { id: string } }>();
  ownerId = body.user.id;
  headers = { ...NATIVE_HEADERS, authorization: `Bearer ${body.accessToken}` };
  walletId = (await db.wallet.findFirstOrThrow({ where: { ownerId } })).id;
  expenseId = (await db.category.findFirstOrThrow({ where: { ownerId, type: 'EXPENSE' } })).id;
  incomeId = (await db.category.findFirstOrThrow({ where: { ownerId, type: 'INCOME' } })).id;
});
afterEach(async () => {
  await app.close();
});
afterAll(async () => {
  await db.$disconnect();
});
async function transaction(
  date: string,
  amount = 10n,
  type: 'EXPENSE' | 'INCOME' = 'EXPENSE',
  categoryId = type === 'EXPENSE' ? expenseId : incomeId,
  deletedAt: Date | null = null,
) {
  return db.transaction.create({
    data: {
      ownerId,
      walletId,
      categoryId,
      type,
      amount,
      occurredOn: new Date(`${date}T00:00:00Z`),
      deletedAt,
    },
  });
}
async function calendar(month: string) {
  const response = await app.inject({
    method: 'GET',
    url: `/api/v1/stats/calendar?month=${month}`,
    headers,
  });
  expect(response.statusCode, response.body).toBe(200);
  return calendarResponseSchema.parse(response.json());
}
async function overview(month: string) {
  const response = await app.inject({
    method: 'GET',
    url: `/api/v1/stats/overview?month=${month}`,
    headers,
  });
  expect(response.statusCode, response.body).toBe(200);
  return overviewResponseSchema.parse(response.json());
}
describe('calendar and monthly overview', () => {
  it('returns sparse ordered daily SQL totals and does not leak month-end transactions', async () => {
    await transaction('2026-11-30', 5n);
    await transaction('2026-12-01', 30n);
    await transaction('2026-12-31', 20n);
    await transaction('2026-12-31', 40n, 'INCOME');
    await transaction('2027-01-01', 99n);
    await transaction('2026-12-31', 777n, 'EXPENSE', expenseId, new Date());
    expect(await calendar('2026-12')).toEqual({
      days: [
        { date: '2026-12-01', expense: '30', income: '0' },
        { date: '2026-12-31', expense: '20', income: '40' },
      ],
      totals: { expense: '50', income: '40' },
    });
    const result = await overview('2027-01');
    expect(result.totals).toEqual({ expense: '99', income: '0' });
    expect(result.previousTotals).toEqual({ expense: '50', income: '40' });
  });
  it('handles leap days and both ends of the supported year range', async () => {
    await transaction('2024-02-29', 1n);
    await transaction('2024-03-01', 2n);
    await transaction('0001-01-01', 3n);
    await transaction('9999-12-31', 4n);
    expect((await calendar('2024-02')).totals.expense).toBe('1');
    expect((await calendar('2024-03')).totals.expense).toBe('2');
    expect((await calendar('0001-01')).days[0]?.date).toBe('0001-01-01');
    expect((await overview('0001-01')).previousTotals).toEqual({ expense: '0', income: '0' });
    expect((await calendar('9999-12')).days[0]?.date).toBe('9999-12-31');
    expect((await overview('9999-12')).totals.expense).toBe('4');
  });
  it('keeps archived history in totals and top expenses but only current active wallets in total', async () => {
    await transaction('2026-12-08', 100n);
    await transaction('2026-12-08', 50n, 'INCOME');
    const b = await db.wallet.create({ data: { ownerId, name: 'B', initialBalance: 10n } });
    await db.transfer.create({
      data: {
        ownerId,
        fromWalletId: walletId,
        toWalletId: b.id,
        amount: 30n,
        occurredOn: new Date('2026-12-08T00:00:00Z'),
      },
    });
    await db.wallet.updateMany({
      where: { ownerId, id: walletId },
      data: { archivedAt: new Date() },
    });
    await db.category.updateMany({
      where: { ownerId, id: expenseId },
      data: { archivedAt: new Date() },
    });
    const result = await overview('2026-12');
    expect(result.totals).toEqual({ expense: '100', income: '50' });
    expect(result.topCategories[0]).toMatchObject({ category: { id: expenseId }, amount: '100' });
    expect(result.topCategories[0]?.category.archivedAt).not.toBeNull();
    const wallets = walletsResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wallets', headers })).json(),
    );
    expect({ wallets: result.wallets, total: result.total }).toEqual(wallets);
    expect(result.total).toBe('40');
    await db.wallet.updateMany({ where: { ownerId, id: b.id }, data: { initialBalance: -100n } });
    const changed = await overview('2026-12');
    expect(changed.total).toBe('-70');
    expect(changed.totals).toEqual(result.totals);
  });
  it('limits top expenses to five with stable ties and excludes income categories', async () => {
    const categories = await db.category.findMany({
      where: { ownerId, type: 'EXPENSE' },
      orderBy: { id: 'asc' },
      take: 6,
    });
    for (const c of categories) await transaction('2026-12-08', 20n, 'EXPENSE', c.id);
    await transaction('2026-12-08', 1000n, 'INCOME');
    const result = await overview('2026-12');
    expect(result.topCategories.map((c) => c.category.id)).toEqual(
      categories.slice(0, 5).map((c) => c.id),
    );
    expect(result.totals).toEqual({ expense: '120', income: '1000' });
    await transaction('2026-12-08', 100n, 'EXPENSE', categories[5]!.id);
    expect((await overview('2026-12')).topCategories[0]).toMatchObject({
      category: { id: categories[5]!.id },
      amount: '120',
    });
  });
  it('preserves numeric aggregate precision beyond BIGINT storage and returns empty zeros', async () => {
    expect(await calendar('2026-12')).toEqual({ days: [], totals: { expense: '0', income: '0' } });
    expect((await overview('2026-12')).topCategories).toEqual([]);
    await transaction('2026-12-08', 9223372036854775807n);
    await transaction('2026-12-08', 9223372036854775807n);
    const result = await overview('2026-12');
    expect(result.totals.expense).toBe('18446744073709551614');
    expect(result.total).toBe('-18446744073709551614');
    expect(result.topCategories[0]?.amount).toBe('18446744073709551614');
    expect((await calendar('2026-12')).totals).toEqual(result.totals);
    await db.wallet.updateMany({ where: { ownerId }, data: { archivedAt: new Date() } });
    expect((await overview('2026-12')).wallets).toEqual([]);
    expect((await overview('2026-12')).total).toBe('0');
  });
  it('isolates all totals, top categories and wallet balances by authenticated owner', async () => {
    await transaction('2026-12-08', 5n);
    const bob = await db.user.create({
      data: { name: 'Bob', email: 'bob@example.test', googleId: 'bob' },
    });
    const w = await db.wallet.create({
      data: { ownerId: bob.id, name: 'Foreign', initialBalance: 999n },
    });
    const c = await db.category.create({
      data: { ownerId: bob.id, name: 'Foreign', type: 'EXPENSE', icon: 'Wallet' },
    });
    await db.transaction.createMany({
      data: ['2026-11-30', '2026-12-08'].map((date) => ({
        ownerId: bob.id,
        walletId: w.id,
        categoryId: c.id,
        type: 'EXPENSE' as const,
        amount: 999n,
        occurredOn: new Date(`${date}T00:00:00Z`),
      })),
    });
    const result = await overview('2026-12');
    expect(result.totals.expense).toBe('5');
    expect(result.previousTotals.expense).toBe('0');
    expect(result.topCategories.map((x) => x.category.id)).toEqual([expenseId]);
    expect(result.wallets.map((x) => x.id)).toEqual([walletId]);
    expect((await calendar('2026-12')).totals.expense).toBe('5');
  });
  it.each(['calendar', 'overview'])(
    'validates %s query and requires cookie or bearer auth',
    async (endpoint) => {
      for (const query of [
        '',
        '?month=2026-13',
        '?month=0000-01',
        '?month=2026-2',
        '?month=2026-12&ownerId=other',
      ])
        expect(
          (await app.inject({ method: 'GET', url: `/api/v1/stats/${endpoint}${query}`, headers }))
            .statusCode,
        ).toBe(400);
      expect(
        (await app.inject({ method: 'GET', url: `/api/v1/stats/${endpoint}?month=2026-12` }))
          .statusCode,
      ).toBe(401);
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/dev-login',
        headers: WEB_HEADERS,
        payload: { email: 'alice@example.test' },
      });
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `/api/v1/stats/${endpoint}?month=2026-12`,
            cookies: { access_token: cookiesOf(login).access_token ?? '' },
          })
        ).statusCode,
      ).toBe(200);
    },
  );
});

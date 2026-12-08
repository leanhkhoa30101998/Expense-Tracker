import {
  calendarResponseSchema,
  categoryReportResponseSchema,
  monthlyReportResponseSchema,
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
async function byCategory(type = 'EXPENSE', year = 2026, month?: number) {
  const r = await app.inject({
    method: 'GET',
    url: `/api/v1/reports/by-category?type=${type}&year=${String(year).padStart(4, '0')}${month === undefined ? '' : `&month=${month}`}`,
    headers,
  });
  expect(r.statusCode, r.body).toBe(200);
  return categoryReportResponseSchema.parse(r.json());
}
async function monthly(type = 'EXPENSE', year = 2026) {
  const r = await app.inject({
    method: 'GET',
    url: `/api/v1/reports/monthly?type=${type}&year=${String(year).padStart(4, '0')}`,
    headers,
  });
  expect(r.statusCode, r.body).toBe(200);
  return monthlyReportResponseSchema.parse(r.json());
}
describe('SQL category and monthly reports', () => {
  it.each(['EXPENSE', 'INCOME'] as const)(
    'matches calendar totals for %s and annual/monthly totals',
    async (type) => {
      await transaction('2025-12-31', 999n, type);
      await transaction('2026-01-01', 10n, type);
      await transaction('2026-12-31', 20n, type);
      await transaction('2027-01-01', 999n, type);
      const r = await app.inject({
        method: 'GET',
        url: '/api/v1/stats/calendar?month=2026-12',
        headers,
      });
      const calendar = calendarResponseSchema.parse(r.json());
      expect((await byCategory(type, 2026, 12)).total).toBe(
        type === 'EXPENSE' ? calendar.totals.expense : calendar.totals.income,
      );
      const annual = await byCategory(type),
        months = await monthly(type);
      expect(annual.total).toBe('30');
      expect(months.total).toBe(annual.total);
      expect(months.months).toHaveLength(12);
      expect(months.months[0]).toEqual({ month: 1, amount: '10' });
      expect(months.months[11]).toEqual({ month: 12, amount: '20' });
      expect(months.months.slice(1, 11).every((m) => m.amount === '0')).toBe(true);
      expect(months.months.reduce((sum, m) => sum + BigInt(m.amount), 0n).toString()).toBe(
        annual.total,
      );
    },
  );
  it('keeps archived history and excludes deleted transactions, transfers and the other type', async () => {
    await transaction('2026-12-08', 100n);
    await transaction('2026-12-08', 50n, 'INCOME');
    await transaction('2026-12-08', 999n, 'EXPENSE', expenseId, new Date());
    const b = await db.wallet.create({ data: { ownerId, name: 'B' } });
    await db.transfer.create({
      data: {
        ownerId,
        fromWalletId: walletId,
        toWalletId: b.id,
        amount: 777n,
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
    const result = await byCategory('EXPENSE', 2026, 12);
    expect(result.total).toBe('100');
    expect(result.categories[0]).toMatchObject({ amount: '100', category: { id: expenseId } });
    expect(result.categories[0]?.category.archivedAt).not.toBeNull();
    expect((await monthly()).total).toBe('100');
    expect((await byCategory('INCOME')).total).toBe('50');
  });
  it('sorts numeric sums with stable ties and preserves aggregate precision beyond BIGINT', async () => {
    const categories = await db.category.findMany({
      where: { ownerId, type: 'EXPENSE' },
      orderBy: { id: 'asc' },
      take: 3,
    });
    await transaction('2026-12-08', 20n, 'EXPENSE', categories[0]!.id);
    await transaction('2026-12-08', 20n, 'EXPENSE', categories[1]!.id);
    await transaction('2026-12-08', 100n, 'EXPENSE', categories[2]!.id);
    expect((await byCategory()).categories.map((c) => c.category.id)).toEqual([
      categories[2]!.id,
      categories[0]!.id,
      categories[1]!.id,
    ]);
    await transaction('2026-12-08', 9223372036854775807n);
    await transaction('2026-12-08', 9223372036854775807n);
    expect((await byCategory()).total).toBe('18446744073709551754');
    expect((await monthly()).total).toBe('18446744073709551754');
  });
  it('handles leap months and supported year boundaries without leaking adjacent dates', async () => {
    await transaction('2024-02-29', 10n);
    await transaction('2024-03-01', 20n);
    await transaction('0001-01-01', 30n);
    await transaction('9999-12-31', 40n);
    expect((await byCategory('EXPENSE', 2024, 2)).total).toBe('10');
    expect((await monthly('EXPENSE', 2024)).months[1]).toEqual({ month: 2, amount: '10' });
    expect((await byCategory('EXPENSE', 1)).total).toBe('30');
    expect((await monthly('EXPENSE', 1)).total).toBe('30');
    expect((await byCategory('EXPENSE', 9999, 12)).total).toBe('40');
    expect((await monthly('EXPENSE', 9999)).total).toBe('40');
  });
  it('returns empty category data and twelve zero months for no activity', async () => {
    expect(await byCategory()).toEqual({ categories: [], total: '0' });
    expect(await monthly()).toEqual({
      months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, amount: '0' })),
      total: '0',
    });
  });
  it('isolates category and monthly totals by session owner', async () => {
    await transaction('2026-12-08', 5n);
    const bob = await db.user.create({
      data: { name: 'Bob', email: 'bob@example.test', googleId: 'bob' },
    });
    const w = await db.wallet.create({ data: { ownerId: bob.id, name: 'Foreign' } });
    const c = await db.category.create({
      data: { ownerId: bob.id, name: 'Foreign', type: 'EXPENSE', icon: 'Wallet' },
    });
    await db.transaction.create({
      data: {
        ownerId: bob.id,
        walletId: w.id,
        categoryId: c.id,
        type: 'EXPENSE',
        amount: 999n,
        occurredOn: new Date('2026-12-08T00:00:00Z'),
      },
    });
    const result = await byCategory();
    expect(result.total).toBe('5');
    expect(result.categories.map((x) => x.category.id)).toEqual([expenseId]);
    expect((await monthly()).total).toBe('5');
  });
  it.each(['by-category', 'monthly'])(
    'validates %s query and authenticates cookie/Bearer',
    async (endpoint) => {
      for (const query of [
        '',
        '?type=OTHER&year=2026',
        '?type=EXPENSE&year=0000',
        '?type=EXPENSE&year=10000',
        '?type=EXPENSE&year=2026&ownerId=other',
        ...(endpoint === 'by-category'
          ? ['?type=EXPENSE&year=2026&month=13', '?type=EXPENSE&year=2026&month=0']
          : ['?type=EXPENSE&year=2026&month=1']),
      ]) {
        expect(
          (await app.inject({ method: 'GET', url: `/api/v1/reports/${endpoint}${query}`, headers }))
            .statusCode,
        ).toBe(400);
      }
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `/api/v1/reports/${endpoint}?type=EXPENSE&year=2026`,
          })
        ).statusCode,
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
            url: `/api/v1/reports/${endpoint}?type=EXPENSE&year=2026`,
            cookies: { access_token: cookiesOf(login).access_token ?? '' },
          })
        ).statusCode,
      ).toBe(200);
    },
  );
});

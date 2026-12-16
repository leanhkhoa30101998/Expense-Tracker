import { walletSchema, walletsResponseSchema, type Wallet } from '@expense-tracker/shared';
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
let app: ReturnType<typeof createTestApp>;
let headers: Record<string, string>;
let ownerId: string;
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
  headers = { ...NATIVE_HEADERS, authorization: `Bearer ${body.accessToken}` };
  ownerId = body.user.id;
});
afterEach(async () => {
  await app.close();
});
afterAll(async () => {
  await db.$disconnect();
});

async function create(name: string, initialBalance = '0') {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/wallets',
    headers,
    payload: { name, initialBalance },
  });
  expect(response.statusCode).toBe(201);
  return walletSchema.parse(response.json());
}
async function list() {
  const response = await app.inject({ method: 'GET', url: '/api/v1/wallets', headers });
  expect(response.statusCode).toBe(200);
  return walletsResponseSchema.parse(response.json());
}
async function patch(id: string, payload: Record<string, unknown>) {
  return app.inject({ method: 'PATCH', url: `/api/v1/wallets/${id}`, headers, payload });
}
async function archive(id: string) {
  return app.inject({ method: 'DELETE', url: `/api/v1/wallets/${id}`, headers });
}
async function movements(a: Wallet, b: Wallet) {
  const categories = await db.category.findMany({ where: { ownerId } });
  const income = categories.find((c) => c.type === 'INCOME')!;
  const expense = categories.find((c) => c.type === 'EXPENSE')!;
  const occurredOn = new Date('2026-12-08T00:00:00Z');
  await db.transaction.createMany({
    data: [
      { ownerId, walletId: a.id, categoryId: income.id, type: 'INCOME', amount: 300n, occurredOn },
      {
        ownerId,
        walletId: a.id,
        categoryId: expense.id,
        type: 'EXPENSE',
        amount: 800n,
        occurredOn,
      },
      {
        ownerId,
        walletId: a.id,
        categoryId: expense.id,
        type: 'EXPENSE',
        amount: 9000n,
        occurredOn,
        deletedAt: new Date(),
      },
      { ownerId, walletId: b.id, categoryId: income.id, type: 'INCOME', amount: 50n, occurredOn },
    ],
  });
  await db.transfer.createMany({
    data: [
      { ownerId, fromWalletId: a.id, toWalletId: b.id, amount: 200n, occurredOn },
      { ownerId, fromWalletId: b.id, toWalletId: a.id, amount: 30n, occurredOn },
      {
        ownerId,
        fromWalletId: a.id,
        toWalletId: b.id,
        amount: 9999n,
        occurredOn,
        deletedAt: new Date(),
      },
    ],
  });
}

describe('wallets CRUD and SQL balances', () => {
  it('keeps history-only wallets out of both lists and prevents restoring them', async () => {
    const historical = await db.wallet.create({
      data: { ownerId, name: 'Tham chiếu lịch sử', archivedAt: new Date(), historyOnly: true },
    });
    const archived = await app.inject({ method: 'GET', url: '/api/v1/wallets/archived', headers });
    expect(archived.json()).toEqual({ wallets: [] });
    expect((await list()).wallets.map(({ id }) => id)).not.toContain(historical.id);
    const restored = await app.inject({
      method: 'POST',
      url: `/api/v1/wallets/${historical.id}/restore`,
      headers,
    });
    expect(restored.statusCode).toBe(404);
  });
  it('lists and restores an archived wallet without exposing it across ledgers', async () => {
    const wallet = await create('Ví cũ', '100');
    const second = await create('Ví khác', '10');
    await movements(wallet, second);
    await archive(wallet.id);
    const archived = (requestHeaders: Record<string, string>) =>
      app.inject({ method: 'GET', url: '/api/v1/wallets/archived', headers: requestHeaders });
    const restore = (requestHeaders: Record<string, string>) =>
      app.inject({
        method: 'POST',
        url: `/api/v1/wallets/${wallet.id}/restore`,
        headers: requestHeaders,
      });
    expect((await archived(headers)).json()).toMatchObject({
      wallets: [{ id: wallet.id, balance: '-570' }],
    });
    expect((await list()).total).toBe('230');
    const other = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      headers: NATIVE_HEADERS,
      payload: { email: 'other@example.test' },
    });
    const outsider = {
      ...NATIVE_HEADERS,
      authorization: `Bearer ${other.json<{ accessToken: string }>().accessToken}`,
    };
    expect((await archived(outsider)).json()).toEqual({ wallets: [] });
    expect((await restore(outsider)).statusCode).toBe(404);
    expect((await restore(headers)).json()).toMatchObject({
      id: wallet.id,
      balance: '-570',
      archivedAt: null,
    });
    expect((await restore(headers)).statusCode).toBe(200);
    expect((await archived(headers)).json()).toEqual({ wallets: [] });
    expect((await list()).total).toBe('-340');
  });
  it('lists the seeded wallet; creates defaults and preserves omitted fields on PATCH', async () => {
    expect((await list()).wallets).toHaveLength(1);
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/wallets',
      headers,
      payload: { name: '  Tiết kiệm  ' },
    });
    expect(response.statusCode).toBe(201);
    const wallet = walletSchema.parse(response.json());
    expect(wallet).toMatchObject({
      name: 'Tiết kiệm',
      currency: 'VND',
      initialBalance: '0',
      balance: '0',
      color: null,
      icon: null,
      sortOrder: 0,
    });
    expect(response.body).not.toContain('ownerId');
    const updated = await patch(wallet.id, {
      name: 'Mới',
      initialBalance: '-123',
      color: '#123abc',
      icon: 'Wallet',
      sortOrder: 3,
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      name: 'Mới',
      initialBalance: '-123',
      balance: '-123',
      sortOrder: 3,
    });
    expect((await patch(wallet.id, { color: null, icon: null })).json()).toMatchObject({
      initialBalance: '-123',
      color: null,
      icon: null,
    });
    expect((await list()).wallets.at(-1)?.id).toBe(wallet.id);
  });

  it('computes income/expense/transfers without fan-out, excludes deleted movements and allows negative balances', async () => {
    const a = await create('A', '100');
    const b = await create('B', '10');
    await movements(a, b);
    let result = await list();
    expect(result.wallets.find((w) => w.id === a.id)?.balance).toBe('-570');
    expect(result.wallets.find((w) => w.id === b.id)?.balance).toBe('230');
    expect(result.total).toBe('-340');
    const beforeTransactions = await db.transaction.findMany({ orderBy: { id: 'asc' } });
    const beforeTransfers = await db.transfer.findMany({ orderBy: { id: 'asc' } });
    const update = await patch(a.id, { initialBalance: '1100' });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toMatchObject({ balance: '430', initialBalance: '1100' });
    result = await list();
    expect(result.total).toBe('660');
    expect(await db.transaction.findMany({ orderBy: { id: 'asc' } })).toEqual(beforeTransactions);
    expect(await db.transfer.findMany({ orderBy: { id: 'asc' } })).toEqual(beforeTransfers);
    expect((await archive(a.id)).statusCode).toBe(204);
    const archived = await db.wallet.findUniqueOrThrow({ where: { id: a.id } });
    expect(archived.archivedAt).not.toBeNull();
    expect((await archive(a.id)).statusCode).toBe(204);
    expect((await db.wallet.findUniqueOrThrow({ where: { id: a.id } })).archivedAt).toEqual(
      archived.archivedAt,
    );
    expect((await patch(a.id, { name: 'Hidden' })).statusCode).toBe(404);
    result = await list();
    expect(result.total).toBe('230');
    expect(result.wallets.some((w) => w.id === a.id)).toBe(false);
    expect(await db.transaction.findMany({ orderBy: { id: 'asc' } })).toEqual(beforeTransactions);
    expect(await db.transfer.findMany({ orderBy: { id: 'asc' } })).toEqual(beforeTransfers);
  });

  it('returns empty list and zero after archiving all wallets', async () => {
    for (const wallet of (await list()).wallets)
      expect((await archive(wallet.id)).statusCode).toBe(204);
    expect(await list()).toEqual({ wallets: [], total: '0' });
  });

  it('serializes PATCH against archive without returning a hidden wallet as active', async () => {
    const wallet = await create('A', '10');
    const [updated, deleted] = await Promise.all([
      patch(wallet.id, { initialBalance: '20' }),
      archive(wallet.id),
    ]);
    expect([200, 404]).toContain(updated.statusCode);
    expect(deleted.statusCode).toBe(204);
    expect((await patch(wallet.id, { initialBalance: '30' })).statusCode).toBe(404);
    const stored = await db.wallet.findUniqueOrThrow({ where: { id: wallet.id } });
    expect(stored.archivedAt).not.toBeNull();
    expect(stored.initialBalance).toBe(updated.statusCode === 200 ? 20n : 10n);
    expect((await list()).wallets.some((w) => w.id === wallet.id)).toBe(false);
  });

  it('handles BIGINT boundaries and sums beyond the storage limit', async () => {
    const a = await create('A', '9223372036854775807');
    await create('B', '9223372036854775807');
    expect((await list()).total).toBe('18446744073709551614');
    const category = await db.category.findFirstOrThrow({ where: { ownerId, type: 'INCOME' } });
    await db.transaction.createMany({
      data: [1, 2].map(() => ({
        ownerId,
        walletId: a.id,
        categoryId: category.id,
        type: 'INCOME' as const,
        amount: 9223372036854775807n,
        occurredOn: new Date('2026-12-08T00:00:00Z'),
      })),
    });
    expect((await list()).wallets.find((w) => w.id === a.id)?.balance).toBe('27670116110564327421');
    expect((await list()).total).toBe('36893488147419103228');
    expect((await patch(a.id, { initialBalance: '-9223372036854775808' })).json()).toMatchObject({
      balance: '9223372036854775806',
    });
    await db.transaction.deleteMany({ where: { ownerId } });
    const expense = await db.category.findFirstOrThrow({ where: { ownerId, type: 'EXPENSE' } });
    await db.transaction.createMany({
      data: [1, 2].map(() => ({
        ownerId,
        walletId: a.id,
        categoryId: expense.id,
        type: 'EXPENSE' as const,
        amount: 9223372036854775807n,
        occurredOn: new Date('2026-12-08T00:00:00Z'),
      })),
    });
    expect((await list()).wallets.find((w) => w.id === a.id)?.balance).toBe(
      '-27670116110564327422',
    );
    expect((await list()).total).toBe('-18446744073709551615');
  });

  it('isolates list, names, updates and deletes by authenticated owner', async () => {
    const own = await create('Same', '77');
    const bob = await db.user.create({
      data: { name: 'Bob', email: 'bob@example.test', googleId: 'bob' },
    });
    const other = await db.wallet.create({
      data: { ownerId: bob.id, name: 'Same', initialBalance: 100000n },
    });
    expect((await list()).total).toBe('77');
    expect((await list()).wallets.some((w) => w.id === other.id)).toBe(false);
    for (const id of [other.id, 'missing']) {
      expect((await patch(id, { name: 'Intruder' })).statusCode).toBe(404);
      expect((await archive(id)).statusCode).toBe(404);
    }
    expect(await db.wallet.findUniqueOrThrow({ where: { id: other.id } })).toMatchObject({
      name: 'Same',
      archivedAt: null,
    });
    expect((await patch(own.id, { name: 'Same' })).statusCode).toBe(200);
  });

  it('maps duplicate names to 409, including concurrent creates and archived names', async () => {
    const responses = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: 'POST',
          url: '/api/v1/wallets',
          headers,
          payload: { name: 'Duplicate' },
        }),
      ),
    );
    expect(responses.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const a = await create('Other');
    expect((await patch(a.id, { name: 'Duplicate' })).statusCode).toBe(409);
    await archive(a.id);
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/wallets',
      headers,
      payload: { name: 'Other' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'WALLET_NAME_CONFLICT' } });
  });

  it.each([
    {},
    { name: ' ' },
    { name: 'X', initialBalance: '1.2' },
    { name: 'X', initialBalance: '9223372036854775808' },
    { name: 'X', currency: 'USD' },
    { name: 'X', ownerId: 'other' },
    { name: 'X', sortOrder: -1 },
  ])('validates create %j', async (payload) => {
    expect(
      (await app.inject({ method: 'POST', url: '/api/v1/wallets', headers, payload })).statusCode,
    ).toBe(400);
  });
  it.each([{}, { initialBalance: '-0' }, { ownerId: 'other' }, { archivedAt: null }, { name: '' }])(
    'validates PATCH %j',
    async (payload) => {
      const wallet = await create('A');
      expect((await patch(wallet.id, payload)).statusCode).toBe(400);
    },
  );

  it('requires authentication on all endpoints and enforces web CSRF on writes', async () => {
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE'] as const) {
      expect(
        (
          await app.inject({
            method,
            url: `/api/v1/wallets${method === 'PATCH' || method === 'DELETE' ? '/missing' : ''}`,
            headers: NATIVE_HEADERS,
            ...(method === 'POST' || method === 'PATCH' ? { payload: { name: 'A' } } : {}),
          })
        ).statusCode,
      ).toBe(401);
    }
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      headers: WEB_HEADERS,
      payload: { email: 'alice@example.test' },
    });
    const cookies = { access_token: cookiesOf(login).access_token ?? '' };
    const wallet = await create('A');
    for (const method of ['POST', 'PATCH', 'DELETE'] as const) {
      const request = {
        method,
        url: `/api/v1/wallets${method === 'POST' ? '' : `/${wallet.id}`}`,
        cookies,
        ...(method !== 'DELETE' ? { payload: { name: 'Web' } } : {}),
      };
      expect((await app.inject({ ...request, headers: NATIVE_HEADERS })).statusCode).toBe(403);
      expect((await app.inject({ ...request, headers: WEB_HEADERS })).statusCode).toBe(
        method === 'POST' ? 201 : method === 'PATCH' ? 409 : 204,
      );
    }
  });
});

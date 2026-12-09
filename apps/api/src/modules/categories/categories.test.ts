import { categoriesResponseSchema, categorySchema } from '@expense-tracker/shared';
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
async function create(name: string, type = 'EXPENSE') {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/categories',
    headers,
    payload: { name, type, icon: 'Wallet' },
  });
  expect(response.statusCode).toBe(201);
  return categorySchema.parse(response.json());
}
async function list(query = '') {
  const response = await app.inject({ method: 'GET', url: '/api/v1/categories' + query, headers });
  expect(response.statusCode).toBe(200);
  return categoriesResponseSchema.parse(response.json()).categories;
}
function patch(id: string, payload: Record<string, unknown>) {
  return app.inject({ method: 'PATCH', url: `/api/v1/categories/${id}`, headers, payload });
}
function archive(id: string) {
  return app.inject({ method: 'DELETE', url: `/api/v1/categories/${id}`, headers });
}
function order(payload: unknown) {
  return app.inject({
    method: 'PUT',
    url: '/api/v1/categories/order',
    payload: JSON.stringify(payload),
    headers: { ...headers, 'content-type': 'application/json' },
  });
}

describe('categories CRUD and ordering', () => {
  it('serializes overlapping reorders and reorder/archive requests', async () => {
    const a = await create('A');
    const b = await create('B');
    const results = await Promise.all([
      order([
        { id: a.id, sortOrder: 101 },
        { id: b.id, sortOrder: 102 },
      ]),
      order([
        { id: b.id, sortOrder: 201 },
        { id: a.id, sortOrder: 202 },
      ]),
    ]);
    expect(results.map((result) => result.statusCode)).toEqual([204, 204]);
    const stored = await db.category.findMany({
      where: { ownerId, id: { in: [a.id, b.id] } },
      orderBy: { id: 'asc' },
    });
    const values = Object.fromEntries(stored.map((row) => [row.id, row.sortOrder]));
    expect([
      { [a.id]: 101, [b.id]: 102 },
      { [a.id]: 202, [b.id]: 201 },
    ]).toContainEqual(values);
    const [ordered, deleted] = await Promise.all([
      order([{ id: a.id, sortOrder: 301 }]),
      archive(a.id),
    ]);
    expect([204, 422]).toContain(ordered.statusCode);
    expect(deleted.statusCode).toBe(204);
    expect((await list()).some((row) => row.id === a.id)).toBe(false);
    expect((await order([{ id: a.id, sortOrder: 401 }])).statusCode).toBe(422);
  });
  it('lists seeded categories, filters, creates and edits without leaking owner', async () => {
    expect((await list()).length).toBeGreaterThan(10);
    expect((await list('?type=INCOME')).every((c) => c.type === 'INCOME')).toBe(true);
    const c = await create('  Custom  ');
    expect(c).toMatchObject({
      name: 'Custom',
      icon: 'Wallet',
      color: null,
      sortOrder: 0,
      archivedAt: null,
    });
    const response = await patch(c.id, {
      name: 'Updated',
      icon: 'Coffee',
      color: '#123abc',
      type: 'INCOME',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      name: 'Updated',
      icon: 'Coffee',
      color: '#123abc',
      type: 'INCOME',
    });
    expect(response.body).not.toContain('ownerId');
    expect((await patch(c.id, { color: null })).json()).toMatchObject({
      name: 'Updated',
      icon: 'Coffee',
      type: 'INCOME',
      color: null,
    });
    expect((await list('?type=EXPENSE')).some((x) => x.id === c.id)).toBe(false);
  });
  it('persists subset order, stable ties, and empty list after hiding all', async () => {
    const a = await create('A'),
      b = await create('B');
    expect(
      (
        await order([
          { id: b.id, sortOrder: 102 },
          { id: a.id, sortOrder: 101 },
        ])
      ).statusCode,
    ).toBe(204);
    let rows = await list();
    expect(rows.at(-2)?.id).toBe(a.id);
    expect(rows.at(-1)?.id).toBe(b.id);
    expect((await list()).map((c) => c.id)).toEqual(rows.map((c) => c.id));
    expect((await order([{ id: b.id, sortOrder: 101 }])).statusCode).toBe(204);
    rows = await list();
    expect(rows.filter((c) => c.sortOrder === 101).map((c) => c.id)).toEqual([a.id, b.id].sort());
    for (const row of rows) expect((await archive(row.id)).statusCode).toBe(204);
    expect(await list()).toEqual([]);
  });
  it('archives used categories, preserves transactions and sums, rejects type changes even for deleted history', async () => {
    const c = await create('Used');
    const wallet = await db.wallet.findFirstOrThrow({ where: { ownerId } });
    await db.transaction.createMany({
      data: [null, new Date()].map((deletedAt) => ({
        ownerId,
        walletId: wallet.id,
        categoryId: c.id,
        type: 'EXPENSE' as const,
        amount: 100n,
        occurredOn: new Date('2026-12-08T00:00:00Z'),
        deletedAt,
      })),
    });
    const before = await db.transaction.findMany({ orderBy: { id: 'asc' } });
    expect((await patch(c.id, { type: 'INCOME' })).statusCode).toBe(422);
    expect((await patch(c.id, { type: 'EXPENSE', name: 'Renamed' })).statusCode).toBe(200);
    const beforeSum = await db.$queryRaw<
      { total: string }[]
    >`SELECT SUM(amount)::text AS total FROM "Transaction" WHERE "ownerId"=${ownerId} AND "deletedAt" IS NULL`;
    expect((await archive(c.id)).statusCode).toBe(204);
    const stored = await db.category.findFirstOrThrow({ where: { ownerId, id: c.id } });
    expect(stored.archivedAt).not.toBeNull();
    expect((await archive(c.id)).statusCode).toBe(204);
    expect(
      (await db.category.findFirstOrThrow({ where: { ownerId, id: c.id } })).archivedAt,
    ).toEqual(stored.archivedAt);
    expect((await patch(c.id, { name: 'Hidden' })).statusCode).toBe(404);
    expect((await list()).some((x) => x.id === c.id)).toBe(false);
    expect(await db.transaction.findMany({ orderBy: { id: 'asc' } })).toEqual(before);
    expect(
      await db.$queryRaw`SELECT SUM(amount)::text AS total FROM "Transaction" WHERE "ownerId"=${ownerId} AND "deletedAt" IS NULL`,
    ).toEqual(beforeSum);
    const deleted = await create('Deleted history');
    await db.transaction.updateMany({
      where: { ownerId, categoryId: c.id },
      data: { categoryId: deleted.id, deletedAt: new Date() },
    });
    expect((await patch(deleted.id, { type: 'INCOME' })).statusCode).toBe(422);
  });
  it('isolates owners and rolls back all ordering when any ID is foreign, missing or archived', async () => {
    const a = await create('Same');
    const bob = await db.user.create({
      data: { name: 'Bob', email: 'bob@example.test', googleId: 'bob' },
    });
    const other = await db.category.create({
      data: { ownerId: bob.id, name: 'Same', type: 'EXPENSE', icon: 'Wallet' },
    });
    expect((await list()).some((c) => c.id === other.id)).toBe(false);
    for (const id of [other.id, 'missing']) {
      expect((await patch(id, { name: 'Intruder' })).statusCode).toBe(404);
      expect((await archive(id)).statusCode).toBe(404);
      expect(
        (
          await order([
            { id: a.id, sortOrder: 99 },
            { id, sortOrder: 5 },
          ])
        ).statusCode,
      ).toBe(404);
      expect((await db.category.findFirstOrThrow({ where: { ownerId, id: a.id } })).sortOrder).toBe(
        0,
      );
    }
    const hidden = await create('Hidden');
    await archive(hidden.id);
    expect(
      (
        await order([
          { id: hidden.id, sortOrder: 1 },
          { id: other.id, sortOrder: 2 },
        ])
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await order([
          { id: a.id, sortOrder: 99 },
          { id: hidden.id, sortOrder: 5 },
        ])
      ).statusCode,
    ).toBe(422);
    expect((await db.category.findFirstOrThrow({ where: { ownerId, id: a.id } })).sortOrder).toBe(
      0,
    );
    expect(await db.category.findUniqueOrThrow({ where: { id: other.id } })).toMatchObject({
      name: 'Same',
      archivedAt: null,
      sortOrder: 0,
    });
  });
  it('maps duplicate names within same type including concurrent creates and archived names', async () => {
    const results = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: 'POST',
          url: '/api/v1/categories',
          headers,
          payload: { name: 'Duplicate', type: 'EXPENSE', icon: 'Wallet' },
        }),
      ),
    );
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const a = await create('Other');
    expect((await patch(a.id, { name: 'Duplicate' })).statusCode).toBe(409);
    await create('Duplicate', 'INCOME');
    await archive(a.id);
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/categories',
      headers,
      payload: { name: 'Other', type: 'EXPENSE', icon: 'Wallet' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'CATEGORY_NAME_CONFLICT' } });
  });
  it.each([
    {},
    { name: ' ', type: 'INCOME', icon: 'Wallet' },
    { name: 'X', type: 'OTHER', icon: 'Wallet' },
    { name: 'X', type: 'EXPENSE' },
    { name: 'X', type: 'EXPENSE', icon: 'Wallet', ownerId: 'other' },
  ])('validates create %j', async (payload) => {
    expect(
      (await app.inject({ method: 'POST', url: '/api/v1/categories', headers, payload }))
        .statusCode,
    ).toBe(400);
  });
  it.each([{}, { name: '' }, { ownerId: 'other' }, { archivedAt: null }, { type: 'OTHER' }])(
    'validates PATCH %j',
    async (payload) => {
      const c = await create('A');
      expect((await patch(c.id, payload)).statusCode).toBe(400);
    },
  );
  it.each(
    [
      [],
      [{ id: 'x', sortOrder: -1 }],
      [{ id: 'x', sortOrder: 1.2 }],
      [
        { id: 'x', sortOrder: 0 },
        { id: 'x', sortOrder: 1 },
      ],
      [{ id: 'x', sortOrder: 0, ownerId: 'other' }],
    ].map((payload) => ({ payload })),
  )('validates order %j', async ({ payload }) => {
    expect((await order(payload)).statusCode).toBe(400);
  });
  it('validates list query and requires auth on every endpoint', async () => {
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/categories?type=OTHER', headers }))
        .statusCode,
    ).toBe(400);
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE', 'PUT'] as const) {
      expect(
        (
          await app.inject({
            method,
            url:
              '/api/v1/categories' +
              (method === 'PUT'
                ? '/order'
                : method === 'PATCH' || method === 'DELETE'
                  ? '/missing'
                  : ''),
            headers: NATIVE_HEADERS,
            ...(method === 'POST' || method === 'PATCH'
              ? { payload: { name: 'A' } }
              : method === 'PUT'
                ? { payload: [] }
                : {}),
          })
        ).statusCode,
      ).toBe(401);
    }
  });
  it('supports cookie authentication and CSRF on reorder and archive', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      headers: WEB_HEADERS,
      payload: { email: 'alice@example.test' },
    });
    const cookies = { access_token: cookiesOf(login).access_token ?? '' };
    const c = await create('Web');
    for (const method of ['PUT', 'DELETE'] as const) {
      const request = {
        method,
        url: method === 'PUT' ? '/api/v1/categories/order' : `/api/v1/categories/${c.id}`,
        cookies,
        ...(method === 'PUT' ? { payload: [{ id: c.id, sortOrder: 2 }] } : {}),
      };
      expect((await app.inject({ ...request, headers: NATIVE_HEADERS })).statusCode).toBe(403);
      expect((await app.inject({ ...request, headers: WEB_HEADERS })).statusCode).toBe(204);
    }
  });
});

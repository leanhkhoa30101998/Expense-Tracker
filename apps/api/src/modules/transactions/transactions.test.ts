import { randomUUID } from 'node:crypto';
import {
  transactionSchema,
  transactionsResponseSchema,
  type CreateTransactionInput,
} from '@expense-tracker/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestApp,
  createTestDatabase,
  NATIVE_HEADERS,
  resetDatabase,
  WEB_HEADERS,
  cookiesOf,
} from '../../lib/test-app.js';

const { db, url } = createTestDatabase();
let app: ReturnType<typeof createTestApp>;
let headers: Record<string, string>;
let ownerId: string;
let input: CreateTransactionInput;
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
  headers = {
    ...NATIVE_HEADERS,
    authorization: `Bearer ${body.accessToken}`,
  };
  const wallet = await db.wallet.findFirstOrThrow({ where: { ownerId } });
  const category = await db.category.findFirstOrThrow({ where: { ownerId, type: 'EXPENSE' } });
  input = {
    walletId: wallet.id,
    categoryId: category.id,
    type: 'EXPENSE',
    amount: '1000',
    occurredOn: '2026-12-08',
  };
});
afterEach(async () => {
  await app.close();
});
afterAll(async () => {
  await db.$disconnect();
});
function post(payload: unknown = input, key: string = randomUUID()) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/transactions',
    headers: { ...headers, 'content-type': 'application/json', 'idempotency-key': key },
    payload: JSON.stringify(payload),
  });
}
async function create(payload: CreateTransactionInput = input) {
  const r = await post(payload);
  expect(r.statusCode, r.body).toBe(201);
  return transactionSchema.parse(r.json());
}
function patch(id: string, payload: unknown) {
  return app.inject({
    method: 'PATCH',
    url: `/api/v1/transactions/${id}`,
    headers: { ...headers, 'content-type': 'application/json' },
    payload: JSON.stringify(payload),
  });
}
function remove(id: string) {
  return app.inject({ method: 'DELETE', url: `/api/v1/transactions/${id}`, headers });
}
async function list(query = '') {
  const r = await app.inject({ method: 'GET', url: '/api/v1/transactions' + query, headers });
  expect(r.statusCode, r.body).toBe(200);
  return transactionsResponseSchema.parse(r.json());
}

describe('transactions CRUD, filtering and idempotency', () => {
  it('searches only current-ledger notes across dates, with ordinary filters and pagination', async () => {
    const older = await create({ ...input, note: 'Mua CÀ PHÊ' });
    const newer = await create({ ...input, note: 'cà phê sáng', occurredOn: '2026-12-16' });
    const deleted = await create({ ...input, note: 'Cà phê bị xoá' });
    expect((await remove(deleted.id)).statusCode).toBe(204);
    await create();
    await db.wallet.update({ where: { id: input.walletId }, data: { name: 'Cà phê' } });

    const outsideLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      headers: NATIVE_HEADERS,
      payload: { email: 'bob@example.test' },
    });
    expect(outsideLogin.statusCode, outsideLogin.body).toBe(200);
    const { accessToken, user: outsideUser } = outsideLogin.json<{
      accessToken: string;
      user: { id: string };
    }>();
    const outside = outsideUser.id;
    const outsideWallet = await db.wallet.findFirstOrThrow({ where: { ownerId: outside } });
    const outsideCategory = await db.category.findFirstOrThrow({
      where: { ownerId: outside, type: 'EXPENSE' },
    });
    const outsideHeaders = { ...NATIVE_HEADERS, authorization: `Bearer ${accessToken}` };
    const outsidePost = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions',
      headers: { ...outsideHeaders, 'idempotency-key': randomUUID() },
      payload: {
        walletId: outsideWallet.id,
        categoryId: outsideCategory.id,
        type: 'EXPENSE',
        amount: '10',
        occurredOn: '2026-12-17',
        note: 'Cà phê ở sổ khác',
      },
    });
    expect(outsidePost.statusCode, outsidePost.body).toBe(201);
    const q = encodeURIComponent('  Cà Phê  ');
    const outsideSearch = await app.inject({
      url: `/api/v1/transactions?q=${q}`,
      headers: outsideHeaders,
    });
    expect(outsideSearch.statusCode, outsideSearch.body).toBe(200);
    expect(transactionsResponseSchema.parse(outsideSearch.json()).transactions).toMatchObject([
      { note: 'Cà phê ở sổ khác' },
    ]);
    const first = await list(`?q=${q}&limit=1`);
    expect(first.transactions.map(({ id }) => id)).toEqual([newer.id]);
    expect(first.nextCursor).not.toBeNull();
    const second = await list(`?q=${q}&limit=1&cursor=${first.nextCursor}`);
    expect(second.transactions.map(({ id }) => id)).toEqual([older.id]);
    expect(second.nextCursor).toBeNull();
    const filtered = await list(`?q=${q}&type=EXPENSE&to=2026-12-10`);
    expect(filtered.transactions.map(({ id }) => id)).toEqual([older.id]);
  });

  it('treats SQL pattern characters in note searches literally', async () => {
    const exact = await create({ ...input, note: 'Mã 50%_\\ cuối' });
    await create({ ...input, note: 'Mã 50ab cuối' });
    await create({ ...input, note: 'Mã 50%_ cuối' });
    for (const phrase of ['50%_\\', '\\']) {
      const result = await list(`?q=${encodeURIComponent(phrase)}`);
      expect(result.transactions.map(({ id }) => id)).toEqual([exact.id]);
    }
  });
  it('creates expense beyond balance, updates type/date/note and soft deletes without changing first timestamp', async () => {
    const t = await create();
    expect(t).toMatchObject({ ...input, note: null, deletedAt: null });
    expect(t).not.toHaveProperty('ownerId');
    const wallets = await app.inject({ method: 'GET', url: '/api/v1/wallets', headers });
    expect(wallets.json<{ total: string }>().total).toBe('-1000');
    const income = await db.category.findFirstOrThrow({ where: { ownerId, type: 'INCOME' } });
    const p = await patch(t.id, {
      categoryId: income.id,
      type: 'INCOME',
      amount: '25',
      occurredOn: '0001-01-01',
      note: 'new',
    });
    expect(p.statusCode, p.body).toBe(200);
    expect(p.json()).toMatchObject({ amount: '25', occurredOn: '0001-01-01', note: 'new' });
    expect((await patch(t.id, { note: null })).json()).toMatchObject({ note: null, amount: '25' });
    expect((await list()).transactions).toHaveLength(1);
    expect((await remove(t.id)).statusCode).toBe(204);
    const before = await db.transaction.findUniqueOrThrow({ where: { id: t.id } });
    expect((await remove(t.id)).statusCode).toBe(204);
    expect((await db.transaction.findUniqueOrThrow({ where: { id: t.id } })).deletedAt).toEqual(
      before.deletedAt,
    );
    expect((await patch(t.id, { amount: '5' })).statusCode).toBe(404);
    expect((await list()).transactions).toEqual([]);
  });
  it('keeps archived references in history and edits, rejects newly selected archived refs and mismatched types', async () => {
    const t = await create();
    await db.wallet.updateMany({
      where: { ownerId, id: input.walletId },
      data: { archivedAt: new Date() },
    });
    await db.category.updateMany({
      where: { ownerId, id: input.categoryId },
      data: { archivedAt: new Date() },
    });
    expect((await post()).statusCode).toBe(422);
    expect(
      (
        await patch(t.id, {
          amount: '2000',
          walletId: input.walletId,
          categoryId: input.categoryId,
        })
      ).statusCode,
    ).toBe(200);
    const rows = await list(`?walletId=${input.walletId}&categoryId=${input.categoryId}`);
    expect(rows.transactions[0]?.wallet.archivedAt).not.toBeNull();
    expect(rows.transactions[0]?.category.archivedAt).not.toBeNull();
    const another = await db.wallet.create({
      data: { ownerId, name: 'Other', archivedAt: new Date() },
    });
    expect((await patch(t.id, { walletId: another.id })).statusCode).toBe(422);
    expect((await patch(t.id, { type: 'INCOME' })).statusCode).toBe(422);
  });
  it('scopes all body/query/path/cursor IDs including ownership before archive/type errors', async () => {
    const t = await create();
    const bob = await db.user.create({
      data: { name: 'Bob', email: 'bob@example.test', googleId: 'bob' },
    });
    const wallet = await db.wallet.create({ data: { ownerId: bob.id, name: 'Other' } });
    const category = await db.category.create({
      data: { ownerId: bob.id, name: 'Other', icon: 'Wallet', type: 'EXPENSE' },
    });
    const other = await db.transaction.create({
      data: {
        ownerId: bob.id,
        walletId: wallet.id,
        categoryId: category.id,
        type: 'EXPENSE',
        amount: 1n,
        occurredOn: new Date('2026-12-08T00:00:00Z'),
      },
    });
    for (const id of [other.id, 'missing']) {
      expect((await patch(id, { note: 'x' })).statusCode).toBe(404);
      expect((await remove(id)).statusCode).toBe(404);
    }
    for (const field of ['walletId', 'categoryId'] as const) {
      const foreign = field === 'walletId' ? wallet.id : category.id;
      expect((await post({ ...input, [field]: foreign })).statusCode).toBe(404);
      expect((await patch(t.id, { [field]: foreign })).statusCode).toBe(404);
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `/api/v1/transactions?${field}=${foreign}`,
            headers,
          })
        ).statusCode,
      ).toBe(404);
    }
    await db.wallet.updateMany({
      where: { ownerId, id: input.walletId },
      data: { archivedAt: new Date() },
    });
    expect((await post({ ...input, categoryId: category.id })).statusCode).toBe(404);
    const cursor = Buffer.from(JSON.stringify({ id: other.id, date: '2026-12-08' })).toString(
      'base64url',
    );
    expect(
      (await app.inject({ method: 'GET', url: `/api/v1/transactions?cursor=${cursor}`, headers }))
        .statusCode,
    ).toBe(404);
    expect((await list()).transactions).toHaveLength(1);
  });
  it('uses inclusive filters and stable keyset pagination even after anchor deletion', async () => {
    const a = await create({ ...input, occurredOn: '2026-11-30' });
    const b = await create({ ...input, occurredOn: '2026-12-01' });
    const c = await create({ ...input, occurredOn: '2026-12-01' });
    await create({ ...input, occurredOn: '2027-01-01' });
    const first = await list('?from=2026-12-01&to=2026-12-01&limit=1');
    expect(first.transactions).toHaveLength(1);
    expect(first.nextCursor).not.toBeNull();
    const anchor = first.transactions[0]!;
    await remove(anchor.id);
    const next = await list(`?from=2026-12-01&to=2026-12-01&limit=1&cursor=${first.nextCursor}`);
    expect(next.transactions[0]?.id).toBe(anchor.id === b.id ? c.id : b.id);
    expect(next.nextCursor).toBeNull();
    expect((await list('?type=INCOME')).transactions).toEqual([]);
    expect(
      (await list(`?walletId=${input.walletId}&categoryId=${input.categoryId}&to=2026-11-30`))
        .transactions[0]?.id,
    ).toBe(a.id);
  });
  it('replays original response after edit/delete/archive with normalized field order and null note', async () => {
    const key: string = randomUUID();
    const first = await post(input, key);
    expect(first.statusCode).toBe(201);
    const t = transactionSchema.parse(first.json());
    expect((await patch(t.id, { note: 'changed' })).statusCode).toBe(200);
    await remove(t.id);
    await db.wallet.updateMany({
      where: { ownerId, id: input.walletId },
      data: { archivedAt: new Date() },
    });
    const retry = await post(
      {
        note: null,
        occurredOn: input.occurredOn,
        amount: input.amount,
        type: input.type,
        categoryId: input.categoryId,
        walletId: input.walletId,
      },
      key,
    );
    expect(retry.statusCode).toBe(201);
    expect(retry.json()).toEqual(first.json());
    expect((await post({ ...input, amount: '2' }, key)).statusCode).toBe(409);
    expect(await db.transaction.count({ where: { ownerId } })).toBe(1);
    expect(await db.idempotencyRecord.count({ where: { ownerId } })).toBe(1);
  });
  it('rolls back failed writes without caching errors; keys are scoped by owner and operation', async () => {
    const key: string = randomUUID();
    const income = await db.category.findFirstOrThrow({ where: { ownerId, type: 'INCOME' } });
    expect((await post({ ...input, categoryId: income.id }, key)).statusCode).toBe(422);
    expect(await db.idempotencyRecord.count()).toBe(0);
    await db.idempotencyRecord.create({
      data: {
        ownerId,
        operation: 'POST /transfers',
        key,
        requestHash: 'other',
        responseCode: 201,
        responseBody: {},
      },
    });
    expect((await post(input, key)).statusCode).toBe(201);
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      headers: NATIVE_HEADERS,
      payload: { email: 'bob@example.test' },
    });
    const body = login.json<{ accessToken: string; user: { id: string } }>();
    const wallet = await db.wallet.findFirstOrThrow({ where: { ownerId: body.user.id } }),
      category = await db.category.findFirstOrThrow({
        where: { ownerId: body.user.id, type: 'EXPENSE' },
      });
    headers = { ...NATIVE_HEADERS, authorization: `Bearer ${body.accessToken}` };
    expect(
      (await post({ ...input, walletId: wallet.id, categoryId: category.id }, key)).statusCode,
    ).toBe(201);
  });
  it('serializes simultaneous same-key creates and conflicts without duplicate business rows', async () => {
    const key: string = randomUUID();
    let pending: Promise<Awaited<ReturnType<typeof post>>[]> | undefined;
    await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Wallet" WHERE "ownerId"=${ownerId} AND id=${input.walletId} FOR UPDATE`;
        pending = Promise.all([post(input, key), post(input, key)]);
        // Observe database lock waiters instead of depending on request timing.
        const deadline = Date.now() + 4000;
        let waiting = 0;
        do {
          const [row] = await db.$queryRaw<
            { count: number }[]
          >`SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock'`;
          waiting = row?.count ?? 0;
        } while (waiting < 2 && Date.now() < deadline);
        expect(waiting).toBeGreaterThanOrEqual(2);
      },
      { timeout: 8000 },
    );
    const results = await pending!;
    expect(results.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(results[0]?.json()).toEqual(results[1]?.json());
    expect(await db.transaction.count({ where: { ownerId } })).toBe(1);
    const key2 = randomUUID();
    const conflicts = await Promise.all([post(input, key2), post({ ...input, amount: '2' }, key2)]);
    expect(conflicts.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(await db.transaction.count({ where: { ownerId } })).toBe(2);
  });
  it('holds reference locks until create commits before a concurrent wallet archive', async () => {
    let pending: Promise<Awaited<ReturnType<typeof post>>[]> | undefined;
    const waitForLocks = async (minimum: number) => {
      const deadline = Date.now() + 4000;
      let count = 0;
      do {
        const [row] = await db.$queryRaw<
          { count: number }[]
        >`SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock'`;
        count = row?.count ?? 0;
      } while (count < minimum && Date.now() < deadline);
      expect(count).toBeGreaterThanOrEqual(minimum);
    };
    await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Category" WHERE "ownerId"=${ownerId} AND id=${input.categoryId} FOR UPDATE`;
        const creating = Promise.resolve(post());
        await waitForLocks(1); // Creation holds the wallet and waits for the category.
        const archiving = Promise.resolve(
          app.inject({ method: 'DELETE', url: `/api/v1/wallets/${input.walletId}`, headers }),
        );
        pending = Promise.all([creating, archiving]);
        await waitForLocks(2); // Archive must wait for the wallet reference lock.
      },
      { timeout: 10000 },
    );
    const responses = await pending!;
    expect(responses.map((response) => response.statusCode)).toEqual([201, 204]);
    expect(await db.transaction.count({ where: { ownerId } })).toBe(1);
    expect((await list()).transactions[0]?.wallet.archivedAt).not.toBeNull();
  });
  it.each([
    { amount: '0' },
    { amount: '-1' },
    { amount: '9223372036854775808' },
    { occurredOn: '2026-02-30' },
    { ownerId: 'other' },
    { note: 'x'.repeat(501) },
  ])('validates create/patch %j', async (invalid) => {
    expect((await post({ ...input, ...invalid })).statusCode).toBe(400);
    const t = await create();
    expect((await patch(t.id, invalid)).statusCode).toBe(400);
  });
  it('validates keys, queries and empty patches before business writes', async () => {
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions',
      headers,
      payload: input,
    });
    expect(r.statusCode).toBe(400);
    expect((await post(input, ' ')).statusCode).toBe(400);
    expect((await post(input, 'x'.repeat(129))).statusCode).toBe(400);
    const t = await create();
    expect((await patch(t.id, {})).statusCode).toBe(400);
    for (const query of [
      '?limit=0',
      '?limit=101',
      '?from=2026-12-02&to=2026-12-01',
      '?cursor=invalid',
      '?q=%20',
      '?q=%00',
      `?q=${'a'.repeat(501)}`,
    ])
      expect(
        (await app.inject({ method: 'GET', url: '/api/v1/transactions' + query, headers }))
          .statusCode,
      ).toBe(400);
  });
  it('requires auth on every endpoint and supports web cookie/CSRF writes', async () => {
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE'] as const)
      expect(
        (
          await app.inject({
            method,
            url:
              '/api/v1/transactions' +
              (method === 'PATCH' || method === 'DELETE' ? '/missing' : ''),
            headers: NATIVE_HEADERS,
            ...(method === 'POST' || method === 'PATCH' ? { payload: input } : {}),
          })
        ).statusCode,
      ).toBe(401);
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      headers: WEB_HEADERS,
      payload: { email: 'alice@example.test' },
    });
    const cookies = { access_token: cookiesOf(login).access_token ?? '' };
    const bad = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions',
      headers: { ...NATIVE_HEADERS, 'idempotency-key': randomUUID() },
      cookies,
      payload: input,
    });
    expect(bad.statusCode).toBe(403);
    const good = await app.inject({
      method: 'POST',
      url: '/api/v1/transactions',
      headers: { ...WEB_HEADERS, 'idempotency-key': randomUUID() },
      cookies,
      payload: input,
    });
    expect(good.statusCode).toBe(201);
  });
});

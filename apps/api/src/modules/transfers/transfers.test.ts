import { randomUUID } from 'node:crypto';
import {
  transferSchema,
  transfersResponseSchema,
  walletsResponseSchema,
  type CreateTransferInput,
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
let app: ReturnType<typeof createTestApp>,
  headers: Record<string, string>,
  ownerId: string,
  input: CreateTransferInput;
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
  const a = await db.wallet.findFirstOrThrow({ where: { ownerId } }),
    b = await db.wallet.create({ data: { ownerId, name: 'Savings', initialBalance: 10n } });
  input = { fromWalletId: a.id, toWalletId: b.id, amount: '1000', occurredOn: '2026-12-08' };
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
    url: '/api/v1/transfers',
    headers: { ...headers, 'content-type': 'application/json', 'idempotency-key': key },
    payload: JSON.stringify(payload),
  });
}
async function create(payload: CreateTransferInput = input) {
  const r = await post(payload);
  expect(r.statusCode, r.body).toBe(201);
  return transferSchema.parse(r.json());
}
function remove(id: string) {
  return app.inject({ method: 'DELETE', url: `/api/v1/transfers/${id}`, headers });
}
async function list(query = '') {
  const r = await app.inject({ method: 'GET', url: '/api/v1/transfers' + query, headers });
  expect(r.statusCode, r.body).toBe(200);
  return transfersResponseSchema.parse(r.json());
}
async function balances() {
  const r = await app.inject({ method: 'GET', url: '/api/v1/wallets', headers });
  return walletsResponseSchema.parse(r.json());
}
async function waitForLocks(minimum: number) {
  const deadline = Date.now() + 4000;
  let count = 0;
  do {
    const [row] = await db.$queryRaw<
      { count: number }[]
    >`SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock'`;
    count = row?.count ?? 0;
  } while (count < minimum && Date.now() < deadline);
  expect(count).toBeGreaterThanOrEqual(minimum);
}
describe('transfers history, balances and idempotency', () => {
  it('allows overdrafts and already negative sources, preserves total and restores balances on cancel', async () => {
    const first = await create(),
      second = await create({ ...input, amount: '25' });
    let result = await balances();
    expect(result.total).toBe('10');
    expect(result.wallets.find((w) => w.id === input.fromWalletId)?.balance).toBe('-1025');
    expect(result.wallets.find((w) => w.id === input.toWalletId)?.balance).toBe('1035');
    expect(first).toMatchObject({ ...input, note: null, deletedAt: null });
    expect(first).not.toHaveProperty('ownerId');
    expect((await remove(first.id)).statusCode).toBe(204);
    const original = await db.transfer.findUniqueOrThrow({ where: { id: first.id } });
    expect(original.deletedAt).not.toBeNull();
    expect((await remove(first.id)).statusCode).toBe(204);
    expect((await db.transfer.findUniqueOrThrow({ where: { id: first.id } })).deletedAt).toEqual(
      original.deletedAt,
    );
    await remove(second.id);
    result = await balances();
    expect(result.total).toBe('10');
    expect(result.wallets.find((w) => w.id === input.fromWalletId)?.balance).toBe('0');
    expect((await list()).transfers).toEqual([]);
  });
  it('rejects same wallet and archives while giving unknown/foreign IDs precedence', async () => {
    expect((await post({ ...input, toWalletId: input.fromWalletId })).statusCode).toBe(422);
    const bob = await db.user.create({
        data: { name: 'Bob', email: 'bob@example.test', googleId: 'bob' },
      }),
      foreign = await db.wallet.create({ data: { ownerId: bob.id, name: 'Foreign' } });
    await db.wallet.updateMany({
      where: { ownerId, id: input.fromWalletId },
      data: { archivedAt: new Date() },
    });
    expect((await post()).statusCode).toBe(422);
    for (const id of ['missing', foreign.id]) {
      expect((await post({ ...input, toWalletId: id })).statusCode).toBe(404);
      expect((await post({ ...input, fromWalletId: id })).statusCode).toBe(404);
      expect((await post({ ...input, fromWalletId: id, toWalletId: id })).statusCode).toBe(404);
      expect(
        (await app.inject({ method: 'GET', url: `/api/v1/transfers?walletId=${id}`, headers }))
          .statusCode,
      ).toBe(404);
    }
    expect(await db.transfer.count()).toBe(0);
    expect(await db.idempotencyRecord.count()).toBe(0);
  });
  it('keeps both archived wallet references in history and supports date/wallet filters and cursor after deletion', async () => {
    const a = await create({ ...input, occurredOn: '0001-01-01' });
    await create({ ...input, occurredOn: '2026-12-01' });
    await create({ ...input, occurredOn: '2026-12-01' });
    await create({ ...input, occurredOn: '2027-01-01' });
    const first = await list(`?from=2026-12-01&to=2026-12-01&walletId=${input.toWalletId}&limit=1`);
    expect(first.transfers).toHaveLength(1);
    expect(first.nextCursor).not.toBeNull();
    await remove(first.transfers[0]!.id);
    const next = await list(
      `?from=2026-12-01&to=2026-12-01&walletId=${input.fromWalletId}&limit=1&cursor=${first.nextCursor}`,
    );
    expect(next.transfers).toHaveLength(1);
    expect(next.nextCursor).toBeNull();
    expect(next.transfers[0]?.id).not.toBe(first.transfers[0]?.id);
    await db.wallet.updateMany({ where: { ownerId }, data: { archivedAt: new Date() } });
    const history = await list('?to=0001-01-01');
    expect(history.transfers[0]?.id).toBe(a.id);
    expect(history.transfers[0]?.fromWallet.archivedAt).not.toBeNull();
    expect(history.transfers[0]?.toWallet.archivedAt).not.toBeNull();
    expect((await remove(a.id)).statusCode).toBe(204);
  });
  it('isolates list, cancellation and cursor IDs by owner', async () => {
    const own = await create();
    const bob = await db.user.create({
      data: { name: 'Bob', email: 'bob@example.test', googleId: 'bob' },
    });
    const a = await db.wallet.create({ data: { ownerId: bob.id, name: 'A' } }),
      b = await db.wallet.create({ data: { ownerId: bob.id, name: 'B' } });
    const foreign = await db.transfer.create({
      data: {
        ownerId: bob.id,
        fromWalletId: a.id,
        toWalletId: b.id,
        amount: 1n,
        occurredOn: new Date('2026-12-08T00:00:00Z'),
      },
    });
    expect((await list()).transfers.map((t) => t.id)).toEqual([own.id]);
    for (const id of [foreign.id, 'missing']) {
      expect((await remove(id)).statusCode).toBe(404);
      const cursor = Buffer.from(JSON.stringify({ date: '2026-12-08', id })).toString('base64url');
      expect(
        (await app.inject({ method: 'GET', url: `/api/v1/transfers?cursor=${cursor}`, headers }))
          .statusCode,
      ).toBe(404);
    }
    expect(
      (await db.transfer.findUniqueOrThrow({ where: { id: foreign.id } })).deletedAt,
    ).toBeNull();
  });
  it('replays normalized original result after cancel/archive and separates operation and owners', async () => {
    const key = randomUUID();
    await db.idempotencyRecord.create({
      data: {
        ownerId,
        operation: 'POST /transactions',
        key,
        requestHash: 'other',
        responseCode: 201,
        responseBody: {},
      },
    });
    const first = await post(input, key);
    expect(first.statusCode).toBe(201);
    const t = transferSchema.parse(first.json());
    await remove(t.id);
    await db.wallet.updateMany({ where: { ownerId }, data: { archivedAt: new Date() } });
    const retry = await post(
      {
        note: null,
        occurredOn: input.occurredOn,
        amount: input.amount,
        toWalletId: input.toWalletId,
        fromWalletId: input.fromWalletId,
      },
      key,
    );
    expect(retry.statusCode).toBe(201);
    expect(retry.json()).toEqual(first.json());
    expect((await post({ ...input, amount: '2' }, key)).statusCode).toBe(409);
    expect(await db.transfer.count()).toBe(1);
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      headers: NATIVE_HEADERS,
      payload: { email: 'bob@example.test' },
    });
    const body = login.json<{ accessToken: string; user: { id: string } }>();
    const a = await db.wallet.findFirstOrThrow({ where: { ownerId: body.user.id } }),
      b = await db.wallet.create({ data: { ownerId: body.user.id, name: 'B' } });
    headers = { ...NATIVE_HEADERS, authorization: `Bearer ${body.accessToken}` };
    expect((await post({ ...input, fromWalletId: a.id, toWalletId: b.id }, key)).statusCode).toBe(
      201,
    );
  });
  it('does not consume key on failed validation/business rules', async () => {
    const key = randomUUID();
    expect((await post({ ...input, toWalletId: input.fromWalletId }, key)).statusCode).toBe(422);
    expect(await db.idempotencyRecord.count()).toBe(0);
    expect((await post(input, key)).statusCode).toBe(201);
  });
  it('serializes concurrent identical keys using actual DB waiters and rejects concurrent different payload', async () => {
    const key = randomUUID();
    let pending: Promise<Awaited<ReturnType<typeof post>>[]> | undefined;
    await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Wallet" WHERE "ownerId"=${ownerId} AND id=${input.fromWalletId} FOR UPDATE`;
        pending = Promise.all([post(input, key), post(input, key)]);
        await waitForLocks(2);
      },
      { timeout: 8000 },
    );
    const results = await pending!;
    expect(results.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(results[0]?.json()).toEqual(results[1]?.json());
    expect(await db.transfer.count()).toBe(1);
    expect(await db.idempotencyRecord.count()).toBe(1);
    const key2 = randomUUID(),
      conflicts = await Promise.all([post(input, key2), post({ ...input, amount: '2' }, key2)]);
    expect(conflicts.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(await db.transfer.count()).toBe(2);
  });
  it('locks wallet references against archive until creation commits', async () => {
    const ids = [input.fromWalletId, input.toWalletId].sort();
    let pending: Promise<Awaited<ReturnType<typeof post>>[]> | undefined;
    await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Wallet" WHERE "ownerId"=${ownerId} AND id=${ids[1]!} FOR UPDATE`;
        const creating = Promise.resolve(post());
        await waitForLocks(1);
        const archiving = Promise.resolve(
          app.inject({ method: 'DELETE', url: `/api/v1/wallets/${ids[0]!}`, headers }),
        );
        pending = Promise.all([creating, archiving]);
        await waitForLocks(2);
      },
      { timeout: 10000 },
    );
    expect((await pending!).map((r) => r.statusCode)).toEqual([201, 204]);
    expect(await db.transfer.count()).toBe(1);
  });
  it.each([
    { amount: '0' },
    { amount: '-1' },
    { amount: '9223372036854775808' },
    { occurredOn: '2026-02-30' },
    { ownerId: 'foreign' },
    { note: 'x'.repeat(501) },
  ])('validates payload %j', async (invalid) => {
    expect((await post({ ...input, ...invalid })).statusCode).toBe(400);
  });
  it('validates header/query and requires auth and web CSRF', async () => {
    expect(
      (await app.inject({ method: 'POST', url: '/api/v1/transfers', headers, payload: input }))
        .statusCode,
    ).toBe(400);
    for (const key of [' ', 'x'.repeat(129)]) expect((await post(input, key)).statusCode).toBe(400);
    for (const query of [
      '?limit=0',
      '?limit=101',
      '?from=2026-12-02&to=2026-12-01',
      '?cursor=invalid',
      '?q=search',
    ])
      expect(
        (await app.inject({ method: 'GET', url: '/api/v1/transfers' + query, headers })).statusCode,
      ).toBe(400);
    for (const method of ['GET', 'POST', 'DELETE'] as const)
      expect(
        (
          await app.inject({
            method,
            url: '/api/v1/transfers' + (method === 'DELETE' ? '/missing' : ''),
            headers: NATIVE_HEADERS,
            ...(method === 'POST' ? { payload: input } : {}),
          })
        ).statusCode,
      ).toBe(401);
    const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/dev-login',
        headers: WEB_HEADERS,
        payload: { email: 'alice@example.test' },
      }),
      cookies = { access_token: cookiesOf(login).access_token ?? '' };
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/transfers',
          headers: { ...NATIVE_HEADERS, 'idempotency-key': randomUUID() },
          cookies,
          payload: input,
        })
      ).statusCode,
    ).toBe(403);
    const good = await app.inject({
      method: 'POST',
      url: '/api/v1/transfers',
      headers: { ...WEB_HEADERS, 'idempotency-key': randomUUID() },
      cookies,
      payload: input,
    });
    expect(good.statusCode).toBe(201);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/v1/transfers/${transferSchema.parse(good.json()).id}`,
          headers: WEB_HEADERS,
          cookies,
        })
      ).statusCode,
    ).toBe(204);
  });
});

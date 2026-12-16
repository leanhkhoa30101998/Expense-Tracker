import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { testDatabaseUrl } from '../config/database.js';
import { PrismaClient } from '../generated/prisma/client.js';

// Resolve and validate the dedicated target before constructing a client or issuing any SQL.
const url = testDatabaseUrl();
const database = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url, max: 2, connectionTimeoutMillis: 5000 }),
});
const occurredOn = new Date('2026-12-31T00:00:00.000Z');
const transaction = {
  ownerId: 'owner-a',
  walletId: 'wallet-a',
  categoryId: 'category-a-expense',
  type: 'EXPENSE' as const,
  amount: 1n,
  occurredOn,
};
const transfer = {
  ownerId: 'owner-a',
  fromWalletId: 'wallet-a',
  toWalletId: 'wallet-a2',
  amount: 1n,
  occurredOn,
};

beforeAll(async () => {
  await database.$connect();
  const [target] = await database.$queryRaw<{ name: string; version: string }[]>`
    SELECT current_database() AS name, current_setting('server_version') AS version
  `;
  expect(target?.name).toMatch(/_test$/);
  expect(target?.version).toMatch(/^16\./);
});

beforeEach(async () => {
  testDatabaseUrl({ TEST_DATABASE_URL: url });
  await database.$executeRaw`
    TRUNCATE TABLE "IdempotencyRecord", "Session", "Transaction", "Transfer", "Category", "Wallet", "Membership", "Ledger", "User"
    RESTART IDENTITY CASCADE
  `;
  await database.user.createMany({
    data: [
      { id: 'owner-a', email: 'a@example.test', name: 'A', googleId: 'google-a' },
      { id: 'owner-b', email: 'b@example.test', name: 'B', googleId: 'google-b' },
    ],
  });
  await database.wallet.createMany({
    data: [
      { id: 'wallet-a', ownerId: 'owner-a', name: 'A' },
      { id: 'wallet-a2', ownerId: 'owner-a', name: 'A2' },
      { id: 'wallet-b', ownerId: 'owner-b', name: 'B' },
    ],
  });
  await database.category.createMany({
    data: [
      { id: 'category-a-expense', ownerId: 'owner-a', name: 'Chi', type: 'EXPENSE', icon: 'tag' },
      { id: 'category-a-income', ownerId: 'owner-a', name: 'Thu', type: 'INCOME', icon: 'tag' },
      { id: 'category-b-expense', ownerId: 'owner-b', name: 'Chi', type: 'EXPENSE', icon: 'tag' },
    ],
  });
});

afterAll(async () => {
  await database.$disconnect();
});

describe('initial PostgreSQL schema', () => {
  it('roundtrips BigInt above the safe integer range and preserves DATE across session timezones', async () => {
    const amount = 10000000000000001n;
    const created = await database.transaction.create({ data: { ...transaction, amount } });
    const rows = await database.$transaction(async (client) => {
      await client.$executeRaw`SET LOCAL TIME ZONE 'America/Los_Angeles'`;
      return client.$queryRaw<{ amount: bigint; day: string }[]>`
        SELECT "amount", "occurredOn"::text AS day FROM "Transaction" WHERE "id" = ${created.id}
      `;
    });
    expect(created.amount).toBe(amount);
    expect(created.occurredOn.toISOString()).toBe('2026-12-31T00:00:00.000Z');
    expect(rows).toEqual([{ amount, day: '2026-12-31' }]);
  });

  it('rejects missing owner references', async () => {
    await expect(
      database.wallet.create({ data: { ownerId: 'missing-user', name: 'Invalid' } }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it.each([
    { walletId: 'wallet-b' },
    { categoryId: 'category-b-expense' },
    { categoryId: 'category-a-income' },
    { walletId: 'missing-wallet' },
  ])('rejects cross-owner, missing or wrong-type transaction references: %j', async (override) => {
    await expect(
      database.transaction.create({ data: { ...transaction, ...override } }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it.each([{ fromWalletId: 'wallet-b' }, { toWalletId: 'wallet-b' }])(
    'rejects cross-owner transfers: %j',
    async (override) => {
      await expect(
        database.transfer.create({ data: { ...transfer, ...override } }),
      ).rejects.toMatchObject({ code: 'P2003' });
    },
  );

  it.each([0n, -1n])(
    'rejects non-positive transaction and transfer amounts: %s',
    async (amount) => {
      await expect(
        database.transaction.create({ data: { ...transaction, amount } }),
      ).rejects.toThrow();
      await expect(database.transfer.create({ data: { ...transfer, amount } })).rejects.toThrow();
    },
  );

  it('accepts a valid transfer and rejects transferring to the same wallet', async () => {
    const valid = await database.transfer.create({ data: transfer });
    expect(valid.amount).toBe(1n);
    await expect(
      database.transfer.create({ data: { ...transfer, toWalletId: transfer.fromWalletId } }),
    ).rejects.toThrow();
  });

  it('prevents changing the type of a category already referenced by a transaction', async () => {
    await database.transaction.create({ data: transaction });
    await expect(
      database.category.update({ where: { id: 'category-a-expense' }, data: { type: 'INCOME' } }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('keeps soft-deleted relations and permits changing initial balance after transactions exist', async () => {
    const created = await database.transaction.create({ data: transaction });
    const archivedAt = new Date('2026-12-08T00:00:00Z');
    await database.category.update({ where: { id: transaction.categoryId }, data: { archivedAt } });
    const wallet = await database.wallet.update({
      where: { id: transaction.walletId },
      data: { initialBalance: -500n, archivedAt },
    });
    const history = await database.transaction.findUniqueOrThrow({
      where: { id: created.id },
      include: { wallet: true, category: true },
    });
    expect(wallet.initialBalance).toBe(-500n);
    expect(history.wallet?.archivedAt).toEqual(archivedAt);
    expect(history.category?.archivedAt).toEqual(archivedAt);
  });

  it('enforces idempotency uniqueness within owner and operation scopes', async () => {
    const record = {
      ownerId: 'owner-a',
      operation: 'POST /transactions',
      key: 'test-key',
      requestHash: 'hash',
      responseCode: 201,
      responseBody: { id: 'result', amount: '500' },
    };
    await database.idempotencyRecord.create({ data: record });
    await expect(database.idempotencyRecord.create({ data: record })).rejects.toMatchObject({
      code: 'P2002',
    });
    await database.idempotencyRecord.create({ data: { ...record, ownerId: 'owner-b' } });
    await database.idempotencyRecord.create({ data: { ...record, operation: 'POST /transfers' } });
    expect(await database.idempotencyRecord.count()).toBe(3);
  });
});

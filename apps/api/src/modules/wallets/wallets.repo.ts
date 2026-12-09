import type { CreateWalletInput, UpdateWalletInput } from '@expense-tracker/shared';

import { Prisma, type Wallet } from '../../generated/prisma/client.js';
import type { Database } from '../../plugins/prisma.js';

type Reader = Pick<Database, '$queryRaw'>;
export type WalletBalance = Wallet & { balance: string; total: string };

// Aggregate each movement independently to avoid multiplying rows across joins.
// NUMERIC arithmetic also permits totals beyond PostgreSQL BIGINT.
export function walletBalances(db: Reader, ownerId: string, id?: string) {
  return db.$queryRaw<WalletBalance[]>(Prisma.sql`
    WITH movements AS (
      SELECT "walletId" AS id,
        SUM(CASE WHEN type = 'INCOME' THEN amount::numeric ELSE -amount::numeric END) AS amount
      FROM "Transaction" WHERE "ownerId" = ${ownerId} AND "deletedAt" IS NULL GROUP BY "walletId"
      UNION ALL
      SELECT "fromWalletId", -SUM(amount::numeric) FROM "Transfer"
      WHERE "ownerId" = ${ownerId} AND "deletedAt" IS NULL GROUP BY "fromWalletId"
      UNION ALL
      SELECT "toWalletId", SUM(amount::numeric) FROM "Transfer"
      WHERE "ownerId" = ${ownerId} AND "deletedAt" IS NULL GROUP BY "toWalletId"
    ), totals AS (SELECT id, SUM(amount) AS amount FROM movements GROUP BY id),
    active AS (
      SELECT w.*, (w."initialBalance"::numeric + COALESCE(t.amount, 0)) AS calculated
      FROM "Wallet" w LEFT JOIN totals t ON t.id = w.id
      WHERE w."ownerId" = ${ownerId} AND w."archivedAt" IS NULL
    )
    SELECT *, calculated::text AS balance, SUM(calculated) OVER ()::text AS total FROM active
    ${id === undefined ? Prisma.empty : Prisma.sql`WHERE id = ${id}`}
    ORDER BY "sortOrder", "createdAt", id
  `);
}

function changes(input: UpdateWalletInput) {
  const data: Prisma.WalletUpdateManyMutationInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.currency !== undefined) data.currency = input.currency;
  if (input.color !== undefined) data.color = input.color;
  if (input.icon !== undefined) data.icon = input.icon;
  if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder;
  if (input.initialBalance !== undefined) data.initialBalance = BigInt(input.initialBalance);
  return data;
}

export function createWalletsRepo(db: Database) {
  return {
    list(ownerId: string) {
      return walletBalances(db, ownerId);
    },
    create(ownerId: string, input: CreateWalletInput) {
      return db.$transaction(async (tx) => {
        const wallet = await tx.wallet.create({
          data: {
            ownerId,
            name: input.name,
            currency: input.currency,
            initialBalance: BigInt(input.initialBalance),
            color: input.color ?? null,
            icon: input.icon ?? null,
            sortOrder: input.sortOrder ?? 0,
          },
        });
        return (await walletBalances(tx, ownerId, wallet.id))[0]!;
      });
    },
    update(ownerId: string, id: string, input: UpdateWalletInput) {
      return db.$transaction(async (tx) => {
        const result = await tx.wallet.updateMany({
          where: { ownerId, id, archivedAt: null },
          data: changes(input),
        });
        if (!result.count) return null;
        return (await walletBalances(tx, ownerId, id))[0]!;
      });
    },
    async archive(ownerId: string, id: string) {
      const result = await db.wallet.updateMany({
        where: { ownerId, id, archivedAt: null },
        data: { archivedAt: new Date() },
      });
      return result.count === 1 || (await db.wallet.count({ where: { ownerId, id } })) === 1;
    },
  };
}

export type WalletsRepo = ReturnType<typeof createWalletsRepo>;

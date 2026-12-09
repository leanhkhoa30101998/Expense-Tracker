import {
  dateOnlyToUtc,
  type CreateTransactionInput,
  type TransactionCursor,
  type TransactionQuery,
  type UpdateTransactionInput,
} from '@expense-tracker/shared';
import type { Prisma, Category, Transaction, Wallet } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import type { Database } from '../../plugins/prisma.js';

type Tx = Prisma.TransactionClient;
const include = { wallet: true, category: true } as const;
export type TransactionRow = Prisma.TransactionGetPayload<{ include: typeof include }>;
const operation = 'POST /transactions';
function missing() {
  return new AppError('NOT_FOUND', 404, 'Không tìm thấy giao dịch hoặc tham chiếu.');
}

async function references(
  tx: Tx,
  ownerId: string,
  input: CreateTransactionInput,
  previous?: Transaction,
) {
  const [wallet] = await tx.$queryRaw<
    Wallet[]
  >`SELECT * FROM "Wallet" WHERE "ownerId"=${ownerId} AND id=${input.walletId} FOR SHARE`;
  const [category] = await tx.$queryRaw<
    Category[]
  >`SELECT * FROM "Category" WHERE "ownerId"=${ownerId} AND id=${input.categoryId} FOR SHARE`;
  if (!wallet || !category) throw missing();
  if (
    (wallet.archivedAt && previous?.walletId !== wallet.id) ||
    (category.archivedAt && previous?.categoryId !== category.id)
  ) {
    throw new AppError('REFERENCE_ARCHIVED', 422, 'Ví hoặc danh mục đã bị ẩn.');
  }
  if (category.type !== input.type)
    throw new AppError('CATEGORY_TYPE_MISMATCH', 422, 'Loại danh mục không khớp giao dịch.');
}

export function createTransactionsRepo(db: Database) {
  return {
    list(ownerId: string, query: TransactionQuery, cursor?: TransactionCursor) {
      return db.$transaction(async (tx) => {
        if (query.walletId && !(await tx.wallet.count({ where: { ownerId, id: query.walletId } })))
          throw missing();
        if (
          query.categoryId &&
          !(await tx.category.count({ where: { ownerId, id: query.categoryId } }))
        )
          throw missing();
        if (cursor && !(await tx.transaction.count({ where: { ownerId, id: cursor.id } })))
          throw missing();
        return tx.transaction.findMany({
          where: {
            ownerId,
            deletedAt: null,
            ...(query.walletId === undefined ? {} : { walletId: query.walletId }),
            ...(query.categoryId === undefined ? {} : { categoryId: query.categoryId }),
            ...(query.type === undefined ? {} : { type: query.type }),
            occurredOn: {
              ...(query.from === undefined ? {} : { gte: dateOnlyToUtc(query.from) }),
              ...(query.to === undefined ? {} : { lte: dateOnlyToUtc(query.to) }),
            },
            ...(cursor
              ? {
                  OR: [
                    { occurredOn: { lt: dateOnlyToUtc(cursor.date) } },
                    { occurredOn: dateOnlyToUtc(cursor.date), id: { lt: cursor.id } },
                  ],
                }
              : {}),
          },
          include,
          orderBy: [{ occurredOn: 'desc' }, { id: 'desc' }],
          take: query.limit + 1,
        });
      });
    },
    create(
      ownerId: string,
      key: string,
      hash: string,
      input: CreateTransactionInput,
      serialize: (row: TransactionRow) => Prisma.InputJsonObject,
    ) {
      return db.$transaction(async (tx) => {
        // The transaction-scoped lock serializes a key across all server instances.
        // No lock or failed request survives rollback; the unique key remains a DB backstop.
        const lock = JSON.stringify([ownerId, operation, key]);
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))::text`;
        const saved = await tx.idempotencyRecord.findFirst({ where: { ownerId, operation, key } });
        if (saved) {
          if (saved.requestHash !== hash)
            throw new AppError('IDEMPOTENCY_CONFLICT', 409, 'Khóa đã được dùng với nội dung khác.');
          return { code: saved.responseCode, body: saved.responseBody };
        }
        await references(tx, ownerId, input);
        const row = await tx.transaction.create({
          data: {
            ownerId,
            walletId: input.walletId,
            categoryId: input.categoryId,
            type: input.type,
            amount: BigInt(input.amount),
            occurredOn: dateOnlyToUtc(input.occurredOn),
            note: input.note ?? null,
          },
          include,
        });
        const body = serialize(row);
        await tx.idempotencyRecord.create({
          data: {
            ownerId,
            operation,
            key,
            requestHash: hash,
            responseCode: 201,
            responseBody: body,
          },
        });
        return { code: 201, body };
      });
    },
    update(ownerId: string, id: string, input: UpdateTransactionInput) {
      return db.$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<
          Transaction[]
        >`SELECT * FROM "Transaction" WHERE "ownerId"=${ownerId} AND id=${id} AND "deletedAt" IS NULL FOR UPDATE`;
        if (!row) throw missing();
        const next: CreateTransactionInput = {
          walletId: input.walletId ?? row.walletId,
          categoryId: input.categoryId ?? row.categoryId,
          type: input.type ?? row.type,
          amount: input.amount ?? row.amount.toString(),
          occurredOn: input.occurredOn ?? row.occurredOn.toISOString().slice(0, 10),
          note: input.note === undefined ? row.note : input.note,
        };
        await references(tx, ownerId, next, row);
        await tx.transaction.updateMany({
          where: { ownerId, id, deletedAt: null },
          data: {
            walletId: next.walletId,
            categoryId: next.categoryId,
            type: next.type,
            amount: BigInt(next.amount),
            occurredOn: dateOnlyToUtc(next.occurredOn),
            note: next.note ?? null,
          },
        });
        return tx.transaction.findFirstOrThrow({ where: { ownerId, id }, include });
      });
    },
    async remove(ownerId: string, id: string) {
      const result = await db.transaction.updateMany({
        where: { ownerId, id, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (!result.count && !(await db.transaction.count({ where: { ownerId, id } })))
        throw missing();
    },
  };
}
export type TransactionsRepo = ReturnType<typeof createTransactionsRepo>;

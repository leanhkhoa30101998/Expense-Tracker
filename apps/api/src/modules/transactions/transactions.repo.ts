import {
  dateOnlyToUtc,
  type CreateTransactionInput,
  type TransactionCursor,
  type TransactionQuery,
  type UpdateTransactionInput,
} from '@expense-tracker/shared';
import type { Prisma, Category, Transaction, Wallet } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';

type Tx = Prisma.TransactionClient;
const include = { wallet: true, category: true } as const;
export type TransactionRow = Prisma.TransactionGetPayload<{ include: typeof include }>;
export type TransactionCreateOperation = 'POST /transactions' | 'BANK_OUTGOING_WEBHOOK';
function missing() {
  return new AppError('NOT_FOUND', 404, 'Không tìm thấy giao dịch hoặc tham chiếu.');
}

async function references(
  tx: Tx,
  ledgerId: string,
  input: CreateTransactionInput,
  previous?: Transaction,
) {
  const [wallet] = await tx.$queryRaw<
    Wallet[]
  >`SELECT * FROM "Wallet" WHERE "ledgerId"=${ledgerId} AND id=${input.walletId} FOR SHARE`;
  const [category] = await tx.$queryRaw<
    Category[]
  >`SELECT * FROM "Category" WHERE "ledgerId"=${ledgerId} AND id=${input.categoryId} FOR SHARE`;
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

export function createTransactionsRepo(db: Prisma.TransactionClient) {
  return {
    async list(ledgerId: string, query: TransactionQuery, cursor?: TransactionCursor) {
      if (
        query.createdById &&
        !(await db.transaction.count({ where: { ledgerId, createdById: query.createdById } }))
      ) {
        const member = await db.membership.count({
          where: { ledgerId, userId: query.createdById, leftAt: null },
        });
        if (!member) throw new AppError('NOT_FOUND', 404, 'Không tìm thấy người ghi.');
      }
      if (query.walletId && !(await db.wallet.count({ where: { ledgerId, id: query.walletId } })))
        throw missing();
      if (
        query.categoryId &&
        !(await db.category.count({ where: { ledgerId, id: query.categoryId } }))
      )
        throw missing();
      if (cursor && !(await db.transaction.count({ where: { ledgerId, id: cursor.id } })))
        throw missing();
      return db.transaction.findMany({
        where: {
          ledgerId,
          ...(query.createdById ? { createdById: query.createdById } : {}),
          deletedAt: null,
          ...(query.q === undefined
            ? {}
            : {
                note: {
                  contains: query.q.replace(/[\\%_]/g, (char) => '\\' + char),
                  mode: 'insensitive',
                },
              }),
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
    },
    async create(
      ledgerId: string,
      actorId: string,
      key: string,
      hash: string,
      input: CreateTransactionInput,
      serialize: (row: TransactionRow) => Prisma.InputJsonObject,
      operation: TransactionCreateOperation = 'POST /transactions',
    ) {
      // The transaction-scoped lock serializes a key across all server instances.
      // No lock or failed request survives rollback; the unique key remains a DB backstop.
      const lock = JSON.stringify([ledgerId, actorId, operation, key]);
      await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))::text`;
      const saved = await db.idempotencyRecord.findFirst({
        where: { ledgerId, ownerId: actorId, operation, key },
      });
      if (saved) {
        if (saved.replayBlockedAt) {
          throw new AppError(
            'IDEMPOTENCY_SCOPE_CHANGED',
            409,
            'Không thể gửi lại thao tác đã ghi trước khi đổi sổ.',
          );
        }
        if (saved.requestHash !== hash)
          throw new AppError('IDEMPOTENCY_CONFLICT', 409, 'Khóa đã được dùng với nội dung khác.');
        const snapshot = saved.responseBody;
        const body =
          snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)
            ? { ...snapshot, createdById: snapshot.createdById ?? actorId }
            : snapshot;
        return { code: saved.responseCode, body };
      }
      await references(db, ledgerId, input);
      const row = await db.transaction.create({
        data: {
          ownerId: actorId,
          ledgerId,
          createdById: actorId,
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
      await db.idempotencyRecord.create({
        data: {
          ownerId: actorId,
          ledgerId,
          operation,
          key,
          requestHash: hash,
          responseCode: 201,
          responseBody: body,
        },
      });
      return { code: 201, body };
    },
    async update(ledgerId: string, id: string, input: UpdateTransactionInput) {
      const [row] = await db.$queryRaw<
        Transaction[]
      >`SELECT * FROM "Transaction" WHERE "ledgerId"=${ledgerId} AND id=${id} AND "deletedAt" IS NULL FOR UPDATE`;
      if (!row) throw missing();
      const next: CreateTransactionInput = {
        walletId: input.walletId ?? row.walletId,
        categoryId: input.categoryId ?? row.categoryId,
        type: input.type ?? row.type,
        amount: input.amount ?? row.amount.toString(),
        occurredOn: input.occurredOn ?? row.occurredOn.toISOString().slice(0, 10),
        note: input.note === undefined ? row.note : input.note,
      };
      await references(db, ledgerId, next, row);
      await db.transaction.updateMany({
        where: { ledgerId, id, deletedAt: null },
        data: {
          walletId: next.walletId,
          categoryId: next.categoryId,
          type: next.type,
          amount: BigInt(next.amount),
          occurredOn: dateOnlyToUtc(next.occurredOn),
          note: next.note ?? null,
        },
      });
      return db.transaction.findFirstOrThrow({ where: { ledgerId, id }, include });
    },
    async remove(ledgerId: string, actorId: string, id: string) {
      const result = await db.transaction.updateMany({
        where: { ledgerId, createdById: actorId, id, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (
        !result.count &&
        !(await db.transaction.count({ where: { ledgerId, createdById: actorId, id } }))
      )
        throw missing();
    },
  };
}
export type TransactionsRepo = ReturnType<typeof createTransactionsRepo>;

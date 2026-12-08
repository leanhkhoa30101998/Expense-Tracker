import { createHash } from 'node:crypto';
import {
  transactionSchema,
  transactionCursorSchema,
  type CreateTransactionInput,
  type Transaction,
  type TransactionQuery,
  type UpdateTransactionInput,
} from '@expense-tracker/shared';
import { AppError } from '../../lib/errors.js';
import type { TransactionRow, TransactionsRepo } from './transactions.repo.js';

function dto(row: TransactionRow): Transaction {
  const { wallet, category } = row;
  return {
    id: row.id,
    walletId: row.walletId,
    categoryId: row.categoryId,
    type: row.type,
    amount: row.amount.toString(),
    occurredOn: row.occurredOn.toISOString().slice(0, 10),
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
    wallet: {
      id: wallet.id,
      name: wallet.name,
      color: wallet.color,
      icon: wallet.icon,
      archivedAt: wallet.archivedAt?.toISOString() ?? null,
    },
    category: {
      id: category.id,
      name: category.name,
      type: category.type,
      color: category.color,
      icon: category.icon,
      sortOrder: category.sortOrder,
      archivedAt: category.archivedAt?.toISOString() ?? null,
    },
  };
}
function decode(value: string) {
  try {
    return transactionCursorSchema.parse(
      JSON.parse(Buffer.from(value, 'base64url').toString('utf8')),
    );
  } catch {
    throw new AppError('INVALID_CURSOR', 400, 'Con trỏ phân trang không hợp lệ.');
  }
}
export function createTransactionsService(repo: TransactionsRepo) {
  return {
    async list(ownerId: string, query: TransactionQuery) {
      const rows = await repo.list(
        ownerId,
        query,
        query.cursor === undefined ? undefined : decode(query.cursor),
      );
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      return {
        transactions: page.map(dto),
        nextCursor:
          rows.length > query.limit && last
            ? Buffer.from(
                JSON.stringify({ date: last.occurredOn.toISOString().slice(0, 10), id: last.id }),
              ).toString('base64url')
            : null,
      };
    },
    async create(ownerId: string, key: string, input: CreateTransactionInput) {
      const normalized = {
        walletId: input.walletId,
        categoryId: input.categoryId,
        type: input.type,
        amount: input.amount,
        occurredOn: input.occurredOn,
        note: input.note ?? null,
      };
      const hash = createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
      const result = await repo.create(ownerId, key, hash, normalized, dto);
      return { code: 201 as const, body: transactionSchema.parse(result.body) };
    },
    async update(ownerId: string, id: string, input: UpdateTransactionInput) {
      return dto(await repo.update(ownerId, id, input));
    },
    remove(ownerId: string, id: string) {
      return repo.remove(ownerId, id);
    },
  };
}
export type TransactionsService = ReturnType<typeof createTransactionsService>;

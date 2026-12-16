import { createHash } from 'node:crypto';
import {
  transferSchema,
  transferCursorSchema,
  type CreateTransferInput,
  type Transfer,
  type TransferQuery,
} from '@expense-tracker/shared';
import type { Wallet } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import type { TransferRow, TransfersRepo } from './transfers.repo.js';
function walletDto(wallet: Wallet) {
  return {
    id: wallet.id,
    name: wallet.name,
    color: wallet.color,
    icon: wallet.icon,
    archivedAt: wallet.archivedAt?.toISOString() ?? null,
  };
}
function dto(row: TransferRow): Transfer {
  if (!row.fromWallet || !row.toWallet) throw new AppError('NOT_FOUND', 404, 'Không tìm thấy ví.');
  return {
    id: row.id,
    fromWalletId: row.fromWalletId,
    toWalletId: row.toWalletId,
    amount: row.amount.toString(),
    occurredOn: row.occurredOn.toISOString().slice(0, 10),
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
    fromWallet: walletDto(row.fromWallet),
    toWallet: walletDto(row.toWallet),
  };
}
function decode(value: string) {
  try {
    return transferCursorSchema.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
  } catch {
    throw new AppError('INVALID_CURSOR', 400, 'Con trỏ phân trang không hợp lệ.');
  }
}
export function createTransfersService(repo: TransfersRepo) {
  return {
    async list(ledgerId: string, query: TransferQuery) {
      const rows = await repo.list(
        ledgerId,
        query,
        query.cursor === undefined ? undefined : decode(query.cursor),
      );
      const page = rows.slice(0, query.limit),
        last = page.at(-1);
      return {
        transfers: page.map(dto),
        nextCursor:
          rows.length > query.limit && last
            ? Buffer.from(
                JSON.stringify({ date: last.occurredOn.toISOString().slice(0, 10), id: last.id }),
              ).toString('base64url')
            : null,
      };
    },
    async create(ledgerId: string, actorId: string, key: string, input: CreateTransferInput) {
      const normalized = {
        fromWalletId: input.fromWalletId,
        toWalletId: input.toWalletId,
        amount: input.amount,
        occurredOn: input.occurredOn,
        note: input.note ?? null,
      };
      const hash = createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
      const result = await repo.create(ledgerId, actorId, key, hash, normalized, dto);
      return { code: 201 as const, body: transferSchema.parse(result.body) };
    },
    remove(ledgerId: string, actorId: string, id: string) {
      return repo.remove(ledgerId, actorId, id);
    },
  };
}
export type TransfersService = ReturnType<typeof createTransfersService>;

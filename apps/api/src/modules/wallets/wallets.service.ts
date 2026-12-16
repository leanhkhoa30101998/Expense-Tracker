import type { CreateWalletInput, UpdateWalletInput, Wallet } from '@expense-tracker/shared';

import { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import type { WalletBalance, WalletsRepo } from './wallets.repo.js';

export function walletDto(row: WalletBalance): Wallet {
  return {
    id: row.id,
    name: row.name,
    currency: row.currency,
    initialBalance: row.initialBalance.toString(),
    balance: row.balance,
    color: row.color,
    icon: row.icon,
    sortOrder: row.sortOrder,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
function notFound() {
  return new AppError('NOT_FOUND', 404, 'Không tìm thấy ví.');
}
async function write(action: () => Promise<WalletBalance | null>) {
  try {
    const row = await action();
    if (!row) throw notFound();
    return walletDto(row);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError('WALLET_NAME_CONFLICT', 409, 'Tên ví đã tồn tại.');
    }
    throw error;
  }
}
export function createWalletsService(repo: WalletsRepo) {
  return {
    async list(ledgerId: string) {
      const rows = await repo.list(ledgerId);
      return { wallets: rows.map(walletDto), total: rows[0]?.total ?? '0' };
    },
    async listArchived(ledgerId: string) {
      const rows = await repo.listArchived(ledgerId);
      return { wallets: rows.map(walletDto) };
    },
    restore(ledgerId: string, id: string) {
      return write(() => repo.restore(ledgerId, id));
    },
    create(ledgerId: string, actorId: string, input: CreateWalletInput) {
      return write(() => repo.create(ledgerId, actorId, input));
    },
    update(ledgerId: string, id: string, input: UpdateWalletInput) {
      return write(() => repo.update(ledgerId, id, input));
    },
    async archive(ledgerId: string, id: string) {
      if (!(await repo.archive(ledgerId, id))) throw notFound();
    },
  };
}
export type WalletsService = ReturnType<typeof createWalletsService>;

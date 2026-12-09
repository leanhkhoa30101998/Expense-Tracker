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
    async list(ownerId: string) {
      const rows = await repo.list(ownerId);
      return { wallets: rows.map(walletDto), total: rows[0]?.total ?? '0' };
    },
    create(ownerId: string, input: CreateWalletInput) {
      return write(() => repo.create(ownerId, input));
    },
    update(ownerId: string, id: string, input: UpdateWalletInput) {
      return write(() => repo.update(ownerId, id, input));
    },
    async archive(ownerId: string, id: string) {
      if (!(await repo.archive(ownerId, id))) throw notFound();
    },
  };
}
export type WalletsService = ReturnType<typeof createWalletsService>;

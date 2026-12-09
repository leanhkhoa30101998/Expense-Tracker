import {
  dateOnlyToUtc,
  type CreateTransferInput,
  type TransferCursor,
  type TransferQuery,
} from '@expense-tracker/shared';
import { Prisma, type Wallet } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import type { Database } from '../../plugins/prisma.js';

const include = { fromWallet: true, toWallet: true } as const;
export type TransferRow = Prisma.TransferGetPayload<{ include: typeof include }>;
const operation = 'POST /transfers';
function missing() {
  return new AppError('NOT_FOUND', 404, 'Không tìm thấy chuyển tiền hoặc ví.');
}
export function createTransfersRepo(db: Database) {
  return {
    list(ownerId: string, query: TransferQuery, cursor?: TransferCursor) {
      return db.$transaction(async (tx) => {
        if (query.walletId && !(await tx.wallet.count({ where: { ownerId, id: query.walletId } })))
          throw missing();
        if (cursor && !(await tx.transfer.count({ where: { ownerId, id: cursor.id } })))
          throw missing();
        return tx.transfer.findMany({
          where: {
            ownerId,
            deletedAt: null,
            AND: [
              ...(query.walletId === undefined
                ? []
                : [{ OR: [{ fromWalletId: query.walletId }, { toWalletId: query.walletId }] }]),
              ...(cursor
                ? [
                    {
                      OR: [
                        { occurredOn: { lt: dateOnlyToUtc(cursor.date) } },
                        { occurredOn: dateOnlyToUtc(cursor.date), id: { lt: cursor.id } },
                      ],
                    },
                  ]
                : []),
            ],
            occurredOn: {
              ...(query.from === undefined ? {} : { gte: dateOnlyToUtc(query.from) }),
              ...(query.to === undefined ? {} : { lte: dateOnlyToUtc(query.to) }),
            },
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
      input: CreateTransferInput,
      serialize: (row: TransferRow) => Prisma.InputJsonObject,
    ) {
      return db.$transaction(async (tx) => {
        const lock = JSON.stringify([ownerId, operation, key]);
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))::text`;
        const saved = await tx.idempotencyRecord.findFirst({ where: { ownerId, operation, key } });
        if (saved) {
          if (saved.requestHash !== hash)
            throw new AppError('IDEMPOTENCY_CONFLICT', 409, 'Khóa đã được dùng với nội dung khác.');
          return { code: saved.responseCode, body: saved.responseBody };
        }
        // Lock both references in stable ID order, including non-key updates such as archive.
        const wallets = await tx.$queryRaw<Wallet[]>(
          Prisma.sql`SELECT * FROM "Wallet" WHERE "ownerId"=${ownerId} AND id IN (${Prisma.join([input.fromWalletId, input.toWalletId])}) ORDER BY id FOR SHARE`,
        );
        const expected = new Set([input.fromWalletId, input.toWalletId]).size;
        if (wallets.length !== expected) throw missing();
        if (input.fromWalletId === input.toWalletId)
          throw new AppError('SAME_WALLET', 422, 'Ví nguồn và ví đích phải khác nhau.');
        if (wallets.some((w) => w.archivedAt !== null))
          throw new AppError('REFERENCE_ARCHIVED', 422, 'Ví đã bị ẩn.');
        const row = await tx.transfer.create({
          data: {
            ownerId,
            fromWalletId: input.fromWalletId,
            toWalletId: input.toWalletId,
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
    async remove(ownerId: string, id: string) {
      const result = await db.transfer.updateMany({
        where: { ownerId, id, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (!result.count && !(await db.transfer.count({ where: { ownerId, id } }))) throw missing();
    },
  };
}
export type TransfersRepo = ReturnType<typeof createTransfersRepo>;

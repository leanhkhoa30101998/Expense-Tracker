import {
  dateOnlyToUtc,
  type CreateTransferInput,
  type TransferCursor,
  type TransferQuery,
} from '@expense-tracker/shared';
import { Prisma, type Wallet } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';

const include = { fromWallet: true, toWallet: true } as const;
export type TransferRow = Prisma.TransferGetPayload<{ include: typeof include }>;
const operation = 'POST /transfers';
function missing() {
  return new AppError('NOT_FOUND', 404, 'Không tìm thấy chuyển tiền hoặc ví.');
}
export function createTransfersRepo(db: Prisma.TransactionClient) {
  return {
    async list(ledgerId: string, query: TransferQuery, cursor?: TransferCursor) {
      if (query.walletId && !(await db.wallet.count({ where: { ledgerId, id: query.walletId } })))
        throw missing();
      if (cursor && !(await db.transfer.count({ where: { ledgerId, id: cursor.id } })))
        throw missing();
      return db.transfer.findMany({
        where: {
          ledgerId,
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
    },
    async create(
      ledgerId: string,
      actorId: string,
      key: string,
      hash: string,
      input: CreateTransferInput,
      serialize: (row: TransferRow) => Prisma.InputJsonObject,
    ) {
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
        return { code: saved.responseCode, body: saved.responseBody };
      }
      // Lock both references in stable ID order, including non-key updates such as archive.
      const wallets = await db.$queryRaw<Wallet[]>(
        Prisma.sql`SELECT * FROM "Wallet" WHERE "ledgerId"=${ledgerId} AND id IN (${Prisma.join([input.fromWalletId, input.toWalletId])}) ORDER BY id FOR SHARE`,
      );
      const expected = new Set([input.fromWalletId, input.toWalletId]).size;
      if (wallets.length !== expected) throw missing();
      if (input.fromWalletId === input.toWalletId)
        throw new AppError('SAME_WALLET', 422, 'Ví nguồn và ví đích phải khác nhau.');
      if (wallets.some((w) => w.archivedAt !== null))
        throw new AppError('REFERENCE_ARCHIVED', 422, 'Ví đã bị ẩn.');
      const row = await db.transfer.create({
        data: {
          ownerId: actorId,
          ledgerId,
          createdById: actorId,
          fromWalletId: input.fromWalletId,
          toWalletId: input.toWalletId,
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
    async remove(ledgerId: string, actorId: string, id: string) {
      const result = await db.transfer.updateMany({
        where: { ledgerId, createdById: actorId, id, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (
        !result.count &&
        !(await db.transfer.count({ where: { ledgerId, createdById: actorId, id } }))
      )
        throw missing();
    },
  };
}
export type TransfersRepo = ReturnType<typeof createTransfersRepo>;

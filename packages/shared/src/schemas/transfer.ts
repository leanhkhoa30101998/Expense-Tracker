import { z } from 'zod';

import {
  cursorSchema,
  dateOnlySchema,
  idSchema,
  idempotencyKeySchema,
  noteSchema,
  pageLimitSchema,
  positiveAmountSchema,
  timestampSchema,
  validDateRange,
} from './common.js';
import { walletReferenceSchema } from './wallet.js';

const fields = {
  fromWalletId: idSchema,
  toWalletId: idSchema,
  amount: positiveAmountSchema,
  occurredOn: dateOnlySchema,
  note: noteSchema,
};
// Same-wallet is a business rule checked by the service in task 2.4 (HTTP 422).
export const createTransferSchema = z.strictObject(fields);
export const transferQuerySchema = z
  .strictObject({
    from: dateOnlySchema.optional(),
    to: dateOnlySchema.optional(),
    walletId: idSchema.optional(),
    cursor: cursorSchema.optional(),
    limit: pageLimitSchema,
  })
  .refine(validDateRange, 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
export const transferSchema = z.strictObject({
  ...fields,
  id: idSchema,
  note: z.string().nullable(),
  createdAt: timestampSchema,
  deletedAt: timestampSchema.nullable(),
  fromWallet: walletReferenceSchema,
  toWallet: walletReferenceSchema,
});
export const transfersResponseSchema = z.strictObject({
  transfers: z.array(transferSchema),
  nextCursor: cursorSchema.nullable(),
});

export type Transfer = z.output<typeof transferSchema>;
export type CreateTransferInput = z.output<typeof createTransferSchema>;
export type TransferQuery = z.output<typeof transferQuerySchema>;
export const transferHeadersSchema = z.looseObject({ 'idempotency-key': idempotencyKeySchema });
export const transferCursorSchema = z.strictObject({ date: dateOnlySchema, id: idSchema });
export type TransferCursor = z.output<typeof transferCursorSchema>;

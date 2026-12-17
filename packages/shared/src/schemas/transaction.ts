import { z } from 'zod';

import { categorySchema } from './category.js';
import {
  cursorSchema,
  dateOnlySchema,
  hasChanges,
  idSchema,
  idempotencyKeySchema,
  noteSchema,
  pageLimitSchema,
  positiveAmountSchema,
  timestampSchema,
  txTypeSchema,
  validDateRange,
} from './common.js';
import { walletReferenceSchema } from './wallet.js';

const fields = {
  walletId: idSchema,
  categoryId: idSchema,
  type: txTypeSchema,
  amount: positiveAmountSchema,
  occurredOn: dateOnlySchema,
  note: noteSchema,
};
export const createTransactionSchema = z.strictObject(fields);
export const updateTransactionSchema = z
  .strictObject(fields)
  .partial()
  .refine(hasChanges, 'Cần ít nhất một thay đổi.');
export const transactionNoteSearchSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((value) => !value.includes('\0'), 'Nội dung tìm kiếm không hợp lệ.');
export const transactionQuerySchema = z
  .strictObject({
    from: dateOnlySchema.optional(),
    to: dateOnlySchema.optional(),
    walletId: idSchema.optional(),
    categoryId: idSchema.optional(),
    createdById: idSchema.optional(),
    type: txTypeSchema.optional(),
    q: transactionNoteSearchSchema.optional(),
    cursor: cursorSchema.optional(),
    limit: pageLimitSchema,
  })
  .refine(validDateRange, 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
export const transactionSchema = z.strictObject({
  ...fields,
  id: idSchema,
  createdById: idSchema.optional(),
  note: z.string().max(500).nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  deletedAt: timestampSchema.nullable(),
  wallet: walletReferenceSchema,
  category: categorySchema,
});
export const transactionsResponseSchema = z.strictObject({
  transactions: z.array(transactionSchema),
  nextCursor: cursorSchema.nullable(),
});

export type Transaction = z.output<typeof transactionSchema>;
export type CreateTransactionInput = z.output<typeof createTransactionSchema>;
export type UpdateTransactionInput = z.output<typeof updateTransactionSchema>;
export type TransactionQuery = z.output<typeof transactionQuerySchema>;
export const transactionHeadersSchema = z.looseObject({ 'idempotency-key': idempotencyKeySchema });
export const transactionCursorSchema = z.strictObject({ date: dateOnlySchema, id: idSchema });
export type TransactionCursor = z.output<typeof transactionCursorSchema>;

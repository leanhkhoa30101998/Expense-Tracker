import { z } from 'zod';

import { isDateOnly, isYearMonth } from '../dates.js';
import { MAX_INT64, MIN_INT64 } from '../money.js';

export const idSchema = z.string().min(1).max(128);
export const txTypeSchema = z.enum(['EXPENSE', 'INCOME']);
export const currencySchema = z.literal('VND');
export const dateOnlySchema = z
  .string()
  .refine(isDateOnly, 'Ngày phải có dạng YYYY-MM-DD và tồn tại.');
export const yearMonthSchema = z.string().refine(isYearMonth, 'Tháng phải có dạng YYYY-MM hợp lệ.');
export const timestampSchema = z.iso.datetime();
export const noteSchema = z.string().max(500).nullable().optional();
export const colorSchema = z.string().min(1).max(64).nullable().optional();
export const iconSchema = z.string().min(1).max(64);
export const nameSchema = z.string().trim().min(1).max(100);

// Aggregate balances/totals may exceed a single BIGINT database column.
// The end assertion also rejects a final newline (which JavaScript's $ anchor alone permits).
export const moneyStringSchema = z.string().regex(/^(?:0|[1-9]\d*|-[1-9]\d*)(?![\s\S])/);
export const nonnegativeMoneySchema = z.string().regex(/^(?:0|[1-9]\d*)(?![\s\S])/);
export const storedMoneySchema = moneyStringSchema.max(20).refine((value) => {
  if (value.length > 20 || !/^(?:0|[1-9]\d*|-[1-9]\d*)(?![\s\S])/.test(value)) return false;
  const amount = BigInt(value);
  return amount >= MIN_INT64 && amount <= MAX_INT64;
}, 'Số tiền vượt giới hạn lưu trữ.');
export const positiveAmountSchema = z
  .string()
  .max(19)
  .refine((value) => {
    return value.length <= 19 && /^[1-9]\d*(?![\s\S])/.test(value) && BigInt(value) <= MAX_INT64;
  }, 'Số tiền phải là chuỗi số nguyên dương trong giới hạn lưu trữ.');

export const idParamsSchema = z.strictObject({ id: idSchema });
export const apiErrorResponseSchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});
export const idempotencyKeySchema = z
  .string()
  .min(1)
  .max(128)
  .refine((value) => value.trim().length > 0);
export const clientTypeSchema = z.enum(['web', 'native']);
export const pageLimitSchema = z
  .string()
  .regex(/^[1-9]\d*(?![\s\S])/)
  .transform(Number)
  .pipe(z.number().int().min(1).max(100))
  .default(50);
export const cursorSchema = z.string().min(1).max(512);
export const queryYearSchema = z
  .string()
  .regex(/^\d{4}(?![\s\S])/)
  .transform(Number)
  .pipe(z.number().int().min(1).max(9999));
export const queryMonthSchema = z
  .string()
  .regex(/^(?:0?[1-9]|1[0-2])(?![\s\S])/)
  .transform(Number);

export function hasChanges(value: Record<string, unknown>): boolean {
  return Object.values(value).some((field) => field !== undefined);
}

export function validDateRange(value: {
  from?: string | undefined;
  to?: string | undefined;
}): boolean {
  return value.from === undefined || value.to === undefined || value.from <= value.to;
}

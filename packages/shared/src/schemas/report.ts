import { z } from 'zod';

import {
  nonnegativeMoneySchema,
  queryMonthSchema,
  queryYearSchema,
  txTypeSchema,
} from './common.js';
import { categorySchema } from './category.js';

export const categoryReportQuerySchema = z.strictObject({
  type: txTypeSchema,
  year: queryYearSchema,
  month: queryMonthSchema.optional(),
});
export const monthlyReportQuerySchema = z.strictObject({
  type: txTypeSchema,
  year: queryYearSchema,
});

export type CategoryReportQuery = z.output<typeof categoryReportQuerySchema>;
export type MonthlyReportQuery = z.output<typeof monthlyReportQuerySchema>;
export const categoryReportResponseSchema = z.strictObject({
  categories: z.array(z.strictObject({ category: categorySchema, amount: nonnegativeMoneySchema })),
  total: nonnegativeMoneySchema,
});
export const monthlyReportResponseSchema = z.strictObject({
  months: z
    .array(
      z.strictObject({ month: z.number().int().min(1).max(12), amount: nonnegativeMoneySchema }),
    )
    .length(12),
  total: nonnegativeMoneySchema,
});
export type CategoryReportResponse = z.output<typeof categoryReportResponseSchema>;
export type MonthlyReportResponse = z.output<typeof monthlyReportResponseSchema>;

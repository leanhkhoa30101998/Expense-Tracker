import { z } from 'zod';

import { queryMonthSchema, queryYearSchema, txTypeSchema } from './common.js';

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

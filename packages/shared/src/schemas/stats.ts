import { z } from 'zod';

import { dateOnlySchema, nonnegativeMoneySchema, yearMonthSchema } from './common.js';
import { categorySchema } from './category.js';
import { walletsResponseSchema } from './wallet.js';

export const calendarQuerySchema = z.strictObject({ month: yearMonthSchema });
export const overviewQuerySchema = calendarQuerySchema;
export const totalsSchema = z.strictObject({
  expense: nonnegativeMoneySchema,
  income: nonnegativeMoneySchema,
});
export const calendarResponseSchema = z.strictObject({
  days: z.array(totalsSchema.extend({ date: dateOnlySchema })),
  totals: totalsSchema,
});

export type CalendarResponse = z.output<typeof calendarResponseSchema>;
export const overviewResponseSchema = walletsResponseSchema.extend({
  totals: totalsSchema,
  previousTotals: totalsSchema,
  topCategories: z
    .array(z.strictObject({ category: categorySchema, amount: nonnegativeMoneySchema }))
    .max(5),
});
export type OverviewResponse = z.output<typeof overviewResponseSchema>;

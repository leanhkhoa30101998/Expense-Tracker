import { z } from 'zod';

import { dateOnlySchema, nonnegativeMoneySchema, yearMonthSchema } from './common.js';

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

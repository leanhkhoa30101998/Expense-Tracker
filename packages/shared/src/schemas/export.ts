import { z } from 'zod';
import { dateOnlySchema } from './common.js';

export const exportTransactionsQuerySchema = z
  .strictObject({ from: dateOnlySchema, to: dateOnlySchema })
  .refine(({ from, to }) => from <= to, {
    path: ['to'],
    message: 'Ngày kết thúc phải từ ngày bắt đầu trở đi.',
  });

export type ExportTransactionsQuery = z.infer<typeof exportTransactionsQuerySchema>;

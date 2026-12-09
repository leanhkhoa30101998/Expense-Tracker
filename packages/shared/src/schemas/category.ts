import { z } from 'zod';

import {
  colorSchema,
  hasChanges,
  iconSchema,
  idSchema,
  nameSchema,
  timestampSchema,
  txTypeSchema,
} from './common.js';

const fields = {
  type: txTypeSchema,
  name: nameSchema,
  icon: iconSchema,
  color: colorSchema,
};
export const createCategorySchema = z.strictObject(fields);
export const updateCategorySchema = z
  .strictObject(fields)
  .partial()
  .refine(hasChanges, 'Cần ít nhất một thay đổi.');
export const categoryQuerySchema = z.strictObject({ type: txTypeSchema.optional() });
export const categoryOrderSchema = z
  .array(
    z.strictObject({
      id: idSchema,
      sortOrder: z.number().int().min(0).max(2147483647),
    }),
  )
  .min(1)
  .refine(
    (items) => new Set(items.map((item) => item.id)).size === items.length,
    'Danh mục bị lặp.',
  );
export const categorySchema = z.strictObject({
  id: idSchema,
  type: txTypeSchema,
  name: nameSchema,
  icon: iconSchema,
  color: z.string().nullable(),
  sortOrder: z.number().int().min(0),
  archivedAt: timestampSchema.nullable(),
});

export type Category = z.output<typeof categorySchema>;
export type CreateCategoryInput = z.output<typeof createCategorySchema>;
export type UpdateCategoryInput = z.output<typeof updateCategorySchema>;
export const categoriesResponseSchema = z.strictObject({ categories: z.array(categorySchema) });
export type CategoryOrderInput = z.output<typeof categoryOrderSchema>;

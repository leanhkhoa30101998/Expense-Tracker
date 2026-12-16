import type {
  CategoryOrderInput,
  CreateCategoryInput,
  UpdateCategoryInput,
} from '@expense-tracker/shared';

import { Prisma, type Category } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';

function notFound() {
  return new AppError('NOT_FOUND', 404, 'Không tìm thấy danh mục.');
}

export function createCategoriesRepo(db: Prisma.TransactionClient) {
  return {
    list(ledgerId: string, type?: Category['type']) {
      return db.category.findMany({
        where: { ledgerId, archivedAt: null, ...(type === undefined ? {} : { type }) },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      });
    },
    create(ledgerId: string, actorId: string, input: CreateCategoryInput) {
      return db.category.create({
        data: {
          ownerId: actorId,
          ledgerId,
          type: input.type,
          name: input.name,
          icon: input.icon,
          color: input.color ?? null,
        },
      });
    },
    async update(ledgerId: string, id: string, input: UpdateCategoryInput) {
      const [row] = await db.$queryRaw<
        Category[]
      >`SELECT * FROM "Category" WHERE "ledgerId" = ${ledgerId} AND id = ${id} AND "archivedAt" IS NULL FOR UPDATE`;
      if (!row) throw notFound();
      if (
        input.type !== undefined &&
        input.type !== row.type &&
        (await db.transaction.count({ where: { ledgerId, categoryId: id } }))
      ) {
        throw new AppError(
          'CATEGORY_TYPE_IN_USE',
          422,
          'Không thể đổi loại danh mục đã có giao dịch.',
        );
      }
      const data: Prisma.CategoryUpdateManyMutationInput = {};
      if (input.type !== undefined) data.type = input.type;
      if (input.name !== undefined) data.name = input.name;
      if (input.icon !== undefined) data.icon = input.icon;
      if (input.color !== undefined) data.color = input.color;
      if (
        (input.type !== undefined && input.type !== row.type) ||
        (input.name !== undefined && input.name !== row.name) ||
        (input.icon !== undefined && input.icon !== row.icon) ||
        (input.color !== undefined && input.color !== row.color)
      ) {
        data.defaultKey = null;
      }
      await db.category.updateMany({ where: { ledgerId, id, archivedAt: null }, data });
      return db.category.findFirstOrThrow({ where: { ledgerId, id } });
    },
    async archive(ledgerId: string, id: string) {
      const result = await db.category.updateMany({
        where: { ledgerId, id, archivedAt: null },
        data: { archivedAt: new Date() },
      });
      if (!result.count && !(await db.category.count({ where: { ledgerId, id } })))
        throw notFound();
    },
    async order(ledgerId: string, items: CategoryOrderInput) {
      // A stable lock order prevents overlapping reorder requests from deadlocking.
      const rows = await db.$queryRaw<Category[]>(
        Prisma.sql`SELECT * FROM "Category" WHERE "ledgerId" = ${ledgerId} AND id IN (${Prisma.join(items.map((item) => item.id))}) ORDER BY id FOR UPDATE`,
      );
      if (rows.length !== items.length) throw notFound();
      if (rows.some((row) => row.archivedAt !== null))
        throw new AppError('CATEGORY_ARCHIVED', 422, 'Danh mục đã bị ẩn.');
      for (const item of items) {
        await db.category.updateMany({
          where: { ledgerId, id: item.id, archivedAt: null },
          data: { sortOrder: item.sortOrder },
        });
      }
    },
  };
}
export type CategoriesRepo = ReturnType<typeof createCategoriesRepo>;

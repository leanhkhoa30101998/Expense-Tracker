import type {
  CategoryOrderInput,
  CreateCategoryInput,
  UpdateCategoryInput,
} from '@expense-tracker/shared';

import { Prisma, type Category } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import type { Database } from '../../plugins/prisma.js';

function notFound() {
  return new AppError('NOT_FOUND', 404, 'Không tìm thấy danh mục.');
}

export function createCategoriesRepo(db: Database) {
  return {
    list(ownerId: string, type?: Category['type']) {
      return db.category.findMany({
        where: { ownerId, archivedAt: null, ...(type === undefined ? {} : { type }) },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      });
    },
    create(ownerId: string, input: CreateCategoryInput) {
      return db.category.create({
        data: {
          ownerId,
          type: input.type,
          name: input.name,
          icon: input.icon,
          color: input.color ?? null,
        },
      });
    },
    update(ownerId: string, id: string, input: UpdateCategoryInput) {
      return db.$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<
          Category[]
        >`SELECT * FROM "Category" WHERE "ownerId" = ${ownerId} AND id = ${id} AND "archivedAt" IS NULL FOR UPDATE`;
        if (!row) throw notFound();
        if (
          input.type !== undefined &&
          input.type !== row.type &&
          (await tx.transaction.count({ where: { ownerId, categoryId: id } }))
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
        await tx.category.updateMany({ where: { ownerId, id, archivedAt: null }, data });
        return tx.category.findFirstOrThrow({ where: { ownerId, id } });
      });
    },
    async archive(ownerId: string, id: string) {
      const result = await db.category.updateMany({
        where: { ownerId, id, archivedAt: null },
        data: { archivedAt: new Date() },
      });
      if (!result.count && !(await db.category.count({ where: { ownerId, id } }))) throw notFound();
    },
    order(ownerId: string, items: CategoryOrderInput) {
      return db.$transaction(async (tx) => {
        // A stable lock order prevents overlapping reorder requests from deadlocking.
        const rows = await tx.$queryRaw<Category[]>(
          Prisma.sql`SELECT * FROM "Category" WHERE "ownerId" = ${ownerId} AND id IN (${Prisma.join(items.map((item) => item.id))}) ORDER BY id FOR UPDATE`,
        );
        if (rows.length !== items.length) throw notFound();
        if (rows.some((row) => row.archivedAt !== null))
          throw new AppError('CATEGORY_ARCHIVED', 422, 'Danh mục đã bị ẩn.');
        for (const item of items) {
          await tx.category.updateMany({
            where: { ownerId, id: item.id, archivedAt: null },
            data: { sortOrder: item.sortOrder },
          });
        }
      });
    },
  };
}
export type CategoriesRepo = ReturnType<typeof createCategoriesRepo>;

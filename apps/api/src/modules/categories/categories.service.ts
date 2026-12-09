import type {
  Category,
  CategoryOrderInput,
  CreateCategoryInput,
  UpdateCategoryInput,
} from '@expense-tracker/shared';

import { Prisma, type Category as CategoryRow } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import type { CategoriesRepo } from './categories.repo.js';

function dto(row: CategoryRow): Category {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    icon: row.icon,
    color: row.color,
    sortOrder: row.sortOrder,
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}
async function write(action: () => Promise<CategoryRow>) {
  try {
    return dto(await action());
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002')
        throw new AppError(
          'CATEGORY_NAME_CONFLICT',
          409,
          'Tên danh mục đã tồn tại trong loại này.',
        );
      // A concurrent transaction insert can acquire the FK before a type update.
      if (error.code === 'P2003')
        throw new AppError(
          'CATEGORY_TYPE_IN_USE',
          422,
          'Không thể đổi loại danh mục đã có giao dịch.',
        );
    }
    throw error;
  }
}
export function createCategoriesService(repo: CategoriesRepo) {
  return {
    async list(ownerId: string, type?: Category['type']) {
      return { categories: (await repo.list(ownerId, type)).map(dto) };
    },
    create(ownerId: string, input: CreateCategoryInput) {
      return write(() => repo.create(ownerId, input));
    },
    update(ownerId: string, id: string, input: UpdateCategoryInput) {
      return write(() => repo.update(ownerId, id, input));
    },
    archive(ownerId: string, id: string) {
      return repo.archive(ownerId, id);
    },
    order(ownerId: string, items: CategoryOrderInput) {
      return repo.order(ownerId, items);
    },
  };
}
export type CategoriesService = ReturnType<typeof createCategoriesService>;

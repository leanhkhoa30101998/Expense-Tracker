import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  categoriesResponseSchema,
  categorySchema,
  categoryOrderSchema,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from '@expense-tracker/shared';
import { useFinancialScope } from '@/features/ledger/scope';
export function useCategories(enabled = true) {
  const scope = useFinancialScope();
  return useQuery({
    enabled,
    queryKey: scope.key(['categories']),
    queryFn: ({ signal }) =>
      scope.request('/categories', { signal, schema: categoriesResponseSchema, notify: false }),
  });
}
function useInvalidateCategories() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      ['categories', 'transactions', 'stats', 'reports'].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
}
export function useSaveCategory() {
  const scope = useFinancialScope();
  const invalidate = useInvalidateCategories();
  return useMutation({
    mutationKey: ['category-write'],
    mutationFn: ({
      id,
      input,
    }: {
      id?: string;
      input: CreateCategoryInput | UpdateCategoryInput;
    }) =>
      scope.request(id ? `/categories/${encodeURIComponent(id)}` : '/categories', {
        method: id ? 'PATCH' : 'POST',
        body: input,
        schema: categorySchema,
        notify: false,
      }),
    onSuccess: invalidate,
  });
}
export function useHideCategory() {
  const scope = useFinancialScope();
  const invalidate = useInvalidateCategories();
  return useMutation({
    mutationKey: ['category-write'],
    mutationFn: (id: string) =>
      scope.request(`/categories/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        notify: false,
      }),
    onSuccess: invalidate,
  });
}
export function useOrderCategories() {
  const scope = useFinancialScope();
  const invalidate = useInvalidateCategories();
  return useMutation({
    mutationKey: ['category-write'],
    mutationFn: (ids: string[]) =>
      scope.request('/categories/order', {
        method: 'PUT',
        body: categoryOrderSchema.parse(ids.map((id, sortOrder) => ({ id, sortOrder }))),
        notify: false,
      }),
    onSettled: invalidate,
  });
}

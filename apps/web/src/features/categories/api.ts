import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  categoriesResponseSchema,
  categorySchema,
  categoryOrderSchema,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from '@expense-tracker/shared';
import { apiClient } from '@/lib/api-client';
export function useCategories(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ['categories'],
    queryFn: ({ signal }) =>
      apiClient.request('/categories', { signal, schema: categoriesResponseSchema, notify: false }),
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
      apiClient.request(id ? `/categories/${encodeURIComponent(id)}` : '/categories', {
        method: id ? 'PATCH' : 'POST',
        body: input,
        schema: categorySchema,
        notify: false,
      }),
    onSuccess: invalidate,
  });
}
export function useHideCategory() {
  const invalidate = useInvalidateCategories();
  return useMutation({
    mutationKey: ['category-write'],
    mutationFn: (id: string) =>
      apiClient.request(`/categories/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        notify: false,
      }),
    onSuccess: invalidate,
  });
}
export function useOrderCategories() {
  const invalidate = useInvalidateCategories();
  return useMutation({
    mutationKey: ['category-write'],
    mutationFn: (ids: string[]) =>
      apiClient.request('/categories/order', {
        method: 'PUT',
        body: categoryOrderSchema.parse(ids.map((id, sortOrder) => ({ id, sortOrder }))),
        notify: false,
      }),
    onSettled: invalidate,
  });
}

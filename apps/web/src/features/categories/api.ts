import { useQuery } from '@tanstack/react-query';
import { categoriesResponseSchema } from '@expense-tracker/shared';
import { apiClient } from '@/lib/api-client';
export function useCategories(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ['categories'],
    queryFn: ({ signal }) =>
      apiClient.request('/categories', { signal, schema: categoriesResponseSchema, notify: false }),
  });
}

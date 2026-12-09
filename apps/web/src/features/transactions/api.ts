import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import {
  transactionSchema,
  transactionsResponseSchema,
  type UpdateTransactionInput,
  type CreateTransactionInput,
} from '@expense-tracker/shared';
import { apiClient } from '@/lib/api-client';

export function useDayTransactions(date: string) {
  return useInfiniteQuery({
    queryKey: ['transactions', { from: date, to: date }],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => ({
      date,
      response: await apiClient.request(
        `/transactions?from=${date}&to=${date}&limit=25${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
        { signal, schema: transactionsResponseSchema, notify: false },
      ),
    }),
    getNextPageParam: (last) => last.response.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}
function useInvalidateLedger() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      ['transactions', 'stats', 'wallets', 'reports'].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
}
export function useUpdateTransaction() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTransactionInput }) =>
      apiClient.request(`/transactions/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: input,
        schema: transactionSchema,
        notify: false,
      }),
    onSuccess: invalidate,
  });
}
export function useDeleteTransaction() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: (id: string) =>
      apiClient.request(`/transactions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        notify: false,
      }),
    onSuccess: invalidate,
  });
}
export function useCreateTransaction() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: ({ input, key }: { input: CreateTransactionInput; key: string }) =>
      apiClient.request('/transactions', {
        method: 'POST',
        body: input,
        headers: { 'Idempotency-Key': key },
        schema: transactionSchema,
        notify: false,
      }),
    onSuccess: invalidate,
  });
}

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
import { useFinancialScope } from '@/features/ledger/scope';

export function useDayTransactions(date: string, createdById?: string) {
  const scope = useFinancialScope();
  return useInfiniteQuery({
    queryKey: scope.key([
      'transactions',
      { from: date, to: date, ...(createdById ? { createdById } : {}) },
    ]),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => ({
      date,
      createdById,
      response: await scope.request(
        `/transactions?from=${date}&to=${date}&limit=25${createdById ? `&createdById=${encodeURIComponent(createdById)}` : ''}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
        { signal, schema: transactionsResponseSchema, notify: false },
      ),
    }),
    getNextPageParam: (last) => last.response.nextCursor ?? undefined,
    placeholderData: (previous) =>
      previous?.pages[0]?.createdById === createdById ? keepPreviousData(previous) : undefined,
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
export function useTransactionSearch(phrase: string) {
  const scope = useFinancialScope();
  return useInfiniteQuery({
    queryKey: scope.key(['transactions', 'search', phrase]),
    enabled: phrase.length > 0,
    gcTime: 0,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({ q: phrase, limit: '25' });
      if (pageParam) query.set('cursor', pageParam);
      return scope.request(`/transactions?${query.toString()}`, {
        signal,
        schema: transactionsResponseSchema,
        notify: false,
      });
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}
export function useUpdateTransaction() {
  const scope = useFinancialScope();
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTransactionInput }) =>
      scope.request(`/transactions/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: input,
        schema: transactionSchema,
        notify: false,
      }),
    onSuccess: invalidate,
  });
}
export function useDeleteTransaction() {
  const scope = useFinancialScope();
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: (id: string) =>
      scope.request(`/transactions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        notify: false,
      }),
    onSuccess: invalidate,
  });
}
export function useCreateTransaction() {
  const scope = useFinancialScope();
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: ({ input, key }: { input: CreateTransactionInput; key: string }) =>
      scope.request('/transactions', {
        method: 'POST',
        body: input,
        headers: { 'Idempotency-Key': key },
        schema: transactionSchema,
        notify: false,
      }),
    onSuccess: invalidate,
  });
}

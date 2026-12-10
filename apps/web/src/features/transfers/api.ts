import { useMutation, useQueryClient } from '@tanstack/react-query';
import { transferSchema, type CreateTransferInput } from '@expense-tracker/shared';
import { apiClient } from '@/lib/api-client';

export function useCreateTransfer() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: ['transfer-write'],
    mutationFn: ({ input, key }: { input: CreateTransferInput; key: string }) =>
      apiClient.request('/transfers', {
        method: 'POST',
        body: input,
        headers: { 'Idempotency-Key': key },
        schema: transferSchema,
        notify: false,
      }),
    onSuccess: () =>
      Promise.all(
        ['transfers', 'wallets', 'stats', 'transactions', 'reports'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  });
}

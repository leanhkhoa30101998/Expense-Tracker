import { useMutation, useQueryClient } from '@tanstack/react-query';
import { transferSchema, type CreateTransferInput } from '@expense-tracker/shared';
import { useFinancialScope } from '@/features/ledger/scope';

export function useCreateTransfer() {
  const scope = useFinancialScope();
  const client = useQueryClient();
  return useMutation({
    mutationKey: ['transfer-write'],
    mutationFn: ({ input, key }: { input: CreateTransferInput; key: string }) =>
      scope.request('/transfers', {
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

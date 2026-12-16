import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  walletsResponseSchema,
  walletSchema,
  type CreateWalletInput,
  type UpdateWalletInput,
} from '@expense-tracker/shared';
import { useFinancialScope } from '@/features/ledger/scope';
export function useWallets(enabled = true) {
  const scope = useFinancialScope();
  return useQuery({
    enabled,
    queryKey: scope.key(['wallets']),
    queryFn: ({ signal }) =>
      scope.request('/wallets', { signal, schema: walletsResponseSchema, notify: false }),
  });
}
function useInvalidateWallets() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      ['wallets', 'transactions', 'stats', 'reports'].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
}
export function useSaveWallet() {
  const scope = useFinancialScope();
  const invalidate = useInvalidateWallets();
  return useMutation({
    mutationKey: ['wallet-write'],
    mutationFn: ({ id, input }: { id?: string; input: CreateWalletInput | UpdateWalletInput }) =>
      scope.request(id ? `/wallets/${encodeURIComponent(id)}` : '/wallets', {
        method: id ? 'PATCH' : 'POST',
        body: input,
        schema: walletSchema,
        notify: false,
      }),
    onSuccess: invalidate,
  });
}
export function useHideWallet() {
  const scope = useFinancialScope();
  const invalidate = useInvalidateWallets();
  return useMutation({
    mutationKey: ['wallet-write'],
    mutationFn: (id: string) =>
      scope.request(`/wallets/${encodeURIComponent(id)}`, { method: 'DELETE', notify: false }),
    onSuccess: invalidate,
  });
}

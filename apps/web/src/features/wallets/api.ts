import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  walletsResponseSchema,
  walletSchema,
  type CreateWalletInput,
  type UpdateWalletInput,
} from '@expense-tracker/shared';
import { apiClient } from '@/lib/api-client';
export function useWallets(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ['wallets'],
    queryFn: ({ signal }) =>
      apiClient.request('/wallets', { signal, schema: walletsResponseSchema, notify: false }),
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
  const invalidate = useInvalidateWallets();
  return useMutation({
    mutationKey: ['wallet-write'],
    mutationFn: ({ id, input }: { id?: string; input: CreateWalletInput | UpdateWalletInput }) =>
      apiClient.request(id ? `/wallets/${encodeURIComponent(id)}` : '/wallets', {
        method: id ? 'PATCH' : 'POST',
        body: input,
        schema: walletSchema,
        notify: false,
      }),
    onSuccess: invalidate,
  });
}
export function useHideWallet() {
  const invalidate = useInvalidateWallets();
  return useMutation({
    mutationKey: ['wallet-write'],
    mutationFn: (id: string) =>
      apiClient.request(`/wallets/${encodeURIComponent(id)}`, { method: 'DELETE', notify: false }),
    onSuccess: invalidate,
  });
}

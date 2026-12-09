import { useQuery } from '@tanstack/react-query';
import { walletsResponseSchema } from '@expense-tracker/shared';
import { apiClient } from '@/lib/api-client';
export function useWallets(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ['wallets'],
    queryFn: ({ signal }) =>
      apiClient.request('/wallets', { signal, schema: walletsResponseSchema, notify: false }),
  });
}

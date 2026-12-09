import { useQuery } from '@tanstack/react-query';
import { walletsResponseSchema } from '@expense-tracker/shared';
import { apiClient } from '@/lib/api-client';
export function useWallets() {
  return useQuery({
    queryKey: ['wallets'],
    queryFn: ({ signal }) =>
      apiClient.request('/wallets', { signal, schema: walletsResponseSchema, notify: false }),
  });
}

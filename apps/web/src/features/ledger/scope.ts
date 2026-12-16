import { apiClient, type RequestOptions } from '@/lib/api-client';
import { useLedgerContext } from './context';

export function isScopeChanged(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'LEDGER_SCOPE_CHANGED'
  );
}

export function belongsToLedger(
  queryKey: readonly unknown[],
  ledgerId: string,
  generation?: string,
) {
  const tag = queryKey.at(-1);
  return (
    typeof tag === 'object' &&
    tag !== null &&
    'ledgerId' in tag &&
    tag.ledgerId === ledgerId &&
    (generation === undefined || ('generation' in tag && tag.generation === generation))
  );
}

export function useFinancialScope() {
  const context = useLedgerContext();
  const ledgerId = context?.ledger.id;
  return {
    key: (key: readonly unknown[]) =>
      ledgerId ? [...key, { ledgerId, generation: context.generation }] : key,
    async request<T>(path: string, options: RequestOptions<T> = {}): Promise<T> {
      try {
        return await apiClient.request(
          path,
          ledgerId ? { ...options, headers: ledgerHeaders(ledgerId, options.headers) } : options,
        );
      } catch (error) {
        if (isScopeChanged(error)) context?.refreshScope();
        throw error;
      }
    },
  };
}
export function ledgerHeaders(ledgerId: string, initial?: HeadersInit) {
  const headers = new Headers(initial);
  headers.set('X-Ledger-Id', ledgerId);
  return headers;
}

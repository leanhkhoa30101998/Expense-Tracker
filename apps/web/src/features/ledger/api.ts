import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createdLedgerInvitationSchema,
  ledgerInvitationsSchema,
  ledgerSchema,
  type Ledger,
} from '@expense-tracker/shared';
import { apiClient } from '@/lib/api-client';
import { useLedgerContext } from './context';
import { belongsToLedger, ledgerHeaders, useFinancialScope } from './scope';

export const ledgerQueryKey = (userId?: string) => ['active-ledger', userId] as const;

export function useActiveLedger(userId?: string) {
  return useQuery({
    queryKey: ledgerQueryKey(userId),
    enabled: !!userId,
    queryFn: ({ signal }) =>
      apiClient.request('/ledger', { signal, schema: ledgerSchema, notify: false }),
    staleTime: 0,
  });
}

export function useLedgerInvitations() {
  const scope = useFinancialScope();
  const active = useLedgerContext();
  const client = useQueryClient();
  const queryKey = scope.key(['ledger-invitations']);
  const query = useQuery({
    queryKey,
    enabled: !!active,
    queryFn: ({ signal }) =>
      scope.request('/ledger/invitations', {
        signal,
        schema: ledgerInvitationsSchema,
        notify: false,
      }),
  });
  const invalidate = () => client.invalidateQueries({ queryKey });
  const create = useMutation({
    gcTime: 0,
    mutationFn: (email: string) =>
      scope.request('/ledger/invitations', {
        method: 'POST',
        body: { email },
        schema: createdLedgerInvitationSchema,
        notify: false,
      }),
    onSuccess: invalidate,
  });
  const revoke = useMutation({
    mutationFn: (id: string) =>
      scope.request(`/ledger/invitations/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        notify: false,
      }),
    onSuccess: invalidate,
  });
  return { query, create, revoke };
}

export function useLeaveLedger() {
  const scope = useFinancialScope();
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      scope.request('/ledger/leave', { method: 'POST', schema: ledgerSchema, notify: false }),
    onSuccess: async (next) => {
      const queryKey = ledgerQueryKey(next.viewerId);
      await client.cancelQueries({ queryKey });
      client.setQueryData<Ledger>(queryKey, next);
    },
  });
}

export function useRemoveLedgerMember() {
  const scope = useFinancialScope();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      scope.request(`/ledger/members/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        schema: ledgerSchema,
        notify: false,
      }),
    onSuccess: async (next) => {
      const queryKey = ledgerQueryKey(next.viewerId);
      await client.cancelQueries({ queryKey });
      client.setQueryData<Ledger>(queryKey, next);
    },
  });
}

export function useAcceptLedgerInvitation() {
  const client = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: ({ token, ledgerId }: { token: string; ledgerId: string }) =>
      apiClient.request('/ledger-invitations/accept', {
        method: 'POST',
        body: { token },
        headers: ledgerHeaders(ledgerId),
        schema: ledgerSchema,
        notify: false,
      }),
    onSuccess: async (next, { ledgerId }) => {
      const filters = {
        predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
          belongsToLedger(queryKey, ledgerId),
      };
      const queryKey = ledgerQueryKey(next.viewerId);
      await Promise.all([client.cancelQueries(filters), client.cancelQueries({ queryKey })]);
      client.removeQueries(filters);
      client.setQueryData<Ledger>(queryKey, next);
    },
  });
}

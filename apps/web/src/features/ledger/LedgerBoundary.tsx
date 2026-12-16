import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { ledgerVi } from '@/lib/i18n/vi';
import { AsyncState } from '@/components/AsyncState';
import { useMe } from '@/features/auth/api';
import { useActiveLedger } from './api';
import { LedgerContext, ledgerGeneration } from './context';
import { belongsToLedger } from './scope';

export function LedgerBoundary({ children }: { children: ReactNode }) {
  const { data: user } = useMe();
  const query = useActiveLedger(user?.id);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const client = useQueryClient();
  const [recovering, setRecovering] = useState(false);
  const previousPath = useRef(pathname);
  const refreshRunning = useRef(false);
  const refetch = query.refetch;
  const lastScope = useRef<{ id: string; generation: string } | undefined>(undefined);
  const ledger = query.data;
  const id = ledger?.id;
  const generation = ledger ? ledgerGeneration(ledger) : undefined;
  useEffect(() => {
    const previous = lastScope.current;
    lastScope.current = id && generation ? { id, generation } : undefined;
    if (previous && previous.generation !== generation) {
      const filters = {
        predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
          belongsToLedger(queryKey, previous.id, previous.generation),
      };
      void client.cancelQueries(filters).then(() => client.removeQueries(filters));
    }
  }, [client, id, generation]);
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    void refetch({ cancelRefetch: false });
  }, [pathname, refetch]);
  const refreshScope = () => {
    if (refreshRunning.current) return;
    refreshRunning.current = true;
    setRecovering(true);
    void refetch().finally(() => {
      refreshRunning.current = false;
      setRecovering(false);
    });
  };
  if (query.isError)
    return <AsyncState kind="error" title={ledgerVi.loadFailed} onRetry={refreshScope} />;
  if (!ledger || !generation || recovering)
    return <AsyncState kind="loading" title={ledgerVi.loading} />;
  return (
    <LedgerContext.Provider key={generation} value={{ ledger, generation, refreshScope }}>
      {children}
    </LedgerContext.Provider>
  );
}

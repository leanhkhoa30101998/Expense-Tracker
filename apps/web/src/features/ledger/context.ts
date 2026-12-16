import { createContext, useContext } from 'react';
import type { Ledger } from '@expense-tracker/shared';

export const LedgerContext = createContext<
  | {
      ledger: Ledger;
      generation: string;
      refreshScope: () => void;
    }
  | undefined
>(undefined);

export function useLedgerContext() {
  return useContext(LedgerContext);
}
export function ledgerGeneration(ledger: Ledger) {
  return JSON.stringify([
    ledger.id,
    ...ledger.members.map(({ userId, joinedAt }) => [userId, joinedAt]),
  ]);
}

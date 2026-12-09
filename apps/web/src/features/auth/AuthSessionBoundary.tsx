import { useEffect, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authSession } from '@/lib/auth-session';

export function AuthSessionBoundary({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  useEffect(() => {
    const clear = () => {
      if (!authSession.getSnapshot()) return;
      void client.cancelQueries();
      client.clear();
    };
    clear();
    return authSession.subscribe(clear);
  }, [client]);
  return children;
}

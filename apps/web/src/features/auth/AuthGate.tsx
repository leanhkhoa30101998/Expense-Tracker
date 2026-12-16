import { BrandMark } from '@/components/BrandMark';
import { useSyncExternalStore, type ReactNode } from 'react';
import { Navigate, useRouterState } from '@tanstack/react-router';
import { AsyncState } from '@/components/AsyncState';
import { ApiError } from '@/lib/api-client';
import { authSession } from '@/lib/auth-session';
import { vi } from '@/lib/i18n/vi';
import { useMe } from './api';
import { useOnlineStatus } from '@/platform/pwa';
import { safeReturnTo } from './return-to';

export function SessionLoading({ name }: { name?: string }) {
  return (
    <main className="session-screen">
      <div className="session-brand" aria-hidden="true">
        <BrandMark />
      </div>
      <AsyncState
        kind="loading"
        title={name ? vi.welcomeBackName(name) : vi.welcomeBack}
        description={vi.checkingSession}
      />
    </main>
  );
}
export function AuthGate({ children }: { children: ReactNode }) {
  const expired = useSyncExternalStore(authSession.subscribe, authSession.getSnapshot, () => false);
  const path = useRouterState({ select: (state) => state.location.pathname });
  const me = useMe(!expired);
  const online = useOnlineStatus();
  if (expired || (me.error instanceof ApiError && me.error.status === 401)) {
    // The protected layout remains mounted while navigation commits. Don't replace
    // the original return target with / when the destination is already /login.
    if (path === '/login') return <SessionLoading />;
    return <Navigate to="/login" search={{ returnTo: safeReturnTo(path) }} replace />;
  }
  if (me.isPending && !online)
    return (
      <main className="session-screen">
        <AsyncState
          kind="empty"
          title={vi.offlineSessionTitle}
          description={vi.offlineSessionDescription}
        />
      </main>
    );
  if (me.isPending) return <SessionLoading />;
  if (me.isError)
    return (
      <main className="session-screen">
        <AsyncState
          kind="error"
          title={vi.sessionCheckError}
          description={vi.sessionCheckErrorDescription}
          onRetry={() => {
            void me.refetch();
          }}
        />
      </main>
    );
  return children;
}

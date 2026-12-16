import { useState, useSyncExternalStore } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { UsersRound } from 'lucide-react';
import { AsyncState } from '@/components/AsyncState';
import { Button } from '@/components/ui/button';
import { useMe } from '@/features/auth/api';
import { useAcceptLedgerInvitation, useActiveLedger } from '@/features/ledger/api';
import { ApiError } from '@/lib/api-client';
import { authSession } from '@/lib/auth-session';
import { ledgerVi, vi } from '@/lib/i18n/vi';
import { platform } from '@/platform';
import { GoogleLoginAction } from './Login';

export function AcceptInvitation() {
  const [token] = useState(() => platform.invitationToken());
  const expired = useSyncExternalStore(authSession.subscribe, authSession.getSnapshot, () => false);
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(token);
  const me = useMe(validToken && !expired);
  const signedOut = expired || (me.error instanceof ApiError && me.error.status === 401);
  const ledger = useActiveLedger(signedOut ? undefined : me.data?.id);
  const accept = useAcceptLedgerInvitation();
  const navigate = useNavigate();
  const submit = async () => {
    if (!ledger.data || accept.isPending) return;
    try {
      await accept.mutateAsync({ token, ledgerId: ledger.data.id });
      await navigate({ to: '/', hash: '', replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'LEDGER_SCOPE_CHANGED')
        await ledger.refetch();
    }
  };
  return (
    <section className="settings-card mx-auto my-8 w-full max-w-xl space-y-4 [&_.async-state]:min-h-32">
      <header className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <UsersRound aria-hidden="true" size={22} />
        </span>
        <h1 className="text-xl font-semibold tracking-tight">{ledgerVi.invitationTitle}</h1>
      </header>
      {validToken ? (
        <>
          <p>{ledgerVi.invitationDescription}</p>
          {signedOut ? (
            <>
              <p>{ledgerVi.signIn}</p>
              <GoogleLoginAction />
            </>
          ) : me.fetchStatus === 'paused' || ledger.fetchStatus === 'paused' ? (
            <AsyncState
              kind="empty"
              title={vi.offlineSessionTitle}
              description={vi.offlineSessionDescription}
            />
          ) : me.isPending ? (
            <AsyncState kind="loading" title={vi.checkingSession} />
          ) : me.isError || ledger.isError ? (
            <AsyncState
              kind="error"
              title={ledgerVi.loadFailed}
              onRetry={() => {
                void (me.isError ? me.refetch() : ledger.refetch());
              }}
            />
          ) : !ledger.data ? (
            <AsyncState kind="loading" title={ledgerVi.loading} />
          ) : (
            <>
              <p>{me.data?.email}</p>
              <Button
                disabled={accept.isPending || ledger.isFetching}
                onClick={() => void submit()}
              >
                {ledgerVi.accept}
              </Button>
            </>
          )}
          {accept.isError && (
            <p role="alert">
              {accept.error instanceof ApiError
                ? accept.error.message
                : ledgerVi.invitationActionFailed}
            </p>
          )}
        </>
      ) : (
        <p role="alert">{ledgerVi.invitationInvalid}</p>
      )}
      <Link to="/">{vi.backHome}</Link>
    </section>
  );
}

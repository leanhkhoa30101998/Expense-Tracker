import { useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { AsyncState } from '@/components/AsyncState';
import { Button } from '@/components/ui/button';
import { useMe } from '@/features/auth/api';
import { useAcceptLedgerInvitation, useActiveLedger } from '@/features/ledger/api';
import { ApiError } from '@/lib/api-client';
import { ledgerVi, vi } from '@/lib/i18n/vi';
import { platform } from '@/platform';
import { GoogleLoginAction } from './Login';

export function AcceptInvitation() {
  const [token] = useState(() => platform.invitationToken());
  const me = useMe();
  const ledger = useActiveLedger(me.data?.id);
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
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(token);
  return (
    <section className="settings-card mx-auto my-8 w-full max-w-xl">
      <h1>{ledgerVi.invitationTitle}</h1>
      {validToken ? (
        <>
          <p>{ledgerVi.invitationDescription}</p>
          {me.isPending ? (
            <AsyncState kind="loading" title={vi.checkingSession} />
          ) : me.error instanceof ApiError && me.error.status === 401 ? (
            <>
              <p>{ledgerVi.signIn}</p>
              <GoogleLoginAction />
            </>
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

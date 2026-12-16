import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { CircleAlert, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useGoogleLogin } from '@/features/auth/api';
import { safeReturnTo } from '@/features/auth/return-to';
import { platform } from '@/platform';
import { getWebEnv } from '@/lib/env';
import { vi } from '@/lib/i18n/vi';
import { Welcome } from './Welcome';

export function Login() {
  const navigate = useNavigate();
  const search = useSearch({ from: '/_public/login' });
  return (
    <Welcome>
      <GoogleLoginAction returnTo={safeReturnTo(search.returnTo)} navigate={navigate} />
    </Welcome>
  );
}

export function GoogleLoginAction({
  returnTo,
  navigate,
}: {
  returnTo?: string;
  navigate?: ReturnType<typeof useNavigate>;
}) {
  const container = useRef<HTMLDivElement>(null);
  const login = useGoogleLogin();
  const mutate = login.mutateAsync;
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'popup' | 'error'>('loading');
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const controller = new AbortController();
    setStatus('loading');
    let clientId: string;
    try {
      clientId = getWebEnv().VITE_GOOGLE_CLIENT_ID;
    } catch {
      setStatus('error');
      return;
    }
    if (!clientId) {
      setStatus('error');
      return;
    }
    void platform
      .googleSignIn({
        container: node,
        clientId,
        signal: controller.signal,
        onReady: () => setStatus('ready'),
        onClick: () => setStatus('popup'),
      })
      .then(async (idToken) => {
        if (controller.signal.aborted) return;
        await mutate({ idToken });
        if (!controller.signal.aborted && returnTo && navigate)
          await navigate({ to: returnTo, replace: true });
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error');
      });
    return () => controller.abort();
  }, [attempt, mutate, navigate, returnTo]);
  const retry = () => {
    login.reset();
    setAttempt((value) => value + 1);
  };
  return (
    <section className="login-action" aria-label={vi.login}>
      <div
        ref={container}
        className={status === 'error' ? 'google-button-slot is-hidden' : 'google-button-slot'}
      />
      {status === 'loading' && (
        <p role="status" className="login-status">
          <LoaderCircle aria-hidden="true" className="animate-spin" size={18} />
          {vi.preparingGoogle}
        </p>
      )}
      {(status === 'popup' || login.isPending) && (
        <p role="status" className="login-status">
          <LoaderCircle aria-hidden="true" className="animate-spin" size={18} />
          {login.isPending ? vi.signingIn : vi.completeGooglePopup}
        </p>
      )}
      {status === 'error' && (
        <div className="login-error" role="alert">
          <CircleAlert aria-hidden="true" size={20} />
          <p>{login.isError ? vi.loginFailed : vi.googleUnavailable}</p>
          <Button variant="outline" onClick={retry}>
            {vi.retry}
          </Button>
        </div>
      )}
      {status === 'popup' && !login.isPending && (
        <Button variant="ghost" className="login-cancel" onClick={retry}>
          {vi.cancelLogin}
        </Button>
      )}
    </section>
  );
}

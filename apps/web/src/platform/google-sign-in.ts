import { PlatformError, type GoogleSignInOptions } from './types';

interface CredentialResponse {
  credential?: string;
  state?: string;
}
interface GoogleIdentity {
  initialize(options: {
    client_id: string;
    auto_select: false;
    ux_mode: 'popup';
    callback: (response: CredentialResponse) => void;
  }): void;
  renderButton(
    container: HTMLElement,
    options: {
      type: 'standard';
      theme: 'outline';
      size: 'large';
      text: 'signin_with';
      locale: 'vi';
      width: number;
      state: string;
      click_listener: () => void;
    },
  ): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdentity } };
  }
}
let loading: Promise<GoogleIdentity> | undefined;
let initializedClient: string | undefined;
let identity: GoogleIdentity | undefined;
let sequence = 0;
const pending = new Map<
  string,
  { resolve: (token: string) => void; reject: (error: Error) => void }
>();

function loadSdk(): Promise<GoogleIdentity> {
  if (window.google?.accounts.id) return Promise.resolve(window.google.accounts.id);
  if (loading) return loading;
  loading = new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client?hl=vi';
    script.async = true;
    script.dataset.googleIdentity = 'true';
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      script.onload = null;
      script.onerror = null;
      if (error) {
        script.remove();
        loading = undefined;
        reject(error);
      } else if (window.google?.accounts.id) resolve(window.google.accounts.id);
      else {
        script.remove();
        loading = undefined;
        reject(new PlatformError('GOOGLE_SDK_UNAVAILABLE', 'Chưa thể khởi tạo đăng nhập Google.'));
      }
    };
    const timeout = setTimeout(
      () =>
        finish(
          new PlatformError('GOOGLE_SCRIPT_TIMEOUT', 'Tải đăng nhập Google quá lâu. Hãy thử lại.'),
        ),
      15_000,
    );
    script.onload = () => finish();
    script.onerror = () =>
      finish(
        new PlatformError('GOOGLE_SCRIPT_FAILED', 'Chưa thể tải đăng nhập Google. Hãy thử lại.'),
      );
    document.head.append(script);
  });
  return loading;
}
function initialize(sdk: GoogleIdentity, clientId: string) {
  if (initializedClient && initializedClient !== clientId)
    throw new PlatformError(
      'GOOGLE_CLIENT_CHANGED',
      'Cấu hình đăng nhập Google đã thay đổi. Hãy tải lại trang.',
    );
  if (identity === sdk && initializedClient === clientId) return;
  sdk.initialize({
    client_id: clientId,
    auto_select: false,
    ux_mode: 'popup',
    callback(response) {
      const request = response.state ? pending.get(response.state) : undefined;
      if (!request) return;
      if (!response.credential)
        request.reject(
          new PlatformError('GOOGLE_CREDENTIAL_MISSING', 'Google chưa trả thông tin đăng nhập.'),
        );
      else request.resolve(response.credential);
    },
  });
  identity = sdk;
  initializedClient = clientId;
}
export function googleSignIn({
  container,
  clientId,
  signal,
  onReady,
  onClick,
}: GoogleSignInOptions): Promise<string> {
  if (signal.aborted) return Promise.reject(new DOMException('Đã huỷ đăng nhập.', 'AbortError'));
  if (!clientId.trim())
    return Promise.reject(
      new PlatformError('GOOGLE_CLIENT_MISSING', 'Chưa cấu hình đăng nhập Google.'),
    );
  return new Promise<string>((resolve, reject) => {
    const state = `expense-signin-${++sequence}`;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      clearTimeout(timeout);
      pending.delete(state);
      signal.removeEventListener('abort', abort);
      container.replaceChildren();
    };
    const success = (token: string) => {
      cleanup();
      resolve(token);
    };
    const failure = (error: Error) => {
      cleanup();
      reject(error);
    };
    const abort = () => failure(new DOMException('Đã huỷ đăng nhập.', 'AbortError'));
    pending.set(state, { resolve: success, reject: failure });
    signal.addEventListener('abort', abort, { once: true });
    void loadSdk()
      .then((sdk) => {
        if (signal.aborted) return;
        initialize(sdk, clientId);
        sdk.renderButton(container, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'signin_with',
          locale: 'vi',
          width: Math.min(400, Math.max(200, container.clientWidth || 300)),
          state,
          click_listener: () => {
            onClick?.();
            clearTimeout(timeout);
            timeout = setTimeout(
              () =>
                failure(
                  new PlatformError(
                    'GOOGLE_SIGN_IN_TIMEOUT',
                    'Đăng nhập chưa hoàn tất. Hãy thử lại.',
                  ),
                ),
              120_000,
            );
          },
        });
        onReady?.();
      })
      .catch((error: unknown) => {
        if (!signal.aborted)
          failure(
            error instanceof Error
              ? error
              : new PlatformError('GOOGLE_SIGN_IN_FAILED', 'Chưa thể đăng nhập Google.'),
          );
      });
  });
}

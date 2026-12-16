import { createAuthCoordinator } from './auth-coordinator';
import { googleSignIn } from './google-sign-in';
import { todayInTimezone } from './today';
import { PlatformError, type Platform } from './types';

const themeKey = 'expense-tracker.theme';

export const webPlatform: Platform = {
  isNative: false,
  today: todayInTimezone,
  fetch: (input, init) => globalThis.fetch(input, init),
  createIdempotencyKey: () => crypto.randomUUID(),
  themePreference: {
    get() {
      try {
        return globalThis.localStorage.getItem(themeKey) === 'dark' ? 'dark' : 'light';
      } catch {
        return 'light';
      }
    },
    set(value) {
      try {
        globalThis.localStorage.setItem(themeKey, value);
      } catch {
        // The current page can still switch themes when storage is unavailable.
      }
    },
  },
  authStorage: {
    getRefreshToken: () => Promise.resolve(null),
    setRefreshToken: () =>
      Promise.reject(
        new PlatformError('COOKIE_TOKEN_ONLY', 'Phiên web chỉ được lưu bằng cookie bảo mật.'),
      ),
    clear: () => Promise.resolve(),
  },
  authCoordinator: createAuthCoordinator(),
  googleSignIn,
  invitationLink(token) {
    const url = new URL('/invitations/accept', globalThis.location.origin);
    url.hash = token;
    return url.toString();
  },
  invitationToken: () => globalThis.location.hash.slice(1),
  copyText: (text) => navigator.clipboard.writeText(text),
  saveFile(name, blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.hidden = true;
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    }
    return Promise.resolve();
  },
  haptics: { tap: () => Promise.resolve() },
};

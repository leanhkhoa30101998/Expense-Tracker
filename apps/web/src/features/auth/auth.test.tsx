// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi as vitest } from 'vitest';
import { routeTree } from '@/router';
import { apiClient, ApiError } from '@/lib/api-client';
import { authSession } from '@/lib/auth-session';
import { vi } from '@/lib/i18n/vi';
import { ledgerGeneration } from '@/features/ledger/context';
import { SessionLoading } from './AuthGate';
import { safeReturnTo } from './return-to';
import { profileInitials } from './profile';

const user = {
  id: 'user-a',
  name: 'An Nguyễn',
  email: 'an@example.test',
  avatarUrl: null,
  timezone: 'Asia/Ho_Chi_Minh',
  createdAt: '2026-12-08T00:00:00Z',
};
const ledger = {
  id: 'ledger-a',
  viewerId: user.id,
  requiresWriteScope: false,
  members: [{ userId: user.id, name: user.name, joinedAt: user.createdAt }],
};
const clients: QueryClient[] = [];
beforeEach(() => {
  authSession.restore();
  vitest.stubGlobal('scrollTo', vitest.fn());
  vitest.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vitest.fn(),
    removeEventListener: vitest.fn(),
  }));
  vitest.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client');
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  for (const client of clients) client.clear();
  clients.length = 0;
  vitest.restoreAllMocks();
  vitest.unstubAllGlobals();
  vitest.unstubAllEnvs();
  delete window.google;
});
async function mount(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  clients.push(client);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router };
}
class FakeIdentity {
  callback: ((response: { credential?: string; state?: string }) => void) | undefined;
  buttons: { state: string }[] = [];
  initialize(options: { callback: (response: { credential?: string; state?: string }) => void }) {
    this.callback = options.callback;
  }
  renderButton(container: HTMLElement, options: { state: string; click_listener: () => void }) {
    const index = this.buttons.push(options) - 1;
    const button = document.createElement('button');
    button.textContent = 'Google';
    button.addEventListener('click', () => {
      options.click_listener();
      this.send(index);
    });
    container.append(button);
  }
  send(index: number) {
    this.callback?.({ state: this.buttons[index]!.state, credential: 'verified-test-id-token' });
  }
}
describe('authentication UI and guard', () => {
  it('shows a loading screen then redirects unauthenticated deep links with a safe return target', async () => {
    let reject: ((error: Error) => void) | undefined;
    vitest.spyOn(apiClient, 'request').mockImplementation(
      () =>
        new Promise((_resolve, failure) => {
          reject = failure;
        }),
    );
    const { router } = await mount('/wallets');
    expect(await screen.findByText(vi.welcomeBack)).toBeTruthy();
    await act(async () => {
      reject!(new ApiError('SESSION_EXPIRED', 401, 'Expired'));
      await Promise.resolve();
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.search).toMatchObject({ returnTo: '/wallets' });
    expect(screen.queryByRole('heading', { name: vi.wallets, level: 1 })).toBeNull();
  });
  it('keeps network failures on the protected screen and retries without logging out', async () => {
    const request = vitest
      .spyOn(apiClient, 'request')
      .mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 0, 'Network'))
      .mockImplementation((path) =>
        Promise.resolve(
          path === '/ledger'
            ? ledger
            : path.startsWith('/transactions')
              ? { transactions: [], nextCursor: null }
              : path.startsWith('/stats/overview')
                ? {
                    wallets: [],
                    total: '0',
                    totals: { expense: '0', income: '0' },
                    previousTotals: { expense: '0', income: '0' },
                    topCategories: [],
                  }
                : path.startsWith('/stats/')
                  ? { days: [], totals: { expense: '0', income: '0' } }
                  : user,
        ),
      );
    const { router } = await mount('/');
    expect(await screen.findByText(vi.sessionCheckError)).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');
    await userEvent.setup().click(screen.getByRole('button', { name: vi.retry }));
    expect(await screen.findByRole('heading', { name: vi.home, level: 1 })).toBeTruthy();
    expect(request.mock.calls.filter((call) => call[0] === '/me')).toHaveLength(2);
    expect(authSession.getSnapshot()).toBe(false);
  });
  it('exchanges a fake official SDK token through the login hook, cleans old cache and restores target', async () => {
    const sdk = new FakeIdentity();
    window.google = { accounts: { id: sdk } };
    const request = vitest
      .spyOn(apiClient, 'request')
      .mockImplementation((path) =>
        Promise.resolve(
          path === '/ledger'
            ? ledger
            : path === '/wallets'
              ? { wallets: [], total: '0' }
              : { user },
        ),
      );
    const { router, client } = await mount('/login?returnTo=%2Fwallets');
    client.setQueryData(['wallets'], { privateOldOwner: true });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Google' }));
    expect(await screen.findByRole('heading', { name: vi.wallets, level: 1 })).toBeTruthy();
    expect(request).toHaveBeenCalledWith(
      '/auth/google',
      expect.objectContaining({ body: { idToken: 'verified-test-id-token' } }),
    );
    expect(router.state.location.pathname).toBe('/wallets');
    expect(client.getQueryData(['wallets'])).toBeUndefined();
    await waitFor(() =>
      expect(
        client.getQueryData([
          'wallets',
          { ledgerId: ledger.id, generation: ledgerGeneration(ledger) },
        ]),
      ).toEqual({ wallets: [], total: '0' }),
    );
    expect(screen.getByText(user.name)).toBeTruthy();
  });
  it('shows login failure and rerenders a fresh SDK button on retry', async () => {
    const sdk = new FakeIdentity();
    window.google = { accounts: { id: sdk } };
    const request = vitest
      .spyOn(apiClient, 'request')
      .mockRejectedValueOnce(new ApiError('INVALID_GOOGLE_TOKEN', 401, 'Invalid'))
      .mockImplementation((path) =>
        Promise.resolve(
          path === '/ledger'
            ? ledger
            : path.startsWith('/transactions')
              ? { transactions: [], nextCursor: null }
              : path.startsWith('/stats/overview')
                ? {
                    wallets: [],
                    total: '0',
                    totals: { expense: '0', income: '0' },
                    previousTotals: { expense: '0', income: '0' },
                    topCategories: [],
                  }
                : path.startsWith('/stats/')
                  ? { days: [], totals: { expense: '0', income: '0' } }
                  : { user },
        ),
      );
    const { router } = await mount('/login');
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole('button', { name: 'Google' }));
    expect(await screen.findByText(vi.loginFailed)).toBeTruthy();
    await ui.click(screen.getByRole('button', { name: vi.retry }));
    await ui.click(await screen.findByRole('button', { name: 'Google' }));
    expect(await screen.findByRole('heading', { name: vi.home, level: 1 })).toBeTruthy();
    expect(request.mock.calls.filter((call) => call[0] === '/auth/google')).toHaveLength(2);
    expect(router.state.location.pathname).toBe('/');
  });
  it('clears pending/user caches and redirects immediately on an expired-session event', async () => {
    vitest.spyOn(apiClient, 'request').mockImplementation((path) =>
      Promise.resolve(
        path === '/ledger'
          ? ledger
          : path.startsWith('/reports/by-category')
            ? { categories: [], total: '0' }
            : path.startsWith('/reports/monthly')
              ? {
                  months: Array.from({ length: 12 }, (_, index) => ({
                    month: index + 1,
                    amount: '0',
                  })),
                  total: '0',
                }
              : user,
      ),
    );
    const { client, router } = await mount('/reports');
    await screen.findByRole('heading', { name: vi.reports, level: 1 });
    client.setQueryData(['wallets'], ['old-private-data']);
    let aborted = false;
    void client
      .fetchQuery({
        queryKey: ['pending-private'],
        queryFn: ({ signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              aborted = true;
              reject(new Error('Cancelled'));
            });
          }),
      })
      .catch(() => {});
    act(() => authSession.expire());
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.search).toMatchObject({ returnTo: '/reports' });
    expect(client.getQueryData(['wallets'])).toBeUndefined();
    expect(aborted).toBe(true);
    expect(screen.queryByRole('heading', { name: vi.reports, level: 1 })).toBeNull();
  });
  it('keeps failed logout retryable and clears all caches after successful logout', async () => {
    let fail = true;
    const request = vitest.spyOn(apiClient, 'request').mockImplementation((path) => {
      if (path === '/auth/logout')
        return fail
          ? Promise.reject(new ApiError('NETWORK_ERROR', 0, 'Network'))
          : Promise.resolve(undefined);
      return Promise.resolve(
        path === '/ledger' ? ledger : path === '/ledger/invitations' ? { invitations: [] } : user,
      );
    });
    const { client, router } = await mount('/settings');
    await screen.findByRole('heading', { name: vi.settings, level: 1 });
    client.setQueryData(['transactions'], ['private']);
    const ui = userEvent.setup();
    await ui.click(screen.getByRole('button', { name: vi.logout }));
    expect(await screen.findByText(vi.logoutFailed)).toBeTruthy();
    expect(router.state.location.pathname).toBe('/settings');
    fail = false;
    await ui.click(screen.getByRole('button', { name: vi.logout }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(client.getQueryData(['transactions'])).toBeUndefined();
    expect(request).toHaveBeenCalledWith(
      '/auth/logout',
      expect.objectContaining({ method: 'POST', body: {} }),
    );
  });
  it('shows a useful cold offline shell and resumes session verification on reconnect', async () => {
    const online = vitest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    onlineManager.setOnline(false);
    vitest
      .spyOn(apiClient, 'request')
      .mockImplementation((path) =>
        Promise.resolve(
          path === '/ledger' ? ledger : path === '/wallets' ? { wallets: [], total: '0' } : user,
        ),
      );
    await mount('/wallets');
    expect(await screen.findByText(vi.offlineSessionTitle)).toBeTruthy();
    expect(screen.queryByText('0 ₫')).toBeNull();
    online.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(await screen.findByRole('heading', { name: vi.wallets, level: 1 })).toBeTruthy();
  });
  it('shows a generic retry state when OAuth is missing and never exposes dev-login', async () => {
    vitest.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    const request = vitest.spyOn(apiClient, 'request');
    await mount('/login?returnTo=https%3A%2F%2Fevil.test');
    expect(await screen.findByText(vi.googleUnavailable)).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: vi.retry }));
    expect(await screen.findByText(vi.googleUnavailable)).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByText(/dev-login/)).toBeNull();
  });
  it('renders a known name while restoring a session and uses Unicode initials', () => {
    render(<SessionLoading name={user.name} />);
    expect(screen.getByText(vi.welcomeBackName(user.name))).toBeTruthy();
    expect(profileInitials('Đặng An')).toBe('ĐA');
  });
  it.each([
    'https://evil.test',
    '//evil.test',
    '/\\evil.test',
    '/login',
    '/wallets#x',
    '/wallets?redirect=//evil.test',
  ])('rejects unsafe or unsupported returnTo %s', (value) => {
    expect(safeReturnTo(value)).toBe('/');
  });
});

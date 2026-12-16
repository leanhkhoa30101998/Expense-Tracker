// @vitest-environment jsdom
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi as vitest } from 'vitest';
import { routeTree } from '@/router';
import { vi } from '@/lib/i18n/vi';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { authSession } from '@/lib/auth-session';
import { platform } from '@/platform';

// JSDOM has no scrolling implementation; navigation is exercised through RouterProvider.
beforeEach(() => {
  authSession.restore();
  vitest.spyOn(apiClient, 'request').mockImplementation((path) =>
    Promise.resolve(
      path === '/ledger'
        ? {
            id: 'test-ledger',
            viewerId: 'user',
            requiresWriteScope: false,
            members: [{ userId: 'user', name: 'An Nguyễn', joinedAt: '2026-12-08T00:00:00Z' }],
          }
        : path === '/ledger/invitations'
          ? { invitations: [] }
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
              : path === '/wallets'
                ? { wallets: [], total: '0' }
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
                      : {
                          id: 'user',
                          name: 'An Nguyễn',
                          email: 'an@example.test',
                          avatarUrl: null,
                          timezone: 'Asia/Ho_Chi_Minh',
                          createdAt: '2026-12-08T00:00:00Z',
                        },
    ),
  );
  vitest.stubGlobal('scrollTo', vitest.fn());
  vitest.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vitest.fn(),
    removeEventListener: vitest.fn(),
  }));
});
afterEach(() => {
  cleanup();
  platform.themePreference.set('light');
  vitest.restoreAllMocks();
  vitest.unstubAllGlobals();
});
describe('frontend foundation', () => {
  it('restores the selected theme on remount and navigates with a standard URL', async () => {
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ['/login'] }),
    });
    await router.load();
    const welcome = (
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    );
    const mounted = render(welcome);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveProperty(
      'textContent',
      vi.heading + vi.headingAccent,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: vi.darkTheme }));
    expect(
      screen
        .getByRole('button', { name: vi.lightTheme })
        .closest('.app-theme')
        ?.classList.contains('dark'),
    ).toBe(true);
    mounted.unmount();
    render(welcome);
    const lightToggle = await screen.findByRole('button', { name: vi.lightTheme });
    expect(lightToggle.closest('.app-theme')?.classList.contains('dark')).toBe(true);
    await user.click(lightToggle);
    expect(
      screen
        .getByRole('button', { name: vi.darkTheme })
        .closest('.app-theme')
        ?.classList.contains('dark'),
    ).toBe(false);
    await user.click(screen.getByRole('link', { name: `${vi.appName} ${vi.personalFinance}` }));
    expect(await screen.findByRole('heading', { level: 1 })).toHaveProperty('textContent', vi.home);
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByRole('button', { name: vi.darkTheme })).toBeTruthy();
  });
  it.each(['/wallets', '/reports', '/settings'])('opens %s directly', async (path) => {
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: [path] }),
    });
    await router.load();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    expect((await screen.findAllByRole('heading', { level: 1 })).length).toBeGreaterThan(0);
    expect(router.state.location.pathname).toBe(path);
  });
});

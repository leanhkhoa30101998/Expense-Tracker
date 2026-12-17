// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi as vitest } from 'vitest';
import { Journal } from './Journal';
import { ThemeProvider } from '@/components/layout/ThemeProvider';
import { apiClient, ApiError } from '@/lib/api-client';
import { authQueryKey } from '@/features/auth/api';
import { vi } from '@/lib/i18n/vi';
import type * as TodayModule from '@/platform/today';

vitest.mock('@/platform/today', async (importOriginal) => ({
  ...(await importOriginal<typeof TodayModule>()),
  useToday: () => '2026-12-09',
}));
vitest.mock('@tanstack/react-router', () => ({
  Link: ({ to, ...props }: React.ComponentProps<'a'> & { to: string }) => (
    <a href={to} {...props} />
  ),
}));
const december = {
  days: [{ date: '2026-12-09', expense: '1000000', income: '0' }],
  totals: { expense: '1000000', income: '0' },
};
const january = {
  days: [{ date: '2027-01-01', expense: '2000', income: '0' }],
  totals: { expense: '2000', income: '0' },
};
const clients: QueryClient[] = [];
beforeEach(() => {
  vitest.restoreAllMocks();
  vitest.stubGlobal('matchMedia', (query: string) => ({
    matches: !query.includes('1280'),
    addEventListener: vitest.fn(),
    removeEventListener: vitest.fn(),
  }));
});
afterEach(() => {
  cleanup();
  vitest.unstubAllGlobals();
  clients.forEach((client) => client.clear());
  clients.length = 0;
});
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  clients.push(client);
  client.setQueryData(authQueryKey, { name: 'An', timezone: 'Asia/Ho_Chi_Minh' });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <Journal />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return client;
}
describe('Journal calendar data states', () => {
  it('retains labelled previous data during month loading and lets selecting the old grid cancel navigation', async () => {
    let resolve: ((value: unknown) => void) | undefined;
    let pendingSignal: AbortSignal | undefined;
    vitest.spyOn(apiClient, 'request').mockImplementation((path, options) => {
      if (path.startsWith('/transactions'))
        return Promise.resolve({ transactions: [], nextCursor: null });
      if (path.includes('2027-01')) {
        pendingSignal = options?.signal;
        return new Promise((success) => {
          resolve = success;
        });
      }
      return Promise.resolve(december);
    });
    mount();
    expect(await screen.findByRole('region', { name: vi.totalsForMonth('2026-12') })).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: vi.nextMonth }));
    expect(await screen.findByText(vi.updatingCalendar('2027-01'))).toBeTruthy();
    expect(screen.getByText(vi.showingCalendar('2026-12'))).toBeTruthy();
    expect(screen.getByRole('heading', { name: vi.monthTitle('2026-12') })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: vi.calendarDate('2026-12-10', '0', '0') }));
    await waitFor(() => expect(pendingSignal?.aborted).toBe(true));
    expect(screen.getByRole('heading', { name: vi.selectedDayTitle('2026-12-10') })).toBeTruthy();
    await act(async () => {
      resolve!(january);
      await Promise.resolve();
    });
    expect(screen.getByRole('heading', { name: vi.monthTitle('2026-12') })).toBeTruthy();
    expect(screen.queryByText(vi.updatingCalendar('2027-01'))).toBeNull();
  });
  it('keeps old totals labelled on a failed next month then replaces them after retry', async () => {
    let failed = true;
    vitest
      .spyOn(apiClient, 'request')
      .mockImplementation((path) =>
        path.startsWith('/transactions')
          ? Promise.resolve({ transactions: [], nextCursor: null })
          : path.includes('2027-01')
            ? failed
              ? Promise.reject(new ApiError('NETWORK_ERROR', 0, 'Network'))
              : Promise.resolve(january)
            : Promise.resolve(december),
      );
    mount();
    await screen.findByRole('region', { name: vi.totalsForMonth('2026-12') });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: vi.nextMonth }));
    expect(await screen.findByText(vi.calendarLoadErrorFor('2027-01'))).toBeTruthy();
    expect(screen.getByText(vi.showingCalendar('2026-12'))).toBeTruthy();
    expect(screen.getByRole('region', { name: vi.totalsForMonth('2026-12') })).toBeTruthy();
    failed = false;
    await user.click(screen.getByRole('button', { name: vi.retry }));
    expect(await screen.findByRole('region', { name: vi.totalsForMonth('2027-01') })).toBeTruthy();
    expect(screen.queryByRole('region', { name: vi.totalsForMonth('2026-12') })).toBeNull();
  });
  it('shows first-load failure without inventing zero totals and supports an empty month after retry', async () => {
    let failed = true;
    vitest
      .spyOn(apiClient, 'request')
      .mockImplementation((path) =>
        path.startsWith('/transactions')
          ? Promise.resolve({ transactions: [], nextCursor: null })
          : failed
            ? Promise.reject(new ApiError('NETWORK_ERROR', 0, 'Network'))
            : Promise.resolve({ days: [], totals: { expense: '0', income: '0' } }),
      );
    mount();
    expect(await screen.findByText(vi.calendarLoadErrorFor('2026-12'))).toBeTruthy();
    expect(screen.queryByRole('grid')).toBeNull();
    expect(screen.queryByText('0 ₫')).toBeNull();
    failed = false;
    await userEvent.setup().click(screen.getByRole('button', { name: vi.retry }));
    expect(await screen.findByText(vi.noActivityInMonth)).toBeTruthy();
    expect(screen.getByRole('grid')).toBeTruthy();
  });
});

// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi as vitest } from 'vitest';
import { OverviewPanel, previousOverviewMonth } from './OverviewPanel';
import { apiClient } from '@/lib/api-client';
import { vi } from '@/lib/i18n/vi';
const viewport = vitest.hoisted(() => ({ desktop: true }));
vitest.mock('@/platform/viewport', () => ({ useDesktopViewport: () => viewport.desktop }));
const category = {
  id: 'c1',
  name: 'Đi lại đã ẩn',
  type: 'EXPENSE',
  icon: 'car',
  color: 'url(https://example.test)',
  sortOrder: 0,
  archivedAt: '2026-12-09T00:00:00Z',
};
const data = {
  totals: { expense: '18446744073709551616', income: '500000' },
  previousTotals: { expense: '9007199254740993', income: '0' },
  topCategories: [{ category, amount: '18446744073709551616' }],
  wallets: [{ id: 'w1', name: 'Chi tiêu', balance: '-9007199254740993' }],
  total: '-9007199254740993',
};
const empty = {
  totals: { expense: '0', income: '0' },
  previousTotals: { expense: '0', income: '0' },
  topCategories: [],
  wallets: [],
  total: '0',
};
const clients: QueryClient[] = [];
beforeEach(() => {
  viewport.desktop = true;
});
afterEach(() => {
  cleanup();
  clients.forEach((client) => client.clear());
  clients.length = 0;
  vitest.restoreAllMocks();
});
function mount(month = '2026-12') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  clients.push(client);
  const tree = (value: string) => (
    <QueryClientProvider client={client}>
      <OverviewPanel month={value} />
    </QueryClientProvider>
  );
  const view = render(tree(month));
  return { client, month: (value: string) => view.rerender(tree(value)) };
}
it('does not mount or fetch on smaller viewports and fetches only after entering desktop', async () => {
  viewport.desktop = false;
  const request = vitest.spyOn(apiClient, 'request').mockResolvedValue(empty);
  const view = mount();
  expect(screen.queryByRole('region')).toBeNull();
  expect(request).not.toHaveBeenCalled();
  viewport.desktop = true;
  view.month('2026-12');
  await screen.findByRole('region', { name: vi.overviewCurrentWallets });
  expect(request).toHaveBeenCalledWith('/stats/overview?month=2026-12', expect.anything());
});
it('shows exact huge and negative amounts with archived metadata and separate historical/current scope', async () => {
  vitest.spyOn(apiClient, 'request').mockResolvedValue(data);
  mount();
  await screen.findByRole('region', { name: vi.overviewMonthScope('2026-12') });
  expect(screen.getAllByText('18.446.744.073.709.551.616 ₫')).toHaveLength(2);
  expect(screen.getAllByText('-9.007.199.254.740.993 ₫')).toHaveLength(2);
  expect(screen.getByText(vi.archivedSuffix.trim())).toBeTruthy();
  expect(screen.getAllByText(vi.overviewPreviousMonth('2026-11'))).toHaveLength(2);
  expect(screen.getByText(vi.overviewWalletScope)).toBeTruthy();
});
it('retains a labelled old month while the next request loads/fails and replaces it on retry', async () => {
  let reject!: (error: Error) => void,
    fail = true;
  vitest.spyOn(apiClient, 'request').mockImplementation((path) =>
    path.includes('2027-01')
      ? fail
        ? new Promise((_resolve, failure) => {
            reject = failure;
          })
        : Promise.resolve(empty)
      : Promise.resolve(data),
  );
  const view = mount();
  await screen.findByRole('region', { name: vi.overviewMonthScope('2026-12') });
  view.month('2027-01');
  expect(await screen.findByText(vi.overviewShowingMonth('2026-12'))).toBeTruthy();
  expect(screen.getByRole('region', { name: vi.overviewMonthScope('2026-12') })).toBeTruthy();
  await act(async () => {
    reject(new Error('offline'));
    await Promise.resolve();
  });
  await screen.findByText(vi.overviewErrorMonth('2027-01'));
  expect(screen.getByText(vi.overviewWalletRetained)).toBeTruthy();
  fail = false;
  await userEvent.setup().click(screen.getByRole('button', { name: vi.retry }));
  await screen.findByRole('region', { name: vi.overviewMonthScope('2027-01') });
  expect(screen.getByText(vi.overviewNoExpenses)).toBeTruthy();
  expect(screen.getByText(vi.overviewNoWallets)).toBeTruthy();
});
it('shows an initial error without fabricated amounts, then renders server zeros after retry', async () => {
  let fail = true;
  vitest
    .spyOn(apiClient, 'request')
    .mockImplementation(() =>
      fail ? Promise.reject(new Error('offline')) : Promise.resolve(empty),
    );
  mount('0001-01');
  await screen.findByText(vi.overviewErrorMonth('0001-01'));
  expect(screen.queryByText('0 ₫')).toBeNull();
  fail = false;
  await userEvent.setup().click(screen.getByRole('button', { name: vi.retry }));
  await screen.findByRole('region', { name: vi.overviewMonthScope('0001-01') });
  expect(screen.getAllByText(vi.overviewBeforeFirstMonth)).toHaveLength(2);
  expect(previousOverviewMonth('0001-01')).toBeUndefined();
  expect(previousOverviewMonth('2026-01')).toBe('2025-12');
});
it('refreshes current wallet balances through the shared stats invalidation prefix', async () => {
  let amount = '1700000';
  const request = vitest
    .spyOn(apiClient, 'request')
    .mockImplementation(() => Promise.resolve({ ...empty, total: amount }));
  const { client } = mount();
  await screen.findByText('1.700.000 ₫');
  amount = '700000';
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['stats'] });
  });
  await waitFor(() => expect(screen.getByText('700.000 ₫')).toBeTruthy());
  expect(request).toHaveBeenCalledTimes(2);
});

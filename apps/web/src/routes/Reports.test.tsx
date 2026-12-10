// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi as vitest } from 'vitest';
import { Reports } from './Reports';
import type * as TodayModule from '@/platform/today';
import { apiClient } from '@/lib/api-client';
import { authQueryKey } from '@/features/auth/api';
import { vi } from '@/lib/i18n/vi';

vitest.mock('@/platform/today', async (importOriginal) => ({
  ...(await importOriginal<typeof TodayModule>()),
  useToday: () => '2026-12-10',
}));
vitest.mock('@/platform/viewport', () => ({ useDesktopViewport: () => false }));
vitest.mock('@/components/ReportChart', () => ({
  CategoryReportChart: () => <div />,
  MonthlyReportChart: () => <div />,
}));
const category = {
  id: 'c1',
  type: 'EXPENSE',
  name: 'Đi lại và những chuyến đi dài',
  icon: 'car',
  color: null,
  sortOrder: 0,
  archivedAt: '2026-12-09T00:00:00Z',
};
const huge = {
  categories: [{ category, amount: '18446744073709551616' }],
  total: '18446744073709551616',
};
const monthly = {
  months: Array.from({ length: 12 }, (_, index) => ({ month: index + 1, amount: '0' })),
  total: '0',
};
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.forEach((client) => client.clear());
  clients.length = 0;
  vitest.restoreAllMocks();
});
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  clients.push(client);
  client.setQueryData(authQueryKey, { id: 'user', name: 'An', timezone: 'Asia/Ho_Chi_Minh' });
  render(
    <QueryClientProvider client={client}>
      <Reports />
    </QueryClientProvider>,
  );
}
it('applies year drafts only on submit, supports all-year and keeps exact archived category amounts accessible', async () => {
  const request = vitest
    .spyOn(apiClient, 'request')
    .mockImplementation((path) =>
      Promise.resolve(path.startsWith('/reports/monthly') ? monthly : huge),
    );
  mount();
  const user = userEvent.setup();
  await screen.findByRole('table', {
    name: vi.reportCategoryTable(vi.reportScope('EXPENSE', 2026, 12)),
  });
  expect(screen.getAllByText('18.446.744.073.709.551.616 ₫')).toHaveLength(3);
  expect(screen.getByText(vi.archivedSuffix.trim())).toBeTruthy();
  await user.selectOptions(screen.getByLabelText(vi.reportPeriod), '');
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      '/reports/by-category?type=EXPENSE&year=2026',
      expect.anything(),
    ),
  );
  const before = request.mock.calls.length;
  await user.clear(screen.getByLabelText(vi.reportYear));
  await user.type(screen.getByLabelText(vi.reportYear), '000');
  expect(request.mock.calls).toHaveLength(before);
  await user.click(screen.getByRole('button', { name: vi.applyReportYear }));
  expect(screen.getByText(vi.invalidReportYear)).toBeTruthy();
  expect(request.mock.calls).toHaveLength(before);
  await user.clear(screen.getByLabelText(vi.reportYear));
  await user.type(screen.getByLabelText(vi.reportYear), '1');
  await user.click(screen.getByRole('button', { name: vi.applyReportYear }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      '/reports/by-category?type=EXPENSE&year=0001',
      expect.anything(),
    ),
  );
  await user.click(screen.getByRole('button', { name: vi.income }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      '/reports/by-category?type=INCOME&year=0001',
      expect.anything(),
    ),
  );
});
it('labels old successful scope while a new year loads and fails, then replaces it after retry', async () => {
  let reject!: (error: Error) => void;
  let fail = true;
  vitest.spyOn(apiClient, 'request').mockImplementation((path) =>
    path.startsWith('/reports/monthly')
      ? Promise.resolve(monthly)
      : path.includes('year=2025')
        ? fail
          ? new Promise((_resolve, failure) => {
              reject = failure;
            })
          : Promise.resolve({ categories: [], total: '0' })
        : Promise.resolve(huge),
  );
  mount();
  const user = userEvent.setup();
  await screen.findByRole('table', {
    name: vi.reportCategoryTable(vi.reportScope('EXPENSE', 2026, 12)),
  });
  await user.clear(screen.getByLabelText(vi.reportYear));
  await user.type(screen.getByLabelText(vi.reportYear), '2025');
  await user.click(screen.getByRole('button', { name: vi.applyReportYear }));
  expect(
    await screen.findByText(vi.showingReportScope(vi.reportScope('EXPENSE', 2026, 12))),
  ).toBeTruthy();
  expect(
    screen.getByRole('table', {
      name: vi.reportCategoryTable(vi.reportScope('EXPENSE', 2026, 12)),
    }),
  ).toBeTruthy();
  await act(async () => {
    reject(new Error('offline'));
    await Promise.resolve();
  });
  await screen.findByText(vi.reportFailedScope(vi.reportScope('EXPENSE', 2025, 12)));
  expect(screen.getAllByText('18.446.744.073.709.551.616 ₫')).toHaveLength(3);
  fail = false;
  await user.click(screen.getByRole('button', { name: vi.retry }));
  expect(await screen.findByText(vi.emptyReport)).toBeTruthy();
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getByText('0 ₫')).toBeTruthy();
});
it('does not invent zero amounts on first load failure and displays all 12 known months in monthly mode', async () => {
  let fail = true;
  vitest
    .spyOn(apiClient, 'request')
    .mockImplementation((path) =>
      path.startsWith('/reports/monthly')
        ? Promise.resolve(monthly)
        : fail
          ? Promise.reject(new Error('offline'))
          : Promise.resolve({ categories: [], total: '0' }),
    );
  mount();
  await screen.findByText(vi.reportFailedScope(vi.reportScope('EXPENSE', 2026, 12)));
  expect(screen.queryByText('0 ₫')).toBeNull();
  fail = false;
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: vi.retry }));
  await screen.findByText(vi.emptyReport);
  await user.click(screen.getByRole('button', { name: vi.reportByMonth }));
  const table = await screen.findByRole('table', {
    name: vi.reportMonthlyTable(vi.reportScope('EXPENSE', 2026)),
  });
  expect(table.querySelectorAll('tbody tr')).toHaveLength(12);
});

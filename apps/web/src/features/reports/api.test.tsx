// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useCategoryReport, useMonthlyReport } from './api';
import { apiClient } from '@/lib/api-client';

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.forEach((client) => client.clear());
  clients.length = 0;
  vi.restoreAllMocks();
});
function wrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  clients.push(client);
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}
it('pads year 0001, omits month for all-year and labels retained category data after a failed new filter', async () => {
  let reject!: (error: Error) => void;
  let fail = true;
  const request = vi.spyOn(apiClient, 'request').mockImplementation((path) =>
    path.includes('year=2026')
      ? fail
        ? new Promise((_resolve, failure) => {
            reject = failure;
          })
        : Promise.resolve({ categories: [], total: '0' })
      : Promise.resolve({ categories: [], total: '9007199254740993' }),
  );
  const hook = renderHook<ReturnType<typeof useCategoryReport>, { year: number; month?: number }>(
    ({ year, month }: { year: number; month?: number }) =>
      useCategoryReport({ type: 'EXPENSE', year, ...(month === undefined ? {} : { month }) }),
    { initialProps: { year: 1 }, wrapper: wrapper() },
  );
  await waitFor(() => expect(hook.result.current.data?.report.total).toBe('9007199254740993'));
  expect(request.mock.calls[0]?.[0]).toBe('/reports/by-category?type=EXPENSE&year=0001');
  hook.rerender({ year: 2026, month: 12 });
  expect(hook.result.current.data?.filter).toEqual({ type: 'EXPENSE', year: 1 });
  await waitFor(() => expect(hook.result.current.isFetching).toBe(true));
  await act(async () => {
    reject(new Error('offline'));
    await Promise.resolve();
  });
  await waitFor(() => expect(hook.result.current.isError).toBe(true));
  expect(hook.result.current.data?.filter).toEqual({ type: 'EXPENSE', year: 1 });
  expect(hook.result.current.data?.report.total).toBe('9007199254740993');
  fail = false;
  await act(async () => {
    await hook.result.current.refetch();
  });
  await waitFor(() =>
    expect(hook.result.current.data?.filter).toEqual({ type: 'EXPENSE', year: 2026, month: 12 }),
  );
  expect(hook.result.current.data?.report.total).toBe('0');
});
it('monthly queries use only type/year and retain the previous scope on a new-year error', async () => {
  const report = {
    months: Array.from({ length: 12 }, (_, index) => ({ month: index + 1, amount: '0' })),
    total: '0',
  };
  const request = vi
    .spyOn(apiClient, 'request')
    .mockImplementation((path) =>
      path.includes('year=2025') ? Promise.reject(new Error('offline')) : Promise.resolve(report),
    );
  const hook = renderHook(
    ({ type, year }: { type: 'EXPENSE' | 'INCOME'; year: number }) => useMonthlyReport(type, year),
    { initialProps: { type: 'INCOME' as 'EXPENSE' | 'INCOME', year: 2026 }, wrapper: wrapper() },
  );
  await waitFor(() => expect(hook.result.current.data?.report.months).toHaveLength(12));
  hook.rerender({ type: 'EXPENSE', year: 2025 });
  await waitFor(() => expect(hook.result.current.isError).toBe(true));
  expect(hook.result.current.data?.filter).toEqual({ type: 'INCOME', year: 2026 });
  expect(request.mock.calls.map((call) => call[0])).toEqual([
    '/reports/monthly?type=INCOME&year=2026',
    '/reports/monthly?type=EXPENSE&year=2025',
  ]);
});

// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi as mock } from 'vitest';
import type { Transaction } from '@expense-tracker/shared';
import { DayTransactions } from './DayTransactions';
import { ThemeProvider } from './layout/ThemeProvider';
import { apiClient } from '@/lib/api-client';
import { vi } from '@/lib/i18n/vi';

const transaction: Transaction = {
  id: 't1',
  walletId: 'w1',
  categoryId: 'c1',
  type: 'EXPENSE',
  amount: '315000',
  occurredOn: '2026-12-09',
  note: 'Bữa trưa',
  createdAt: '2026-12-09T00:00:00Z',
  updatedAt: '2026-12-09T00:00:00Z',
  deletedAt: null,
  wallet: { id: 'w1', name: 'Tiền mặt', color: null, icon: null, archivedAt: null },
  category: {
    id: 'c1',
    type: 'EXPENSE',
    name: 'Ăn uống',
    icon: 'Utensils',
    color: null,
    sortOrder: 0,
    archivedAt: null,
  },
};
const clients: QueryClient[] = [];
beforeEach(() =>
  mock.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: mock.fn(),
    removeEventListener: mock.fn(),
  })),
);
afterEach(() => {
  cleanup();
  clients.forEach((c) => c.clear());
  clients.length = 0;
  mock.restoreAllMocks();
  mock.unstubAllGlobals();
});
function mount(date = '2026-12-09') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  clients.push(client);
  const tree = (value: string) => (
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <DayTransactions date={value} />
      </ThemeProvider>
    </QueryClientProvider>
  );
  const view = render(tree(date));
  return { client, changeDate: (value: string) => view.rerender(tree(value)) };
}
function metadata(path: string) {
  if (path === '/wallets') return { wallets: [] };
  if (path === '/categories') return { categories: [] };
  return undefined;
}
it('keeps loaded rows on cursor failure, retries that cursor, and disables previous-date rows', async () => {
  let fail = true;
  mock.spyOn(apiClient, 'request').mockImplementation((path) => {
    if (path.includes('2026-12-10')) return new Promise(() => {});
    if (path.includes('cursor='))
      return fail
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({
            transactions: [{ ...transaction, id: 't2', note: 'Bữa tối' }],
            nextCursor: null,
          });
    return Promise.resolve({ transactions: [transaction], nextCursor: 'next page' });
  });
  const { changeDate } = mount();
  const user = userEvent.setup();
  await screen.findByText('Bữa trưa');
  expect(
    screen.getByRole('button', { name: /^Sửa ghi chép.*Ăn uống.*Bữa trưa.*Tiền mặt.*−315\.000/ }),
  ).toBeTruthy();
  await user.click(screen.getByRole('button', { name: vi.loadMore }));
  await screen.findByText(vi.moreTransactionsFailed);
  expect(screen.getByText('Bữa trưa')).toBeTruthy();
  fail = false;
  await user.click(screen.getByRole('button', { name: vi.retry }));
  await screen.findByText('Bữa tối');
  changeDate('2026-12-10');
  expect(await screen.findByText(vi.showingTransactionsFor('2026-12-09'))).toBeTruthy();
  expect(
    screen
      .getAllByRole('button', { name: /^Sửa / })
      .every((button) => (button as HTMLButtonElement).disabled),
  ).toBe(true);
});
it('shows loading, failure and a known empty day after retry', async () => {
  let reject!: (reason: Error) => void;
  let fail = true;
  mock.spyOn(apiClient, 'request').mockImplementation(() =>
    fail
      ? new Promise((_r, j) => {
          reject = j;
        })
      : Promise.resolve({ transactions: [], nextCursor: null }),
  );
  mount();
  expect(screen.getByText(vi.loadingTransactions)).toBeTruthy();
  await act(async () => {
    reject(new Error('offline'));
    await Promise.resolve();
  });
  await screen.findByText(vi.transactionsFailed);
  fail = false;
  await userEvent.setup().click(screen.getByRole('button', { name: vi.retry }));
  expect(await screen.findByText(vi.emptyTransactionsDescription)).toBeTruthy();
});
it('preserves archived references and exact bigint edits, invalidating every ledger aggregate', async () => {
  const archived = {
    ...transaction,
    wallet: { ...transaction.wallet, archivedAt: '2026-12-08T00:00:00Z' },
    category: { ...transaction.category, archivedAt: '2026-12-08T00:00:00Z' },
  };
  const request = mock
    .spyOn(apiClient, 'request')
    .mockImplementation((path, options) =>
      Promise.resolve(
        metadata(path) ??
          (options?.method === 'PATCH' ? archived : { transactions: [archived], nextCursor: null }),
      ),
    );
  const { client } = mount();
  const invalidate = mock.spyOn(client, 'invalidateQueries');
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /^Sửa / }));
  await screen.findByText(vi.keepArchivedReference);
  expect(
    screen.getByRole<HTMLOptionElement>('option', { name: `Tiền mặt${vi.archivedSuffix}` })
      .disabled,
  ).toBe(true);
  const input = screen.getByLabelText(vi.amount);
  await user.clear(input);
  await user.type(input, '9.007.199.254.740.993');
  await user.clear(screen.getByLabelText(vi.note));
  await user.type(screen.getByLabelText(vi.note), 'Đã sửa');
  await user.click(screen.getByRole('button', { name: vi.saveChanges }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      '/transactions/t1',
      expect.objectContaining({
        method: 'PATCH',
        body: expect.objectContaining({
          amount: '9007199254740993',
          walletId: 'w1',
          categoryId: 'c1',
          note: 'Đã sửa',
        }) as unknown,
      }),
    ),
  );
  for (const key of ['transactions', 'stats', 'wallets', 'reports'])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] });
});
it('preserves the edit draft after delete cancellation and returns focus to the day heading after deletion', async () => {
  let removed = false;
  mock.spyOn(apiClient, 'request').mockImplementation((path, options) => {
    if (options?.method === 'DELETE') {
      removed = true;
      return Promise.resolve(undefined);
    }
    return Promise.resolve(
      metadata(path) ?? { transactions: removed ? [] : [transaction], nextCursor: null },
    );
  });
  mount();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /^Sửa / }));
  await user.type(screen.getByLabelText(vi.note), ' mới');
  await user.click(screen.getByRole('button', { name: vi.deleteEntry }));
  expect(document.activeElement).toBe(screen.getByRole('button', { name: vi.cancel }));
  await user.click(screen.getByRole('button', { name: vi.cancel }));
  expect(screen.getByLabelText<HTMLTextAreaElement>(vi.note).value).toBe('Bữa trưa mới');
  await user.click(screen.getByRole('button', { name: vi.deleteEntry }));
  await user.click(screen.getByRole('button', { name: vi.confirmDelete }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: vi.selectedDayTitle('2026-12-09') }),
    ),
  );
});
it('rejects invalid amounts and keeps the draft after a failed PATCH so it can be retried', async () => {
  let fail = true;
  const request = mock.spyOn(apiClient, 'request').mockImplementation((path, options) => {
    if (options?.method === 'PATCH')
      return fail ? Promise.reject(new Error('offline')) : Promise.resolve(transaction);
    return Promise.resolve(metadata(path) ?? { transactions: [transaction], nextCursor: null });
  });
  mount();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /^Sửa / }));
  const amount = screen.getByLabelText(vi.amount);
  for (const invalid of ['0', '9223372036854775808']) {
    await user.clear(amount);
    await user.type(amount, invalid);
    await user.click(screen.getByRole('button', { name: vi.saveChanges }));
    expect(screen.getByRole('alert')).toBeTruthy();
  }
  expect(request.mock.calls.filter((call) => call[1]?.method === 'PATCH')).toHaveLength(0);
  await user.clear(amount);
  await user.type(amount, '50000');
  await user.click(screen.getByRole('button', { name: vi.saveChanges }));
  await screen.findByText(vi.editFailed);
  expect(screen.getByLabelText<HTMLInputElement>(vi.amount).value).toBe('50000');
  fail = false;
  await user.click(screen.getByRole('button', { name: vi.saveChanges }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
it('does not close a reopened sheet when an earlier pending edit completes', async () => {
  let finish!: (value: Transaction) => void;
  mock.spyOn(apiClient, 'request').mockImplementation((path, options) =>
    options?.method === 'PATCH'
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(metadata(path) ?? { transactions: [transaction], nextCursor: null }),
  );
  mount();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /^Sửa / }));
  await user.click(screen.getByRole('button', { name: vi.saveChanges }));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await user.click(screen.getByRole('button', { name: /^Sửa / }));
  await act(async () => {
    finish(transaction);
    await Promise.resolve();
  });
  expect(screen.getByRole('dialog')).toBeTruthy();
});

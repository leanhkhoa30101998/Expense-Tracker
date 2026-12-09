// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi as mock } from 'vitest';
import { TransactionForm, TransactionFormSession, TransactionFormContent } from './TransactionForm';
import { apiClient } from '@/lib/api-client';
import { platform } from '@/platform';
import { vi } from '@/lib/i18n/vi';
import { authQueryKey } from '@/features/auth/api';

const expense = {
  id: 'expense',
  type: 'EXPENSE',
  name: 'Ăn uống',
  icon: 'utensils',
  color: null,
  sortOrder: 0,
  archivedAt: null,
};
const income = { ...expense, id: 'income', type: 'INCOME', name: 'Lương', icon: 'banknote' };
const wallet = { id: 'wallet', name: 'Tiền mặt', archivedAt: null };
const clients: QueryClient[] = [];
beforeEach(() => mock.spyOn(platform, 'today').mockReturnValue('2026-12-09'));
afterEach(() => {
  cleanup();
  clients.forEach((client) => client.clear());
  clients.length = 0;
  mock.restoreAllMocks();
});
function mount(onSaved = mock.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  clients.push(client);
  client.setQueryData(authQueryKey, { id: 'user', name: 'An', timezone: 'America/New_York' });
  render(
    <QueryClientProvider client={client}>
      <TransactionForm onSaved={onSaved} />
    </QueryClientProvider>,
  );
  return { client, onSaved };
}
function choices(path: string) {
  return path === '/wallets'
    ? {
        wallets: [
          wallet,
          { ...wallet, id: 'hidden-wallet', name: 'Ví ẩn', archivedAt: '2026-12-08T00:00:00Z' },
        ],
        total: '0',
      }
    : {
        categories: [
          expense,
          income,
          { ...expense, id: 'hidden-category', name: 'Ẩn', archivedAt: '2026-12-08T00:00:00Z' },
        ],
      };
}
it('uses timezone today, filters active choices by type and requires a category matching the selected type', async () => {
  const request = mock
    .spyOn(apiClient, 'request')
    .mockImplementation((path) => Promise.resolve(choices(path)));
  mount();
  const user = userEvent.setup();
  await screen.findByRole('button', { name: 'Ăn uống' });
  expect(platform.today).toHaveBeenCalledWith('America/New_York');
  expect(screen.getByLabelText<HTMLInputElement>(vi.transactionDate).value).toBe('2026-12-09');
  expect(screen.queryByRole('button', { name: 'Ẩn' })).toBeNull();
  expect(screen.queryByRole('option', { name: 'Ví ẩn' })).toBeNull();
  await user.type(screen.getByLabelText(vi.amount), '1000');
  await user.click(screen.getByRole('button', { name: 'Ăn uống' }));
  await user.click(screen.getByRole('button', { name: vi.income }));
  expect(screen.queryByRole('button', { name: 'Ăn uống' })).toBeNull();
  await user.click(screen.getByRole('button', { name: vi.saveEntry }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(request.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(0);
});
it('keeps exact amount/draft and the same idempotency key after uncertain failure, rotates for changed payload and invalidates aggregates', async () => {
  let fail = true;
  const keys = ['first-key', 'changed-key'];
  mock.spyOn(platform, 'createIdempotencyKey').mockImplementation(() => keys.shift()!);
  const request = mock
    .spyOn(apiClient, 'request')
    .mockImplementation((path, options) =>
      options?.method === 'POST'
        ? fail
          ? Promise.reject(new Error('timeout'))
          : Promise.resolve({ id: 'created' })
        : Promise.resolve(choices(path)),
    );
  const { client, onSaved } = mount();
  const invalidate = mock.spyOn(client, 'invalidateQueries');
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(vi.amount), '9007199254740993');
  await user.click(await screen.findByRole('button', { name: 'Ăn uống' }));
  await user.click(screen.getByRole('button', { name: vi.saveEntry }));
  await screen.findByText(vi.createFailed);
  expect(screen.getByLabelText<HTMLInputElement>(vi.amount).value).toBe('9.007.199.254.740.993');
  await user.click(screen.getByRole('button', { name: vi.saveEntry }));
  await waitFor(() =>
    expect(request.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(2),
  );
  await user.type(screen.getByLabelText(vi.note), 'Đổi nội dung');
  fail = false;
  await user.click(screen.getByRole('button', { name: vi.saveEntry }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  const posts = request.mock.calls.filter((call) => call[1]?.method === 'POST');
  expect(posts.map((call) => call[1]?.headers)).toEqual([
    { 'Idempotency-Key': 'first-key' },
    { 'Idempotency-Key': 'first-key' },
    { 'Idempotency-Key': 'changed-key' },
  ]);
  expect(posts[0]?.[1]?.body).toMatchObject({
    amount: '9007199254740993',
    occurredOn: '2026-12-09',
    categoryId: 'expense',
    walletId: 'wallet',
  });
  for (const key of ['transactions', 'stats', 'wallets', 'reports'])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] });
});
it('blocks duplicate saves while pending and does not send invalid currency, negative or zero amounts', async () => {
  const request = mock
    .spyOn(apiClient, 'request')
    .mockImplementation((path, options) =>
      options?.method === 'POST' ? new Promise(() => {}) : Promise.resolve(choices(path)),
    );
  mount();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Ăn uống' }));
  for (const value of ['0', '-500', '500 USD', '1,5', '9223372036854775808']) {
    await user.clear(screen.getByLabelText(vi.amount));
    await user.type(screen.getByLabelText(vi.amount), value);
    await user.click(screen.getByRole('button', { name: vi.saveEntry }));
    expect(screen.getByRole('alert')).toBeTruthy();
  }
  expect(request.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(0);
  await user.clear(screen.getByLabelText(vi.amount));
  await user.type(screen.getByLabelText(vi.amount), '10000');
  await user.dblClick(screen.getByRole('button', { name: vi.saveEntry }));
  expect(request.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(1);
});
it('shows retryable choices errors and an honest empty state without sending a transaction', async () => {
  let fail = true;
  mock
    .spyOn(apiClient, 'request')
    .mockImplementation(() =>
      fail
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({ wallets: [], categories: [], total: '0' }),
    );
  mount();
  await screen.findByText(vi.choicesFailed);
  fail = false;
  await userEvent.setup().click(screen.getByRole('button', { name: vi.retry }));
  await screen.findByText(vi.noActiveWallets);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: vi.saveEntry }).disabled).toBe(true);
});
it('retains draft and retry identity when the responsive primitive remounts its content', async () => {
  mock.spyOn(platform, 'createIdempotencyKey').mockReturnValue('retained-key');
  const request = mock
    .spyOn(apiClient, 'request')
    .mockImplementation((path, options) =>
      options?.method === 'POST'
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(choices(path)),
    );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  clients.push(client);
  client.setQueryData(authQueryKey, { id: 'user', name: 'An', timezone: 'Asia/Ho_Chi_Minh' });
  const tree = (primitive: string) => (
    <QueryClientProvider client={client}>
      <TransactionFormSession enabled onSaved={mock.fn()}>
        <div key={primitive}>
          <TransactionFormContent />
        </div>
      </TransactionFormSession>
    </QueryClientProvider>
  );
  const view = render(tree('dialog'));
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(vi.amount), '50000');
  await user.click(await screen.findByRole('button', { name: 'Ăn uống' }));
  await user.type(screen.getByLabelText(vi.note), 'Giữ bản nháp');
  await user.click(screen.getByRole('button', { name: vi.saveEntry }));
  await screen.findByText(vi.createFailed);
  view.rerender(tree('drawer'));
  expect(screen.getByLabelText<HTMLInputElement>(vi.amount).value).toBe('50.000');
  expect(screen.getByLabelText<HTMLTextAreaElement>(vi.note).value).toBe('Giữ bản nháp');
  expect(screen.getByRole('button', { name: 'Ăn uống' }).getAttribute('aria-pressed')).toBe('true');
  await user.click(screen.getByRole('button', { name: vi.saveEntry }));
  await waitFor(() =>
    expect(request.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(2),
  );
  expect(
    request.mock.calls.filter((call) => call[1]?.method === 'POST').map((call) => call[1]?.headers),
  ).toEqual([{ 'Idempotency-Key': 'retained-key' }, { 'Idempotency-Key': 'retained-key' }]);
});

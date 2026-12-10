// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi as mock } from 'vitest';
import type { Wallet } from '@expense-tracker/shared';
import { TransferForm } from './TransferForm';
import { ThemeProvider } from './layout/ThemeProvider';
import { apiClient } from '@/lib/api-client';
import { authQueryKey } from '@/features/auth/api';
import { platform } from '@/platform';
import { vi } from '@/lib/i18n/vi';

const viewport = mock.hoisted(() => ({ tablet: true }));
mock.mock('@/platform/viewport', () => ({ useTabletViewport: () => viewport.tablet }));
const first: Wallet = {
  id: 'w1',
  name: 'Chi tiêu',
  currency: 'VND',
  initialBalance: '0',
  balance: '-100000',
  icon: null,
  color: null,
  sortOrder: 0,
  createdAt: '2026-12-10T00:00:00Z',
  archivedAt: null,
};
const wallets = [
  first,
  { ...first, id: 'w2', name: 'Tiết kiệm', balance: '500000', sortOrder: 1 },
  { ...first, id: 'hidden', name: 'Ví ẩn', archivedAt: '2026-12-09T00:00:00Z' },
];
const clients: QueryClient[] = [];
beforeEach(() => {
  viewport.tablet = true;
  mock.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: mock.fn(),
    removeEventListener: mock.fn(),
  }));
  mock.spyOn(platform, 'today').mockReturnValue('2026-12-09');
});
afterEach(() => {
  cleanup();
  clients.forEach((client) => client.clear());
  clients.length = 0;
  mock.restoreAllMocks();
  mock.unstubAllGlobals();
});
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  clients.push(client);
  client.setQueryData(authQueryKey, { id: 'user', name: 'An', timezone: 'Pacific/Honolulu' });
  const onSaved = mock.fn();
  const tree = () => (
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <TransferForm
          open
          onClose={mock.fn()}
          onSaved={onSaved}
          returnFocusRef={{ current: null }}
        />
      </ThemeProvider>
    </QueryClientProvider>
  );
  const view = render(tree());
  return {
    client,
    onSaved,
    resize: () => {
      viewport.tablet = !viewport.tablet;
      view.rerender(tree());
    },
  };
}
function choices() {
  return { wallets, total: '400000' };
}
it('uses timezone today, distinct active defaults and allows transfers from a negative balance', async () => {
  const request = mock
    .spyOn(apiClient, 'request')
    .mockImplementation((_path, options) =>
      Promise.resolve(options?.method === 'POST' ? { id: 'transfer' } : choices()),
    );
  const { client, onSaved } = mount();
  const invalidate = mock.spyOn(client, 'invalidateQueries');
  client.setQueryData(['stats', 'overview', { month: '2026-12' }], { cached: true });
  client.setQueryData(['stats', 'calendar', { month: '2026-12' }], {
    totals: { expense: '100000', income: '0' },
  });
  const user = userEvent.setup();
  await screen.findByLabelText(vi.transferFrom);
  expect(platform.today).toHaveBeenCalledWith('Pacific/Honolulu');
  expect(screen.getByLabelText<HTMLInputElement>(vi.transactionDate).value).toBe('2026-12-09');
  expect(screen.getByLabelText<HTMLSelectElement>(vi.transferFrom).value).toBe('w1');
  expect(screen.getByLabelText<HTMLSelectElement>(vi.transferTo).value).toBe('w2');
  expect(screen.queryByRole('option', { name: 'Ví ẩn' })).toBeNull();
  expect(screen.getByText('-100.000 ₫')).toBeTruthy();
  await user.type(screen.getByLabelText(vi.amount), '9007199254740993');
  await user.click(screen.getByRole('button', { name: vi.transferSubmit }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(request).toHaveBeenCalledWith(
    '/transfers',
    expect.objectContaining({
      method: 'POST',
      body: {
        fromWalletId: 'w1',
        toWalletId: 'w2',
        amount: '9007199254740993',
        occurredOn: '2026-12-09',
        note: null,
      },
    }),
  );
  for (const key of ['transfers', 'wallets', 'stats'])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] });
  expect(client.getQueryState(['stats', 'overview', { month: '2026-12' }])?.isInvalidated).toBe(
    true,
  );
  expect(client.getQueryData(['stats', 'calendar', { month: '2026-12' }])).toEqual({
    totals: { expense: '100000', income: '0' },
  });
});
it('keeps draft and the logical key after uncertain failure and primitive resize, changing it only for a changed submitted payload', async () => {
  let fail = true;
  let serial = 0;
  mock.spyOn(platform, 'createIdempotencyKey').mockImplementation(() => `key-${++serial}`);
  const request = mock
    .spyOn(apiClient, 'request')
    .mockImplementation((_path, options) =>
      options?.method === 'POST'
        ? fail
          ? Promise.reject(new Error('timeout'))
          : Promise.resolve({ id: 'transfer' })
        : Promise.resolve(choices()),
    );
  const { resize, onSaved } = mount();
  const user = userEvent.setup();
  await screen.findByLabelText(vi.transferFrom);
  await user.type(screen.getByLabelText(vi.amount), '150000');
  await user.type(screen.getByLabelText(vi.note), 'Để dành');
  await user.click(screen.getByRole('button', { name: vi.transferSubmit }));
  await screen.findByText(vi.transferFailed);
  resize();
  expect(screen.getByLabelText<HTMLInputElement>(vi.amount).value).toBe('150.000');
  expect(screen.getByLabelText<HTMLTextAreaElement>(vi.note).value).toBe('Để dành');
  await user.click(screen.getByRole('button', { name: vi.transferSubmit }));
  await waitFor(() =>
    expect(request.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(2),
  );
  await user.type(screen.getByLabelText(vi.note), ' thêm');
  fail = false;
  await user.click(screen.getByRole('button', { name: vi.transferSubmit }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(
    request.mock.calls.filter((call) => call[1]?.method === 'POST').map((call) => call[1]?.headers),
  ).toEqual([
    { 'Idempotency-Key': 'key-1' },
    { 'Idempotency-Key': 'key-1' },
    { 'Idempotency-Key': 'key-2' },
  ]);
});
it('validates same-wallet and positive integer boundaries and prevents duplicate submissions', async () => {
  const request = mock
    .spyOn(apiClient, 'request')
    .mockImplementation((_path, options) =>
      options?.method === 'POST' ? new Promise(() => {}) : Promise.resolve(choices()),
    );
  mount();
  const user = userEvent.setup();
  await screen.findByLabelText(vi.transferFrom);
  const input = screen.getByLabelText(vi.amount);
  for (const value of ['0', '-1', '500 USD', '1,5', '9223372036854775808']) {
    await user.clear(input);
    await user.type(input, value);
    await user.click(screen.getByRole('button', { name: vi.transferSubmit }));
    expect(screen.getByText(vi.invalidAmount)).toBeTruthy();
  }
  expect(request.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(0);
  await user.clear(input);
  await user.type(input, '1000');
  await user.selectOptions(screen.getByLabelText(vi.transferTo), 'w1');
  await user.click(screen.getByRole('button', { name: vi.transferSubmit }));
  expect(screen.getByText(vi.transferSameWallet)).toBeTruthy();
  await user.selectOptions(screen.getByLabelText(vi.transferTo), 'w2');
  await user.dblClick(screen.getByRole('button', { name: vi.transferSubmit }));
  expect(request.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(1);
});
it('shows pending, retryable error and fewer-than-two-wallet guidance without submitting', async () => {
  let reject!: (reason: Error) => void;
  let fail = true;
  const request = mock.spyOn(apiClient, 'request').mockImplementation(() =>
    fail
      ? new Promise((_resolve, failure) => {
          reject = failure;
        })
      : Promise.resolve({ wallets: [first], total: '-100000' }),
  );
  mount();
  expect(screen.getByText(vi.loadingWallets)).toBeTruthy();
  await act(async () => {
    reject(new Error('offline'));
    await Promise.resolve();
  });
  await screen.findByText(vi.walletsFailed);
  fail = false;
  await userEvent.setup().click(screen.getByRole('button', { name: vi.retry }));
  await screen.findByText(vi.transferNeedsWallets);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: vi.transferSubmit }).disabled).toBe(
    true,
  );
  expect(request.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(0);
});

// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi as mock } from 'vitest';
import type { Wallet } from '@expense-tracker/shared';
import { WalletSheet } from './WalletSheet';
import { ThemeProvider } from './layout/ThemeProvider';
import { apiClient, ApiError } from '@/lib/api-client';
import { vi } from '@/lib/i18n/vi';

const wallet: Wallet = {
  id: 'w1',
  name: 'Chi tiêu',
  initialBalance: '0',
  balance: '-315000',
  currency: 'VND',
  icon: null,
  color: null,
  sortOrder: 0,
  createdAt: '2026-12-09T00:00:00Z',
  archivedAt: null,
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
  clients.forEach((client) => client.clear());
  clients.length = 0;
  mock.restoreAllMocks();
  mock.unstubAllGlobals();
});
function mount(value?: Wallet, hide = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  clients.push(client);
  const onSaved = mock.fn();
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <WalletSheet
          open
          {...(value ? { wallet: value } : {})}
          hide={hide}
          onClose={mock.fn()}
          onSaved={onSaved}
          returnFocusRef={{ current: null }}
        />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { client, onSaved };
}
it.each([null, 'legacy-color'])(
  'keeps existing nullable or legacy metadata %s when changing initial balance after spending',
  async (color) => {
    const original = { ...wallet, color, icon: color ? 'legacy-icon' : null };
    const request = mock
      .spyOn(apiClient, 'request')
      .mockResolvedValue({ ...original, initialBalance: '100000', balance: '-215000' });
    const { client, onSaved } = mount(original);
    client.setQueryData(['stats', 'overview', { month: '2026-12' }], { cached: true });
    client.setQueryData(['stats', 'calendar', { month: '2026-12' }], {
      totals: { expense: '315000', income: '0' },
    });
    const invalidate = mock.spyOn(client, 'invalidateQueries');
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText(vi.initialBalance));
    await user.type(screen.getByLabelText(vi.initialBalance), '100000');
    await user.click(screen.getByRole('button', { name: vi.saveWallet }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(false));
    expect(request).toHaveBeenCalledWith(
      '/wallets/w1',
      expect.objectContaining({
        method: 'PATCH',
        body: { name: 'Chi tiêu', initialBalance: '100000', icon: original.icon, color },
      }),
    );
    for (const key of ['wallets', 'transactions', 'stats', 'reports'])
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] });
    expect(client.getQueryState(['stats', 'overview', { month: '2026-12' }])?.isInvalidated).toBe(
      true,
    );
    expect(client.getQueryData(['stats', 'calendar', { month: '2026-12' }])).toEqual({
      totals: { expense: '315000', income: '0' },
    });
  },
);
it('accepts MIN_INT64, canonicalizes negative zero, rejects overflow/foreign text and prevents duplicate writes', async () => {
  let finish!: (value: Wallet) => void;
  const request = mock.spyOn(apiClient, 'request').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { onSaved } = mount();
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(vi.walletName), 'Ví âm');
  const input = screen.getByLabelText(vi.initialBalance);
  for (const value of ['-9223372036854775809', '9223372036854775808', '500 USD', '1,5']) {
    await user.clear(input);
    await user.type(input, value);
    await user.click(screen.getByRole('button', { name: vi.saveWallet }));
    expect(screen.getByText(vi.invalidInitialBalance)).toBeTruthy();
  }
  expect(request).not.toHaveBeenCalled();
  await user.clear(input);
  await user.type(input, '9223372036854775808');
  await user.click(screen.getByRole('button', { name: vi.toggleNegative }));
  await user.dblClick(screen.getByRole('button', { name: vi.saveWallet }));
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0]?.[1]?.body).toMatchObject({
    initialBalance: '-9223372036854775808',
  });
  await act(async () => {
    finish(wallet);
    await Promise.resolve();
  });
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  await user.clear(input);
  await user.type(input, '-0');
  await user.click(screen.getByRole('button', { name: vi.saveWallet }));
  expect(request.mock.calls[1]?.[1]?.body).toMatchObject({ initialBalance: '0' });
});
it('keeps name and signed amount after save failure and retries without clearing the draft', async () => {
  let fail = true;
  mock
    .spyOn(apiClient, 'request')
    .mockImplementation(() =>
      fail
        ? Promise.reject(new ApiError('WALLET_NAME_CONFLICT', 409, 'Conflict'))
        : Promise.resolve(wallet),
    );
  const { onSaved } = mount();
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(vi.walletName), 'Ví tiền');
  await user.clear(screen.getByLabelText(vi.initialBalance));
  await user.type(screen.getByLabelText(vi.initialBalance), '-50000');
  await user.click(screen.getByRole('button', { name: vi.saveWallet }));
  await screen.findByText(vi.walletNameConflict);
  expect(screen.getByLabelText<HTMLInputElement>(vi.initialBalance).value).toBe('-50.000');
  expect(screen.getByLabelText<HTMLInputElement>(vi.walletName).value).toBe('Ví tiền');
  fail = false;
  await user.click(screen.getByRole('button', { name: vi.saveWallet }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(false));
});
it('requires hide confirmation, focuses cancel and retains retry on failure', async () => {
  let fail = true;
  mock
    .spyOn(apiClient, 'request')
    .mockImplementation(() =>
      fail ? Promise.reject(new Error('offline')) : Promise.resolve(undefined),
    );
  const { onSaved, client } = mount(wallet, true);
  const invalidate = mock.spyOn(client, 'invalidateQueries');
  const user = userEvent.setup();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: vi.cancel }));
  await user.click(screen.getByRole('button', { name: vi.hideWallet }));
  await screen.findByText(vi.hideWalletFailed);
  expect(onSaved).not.toHaveBeenCalled();
  fail = false;
  await user.click(screen.getByRole('button', { name: vi.hideWallet }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(true));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['wallets'] });
});

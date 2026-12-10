// @vitest-environment jsdom
import { QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi as vitest } from 'vitest';
import { TransactionForm } from '@/components/TransactionForm';
import { createQueryClient } from './query-client';
import { apiClient } from './api-client';
import { authQueryKey } from '@/features/auth/api';
import { platform } from '@/platform';
import { vi } from './i18n/vi';
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vitest.restoreAllMocks();
});
it('fails an offline save immediately, preserves its key/draft and never sends it automatically on reconnect', async () => {
  const wallet = { id: 'w1', name: 'Tiền mặt', archivedAt: null };
  const category = {
    id: 'c1',
    type: 'EXPENSE',
    name: 'Ăn uống',
    icon: 'utensils',
    color: null,
    sortOrder: 0,
    archivedAt: null,
  };
  const client = createQueryClient();
  client.setQueryData(authQueryKey, { id: 'user', name: 'An', timezone: 'Asia/Ho_Chi_Minh' });
  client.setQueryData(['wallets'], { wallets: [wallet], total: '0' });
  client.setQueryData(['categories'], { categories: [category] });
  vitest.spyOn(platform, 'createIdempotencyKey').mockReturnValue('offline-logical-key');
  let fail = true;
  const request = vitest
    .spyOn(apiClient, 'request')
    .mockImplementation((path, options) =>
      options?.method === 'POST'
        ? fail
          ? Promise.reject(new Error('offline'))
          : Promise.resolve({ id: 'created' })
        : Promise.resolve(
            path === '/wallets' ? { wallets: [wallet], total: '0' } : { categories: [category] },
          ),
    );
  onlineManager.setOnline(false);
  const saved = vitest.fn();
  render(
    <QueryClientProvider client={client}>
      <TransactionForm onSaved={saved} />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(vi.amount), '50000');
  await user.click(screen.getByRole('button', { name: 'Ăn uống' }));
  await user.click(screen.getByRole('button', { name: vi.saveEntry }));
  await screen.findByText(vi.createFailed);
  expect(request.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(1);
  fail = false;
  await act(async () => {
    onlineManager.setOnline(true);
    await Promise.resolve();
  });
  expect(screen.getByText(vi.createFailed)).toBeTruthy();
  expect(request.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(1);
  expect(screen.getByLabelText<HTMLInputElement>(vi.amount).value).toBe('50.000');
  await user.click(screen.getByRole('button', { name: vi.saveEntry }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(
    request.mock.calls.filter((call) => call[1]?.method === 'POST').map((call) => call[1]?.headers),
  ).toEqual([
    { 'Idempotency-Key': 'offline-logical-key' },
    { 'Idempotency-Key': 'offline-logical-key' },
  ]);
  client.clear();
});

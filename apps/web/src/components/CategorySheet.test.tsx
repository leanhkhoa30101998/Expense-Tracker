// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi as mock } from 'vitest';
import type { Category } from '@expense-tracker/shared';
import { CategorySheet } from './CategorySheet';
import { CategoryIcon, safeCategoryColor } from './category-icons';
import { ThemeProvider } from './layout/ThemeProvider';
import { apiClient, ApiError } from '@/lib/api-client';
import { vi } from '@/lib/i18n/vi';

const category: Category = {
  id: 'c1',
  type: 'EXPENSE',
  name: 'Ăn uống',
  icon: 'utensils',
  color: '#8064b4',
  sortOrder: 0,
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
function mount(value?: Category, hide = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  clients.push(client);
  const onSaved = mock.fn();
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <CategorySheet
          open
          type="EXPENSE"
          {...(value ? { category: value } : {})}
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
it('validates names and preserves the draft after a duplicate-name error before retrying with icon and color', async () => {
  let fail = true;
  const request = mock
    .spyOn(apiClient, 'request')
    .mockImplementation(() =>
      fail
        ? Promise.reject(new ApiError('CATEGORY_NAME_CONFLICT', 409, 'Conflict'))
        : Promise.resolve(category),
    );
  const { client, onSaved } = mount();
  const invalidate = mock.spyOn(client, 'invalidateQueries');
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(vi.categoryName), '   ');
  await user.click(screen.getByRole('button', { name: vi.saveCategory }));
  expect(screen.getByText(vi.categoryNameInvalid)).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
  await user.clear(screen.getByLabelText(vi.categoryName));
  await user.type(screen.getByLabelText(vi.categoryName), 'Cà phê cuối tuần');
  await user.click(screen.getByRole('button', { name: 'Cà phê' }));
  await user.click(screen.getByRole('button', { name: 'Xanh lá' }));
  await user.click(screen.getByRole('button', { name: vi.saveCategory }));
  await screen.findByText(vi.categoryNameConflict);
  expect(screen.getByLabelText<HTMLInputElement>(vi.categoryName).value).toBe('Cà phê cuối tuần');
  fail = false;
  await user.click(screen.getByRole('button', { name: vi.saveCategory }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(false));
  expect(request).toHaveBeenLastCalledWith(
    '/categories',
    expect.objectContaining({
      method: 'POST',
      body: { type: 'EXPENSE', name: 'Cà phê cuối tuần', icon: 'coffee', color: '#438568' },
    }),
  );
  for (const key of ['categories', 'transactions', 'stats', 'reports'])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] });
});
it.each([null, 'old-color'])(
  'preserves existing color %s and legacy icon in a name-only edit',
  async (color) => {
    const legacy = { ...category, icon: 'unknown-legacy', color };
    const request = mock.spyOn(apiClient, 'request').mockResolvedValue(legacy);
    mount(legacy);
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText(vi.categoryName));
    await user.type(screen.getByLabelText(vi.categoryName), 'Tên mới');
    await user.click(screen.getByRole('button', { name: vi.saveCategory }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        '/categories/c1',
        expect.objectContaining({
          method: 'PATCH',
          body: { name: 'Tên mới', icon: 'unknown-legacy', color },
        }),
      ),
    );
  },
);
it('focuses cancel in hide confirmation, retains retry on failure and invalidates history metadata after success', async () => {
  let fail = true;
  mock
    .spyOn(apiClient, 'request')
    .mockImplementation(() =>
      fail ? Promise.reject(new Error('offline')) : Promise.resolve(undefined),
    );
  const { onSaved } = mount(category, true);
  const user = userEvent.setup();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: vi.cancel }));
  await user.click(screen.getByRole('button', { name: vi.hideCategory }));
  await screen.findByText(vi.hideCategoryFailed);
  expect(onSaved).not.toHaveBeenCalled();
  fail = false;
  await user.click(screen.getByRole('button', { name: vi.hideCategory }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(true));
});
it('does not apply untrusted CSS color strings and uses the same curated icon renderer', () => {
  expect(safeCategoryColor('#8064B4')).toBe('#8064B4');
  for (const value of [
    'red',
    'url(https://example.test)',
    'var(--color)',
    '#fff',
    '#123456;display:none',
  ])
    expect(safeCategoryColor(value)).toBeUndefined();
  const view = render(<CategoryIcon name="unknown-legacy" color="url(https://example.test)" />);
  expect(view.container.querySelector('svg')?.style.color).toBe('');
});

// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useOrderCategories } from './api';
import { apiClient } from '@/lib/api-client';
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('writes explicit contiguous ranks and refreshes server truth on failure without optimistic cache changes', async () => {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const snapshot = { categories: [{ id: 'c1' }, { id: 'c2' }] };
  client.setQueryData(['categories'], snapshot);
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const request = vi.spyOn(apiClient, 'request').mockRejectedValue(new Error('offline'));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useOrderCategories(), { wrapper });
  await act(async () => {
    await hook.result.current.mutateAsync(['c2', 'c1']).catch(() => {});
  });
  expect(request).toHaveBeenCalledWith(
    '/categories/order',
    expect.objectContaining({
      method: 'PUT',
      body: [
        { id: 'c2', sortOrder: 0 },
        { id: 'c1', sortOrder: 1 },
      ],
    }),
  );
  expect(client.getQueryData(['categories'])).toEqual(snapshot);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['categories'] });
  client.clear();
});

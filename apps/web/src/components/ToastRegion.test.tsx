// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { ToastRegion } from './ToastRegion';
import { toast } from '@/lib/toast';
import { vi } from '@/lib/i18n/vi';

afterEach(() => {
  cleanup();
  const current = toast.getSnapshot();
  if (current) toast.dismiss(current.id);
});
it('announces request errors, deduplicates bursts and can be dismissed with a named button', async () => {
  render(<ToastRegion />);
  act(() => {
    toast.error('Chưa thể kết nối.');
    toast.error('Chưa thể kết nối.');
  });
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByRole('alert').textContent).toContain('Chưa thể kết nối.');
  await userEvent.setup().click(screen.getByRole('button', { name: vi.close }));
  expect(screen.queryByRole('alert')).toBeNull();
});

// @vitest-environment jsdom
import { useRef, useState } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResponsiveSheet } from './ResponsiveSheet';
import { ThemeProvider } from './ThemeProvider';

const viewport = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/platform/viewport', () => ({ useTabletViewport: () => viewport.desktop }));
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function Harness() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <ThemeProvider>
      <button ref={ref} onClick={() => setOpen(true)}>
        Mở
      </button>
      <ResponsiveSheet
        open={open}
        onOpenChange={setOpen}
        returnFocusRef={ref}
        title="Tiêu đề"
        description="Mô tả"
      >
        <button onClick={() => setOpen(false)}>Hoàn tất</button>
      </ResponsiveSheet>
    </ThemeProvider>
  );
}
describe('ResponsiveSheet', () => {
  it.each([true, false])(
    'selects desktop=%s primitive, labels it and closes controlled state',
    async (desktop) => {
      viewport.desktop = desktop;
      render(<Harness />);
      const user = userEvent.setup();
      const trigger = screen.getByRole('button', { name: 'Mở' });
      await user.click(trigger);
      const dialog = await screen.findByRole('dialog', { name: 'Tiêu đề' });
      expect(dialog.getAttribute('aria-describedby')).toBeTruthy();
      expect(dialog.getAttribute('data-slot')).toBe(desktop ? 'dialog-content' : 'drawer-content');
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
      screen.getByRole('button', { name: 'Hoàn tất' }).focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(trigger).toBe(document.activeElement);
    },
  );
});

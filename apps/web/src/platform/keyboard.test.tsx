// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useNewEntryShortcut } from './keyboard';
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function Shortcuts({ onOpen }: { onOpen: () => void }) {
  useNewEntryShortcut(onOpen);
  return (
    <>
      <input aria-label="input" />
      <div contentEditable aria-label="editor" />
      <div data-testid="target" />
    </>
  );
}
it('opens only on a plain desktop N outside editing controls and existing modals, and cleans up', () => {
  let desktop = true;
  vi.stubGlobal('matchMedia', () => ({ matches: desktop }));
  const open = vi.fn();
  const view = render(<Shortcuts onOpen={open} />);
  const target = screen.getByTestId('target');
  fireEvent.keyDown(target, { key: 'n' });
  expect(open).toHaveBeenCalledTimes(1);
  for (const extra of [
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { shiftKey: true },
    { isComposing: true },
    { repeat: true },
  ])
    fireEvent.keyDown(target, { key: 'n', ...extra });
  fireEvent.keyDown(screen.getByLabelText('input'), { key: 'n' });
  fireEvent.keyDown(screen.getByLabelText('editor'), { key: 'n' });
  const modal = document.createElement('div');
  modal.setAttribute('role', 'dialog');
  document.body.append(modal);
  fireEvent.keyDown(target, { key: 'n' });
  modal.remove();
  desktop = false;
  fireEvent.keyDown(target, { key: 'n' });
  expect(open).toHaveBeenCalledTimes(1);
  view.unmount();
  desktop = true;
  fireEvent.keyDown(document, { key: 'n' });
  expect(open).toHaveBeenCalledTimes(1);
});

import { useSyncExternalStore } from 'react';

const tabletQuery = '(min-width: 768px)';
function subscribe(listener: () => void) {
  const media = window.matchMedia(tabletQuery);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}
function snapshot() {
  return window.matchMedia(tabletQuery).matches;
}
export function useTabletViewport() {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

const desktopQuery = '(min-width: 1280px)';
function subscribeDesktop(listener: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}
export function useDesktopViewport() {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(desktopQuery).matches,
    () => false,
  );
}

export function fitDrawerToVisualViewport(drawer: HTMLDivElement | null) {
  const viewport = window.visualViewport;
  if (!drawer || !viewport) return;

  const sync = () => {
    // The keyboard shrinks the visible area. Pin the drawer to its bottom even
    // when Safari pans the visible area to bring the focused control into view.
    drawer.style.setProperty('--drawer-visible-height', `${viewport.height}px`);
    drawer.toggleAttribute('data-short-viewport', viewport.height < 320);
    const coveredHeight = Math.max(0, window.innerHeight - viewport.height);
    const focused = document.activeElement;
    const editing = focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement;
    drawer.toggleAttribute(
      'data-keyboard-open',
      coveredHeight > 80 &&
        ((editing && drawer.contains(focused)) || drawer.hasAttribute('data-keyboard-open')),
    );
    drawer.style.setProperty('--drawer-covered-height', `${coveredHeight}px`);
    const bottom = Math.max(0, coveredHeight - viewport.offsetTop);
    drawer.style.bottom = `${bottom}px`;

    if (!editing) return;
    const scroller = focused.closest<HTMLElement>('[data-sheet-scroll]');
    if (!scroller || !drawer.contains(scroller)) return;

    const field = focused.getBoundingClientRect();
    const visible = scroller.getBoundingClientRect();
    const label = focused.labels?.[0];
    const labelTop =
      label && scroller.contains(label) ? label.getBoundingClientRect().top : field.top;
    const focusTop = field.bottom - labelTop + 12 <= visible.height ? labelTop : field.top;
    const topGap = focusTop - visible.top - 6;
    const bottomGap = field.bottom - visible.bottom + 6;
    // Scroll the fields only. Moving the page can pan the iOS viewport again.
    if (topGap < 0) scroller.scrollTop += topGap;
    else if (bottomGap > 0) scroller.scrollTop += Math.min(topGap, bottomGap);
  };

  let frame: number | undefined;
  const schedule = () => {
    if (frame !== undefined) return;
    frame = window.requestAnimationFrame(() => {
      frame = undefined;
      sync();
    });
  };

  sync();
  viewport.addEventListener('resize', schedule);
  viewport.addEventListener('scroll', schedule);
  drawer.addEventListener('focusin', schedule);
  return () => {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    viewport.removeEventListener('resize', schedule);
    viewport.removeEventListener('scroll', schedule);
    drawer.removeEventListener('focusin', schedule);
  };
}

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
    drawer.style.setProperty('--drawer-covered-height', `${coveredHeight}px`);
    const bottom = Math.max(0, coveredHeight - viewport.offsetTop);
    drawer.style.bottom = `${bottom}px`;

    const focused = document.activeElement;
    const scroller = focused?.closest<HTMLElement>('[data-sheet-scroll]');
    if (!scroller || !drawer.contains(scroller) || !focused?.matches('input, textarea')) return;

    const field = focused.getBoundingClientRect();
    const visible = scroller.getBoundingClientRect();
    const topGap = field.top - visible.top - 6;
    const bottomGap = field.bottom - visible.bottom + 6;
    // Scroll the fields only. Moving the page can pan the iOS viewport again.
    if (topGap < 0) scroller.scrollTop += topGap;
    else if (bottomGap > 0) scroller.scrollTop += Math.min(topGap, bottomGap);
  };

  sync();
  viewport.addEventListener('resize', sync);
  viewport.addEventListener('scroll', sync);
  return () => {
    viewport.removeEventListener('resize', sync);
    viewport.removeEventListener('scroll', sync);
  };
}

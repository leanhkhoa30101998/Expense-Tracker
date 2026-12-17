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
    const bottom = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    drawer.style.bottom = `${bottom}px`;
  };

  sync();
  viewport.addEventListener('resize', sync);
  viewport.addEventListener('scroll', sync);
  return () => {
    viewport.removeEventListener('resize', sync);
    viewport.removeEventListener('scroll', sync);
  };
}

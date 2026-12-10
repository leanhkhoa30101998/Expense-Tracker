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

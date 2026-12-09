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

import { useSyncExternalStore } from 'react';

export function todayInTimezone(timezone = 'Asia/Ho_Chi_Minh', instant = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const part = (name: string) => parts.find((item) => item.type === name)?.value ?? '';
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
}
function subscribe(listener: () => void) {
  const timer = setInterval(listener, 30_000);
  window.addEventListener('focus', listener);
  document.addEventListener('visibilitychange', listener);
  return () => {
    clearInterval(timer);
    window.removeEventListener('focus', listener);
    document.removeEventListener('visibilitychange', listener);
  };
}
export function useToday(timezone?: string) {
  return useSyncExternalStore(
    subscribe,
    () => todayInTimezone(timezone),
    () => todayInTimezone(timezone),
  );
}

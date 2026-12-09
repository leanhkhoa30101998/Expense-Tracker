import { PlatformError, type AuthCoordinator } from './types';

const lockName = 'expense-tracker:auth-refresh';
const channelName = 'expense-tracker:auth-events';
const completed = { type: 'auth-work-completed' } as const;

export function createAuthCoordinator(): AuthCoordinator {
  const listeners = new Set<() => void>();
  let channel: BroadcastChannel | undefined;
  function notify() {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        /* Notifications must not replace the auth action result. */
      }
    }
  }
  function connect() {
    if (channel || typeof BroadcastChannel === 'undefined') return;
    try {
      channel = new BroadcastChannel(channelName);
    } catch {
      return;
    }
    channel.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (
        typeof event.data === 'object' &&
        event.data !== null &&
        'type' in event.data &&
        event.data.type === completed.type
      ) {
        notify();
      }
    });
  }
  return {
    async runExclusive<T>(action: () => Promise<T>, signal?: AbortSignal) {
      if (!navigator.locks)
        throw new PlatformError(
          'AUTH_COORDINATION_UNAVAILABLE',
          'Trình duyệt chưa hỗ trợ đồng bộ phiên đăng nhập.',
        );
      connect();
      return navigator.locks.request(
        lockName,
        { mode: 'exclusive', ...(signal ? { signal } : {}) },
        async () => {
          try {
            return await action();
          } finally {
            try {
              channel?.postMessage(completed);
            } catch {
              /* Broadcast is advisory; Web Locks guarantees exclusivity. */
            }
            notify();
          }
        },
      );
    },
    subscribe(listener) {
      connect();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

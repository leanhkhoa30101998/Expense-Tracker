let expired = false;
const listeners = new Set<() => void>();
function update(value: boolean) {
  if (expired === value) return;
  expired = value;
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      /* Subscribers cannot change authentication results. */
    }
  }
}
export const authSession = {
  getSnapshot: () => expired,
  subscribe(this: void, listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  expire: () => update(true),
  restore: () => update(false),
};

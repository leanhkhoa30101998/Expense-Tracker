interface Toast {
  id: number;
  message: string;
}
let current: Toast | null = null;
let sequence = 0;
const listeners = new Set<() => void>();
function emit() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      /* A presentation subscriber must not replace the request error. */
    }
  }
}
export const toast = {
  getSnapshot: () => current,
  subscribe(this: void, listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  error(message: string) {
    if (current?.message === message) return;
    current = { id: ++sequence, message };
    emit();
  },
  dismiss(id: number) {
    if (current?.id === id) {
      current = null;
      emit();
    }
  },
};

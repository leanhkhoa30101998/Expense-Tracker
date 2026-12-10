import { useSyncExternalStore } from 'react';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
export interface PwaState {
  offlineReady: boolean;
  updateAvailable: boolean;
  installAvailable: boolean;
  installed: boolean;
  blocked: boolean;
  failed: boolean;
  installFailed: boolean;
}
let state: PwaState = {
  offlineReady: false,
  updateAvailable: false,
  installAvailable: false,
  installed: false,
  blocked: false,
  failed: false,
  installFailed: false,
};
const listeners = new Set<() => void>();
let registration: ServiceWorkerRegistration | undefined,
  installEvent: InstallEvent | undefined,
  started = false,
  listening = false,
  reloadRequested = false,
  activeUpdateReady = false,
  hadController = false;
const dirtyForms = new Set<HTMLFormElement>();
function patch(value: Partial<PwaState>) {
  state = { ...state, ...value };
  listeners.forEach((listener) => listener());
}
function refreshBlocked() {
  for (const form of dirtyForms) if (!form.isConnected) dirtyForms.delete(form);
  const blocked =
    !!document.querySelector('[role="dialog"],[role="alertdialog"],dialog[open]') ||
    dirtyForms.size > 0;
  if (blocked !== state.blocked) patch({ blocked });
}
function isInstalled() {
  const standalone: unknown = Reflect.get(navigator, 'standalone');
  return window.matchMedia('(display-mode: standalone)').matches || standalone === true;
}
function listen() {
  if (listening) return;
  listening = true;
  patch({ installed: isInstalled() });
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    if ('prompt' in event && typeof event.prompt === 'function' && 'userChoice' in event) {
      installEvent = event as InstallEvent;
      patch({ installAvailable: !isInstalled() });
    }
  });
  window.addEventListener('appinstalled', () => {
    installEvent = undefined;
    patch({ installed: true, installAvailable: false });
  });
  document.addEventListener('input', (event) => {
    const target = event.target;
    if (target instanceof Element) {
      const form = target.closest('form');
      if (form) dirtyForms.add(form);
      refreshBlocked();
    }
  });
  document.addEventListener('change', (event) => {
    const target = event.target;
    if (target instanceof Element) {
      const form = target.closest('form');
      if (form) dirtyForms.add(form);
      refreshBlocked();
    }
  });
  document.addEventListener('submit', (event) => {
    if (event.target instanceof HTMLFormElement) dirtyForms.delete(event.target);
    refreshBlocked();
  });
  document.addEventListener('reset', (event) => {
    if (event.target instanceof HTMLFormElement) dirtyForms.delete(event.target);
    refreshBlocked();
  });
  new MutationObserver(refreshBlocked).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['role', 'open'],
  });
  refreshBlocked();
}
export async function startPwa() {
  listen();
  if (!import.meta.env.PROD || started || !('serviceWorker' in navigator)) return;
  started = true;
  patch({ failed: false });
  try {
    registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL,
    });
    const checkWaiting = () => {
      if (registration?.waiting && navigator.serviceWorker.controller)
        patch({ updateAvailable: true });
    };
    checkWaiting();
    registration.addEventListener('updatefound', () => {
      const worker = registration?.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed') {
          checkWaiting();
          if (!navigator.serviceWorker.controller) patch({ offlineReady: true });
        }
      });
    });
    hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      refreshBlocked();
      if (hadController || reloadRequested) {
        activeUpdateReady = true;
        patch({ updateAvailable: true });
        const accepted = reloadRequested;
        reloadRequested = false;
        if (accepted && !state.blocked) window.location.reload();
      }
      hadController = true;
    });
    void navigator.serviceWorker.ready.then(() => patch({ offlineReady: true }));
  } catch {
    started = false;
    patch({ failed: true });
  }
}
export function applyPwaUpdate() {
  refreshBlocked();
  if (!navigator.onLine || state.blocked) return false;
  if (activeUpdateReady) {
    window.location.reload();
    return true;
  }
  if (!registration?.waiting) return false;
  reloadRequested = true;
  registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  return true;
}
export async function installPwa() {
  const event = installEvent;
  if (!event) return;
  try {
    patch({ installFailed: false });
    await event.prompt();
    await event.userChoice;
    installEvent = undefined;
    patch({ installAvailable: false, installed: isInstalled() });
  } catch {
    patch({ installFailed: true });
  }
}
export function usePwaState() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
}
function subscribeOnline(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}
export function useOnlineStatus() {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

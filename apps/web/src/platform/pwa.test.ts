// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let online = true;
let container = new EventTarget();
let register = vi.fn();
let reload = vi.fn();
const worker = { postMessage: vi.fn() };
const registration = Object.assign(new EventTarget(), { waiting: worker, installing: null });
beforeEach(() => {
  vi.resetModules();
  online = true;
  container = new EventTarget();
  register = vi.fn().mockResolvedValue(registration);
  reload = vi.fn();
  const nativeWindow = window;
  vi.stubGlobal('window', {
    addEventListener: nativeWindow.addEventListener.bind(nativeWindow),
    removeEventListener: nativeWindow.removeEventListener.bind(nativeWindow),
    dispatchEvent: nativeWindow.dispatchEvent.bind(nativeWindow),
    matchMedia: () => ({ matches: false }),
    location: { reload },
  });
  vi.stubEnv('PROD', true);
  vi.stubEnv('BASE_URL', '/');
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: Object.assign(container, {
      controller: {},
      register,
      ready: Promise.resolve(registration),
    }),
  });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
it('registers once, defers updates for modal/dirty drafts and ignores controller changes without this tab consent', async () => {
  const pwa = await import('./pwa');
  await pwa.startPwa();
  await pwa.startPwa();
  expect(register).toHaveBeenCalledTimes(1);
  // No reload is requested by this tab when another tab activates the worker.
  container.dispatchEvent(new Event('controllerchange'));
  expect(reload).not.toHaveBeenCalled();
  const modal = document.createElement('div');
  modal.setAttribute('role', 'dialog');
  document.body.append(modal);
  expect(pwa.applyPwaUpdate()).toBe(false);
  expect(worker.postMessage).not.toHaveBeenCalled();
  modal.remove();
  const form = document.createElement('form'),
    input = document.createElement('input');
  form.append(input);
  document.body.append(form);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  expect(pwa.applyPwaUpdate()).toBe(false);
  form.remove();
  online = false;
  expect(pwa.applyPwaUpdate()).toBe(false);
});
it('posts skip-waiting only after an explicit safe update request', async () => {
  const pwa = await import('./pwa');
  await pwa.startPwa();
  expect(pwa.applyPwaUpdate()).toBe(true);
  expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  const modal = document.createElement('div');
  modal.setAttribute('role', 'dialog');
  document.body.append(modal);
  container.dispatchEvent(new Event('controllerchange'));
  expect(reload).not.toHaveBeenCalled();
  modal.remove();
  container.dispatchEvent(new Event('controllerchange'));
  expect(reload).not.toHaveBeenCalled();
  expect(pwa.applyPwaUpdate()).toBe(true);
  expect(reload).toHaveBeenCalledTimes(1);
});
it('handles registration failure and installation prompt rejection without an unhandled promise', async () => {
  register.mockRejectedValueOnce(new Error('offline'));
  const pwa = await import('./pwa');
  await expect(pwa.startPwa()).resolves.toBeUndefined();
  await pwa.startPwa();
  expect(register).toHaveBeenCalledTimes(2);
  const prompt = vi.fn().mockRejectedValue(new Error('cancelled'));
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt,
    userChoice: Promise.resolve({ outcome: 'dismissed' }),
  });
  window.dispatchEvent(event);
  await expect(pwa.installPwa()).resolves.toBeUndefined();
  expect(prompt).toHaveBeenCalledTimes(1);
});

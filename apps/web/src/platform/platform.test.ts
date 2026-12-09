// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
  document.head.querySelectorAll('[data-google-identity]').forEach((node) => node.remove());
  delete window.google;
});

class FakeIdentity {
  callback: ((response: { credential?: string; state?: string }) => void) | undefined;
  buttons: { state: string; click_listener: () => void }[] = [];
  initialize = vi.fn(
    (options: { callback: (response: { credential?: string; state?: string }) => void }) => {
      this.callback = options.callback;
    },
  );
  renderButton = vi.fn(
    (container: HTMLElement, options: { state: string; click_listener: () => void }) => {
      this.buttons.push(options);
      container.append(document.createElement('button'));
    },
  );
  send(index: number, credential?: string) {
    this.callback?.({
      state: this.buttons[index]!.state,
      ...(credential === undefined ? {} : { credential }),
    });
  }
}
function mount() {
  const container = document.createElement('div');
  document.body.append(container);
  const controller = new AbortController();
  return { container, controller, clientId: 'test-client', signal: controller.signal };
}

describe('web platform privacy and file download', () => {
  it('never stores refresh tokens in browser storage and rejects token writes', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const { platform } = await import('./index');
    expect(platform.isNative).toBe(false);
    expect(await platform.authStorage.getRefreshToken()).toBeNull();
    await expect(platform.authStorage.setRefreshToken('secret-value')).rejects.toMatchObject({
      code: 'COOKIE_TOKEN_ONLY',
    });
    await platform.authStorage.clear();
    await platform.haptics.tap();
    expect(set).not.toHaveBeenCalled();
  });
  it('creates a Blob URL, downloads with the requested filename and cleans up', async () => {
    vi.useFakeTimers();
    const create = vi.fn(() => 'blob:test');
    const revoke = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = create;
        static override revokeObjectURL = revoke;
      },
    );
    let filename: string | undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      filename = this.download;
    });
    const { platform } = await import('./index');
    const blob = new Blob(['one,two']);
    await platform.saveFile('chi-tieu.csv', blob);
    expect(create).toHaveBeenCalledWith(blob);
    expect(filename).toBe('chi-tieu.csv');
    expect(document.querySelector('a')).toBeNull();
    await vi.runAllTimersAsync();
    expect(revoke).toHaveBeenCalledWith('blob:test');
  });
});

describe('Google Identity Services adapter', () => {
  it('initializes once, renders official buttons and dispatches credentials only to matching state', async () => {
    const sdk = new FakeIdentity();
    window.google = { accounts: { id: sdk } };
    const { googleSignIn } = await import('./google-sign-in');
    const first = mount(),
      second = mount();
    const a = googleSignIn(first),
      b = googleSignIn(second);
    await vi.waitFor(() => expect(sdk.buttons).toHaveLength(2));
    expect(sdk.initialize).toHaveBeenCalledTimes(1);
    sdk.send(1, 'token-b');
    expect(await b).toBe('token-b');
    sdk.send(0, 'token-a');
    expect(await a).toBe('token-a');
    expect(first.container.children).toHaveLength(0);
    expect(second.container.children).toHaveLength(0);
  });
  it('aborts, clears its button and ignores a stale popup callback after remount', async () => {
    const sdk = new FakeIdentity();
    window.google = { accounts: { id: sdk } };
    const { googleSignIn } = await import('./google-sign-in');
    const first = mount();
    const old = googleSignIn(first);
    await vi.waitFor(() => expect(sdk.buttons).toHaveLength(1));
    first.controller.abort();
    await expect(old).rejects.toMatchObject({ name: 'AbortError' });
    expect(first.container.children).toHaveLength(0);
    const second = mount();
    const current = googleSignIn(second);
    const resolved = vi.fn();
    void current.then(resolved);
    await vi.waitFor(() => expect(sdk.buttons).toHaveLength(2));
    sdk.send(0, 'stale-token');
    await Promise.resolve();
    expect(resolved).not.toHaveBeenCalled();
    sdk.send(1, 'current-token');
    expect(await current).toBe('current-token');
  });
  it('shares script load and retries after a load failure', async () => {
    const { googleSignIn } = await import('./google-sign-in');
    const first = googleSignIn(mount());
    const script = document.querySelector<HTMLScriptElement>('[data-google-identity]')!;
    script.dispatchEvent(new Event('error'));
    await expect(first).rejects.toMatchObject({ code: 'GOOGLE_SCRIPT_FAILED' });
    expect(script.isConnected).toBe(false);
    const second = googleSignIn(mount());
    const third = mount();
    const aborted = googleSignIn(third);
    third.controller.abort();
    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
    expect(document.querySelectorAll('[data-google-identity]')).toHaveLength(1);
    const sdk = new FakeIdentity();
    window.google = { accounts: { id: sdk } };
    document.querySelector('[data-google-identity]')!.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(sdk.buttons).toHaveLength(1));
    sdk.send(0, 'retry-token');
    expect(await second).toBe('retry-token');
  });
  it('rejects missing configuration and missing credentials without returning fake tokens', async () => {
    const sdk = new FakeIdentity();
    window.google = { accounts: { id: sdk } };
    const { googleSignIn } = await import('./google-sign-in');
    await expect(googleSignIn({ ...mount(), clientId: '' })).rejects.toMatchObject({
      code: 'GOOGLE_CLIENT_MISSING',
    });
    const request = googleSignIn(mount());
    await vi.waitFor(() => expect(sdk.buttons).toHaveLength(1));
    sdk.send(0);
    await expect(request).rejects.toMatchObject({ code: 'GOOGLE_CREDENTIAL_MISSING' });
  });
});

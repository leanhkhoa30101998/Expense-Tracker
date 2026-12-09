import { afterEach, beforeEach, describe, expect, it, vi as vitest } from 'vitest';
import { z } from 'zod';
import { createApiClient } from './api-client';
import { authSession } from './auth-session';
import { toast } from './toast';
import { readWebEnv } from './env';
import type { AuthCoordinator } from '@/platform';

const baseUrl = 'http://localhost:3001/api/v1';
const coordinator: AuthCoordinator = {
  runExclusive: (action) => action(),
  subscribe: () => () => {},
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
function barrier() {
  let release: (() => void) | undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release: () => release!() };
}
beforeEach(() => {
  authSession.restore();
});
afterEach(() => {
  const current = toast.getSnapshot();
  if (current) toast.dismiss(current.id);
  vitest.useRealTimers();
});

describe('API URL configuration', () => {
  it('requires explicit production URL, permits local dev default and rejects relative or credentialed URLs', () => {
    expect(readWebEnv({}).VITE_API_URL).toBe(baseUrl);
    expect(() => readWebEnv({}, true)).toThrow();
    expect(
      readWebEnv({ VITE_API_URL: baseUrl + '/', VITE_GOOGLE_CLIENT_ID: ' client ' }, true),
    ).toMatchObject({ VITE_API_URL: baseUrl, VITE_GOOGLE_CLIENT_ID: 'client' });
    for (const value of [
      '/api',
      '//host/api',
      'file:///api',
      'https://user:pass@host/api',
      'https://host/api?key=x',
      'https://host/api#x',
    ])
      expect(() => readWebEnv({ VITE_API_URL: value })).toThrow();
  });
});
describe('API request and session recovery', () => {
  it('joins one refresh for a burst and preserves exact body/key/headers on retry', async () => {
    const gate = barrier();
    let valid = false;
    const fetch = vitest.fn(async (url: string, _init?: RequestInit) => {
      expect(_init?.credentials).toBe('include');
      if (url.endsWith('/me')) return json({}, 401);
      if (url.endsWith('/auth/refresh')) {
        await gate.promise;
        valid = true;
        return json({ user: {} });
      }
      return json({ ok: true }, valid ? 201 : 401);
    });
    const client = createApiClient({ baseUrl, fetch, coordinator });
    const body = '{ "amount": "1000", "note": null }';
    const requests = [1, 2, 3].map(() =>
      client.request('/transactions', {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': 'original-key' },
      }),
    );
    await vitest.waitFor(() =>
      expect(fetch.mock.calls.filter((call) => call[0].endsWith('/auth/refresh'))).toHaveLength(1),
    );
    gate.release();
    await Promise.all(requests);
    const writes = fetch.mock.calls.filter((call) => call[0].endsWith('/transactions'));
    expect(writes).toHaveLength(6);
    for (const [, init] of writes) {
      expect(init).toMatchObject({
        method: 'POST',
        body,
        credentials: 'include',
        cache: 'no-store',
      });
      const headers = new Headers(init?.headers);
      expect(headers.get('Idempotency-Key')).toBe('original-key');
      expect(headers.get('X-Client')).toBe('web');
      expect(headers.get('Content-Type')).toBe('application/json');
    }
  });
  it('lets the queued tab probe the now-valid session instead of refreshing again', async () => {
    let tail = Promise.resolve();
    const shared: AuthCoordinator = {
      subscribe: () => () => {},
      runExclusive(action) {
        const result = tail.then(action);
        tail = result.then(
          () => undefined,
          () => undefined,
        );
        return result;
      },
    };
    const gate = barrier();
    let valid = false,
      original401 = 0,
      refreshes = 0,
      probes = 0;
    const fetch = async (url: string) => {
      if (url.endsWith('/me')) {
        probes++;
        return json({}, valid ? 200 : 401);
      }
      if (url.endsWith('/auth/refresh')) {
        refreshes++;
        await gate.promise;
        valid = true;
        return json({});
      }
      if (!valid) original401++;
      return json({ ok: true }, valid ? 200 : 401);
    };
    const a = createApiClient({ baseUrl, fetch, coordinator: shared }),
      b = createApiClient({ baseUrl, fetch, coordinator: shared });
    const pending = Promise.all([a.request('/wallets'), b.request('/wallets')]);
    await vitest.waitFor(() => expect(original401).toBe(2));
    gate.release();
    expect(await pending).toEqual([{ ok: true }, { ok: true }]);
    expect(refreshes).toBe(1);
    expect(probes).toBe(2);
  });
  it('retries the original only once and emits one stable expired-session event', async () => {
    const listener = vitest.fn();
    const unsubscribe = authSession.subscribe(listener);
    const fetch = vitest.fn((url: string) =>
      Promise.resolve(json({}, url.endsWith('/auth/refresh') ? 200 : 401)),
    );
    const client = createApiClient({ baseUrl, fetch, coordinator });
    await expect(client.request('/wallets')).rejects.toMatchObject({
      code: 'SESSION_EXPIRED',
      status: 401,
    });
    expect(fetch.mock.calls.filter((call) => call[0].endsWith('/wallets'))).toHaveLength(2);
    expect(listener).toHaveBeenCalledTimes(1);
    await expect(client.request('/wallets')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(fetch).toHaveBeenCalledTimes(4);
    unsubscribe();
  });
  it('ends recovery on refresh401 without retrying original and leaves network503 retryable', async () => {
    const fetch = vitest.fn(() => Promise.resolve(json({}, 401)));
    const client = createApiClient({ baseUrl, fetch, coordinator });
    await expect(client.request('/wallets')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(authSession.getSnapshot()).toBe(true);
    authSession.restore();
    const temporary = createApiClient({
      baseUrl,
      coordinator,
      fetch: (url) => Promise.resolve(json({}, url.endsWith('/auth/refresh') ? 503 : 401)),
    });
    await expect(temporary.request('/wallets')).rejects.toMatchObject({ status: 503 });
    expect(authSession.getSnapshot()).toBe(false);
  });
  it('bypasses automatic refresh for auth endpoints and restores event state on login', async () => {
    const fetch = vitest.fn(() => Promise.resolve(json({}, 401)));
    const client = createApiClient({ baseUrl, fetch, coordinator });
    for (const path of ['/auth/google', '/auth/logout', '/auth/refresh', '/auth/dev-login'])
      await expect(client.request(path, { method: 'POST', body: {} })).rejects.toMatchObject({
        status: 401,
      });
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(authSession.getSnapshot()).toBe(false);
    authSession.expire();
    const login = createApiClient({
      baseUrl,
      coordinator,
      fetch: () => Promise.resolve(json({ user: {} })),
    });
    await login.request('/auth/google', { method: 'POST', body: {} });
    expect(authSession.getSnapshot()).toBe(false);
  });
  it('does not refresh validation failures, preserves details and displays a toast', async () => {
    const fetch = vitest.fn(() =>
      Promise.resolve(
        json(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Dữ liệu không hợp lệ.',
              details: { fields: ['amount'] },
            },
          },
          400,
        ),
      ),
    );
    const client = createApiClient({ baseUrl, fetch, coordinator });
    await expect(
      client.request('/transactions', { method: 'POST', body: {}, notify: true }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      details: { fields: ['amount'] },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(toast.getSnapshot()?.message).toBe('Dữ liệu không hợp lệ.');
  });
  it('generates a create key once, validates responses and handles204 without parsing JSON', async () => {
    const fetch = vitest.fn((_url: string, _init?: RequestInit) => {
      expect(_url.startsWith(baseUrl)).toBe(true);
      expect(_init?.cache).toBe('no-store');
      return Promise.resolve(json({ ok: true }));
    });
    const key = vitest.fn(() => 'auto-key');
    const client = createApiClient({ baseUrl, fetch, coordinator, createKey: key });
    await client.request('/transfers', { method: 'POST', body: {} });
    expect(key).toHaveBeenCalledTimes(1);
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('Idempotency-Key')).toBe('auto-key');
    await expect(
      client.request('/wallets', { schema: z.object({ amount: z.string() }) }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    expect(
      await createApiClient({
        baseUrl,
        coordinator,
        fetch: () => Promise.resolve(new Response(null, { status: 204 })),
      }).request('/wallets/x', { method: 'DELETE' }),
    ).toBeUndefined();
  });
  it('blocks absolute/protocol-relative/traversal escapes before any request', async () => {
    const fetch = vitest.fn();
    const client = createApiClient({ baseUrl, fetch, coordinator });
    for (const path of [
      'https://evil.test/a',
      '//evil.test/a',
      '/\\evil.test',
      '/../outside',
      '/%2e%2e/outside',
      '/wallets#fragment',
    ])
      await expect(client.request(path)).rejects.toMatchObject({ code: 'INVALID_API_PATH' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('times out network or queued locks and does not expire a session on transport failure', async () => {
    vitest.useFakeTimers();
    const hung = createApiClient({
      baseUrl,
      coordinator,
      timeoutMs: 10,
      fetch: () => new Promise<Response>(() => {}),
    });
    const failure = expect(hung.request('/wallets')).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT',
    });
    await vitest.advanceTimersByTimeAsync(11);
    await failure;
    const locked: AuthCoordinator = {
      subscribe: () => () => {},
      runExclusive: () => new Promise<never>(() => {}),
    };
    const waiting = createApiClient({
      baseUrl,
      coordinator: locked,
      timeoutMs: 10,
      fetch: () => Promise.resolve(json({}, 401)),
    });
    const lockFailure = expect(waiting.request('/wallets')).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT',
    });
    await vitest.advanceTimersByTimeAsync(31);
    await lockFailure;
    expect(authSession.getSnapshot()).toBe(false);
  });
  it('lets one caller abort without cancelling recovery needed by another caller', async () => {
    const gate = barrier();
    let valid = false;
    const fetch = vitest.fn(async (url: string) => {
      if (url.endsWith('/me')) return json({}, 401);
      if (url.endsWith('/auth/refresh')) {
        await gate.promise;
        valid = true;
        return json({});
      }
      return json({ ok: true }, valid ? 200 : 401);
    });
    const client = createApiClient({ baseUrl, coordinator, fetch });
    const controller = new AbortController();
    const first = client.request('/wallets', { signal: controller.signal });
    const failure = expect(first).rejects.toMatchObject({ code: 'ABORTED' });
    const second = client.request('/wallets');
    await vitest.waitFor(() =>
      expect(fetch.mock.calls.filter((call) => call[0].endsWith('/auth/refresh'))).toHaveLength(1),
    );
    controller.abort();
    await failure;
    gate.release();
    expect(await second).toEqual({ ok: true });
    const before = fetch.mock.calls.length;
    await expect(client.request('/wallets', { signal: controller.signal })).rejects.toMatchObject({
      code: 'ABORTED',
    });
    expect(fetch.mock.calls).toHaveLength(before);
  });
});

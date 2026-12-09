// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuthCoordinator } from './auth-coordinator';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function sharedLocks() {
  let tail = Promise.resolve();
  const request = vi.fn(
    (_name: string, _options: { mode: string }, action: () => Promise<unknown>) => {
      const result = tail.then(action);
      tail = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
  );
  vi.stubGlobal('navigator', { locks: { request } });
  return request;
}
describe('cross-tab auth coordinator', () => {
  it('serializes two independent tab adapters with one origin lock and releases on failure', async () => {
    const lock = sharedLocks();
    vi.stubGlobal('BroadcastChannel', undefined);
    const a = createAuthCoordinator(),
      b = createAuthCoordinator();
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const events: string[] = [];
    const first = a.runExclusive(async () => {
      events.push('a');
      await held;
      events.push('a-done');
    });
    const second = b.runExclusive(() => {
      events.push('b');
      return Promise.resolve('done');
    });
    await Promise.resolve();
    expect(events).toEqual(['a']);
    release!();
    await first;
    expect(await second).toBe('done');
    expect(events).toEqual(['a', 'a-done', 'b']);
    expect(lock.mock.calls.map((call) => call[0])).toEqual([
      'expense-tracker:auth-refresh',
      'expense-tracker:auth-refresh',
    ]);
    await expect(a.runExclusive(() => Promise.reject(new Error('failed')))).rejects.toThrow(
      'failed',
    );
    expect(await b.runExclusive(() => Promise.resolve(1))).toBe(1);
  });
  it('fails closed if Web Locks is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    const action = vi.fn();
    await expect(createAuthCoordinator().runExclusive(action)).rejects.toMatchObject({
      code: 'AUTH_COORDINATION_UNAVAILABLE',
    });
    expect(action).not.toHaveBeenCalled();
  });
  it('broadcasts only completion hints, supports unsubscribe and isolates broken listeners', async () => {
    sharedLocks();
    const channels: FakeChannel[] = [];
    class FakeChannel {
      listener: ((event: MessageEvent<unknown>) => void) | undefined;
      postMessage = vi.fn((data: unknown) => {
        channels
          .filter((channel) => channel !== this)
          .forEach((channel) => channel.listener?.(new MessageEvent('message', { data })));
      });
      constructor(readonly name: string) {
        channels.push(this);
      }
      addEventListener(_type: string, listener: (event: MessageEvent<unknown>) => void) {
        this.listener = listener;
      }
    }
    vi.stubGlobal('BroadcastChannel', FakeChannel);
    const a = createAuthCoordinator(),
      b = createAuthCoordinator();
    const listener = vi.fn();
    const unsubscribe = b.subscribe(listener);
    a.subscribe(() => {
      throw new Error('listener');
    });
    expect(await a.runExclusive(() => Promise.resolve('secret-result'))).toBe('secret-result');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(channels[1]!.postMessage).toHaveBeenCalledWith({ type: 'auth-work-completed' });
    unsubscribe();
    await a.runExclusive(() => Promise.resolve());
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

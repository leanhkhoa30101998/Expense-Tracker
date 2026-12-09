import { expect, test } from '@playwright/test';
import type * as ApiModule from '../src/lib/api-client';

test('two tabs with expired access serialize one refresh using real Web Locks', async ({
  context,
  page,
}) => {
  let refreshed = false,
    initial401 = 0,
    refreshes = 0,
    probes = 0;
  let release: (() => void) | undefined;
  const bothUnauthorized = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/wallets')) {
      if (!refreshed) {
        initial401++;
        if (initial401 === 2) release!();
      }
      await route.fulfill({
        status: refreshed ? 200 : 401,
        json: refreshed ? { ok: true } : { error: { code: 'UNAUTHORIZED', message: 'Hết hạn.' } },
      });
    } else if (path.endsWith('/me')) {
      probes++;
      await route.fulfill({ status: refreshed ? 200 : 401, json: {} });
    } else if (path.endsWith('/auth/refresh')) {
      refreshes++;
      await bothUnauthorized;
      refreshed = true;
      await route.fulfill({ status: 200, json: { user: {} } });
    } else await route.fulfill({ status: 404, json: {} });
  });
  const second = await context.newPage();
  await Promise.all([page.goto('/login'), second.goto('/login')]);
  const request = async (tab: typeof page) =>
    tab.evaluate(async () => {
      const modulePath = '/src/lib/api-client.ts';
      const module = (await import(modulePath)) as typeof ApiModule;
      const client = module.createApiClient({ baseUrl: `${location.origin}/api/v1` });
      return client.request('/wallets', { notify: false });
    });
  const result = await Promise.all([request(page), request(second)]);
  expect(result).toEqual([{ ok: true }, { ok: true }]);
  expect(initial401).toBe(2);
  expect(refreshes).toBe(1);
  expect(probes).toBe(2);
  await second.close();
});

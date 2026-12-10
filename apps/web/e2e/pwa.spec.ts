import { expect, test } from '@playwright/test';
import { vi } from '../src/lib/i18n/vi';

test('production manifest, static-only cache and cold offline deep routes', async ({
  page,
  context,
}, info) => {
  let offline = false;
  await context.route('**/api/v1/**', (route) =>
    offline
      ? route.abort('internetdisconnected')
      : route.fulfill({
          status: 401,
          json: { error: { code: 'UNAUTHORIZED', message: 'Cần đăng nhập.' } },
        }),
  );
  await page.goto('/login');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const response = await page.request.get('/manifest.webmanifest');
  const manifest: unknown = await response.json();
  expect(manifest).toMatchObject({
    name: 'Sổ Chi Tiêu',
    display: 'standalone',
    start_url: '/',
    scope: '/',
  });
  const icons = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect(icons).toBe('/pwa/apple-touch-icon.png');
  expect(await page.locator('link[rel="apple-touch-startup-image"]').count()).toBeGreaterThan(20);
  const appOrigin = new URL(page.url()).origin;
  const cachesBefore = await page.evaluate(async () => {
    const values: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) values.push(request.url);
    }
    return values;
  });
  expect(cachesBefore.length).toBeGreaterThan(5);
  expect(
    cachesBefore.every((value) => {
      const url = new URL(value);
      return (
        url.origin === appOrigin &&
        (url.pathname === '/index.html' ||
          url.pathname === '/manifest.webmanifest' ||
          url.pathname.startsWith('/assets/') ||
          url.pathname.startsWith('/pwa/'))
      );
    }),
  ).toBe(true);
  offline = true;
  await context.setOffline(true);
  await page.goto('/wallets');
  await expect(page.getByText(vi.offlineSessionTitle)).toBeVisible();
  await expect(page.getByText(vi.offlineNotice)).toBeVisible();
  await expect(page.getByText('0 ₫', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('pwa-cold-offline.png'), fullPage: false });
  await page.goto('/login?returnTo=%2Fwallets');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText(vi.offlineNotice)).toBeVisible();
  const leaked = await page.evaluate(async () => {
    for (const name of await caches.keys())
      for (const request of await (await caches.open(name)).keys())
        if (
          /\/api\/|\/auth\/|transactions|refresh_token|access_token/.test(
            new URL(request.url).pathname,
          )
        )
          return true;
    return false;
  });
  expect(leaked).toBe(false);
  offline = false;
  await context.setOffline(false);
  await expect(page.getByText(vi.reconnectedNotice)).toBeVisible();
  await page.screenshot({ path: info.outputPath('pwa-reconnected.png'), fullPage: false });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

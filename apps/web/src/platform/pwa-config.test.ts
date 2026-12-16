import { expect, it } from 'vitest';
import { pwaOptions } from '../../pwa-config';
it('caches only public shell build assets and allows UI deep links with query strings, never API/auth', () => {
  expect(pwaOptions.manifest).toMatchObject({ name: 'Sắm Ô Tô', short_name: 'Sắm Ô Tô' });
  const config = pwaOptions.workbox!;
  expect(config.runtimeCaching).toEqual([]);
  expect(config.skipWaiting).toBe(false);
  expect(config.clientsClaim).toBe(false);
  expect(pwaOptions.injectRegister).toBe(false);
  expect(pwaOptions.registerType).toBe('prompt');
  for (const path of ['/', '/wallets', '/reports', '/login?returnTo=%2Fwallets', '/settings?x=1'])
    expect(config.navigateFallbackAllowlist?.some((rule) => rule.test(path))).toBe(true);
  for (const path of ['/api/v1/me', '/api/v1/transactions?limit=25', '/auth/refresh', '/unknown'])
    expect(config.navigateFallbackAllowlist?.some((rule) => rule.test(path))).toBe(false);
  expect(config.globPatterns?.some((pattern) => pattern.includes('json'))).toBe(false);
  expect(config.globPatterns?.some((pattern) => pattern.includes('startup'))).toBe(false);
  expect(
    pwaOptions.manifest &&
      pwaOptions.manifest.icons
        ?.filter((icon) => icon.purpose === 'maskable')
        .map((icon) => icon.sizes),
  ).toEqual(['192x192', '512x512']);
});

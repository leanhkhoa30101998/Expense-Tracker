import { expect, test } from '@playwright/test';
import { vi } from '../src/lib/i18n/vi';
import { devLogin, testApiUrl } from './auth-fixture';

test('anonymous guard, actual dev cookie reload and logout', async ({
  page,
  context,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/wallets');
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fwallets$/);
  await expect(page.getByText(vi.googleUnavailable)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('login-light.png'), fullPage: true });
  await page.getByRole('button', { name: vi.darkTheme }).click();
  await page.screenshot({ path: testInfo.outputPath('login-dark.png'), fullPage: true });
  await devLogin(context, `login-${testInfo.project.name}@example.test`);
  await page.goto('/wallets');
  await expect(
    page.getByRole('heading', { level: 1, name: vi.wallets, exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('heading', { level: 1, name: vi.wallets, exact: true }),
  ).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 2, name: 'An Nguyễn' })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('settings-authenticated.png'),
    fullPage: true,
  });
  await page.getByRole('button', { name: vi.logout, exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/reports');
  await expect(page).toHaveURL(/\/login\?returnTo=%2Freports$/);
  const session = await context.request.get(`${testApiUrl}/me`);
  expect(session.status()).toBe(401);
});

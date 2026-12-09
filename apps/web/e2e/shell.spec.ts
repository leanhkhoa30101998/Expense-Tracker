import { expect, test } from '@playwright/test';
import { vi } from '../src/lib/i18n/vi';
import { devLogin } from './auth-fixture';

test.beforeEach(async ({ context }) => {
  await devLogin(context);
});

test('responsive navigation, sheet focus, dark mode and direct URLs', async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const width = page.viewportSize()!.width;
  await expect(page.getByRole('heading', { level: 1, name: vi.home })).toBeVisible();
  await expect(page.locator('.bottom-nav')).toBeVisible({ visible: width < 768 });
  await expect(page.locator('.nav-rail')).toBeVisible({ visible: width >= 768 && width < 1280 });
  await expect(page.locator('.sidebar')).toBeVisible({ visible: width >= 1280 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('shell-light.png'), fullPage: true });
  const add = page.getByRole('button', { name: vi.addEntry }).filter({ visible: true });
  await add.click();
  const sheet = page.getByRole('dialog', { name: vi.addEntry });
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAttribute(
    'data-slot',
    width < 768 ? 'drawer-content' : 'dialog-content',
  );
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let count = 0; count < 5; count++) {
      await page.keyboard.press(key);
      expect(await sheet.evaluate((element) => element.contains(document.activeElement))).toBe(
        true,
      );
    }
  }
  await page.screenshot({ path: testInfo.outputPath('sheet-light.png'), fullPage: true });
  await page.keyboard.press('Escape');
  await expect(sheet).not.toBeVisible();
  await expect(add).toBeFocused();
  await page.getByRole('button', { name: vi.darkTheme }).click();
  await add.click();
  await expect(sheet).toHaveClass(/dark/);
  await page.screenshot({ path: testInfo.outputPath('sheet-dark.png'), fullPage: true });
  await page.getByRole('button', { name: vi.close, exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('shell-dark.png'), fullPage: true });
  const nav = page.getByRole('navigation', { name: vi.mainNavigation }).filter({ visible: true });
  await nav.getByRole('link', { name: vi.walletTab, exact: true }).click();
  await expect(page).toHaveURL(/\/wallets$/);
  await page.reload();
  await expect(
    page.getByRole('heading', { level: 1, name: vi.wallets, exact: true }),
  ).toBeVisible();
});

test('phone landscape keeps sheet controls in view', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'Phone-specific orientation check.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 700, height: 390 });
  await page.goto('/');
  await page.getByRole('button', { name: vi.addEntry }).filter({ visible: true }).click();
  const dialog = page.getByRole('dialog', { name: vi.addEntry });
  await expect(dialog).toBeVisible();
  await page.getByRole('button', { name: vi.saveEntry }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: vi.saveEntry })).toBeInViewport();
  await page.getByRole('heading', { name: vi.addEntry, exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: vi.close, exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('sheet-landscape.png'), fullPage: true });
});

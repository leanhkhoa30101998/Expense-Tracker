import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { devLogin } from './auth-fixture';
import { vi } from '../src/lib/i18n/vi';

async function activate(page: Page, target: Locator) {
  await target.focus();
  await expect(target).toBeFocused();
  await page.keyboard.press('Enter');
}
async function skipToMain(page: Page) {
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: vi.skipContent })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
}
async function focusIndicator(target: Locator) {
  const style = await target.evaluate((node) => {
    const css = getComputedStyle(node);
    return {
      outline: css.outlineStyle,
      width: parseFloat(css.outlineWidth),
      color: css.outlineColor,
    };
  });
  expect(style.outline).toBe('solid');
  expect(style.width).toBeGreaterThanOrEqual(2);
  expect(style.color).not.toBe('rgba(0, 0, 0, 0)');
}

test('keyboard: skip links, modal trap/return, category order and both report charts', async ({
  page,
  context,
}, info) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-11T08:00:00Z'));
  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await skipToMain(page);
  await devLogin(context, `keyboard-${info.project.name}-${randomUUID()}@example.test`);
  await page.goto('/wallets');
  await expect(page.getByRole('heading', { name: vi.wallets, exact: true })).toBeVisible();
  await skipToMain(page);
  const addWallet = page.getByRole('button', { name: vi.addWallet, exact: true });
  await activate(page, addWallet);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const close = dialog.getByRole('button', { name: vi.close, exact: true });
  await close.focus();
  await focusIndicator(close);
  const saveWallet = dialog.getByRole('button', { name: vi.saveWallet, exact: true });
  await saveWallet.focus();
  await focusIndicator(saveWallet);
  // Tab through the complete form in both directions; focus must never escape its modal.
  for (let index = 0; index < 35; index++) {
    await page.keyboard.press(index < 25 ? 'Tab' : 'Shift+Tab');
    await expect
      .poll(() =>
        dialog.evaluate((node) => ({
          contained: node.contains(document.activeElement),
          active: document.activeElement?.outerHTML,
        })),
      )
      .toMatchObject({ contained: true });
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(addWallet).toBeFocused();
  await focusIndicator(addWallet);
  const addEntry = page
    .getByRole('button', { name: vi.addEntry, exact: true })
    .filter({ visible: true });
  await activate(page, addEntry);
  const amount = page.getByLabel(vi.amount, { exact: true });
  await amount.focus();
  await page.keyboard.type('315000');
  await activate(page, page.getByRole('button', { name: 'Ăn uống', exact: true }));
  await activate(page, page.getByRole('button', { name: vi.saveEntry, exact: true }));
  await expect(dialog).toHaveCount(0);
  await page.goto('/categories');
  const names = page.locator('.managed-category-name');
  await expect(names.first()).toHaveText('Ăn uống');
  const second = await names.nth(1).innerText();
  const handle = page.getByRole('button', { name: vi.reorderCategory('Ăn uống') });
  await handle.scrollIntoViewIfNeeded();
  await handle.focus();
  await page.keyboard.press('Space');
  await expect(handle).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await page.keyboard.press('ArrowDown');
  await expect
    .poll(() =>
      handle
        .locator('..')
        .evaluate((node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).m42),
    )
    .toBeGreaterThan(20);
  const ordered = page.waitForResponse(
    (response) =>
      response.url().endsWith('/categories/order') &&
      response.request().method() === 'PUT' &&
      response.status() === 204,
  );
  await page.keyboard.press('Space');
  await ordered;
  await expect(names.first()).toHaveText(second);
  await page.reload();
  await expect(names.first()).toHaveText(second);
  await page.goto('/reports');
  await expect(page.getByRole('group', { name: vi.reportPieChart, exact: true })).toBeVisible();
  const theme = page.locator('.header-actions button[aria-label]');
  if (!(await page.locator('.app-theme').evaluate((node) => node.classList.contains('dark'))))
    await activate(page, theme);
  await expect(page.locator('.app-theme')).toHaveClass(/dark/);
  if (info.project.name !== 'desktop')
    await activate(page, page.getByRole('button', { name: vi.reportByMonth, exact: true }));
  await expect(page.getByRole('group', { name: vi.reportBarChart, exact: true })).toBeVisible();
  const monthlyChart = page.locator('.report-bar-chart [tabindex="0"]').first();
  await monthlyChart.focus();
  await page.keyboard.press('ArrowRight');
  await expect(monthlyChart).toBeFocused();
  for (let month = 2; month < 12; month++) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.report-tooltip[role="status"]')).toContainText(
      vi.reportMonth(month + 1),
    );
  }
  await expect(page.locator('.report-tooltip[role="status"]')).toContainText('315.000 ₫');
  if (info.project.name === 'phone') {
    const navigation = await page.locator('.bottom-nav').boundingBox();
    const floatingAdd = await page.locator('.floating-add').boundingBox();
    expect(navigation).not.toBeNull();
    expect(floatingAdd).not.toBeNull();
    const obstructionTop = Math.min(navigation!.y, floatingAdd!.y);
    for (const target of [monthlyChart, page.locator('.report-tooltip[role="status"]')]) {
      const bounds = await target.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.y).toBeGreaterThanOrEqual(0);
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(obstructionTop);
    }
  }
  await page.screenshot({ path: info.outputPath('keyboard-dark-monthly.png'), fullPage: false });
  await activate(page, addEntry);
  await amount.focus();
  await focusIndicator(amount);
  await close.focus();
  await focusIndicator(close);
  const saveEntry = dialog.getByRole('button', { name: vi.saveEntry, exact: true });
  await saveEntry.focus();
  await focusIndicator(saveEntry);
  await page.keyboard.press('Escape');
  await expect(addEntry).toBeFocused();
});

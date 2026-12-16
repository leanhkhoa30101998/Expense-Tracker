import { mockSoloLedger } from './mock-ledger';
import { expect, test } from '@playwright/test';
import {
  walletSchema,
  type Wallet,
  type CreateWalletInput,
  type UpdateWalletInput,
} from '@expense-tracker/shared';
import { vi } from '../src/lib/i18n/vi';

test('wallet balances, signed limits, initial adjustment and safe hiding persist', async ({
  page,
  context,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let rows: Wallet[] = [
    {
      id: 'w1',
      name: 'Chi tiêu',
      currency: 'VND',
      initialBalance: '0',
      balance: '-315000',
      icon: null,
      color: null,
      sortOrder: 0,
      createdAt: '2026-12-09T00:00:00Z',
      archivedAt: null,
    },
  ];
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  let fail = true,
    saveFail = true;
  await mockSoloLedger(context);
  await context.route('**/api/v1/me', (route) =>
    route.fulfill({
      json: {
        id: 'user',
        name: 'An Nguyễn',
        email: 'an@example.test',
        avatarUrl: null,
        timezone: 'Asia/Ho_Chi_Minh',
        createdAt: '2026-12-09T00:00:00Z',
      },
    }),
  );
  await context.route('**/api/v1/categories', (route) =>
    route.fulfill({ json: { categories: [] } }),
  );
  await context.route('**/api/v1/wallets', async (route) => {
    if (route.request().method() === 'POST') {
      if (saveFail) {
        saveFail = false;
        return route.fulfill({
          status: 503,
          json: { error: { code: 'UNAVAILABLE', message: 'Chưa thể lưu.' } },
        });
      }
      const input = route.request().postDataJSON() as CreateWalletInput;
      expect(input.initialBalance).toBe('-9223372036854775808');
      const wallet: Wallet = {
        ...input,
        id: 'created',
        name: input.name,
        currency: 'VND',
        initialBalance: input.initialBalance,
        balance: input.initialBalance,
        icon: input.icon ?? null,
        color: input.color ?? null,
        sortOrder: 1,
        createdAt: '2026-12-09T00:00:00Z',
        archivedAt: null,
      };
      rows.push(wallet);
      return route.fulfill({ status: 201, json: wallet });
    }
    await ready;
    if (fail)
      return route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Chưa thể tải.' } },
      });
    const active = rows.filter((wallet) => !wallet.archivedAt);
    return route.fulfill({
      json: {
        wallets: active,
        total: active.reduce((sum, wallet) => sum + BigInt(wallet.balance), 0n).toString(),
      },
    });
  });
  await context.route(/\/api\/v1\/wallets\/[^/?]+$/, (route) => {
    const id = route.request().url().split('/').at(-1)!;
    if (route.request().method() === 'DELETE') {
      rows = rows.map((wallet) =>
        wallet.id === id ? { ...wallet, archivedAt: '2026-12-09T00:00:00Z' } : wallet,
      );
      return route.fulfill({ status: 204 });
    }
    const input = route.request().postDataJSON() as UpdateWalletInput;
    expect(input.icon).toBeNull();
    expect(input.color).toBeNull();
    rows = rows.map((wallet) =>
      wallet.id === id
        ? walletSchema.parse({
            ...wallet,
            ...input,
            balance: (
              BigInt(wallet.balance) +
              BigInt(input.initialBalance ?? wallet.initialBalance) -
              BigInt(wallet.initialBalance)
            ).toString(),
          })
        : wallet,
    );
    return route.fulfill({ json: rows.find((wallet) => wallet.id === id) });
  });
  await page.goto('/wallets');
  await expect(page.getByText(vi.loadingWallets, { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('wallets-loading.png'), fullPage: true });
  release();
  await expect(page.getByText(vi.walletsFailed, { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('wallets-error.png'), fullPage: true });
  fail = false;
  await page.getByRole('button', { name: vi.retry }).click();
  const total = page.getByRole('region', { name: vi.totalActiveBalance });
  await expect(total).toContainText('-315.000 ₫');
  await expect(page.locator('.wallet-list')).toContainText('-315.000 ₫');
  await page.screenshot({ path: info.outputPath('wallets-light.png'), fullPage: true });
  const controls = await page.locator('.wallet-actions button').evaluateAll((nodes) =>
    nodes.map((node) => ({
      w: node.getBoundingClientRect().width,
      h: node.getBoundingClientRect().height,
    })),
  );
  expect(controls.every((size) => size.w >= 44 && size.h >= 44)).toBe(true);
  await page.getByRole('button', { name: vi.addWallet, exact: true }).click();
  await page.getByLabel(vi.walletName).fill('Ví dự phòng');
  await page.getByLabel(vi.initialBalance, { exact: true }).fill('9223372036854775808');
  await page.getByRole('button', { name: vi.toggleNegative }).click();
  await expect(page.getByLabel(vi.initialBalance, { exact: true })).toHaveValue(
    '-9.223.372.036.854.775.808',
  );
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: viewport.width < 768 ? 820 : 390, height: viewport.height });
  await expect(page.getByLabel(vi.walletName)).toHaveValue('Ví dự phòng');
  await expect(page.getByLabel(vi.initialBalance, { exact: true })).toHaveValue(
    '-9.223.372.036.854.775.808',
  );
  await page.setViewportSize(viewport);
  await page.screenshot({ path: info.outputPath('wallet-form.png'), fullPage: true });
  await page.getByRole('button', { name: vi.saveWallet }).click();
  await expect(page.getByText(vi.walletSaveFailed)).toBeVisible();
  await expect(page.getByLabel(vi.walletName)).toHaveValue('Ví dự phòng');
  await page.getByRole('button', { name: vi.saveWallet }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Ví dự phòng', exact: true })).toBeVisible();
  await expect(total).toContainText('-9.223.372.036.855.090.808 ₫');
  await page.getByRole('button', { name: vi.editWalletLabel('Chi tiêu') }).click();
  await page.getByLabel(vi.initialBalance, { exact: true }).fill('100000');
  await page.getByRole('button', { name: vi.saveWallet }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page
      .locator('.wallet-card')
      .filter({ has: page.getByRole('heading', { name: 'Chi tiêu', exact: true }) }),
  ).toContainText('-215.000 ₫');
  await page.getByRole('button', { name: vi.hideWalletLabel('Ví dự phòng') }).click();
  await expect(page.getByRole('button', { name: vi.cancel, exact: true })).toBeFocused();
  await page.screenshot({ path: info.outputPath('wallet-hide.png'), fullPage: true });
  await page.getByRole('button', { name: vi.hideWallet, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: vi.walletsIntroduction })).toBeFocused();
  await expect(total).toContainText('-215.000 ₫');
  expect(rows.find((wallet) => wallet.id === 'created')?.archivedAt).not.toBeNull();
  await page.reload();
  await expect(total).toContainText('-215.000 ₫');
  await expect(page.getByRole('heading', { name: 'Ví dự phòng', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: vi.darkTheme }).click();
  await page.screenshot({ path: info.outputPath('wallets-dark.png'), fullPage: true });
  rows = rows.map((wallet) => ({ ...wallet, archivedAt: '2026-12-09T00:00:00Z' }));
  await page.reload();
  await expect(page.getByText(vi.walletsEmpty, { exact: true })).toBeVisible();
  await expect(total).toContainText('0 ₫');
  await page.screenshot({ path: info.outputPath('wallets-empty.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

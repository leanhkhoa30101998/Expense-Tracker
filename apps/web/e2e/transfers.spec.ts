import { mockSoloLedger } from './mock-ledger';
import { expect, test } from '@playwright/test';
import type { Wallet, Transfer, CreateTransferInput } from '@expense-tracker/shared';
import { vi } from '../src/lib/i18n/vi';

test('transfer retry updates both wallets, preserves total and responsive draft', async ({
  page,
  context,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-10T01:00:00Z'));
  let wallets: Wallet[] = [
    {
      id: 'w1',
      name: 'Chi tiêu',
      currency: 'VND',
      initialBalance: '0',
      balance: '-100000',
      color: null,
      icon: null,
      sortOrder: 0,
      createdAt: '2026-12-10T00:00:00Z',
      archivedAt: null,
    },
    {
      id: 'w2',
      name: 'Tiết kiệm',
      currency: 'VND',
      initialBalance: '500000',
      balance: '500000',
      color: '#438568',
      icon: 'piggy-bank',
      sortOrder: 1,
      createdAt: '2026-12-10T00:00:00Z',
      archivedAt: null,
    },
  ];
  let mode: 'error' | 'single' | 'ready' = 'error',
    releaseWallets!: () => void;
  const ready = new Promise<void>((resolve) => {
    releaseWallets = resolve;
  });
  let loseResponse = true,
    hold = false,
    releaseTransfer: (() => void) | undefined;
  const transfers = new Map<string, Transfer>();
  const keys: string[] = [];
  await mockSoloLedger(context);
  await context.route('**/api/v1/me', (route) =>
    route.fulfill({
      json: {
        id: 'user',
        name: 'An Nguyễn',
        email: 'an@example.test',
        avatarUrl: null,
        timezone: 'Pacific/Honolulu',
        createdAt: '2026-12-10T00:00:00Z',
      },
    }),
  );
  await context.route('**/api/v1/categories', (route) =>
    route.fulfill({ json: { categories: [] } }),
  );
  await context.route('**/api/v1/wallets', async (route) => {
    await ready;
    if (mode === 'error')
      return route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Chưa thể tải.' } },
      });
    const active = mode === 'single' ? wallets.slice(0, 1) : wallets;
    return route.fulfill({
      json: {
        wallets: active,
        total: active.reduce((sum, wallet) => sum + BigInt(wallet.balance), 0n).toString(),
      },
    });
  });
  await context.route('**/api/v1/transfers', async (route) => {
    const key = route.request().headers()['idempotency-key']!;
    keys.push(key);
    const input = route.request().postDataJSON() as CreateTransferInput;
    expect(input.fromWalletId).not.toBe(input.toWalletId);
    expect(input.occurredOn).toBe('2026-12-09');
    let result = transfers.get(key);
    if (!result) {
      const from = wallets.find((wallet) => wallet.id === input.fromWalletId)!,
        to = wallets.find((wallet) => wallet.id === input.toWalletId)!;
      const reference = (wallet: Wallet) => ({
        id: wallet.id,
        name: wallet.name,
        color: wallet.color,
        icon: wallet.icon,
        archivedAt: wallet.archivedAt,
      });
      result = {
        ...input,
        note: input.note ?? null,
        id: `transfer-${transfers.size}`,
        createdAt: '2026-12-10T00:00:00Z',
        deletedAt: null,
        fromWallet: reference(from),
        toWallet: reference(to),
      };
      transfers.set(key, result);
      wallets = wallets.map((wallet) => ({
        ...wallet,
        balance: (
          BigInt(wallet.balance) +
          (wallet.id === to.id
            ? BigInt(input.amount)
            : wallet.id === from.id
              ? -BigInt(input.amount)
              : 0n)
        ).toString(),
      }));
    }
    if (loseResponse) {
      loseResponse = false;
      return route.abort('failed');
    }
    if (hold)
      await new Promise<void>((resolve) => {
        releaseTransfer = resolve;
      });
    return route.fulfill({ status: 201, json: result });
  });
  await page.goto('/wallets');
  const trigger = page.getByRole('button', { name: vi.transferWallets, exact: true });
  await expect(trigger).toBeDisabled();
  await expect(page.getByText(vi.transferLoadingGuidance)).toBeVisible();
  await page.screenshot({ path: info.outputPath('transfer-loading.png'), fullPage: true });
  releaseWallets();
  await expect(page.getByText(vi.walletsFailed, { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('transfer-error.png'), fullPage: true });
  mode = 'single';
  await page.getByRole('button', { name: vi.retry }).click();
  await expect(page.getByText(vi.transferNeedsWalletsDescription)).toBeVisible();
  await expect(trigger).toBeDisabled();
  await page.screenshot({ path: info.outputPath('transfer-needs-wallets.png'), fullPage: true });
  mode = 'ready';
  await page.reload();
  await expect(trigger).toBeEnabled();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: vi.transferWallets });
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel(vi.transactionDate)).toHaveValue('2026-12-09');
  await expect(dialog).toContainText('-100.000 ₫');
  await expect(dialog).toContainText('500.000 ₫');
  await page.getByLabel(vi.amount, { exact: true }).pressSequentially('150000');
  await page.getByLabel(vi.note, { exact: true }).fill('Để dành');
  await page.getByLabel(vi.transferTo, { exact: true }).selectOption('w1');
  await page.getByRole('button', { name: vi.transferSubmit }).click();
  await expect(page.getByText(vi.transferSameWallet)).toBeVisible();
  await page.getByLabel(vi.transferTo, { exact: true }).selectOption('w2');
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: viewport.width < 768 ? 820 : 390, height: viewport.height });
  await expect(page.getByLabel(vi.amount, { exact: true })).toHaveValue('150.000');
  await expect(page.getByLabel(vi.note, { exact: true })).toHaveValue('Để dành');
  await page.setViewportSize(viewport);
  await page.screenshot({ path: info.outputPath('transfer-light.png'), fullPage: true });
  const swap = await page.getByRole('button', { name: vi.transferSwap }).boundingBox();
  expect(swap!.width).toBeGreaterThanOrEqual(44);
  expect(swap!.height).toBeGreaterThanOrEqual(44);
  await page.getByRole('button', { name: vi.transferSubmit }).click();
  await expect(page.getByText(vi.transferFailed)).toBeVisible();
  expect(transfers.size).toBe(1);
  await page.getByRole('button', { name: vi.transferSubmit }).click();
  await expect(dialog).toHaveCount(0);
  expect(keys[0]).toBe(keys[1]);
  expect(transfers.size).toBe(1);
  await expect(trigger).toBeFocused();
  const card = (name: string) =>
    page.locator('.wallet-card').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const total = page.getByRole('region', { name: vi.totalActiveBalance });
  await expect(card('Chi tiêu')).toContainText('-250.000 ₫');
  await expect(card('Tiết kiệm')).toContainText('650.000 ₫');
  await expect(total).toContainText('400.000 ₫');
  await page.reload();
  await expect(total).toContainText('400.000 ₫');
  await expect(card('Chi tiêu')).toContainText('-250.000 ₫');
  await page.getByRole('button', { name: vi.darkTheme }).click();
  await trigger.click();
  await page.getByLabel(vi.amount, { exact: true }).fill('150000');
  await page.screenshot({ path: info.outputPath('transfer-dark.png'), fullPage: true });
  hold = true;
  await page.getByRole('button', { name: vi.transferSubmit }).click();
  await expect(page.getByRole('button', { name: vi.saving })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { name: vi.walletsIntroduction })).toBeFocused();
  const response = page.waitForResponse(
    (result) => result.url().endsWith('/transfers') && result.status() === 201,
  );
  releaseTransfer!();
  await response;
  await expect(card('Chi tiêu')).toContainText('-400.000 ₫');
  await expect(card('Tiết kiệm')).toContainText('800.000 ₫');
  await expect(total).toContainText('400.000 ₫');
  expect(keys[2]).not.toBe(keys[1]);
  await expect(dialog).toHaveCount(0);
  await trigger.click();
  await expect(page.getByLabel(vi.amount, { exact: true })).toHaveValue('');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

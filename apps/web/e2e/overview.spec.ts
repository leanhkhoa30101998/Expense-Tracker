import { mockSoloLedger } from './mock-ledger';
import { expect, test } from '@playwright/test';
import type { OverviewResponse, Wallet, UpdateWalletInput } from '@expense-tracker/shared';
import { vi } from '../src/lib/i18n/vi';

test('desktop overview only, retained scopes and wallet mutation refresh', async ({
  page,
  context,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-10T08:00:00Z'));
  let wallets: Wallet[] = [
    {
      id: 'w1',
      name: 'Chi tiêu',
      currency: 'VND',
      initialBalance: '0',
      balance: '-300000',
      icon: null,
      color: null,
      sortOrder: 0,
      createdAt: '2026-12-10T00:00:00Z',
      archivedAt: null,
    },
    {
      id: 'w2',
      name: 'Tiết kiệm',
      currency: 'VND',
      initialBalance: '2000000',
      balance: '2000000',
      icon: 'piggy-bank',
      color: '#438568',
      sortOrder: 1,
      createdAt: '2026-12-10T00:00:00Z',
      archivedAt: null,
    },
  ];
  const amount = '18446744073709551616';
  let release!: () => void, releaseJanuary!: () => void;
  const ready = new Promise<void>((resolve) => {
      release = resolve;
    }),
    january = new Promise<void>((resolve) => {
      releaseJanuary = resolve;
    });
  let januarySuccess = false,
    overviewRequests = 0;
  await mockSoloLedger(context);
  await context.route('**/api/v1/me', (route) =>
    route.fulfill({
      json: {
        id: 'user',
        name: 'An Nguyễn',
        email: 'an@example.test',
        avatarUrl: null,
        timezone: 'Asia/Ho_Chi_Minh',
        createdAt: '2026-12-10T00:00:00Z',
      },
    }),
  );
  await context.route('**/api/v1/stats/calendar?*', (route) => {
    const month = new URL(route.request().url()).searchParams.get('month');
    return route.fulfill({
      json:
        month === '2026-12'
          ? {
              days: [{ date: '2026-12-10', expense: amount, income: '500000' }],
              totals: { expense: amount, income: '500000' },
            }
          : { days: [], totals: { expense: '0', income: '0' } },
    });
  });
  await context.route('**/api/v1/transactions?*', (route) =>
    route.fulfill({ json: { transactions: [], nextCursor: null } }),
  );
  await context.route('**/api/v1/stats/overview?*', async (route) => {
    overviewRequests++;
    await ready;
    const month = new URL(route.request().url()).searchParams.get('month');
    if (month === '2027-01') {
      const succeeds = januarySuccess;
      await january;
      if (!succeeds)
        return route.fulfill({
          status: 503,
          json: { error: { code: 'UNAVAILABLE', message: 'Chưa thể tải.' } },
        });
      return route.fulfill({
        json: {
          totals: { expense: '0', income: '0' },
          previousTotals: { expense: amount, income: '500000' },
          topCategories: [],
          wallets,
          total: wallets.reduce((sum, wallet) => sum + BigInt(wallet.balance), 0n).toString(),
        },
      });
    }
    const result: OverviewResponse = {
      totals: { expense: amount, income: '500000' },
      previousTotals: { expense: '100000', income: '0' },
      topCategories: [
        {
          category: {
            id: 'c1',
            name: 'Đi lại và những chuyến đi dài cùng gia đình',
            type: 'EXPENSE',
            icon: 'car',
            color: null,
            sortOrder: 0,
            archivedAt: '2026-12-09T00:00:00Z',
          },
          amount,
        },
      ],
      wallets,
      total: wallets.reduce((sum, wallet) => sum + BigInt(wallet.balance), 0n).toString(),
    };
    return route.fulfill({ json: result });
  });
  await context.route('**/api/v1/wallets', (route) =>
    route.fulfill({
      json: {
        wallets,
        total: wallets.reduce((sum, wallet) => sum + BigInt(wallet.balance), 0n).toString(),
      },
    }),
  );
  await context.route('**/api/v1/wallets/w1', (route) => {
    const input = route.request().postDataJSON() as UpdateWalletInput;
    expect(input.initialBalance).toBe('1000000');
    wallets = wallets.map((wallet) =>
      wallet.id === 'w1' ? { ...wallet, initialBalance: '1000000', balance: '700000' } : wallet,
    );
    return route.fulfill({ json: wallets[0] });
  });
  await page.goto('/');
  const original = page.viewportSize()!;
  const panel = page.getByRole('region', { name: vi.overview, exact: true });
  await expect(page.getByRole('grid')).toBeVisible();
  if (info.project.name !== 'desktop') {
    await expect(panel).toHaveCount(0);
    expect(overviewRequests).toBe(0);
    await page.screenshot({
      path: info.outputPath('overview-small-viewport.png'),
      fullPage: false,
    });
    await page.setViewportSize({ width: 1279, height: 900 });
    await expect(panel).toHaveCount(0);
    expect(overviewRequests).toBe(0);
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  await expect(panel.getByText(vi.overviewLoading, { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('overview-loading.png'), fullPage: false });
  release();
  await expect(panel.getByRole('region', { name: vi.overviewMonthScope('2026-12') })).toBeVisible();
  await expect(panel).toContainText('18.446.744.073.709.551.616 ₫');
  await expect(panel.getByRole('region', { name: vi.overviewCurrentWallets })).toContainText(
    '1.700.000 ₫',
  );
  await expect(panel).toContainText(vi.archivedSuffix);
  await expect(panel).toContainText(vi.overviewWalletScope);
  await page.screenshot({ path: info.outputPath('overview-light.png'), fullPage: false });
  await page.getByRole('button', { name: vi.nextMonth }).click();
  await expect(panel.getByText(vi.overviewShowingMonth('2026-12'))).toBeVisible();
  await expect(panel.getByRole('region', { name: vi.overviewMonthScope('2026-12') })).toBeVisible();
  releaseJanuary();
  await expect(panel.getByText(vi.overviewErrorMonth('2027-01'))).toBeVisible();
  await page.screenshot({ path: info.outputPath('overview-error-retained.png'), fullPage: false });
  await expect(panel.getByRole('button', { name: vi.retry })).toBeVisible();
  januarySuccess = true;
  await panel.getByRole('button', { name: vi.retry }).click();
  await expect(panel.getByText(vi.overviewNoExpenses)).toBeVisible();
  await expect(panel.getByRole('region', { name: vi.overviewCurrentWallets })).toContainText(
    '1.700.000 ₫',
  );
  await page.screenshot({ path: info.outputPath('overview-empty.png'), fullPage: false });
  await page.getByRole('button', { name: vi.previousMonth }).click();
  await expect(panel.getByRole('region', { name: vi.overviewMonthScope('2026-12') })).toBeVisible();
  const nav = page.getByRole('navigation', { name: vi.mainNavigation }).filter({ visible: true });
  await nav.getByRole('link', { name: vi.walletTab, exact: true }).click();
  await page.getByRole('button', { name: vi.editWalletLabel('Chi tiêu') }).click();
  await page.getByLabel(vi.initialBalance, { exact: true }).fill('1000000');
  await page.getByRole('button', { name: vi.saveWallet }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await nav.getByRole('link', { name: vi.home, exact: true }).click();
  await expect(panel.getByRole('region', { name: vi.overviewCurrentWallets })).toContainText(
    '2.700.000 ₫',
  );
  await expect(panel.getByRole('region', { name: vi.overviewMonthScope('2026-12') })).toContainText(
    '18.446.744.073.709.551.616 ₫',
  );
  await page.getByRole('button', { name: vi.darkTheme }).click();
  await page.screenshot({ path: info.outputPath('overview-dark.png'), fullPage: false });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (original.width < 1280) {
    const before = overviewRequests;
    await page.setViewportSize(original);
    await expect(panel).toHaveCount(0);
    await page.getByRole('button', { name: vi.nextMonth }).click();
    expect(overviewRequests).toBe(before);
  }
});

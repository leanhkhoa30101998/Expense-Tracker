import { mockSoloLedger } from './mock-ledger';
import { expect, test } from '@playwright/test';
import { vi } from '../src/lib/i18n/vi';

test('day list states, cursor retry, edit and delete restore focus', async ({
  page,
  context,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-09T08:00:00Z'));
  const wallet = { id: 'w1', name: 'Tiền mặt', icon: null, color: null, archivedAt: null };
  const category = {
    id: 'c1',
    type: 'EXPENSE',
    name: 'Ăn uống',
    icon: 'Utensils',
    color: null,
    sortOrder: 0,
    archivedAt: null,
  };
  let rows = [
    {
      id: 't1',
      createdById: 'user',
      walletId: 'w1',
      categoryId: 'c1',
      type: 'EXPENSE',
      amount: '315000',
      occurredOn: '2026-12-09',
      note: 'Bữa trưa cùng gia đình',
      createdAt: '2026-12-09T00:00:00Z',
      updatedAt: '2026-12-09T00:00:00Z',
      deletedAt: null,
      wallet,
      category,
    },
  ];
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  let fail = true,
    cursorFail = true;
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
  await context.route('**/api/v1/wallets', (route) =>
    route.fulfill({
      json: {
        total: '-315000',
        wallets: [
          {
            ...wallet,
            currency: 'VND',
            initialBalance: '0',
            balance: '-315000',
            sortOrder: 0,
            createdAt: '2026-12-09T00:00:00Z',
          },
        ],
      },
    }),
  );
  await context.route('**/api/v1/categories', (route) =>
    route.fulfill({ json: { categories: [category] } }),
  );
  await context.route('**/api/v1/stats/calendar?*', (route) => {
    const expense = rows.reduce((sum, row) => sum + BigInt(row.amount), 0n).toString();
    return route.fulfill({
      json: {
        days: [{ date: '2026-12-09', expense, income: '0' }],
        totals: { expense, income: '0' },
      },
    });
  });
  await context.route('**/api/v1/transactions?*', async (route) => {
    await ready;
    const url = new URL(route.request().url());
    if (fail || (url.searchParams.has('cursor') && cursorFail))
      return route.fulfill({
        status: 503,
        json: { error: { code: 'TEMPORARY_ERROR', message: 'Chưa thể tải.' } },
      });
    return route.fulfill({
      json: {
        transactions:
          url.searchParams.get('from') !== '2026-12-09' || url.searchParams.has('cursor')
            ? []
            : rows,
        nextCursor: rows.length && !url.searchParams.has('cursor') ? 'next' : null,
      },
    });
  });
  await context.route('**/api/v1/transactions/t1', async (route) => {
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON() as { amount: string; note: string };
      expect(body.amount).toBe('350000');
      expect(body.note).toBe('Bữa trưa đã sửa');
      rows = rows.map((row) => ({ ...row, ...body }));
      return route.fulfill({ json: rows[0] });
    }
    rows = [];
    return route.fulfill({ status: 204 });
  });
  await context.route('**/api/v1/stats/overview?*', (route) =>
    route.fulfill({
      json: {
        wallets: [],
        total: '0',
        totals: { expense: '0', income: '0' },
        previousTotals: { expense: '0', income: '0' },
        topCategories: [],
      },
    }),
  );
  await page.goto('/');
  await expect(page.getByText(vi.loadingTransactions, { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('day-loading.png'), fullPage: true });
  release();
  await expect(page.getByText(vi.transactionsFailed, { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('day-error.png'), fullPage: true });
  fail = false;
  await page.getByRole('button', { name: vi.retry, exact: true }).click();
  const row = page
    .getByRole('button', { name: new RegExp('^' + vi.editEntry) })
    .filter({ hasText: '315.000 ₫' });
  await expect(row).toBeVisible();
  await page.getByRole('button', { name: vi.loadMore }).click();
  await expect(page.getByText(vi.moreTransactionsFailed)).toBeVisible();
  await expect(row).toBeVisible();
  cursorFail = false;
  await page.getByRole('button', { name: vi.retry, exact: true }).click();
  await expect(page.getByText(vi.moreTransactionsFailed)).toHaveCount(0);
  const size = await row.boundingBox();
  expect(size!.height).toBeGreaterThanOrEqual(44);
  await row.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText(vi.loadingChoices)).toHaveCount(0);
  await expect(page.getByText(vi.choicesFailed)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
  await row.click();
  await page.getByLabel(vi.amount, { exact: true }).fill('350.000');
  await page.getByLabel(vi.note, { exact: true }).fill('Bữa trưa đã sửa');
  await page.screenshot({ path: info.outputPath('day-edit.png'), fullPage: true });
  await page.getByRole('button', { name: vi.saveChanges }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const updated = page
    .getByRole('button', { name: new RegExp('^' + vi.editEntry) })
    .filter({ hasText: '350.000 ₫' });
  await expect(updated).toBeFocused();
  await expect(page.getByRole('region', { name: vi.totalsForMonth('2026-12') })).toContainText(
    '350.000 ₫',
  );
  await page.screenshot({ path: info.outputPath('day-light.png'), fullPage: true });
  await page.getByRole('button', { name: vi.darkTheme }).click();
  await page.screenshot({ path: info.outputPath('day-dark.png'), fullPage: true });
  await updated.click();
  await page.getByRole('button', { name: vi.deleteEntry, exact: true }).click();
  await expect(page.getByRole('button', { name: vi.cancel, exact: true })).toBeFocused();
  await page.screenshot({ path: info.outputPath('day-delete.png'), fullPage: true });
  await page.getByRole('button', { name: vi.confirmDelete }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: vi.selectedDayTitle('2026-12-09') }),
  ).toBeFocused();
  await expect(page.getByText(vi.emptyTransactionsDescription)).toBeVisible();
  await expect(page.getByRole('region', { name: vi.totalsForMonth('2026-12') })).toContainText(
    '0 ₫',
  );
  await page.screenshot({ path: info.outputPath('day-empty.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

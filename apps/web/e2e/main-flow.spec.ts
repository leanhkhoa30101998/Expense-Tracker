import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import {
  walletsResponseSchema,
  transactionsResponseSchema,
  transfersResponseSchema,
  calendarResponseSchema,
  categoryReportResponseSchema,
  monthlyReportResponseSchema,
} from '@expense-tracker/shared';
import { devLogin, testApiUrl } from './auth-fixture';
import { vi } from '../src/lib/i18n/vi';

// All business writes happen through the UI. API reads independently verify persisted results.
test('real API: login → expense → calendar → transfer → reports', async ({
  page,
  context,
}, info) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-10T08:00:00Z'));
  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await devLogin(context, `main-flow-${info.project.name}-${randomUUID()}@example.test`);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: vi.home, level: 1, exact: true })).toBeVisible();
  const add = page
    .getByRole('button', { name: vi.addEntry, exact: true })
    .filter({ visible: true });
  await add.click();
  await page.getByLabel(vi.amount, { exact: true }).pressSequentially('315000');
  await page.getByLabel(vi.transactionDate, { exact: true }).fill('2026-12-10');
  await page.getByRole('button', { name: 'Ăn uống', exact: true }).click();
  await page.getByLabel(vi.note, { exact: true }).fill(`Bữa trưa E2E ${info.project.name}`);
  await page.getByRole('button', { name: vi.saveEntry, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const totals = page.getByRole('region', { name: vi.totalsForMonth('2026-12') });
  await expect(totals).toContainText('315.000 ₫');
  await expect(
    page
      .getByRole('button', { name: new RegExp('^' + vi.editEntry) })
      .filter({ hasText: '315.000 ₫' }),
  ).toBeVisible();
  await page.reload();
  await expect(totals).toContainText('315.000 ₫');
  const calendarResponse = await context.request.get(`${testApiUrl}/stats/calendar?month=2026-12`);
  expect(calendarResponse.ok()).toBe(true);
  const calendar = calendarResponseSchema.parse(await calendarResponse.json());
  expect(calendar.totals).toEqual({ expense: '315000', income: '0' });
  const entriesResponse = await context.request.get(
    `${testApiUrl}/transactions?from=2026-12-10&to=2026-12-10&limit=25`,
  );
  expect(entriesResponse.ok()).toBe(true);
  const entries = transactionsResponseSchema.parse(await entriesResponse.json());
  expect(entries.transactions).toHaveLength(1);
  expect(entries.transactions[0]).toMatchObject({
    amount: '315000',
    occurredOn: '2026-12-10',
    note: `Bữa trưa E2E ${info.project.name}`,
  });
  await page.screenshot({ path: info.outputPath('main-flow-calendar.png'), fullPage: false });
  const nav = page.getByRole('navigation', { name: vi.mainNavigation }).filter({ visible: true });
  await nav.getByRole('link', { name: vi.walletTab, exact: true }).click();
  await page.getByRole('button', { name: vi.addWallet, exact: true }).click();
  await page.getByLabel(vi.walletName, { exact: true }).fill('Tiết kiệm E2E');
  await page.getByLabel(vi.initialBalance, { exact: true }).fill('1000000');
  await page.getByRole('button', { name: vi.saveWallet, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const walletResponse = await context.request.get(`${testApiUrl}/wallets`);
  expect(walletResponse.ok()).toBe(true);
  const before = walletsResponseSchema.parse(await walletResponse.json());
  const source = before.wallets.find((wallet) => wallet.name === 'Chi tiêu')!,
    destination = before.wallets.find((wallet) => wallet.name === 'Tiết kiệm E2E')!;
  expect(source.balance).toBe('-315000');
  expect(before.total).toBe('685000');
  await page.getByRole('button', { name: vi.transferWallets, exact: true }).click();
  await page.getByLabel(vi.transferFrom, { exact: true }).selectOption(source.id);
  await page.getByLabel(vi.transferTo, { exact: true }).selectOption(destination.id);
  await page.getByLabel(vi.amount, { exact: true }).fill('250000');
  await page.getByLabel(vi.transactionDate, { exact: true }).fill('2026-12-10');
  await page.getByLabel(vi.note, { exact: true }).fill('Chuyển ví E2E');
  await page.getByRole('button', { name: vi.transferSubmit, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const card = (name: string) =>
    page.locator('.wallet-card').filter({ has: page.getByRole('heading', { name, exact: true }) });
  await expect(card('Chi tiêu')).toContainText('-565.000 ₫');
  await expect(card('Tiết kiệm E2E')).toContainText('1.250.000 ₫');
  await expect(page.getByRole('region', { name: vi.totalActiveBalance })).toContainText(
    '685.000 ₫',
  );
  await page.reload();
  await expect(card('Chi tiêu')).toContainText('-565.000 ₫');
  const balancesResponse = await context.request.get(`${testApiUrl}/wallets`);
  expect(balancesResponse.ok()).toBe(true);
  const after = walletsResponseSchema.parse(await balancesResponse.json());
  expect(after.total).toBe(before.total);
  expect(after.wallets.find((wallet) => wallet.id === source.id)?.balance).toBe('-565000');
  expect(after.wallets.find((wallet) => wallet.id === destination.id)?.balance).toBe('1250000');
  const transfersResponse = await context.request.get(
    `${testApiUrl}/transfers?from=2026-12-10&to=2026-12-10&limit=25`,
  );
  expect(transfersResponse.ok()).toBe(true);
  const transfers = transfersResponseSchema.parse(await transfersResponse.json());
  expect(transfers.transfers).toHaveLength(1);
  expect(transfers.transfers[0]).toMatchObject({
    fromWalletId: source.id,
    toWalletId: destination.id,
    amount: '250000',
    occurredOn: '2026-12-10',
  });
  await page.screenshot({ path: info.outputPath('main-flow-wallets.png'), fullPage: false });
  await nav.getByRole('link', { name: vi.reports, exact: true }).click();
  const pie = page.getByRole('region', { name: vi.reportByCategory, exact: true });
  await expect(pie).toContainText('315.000 ₫');
  await page.getByLabel(vi.reportPeriod).selectOption('');
  await expect(pie.getByRole('table')).toHaveAccessibleName(
    vi.reportCategoryTable(vi.reportScope('EXPENSE', 2026)),
  );
  await expect(pie).toContainText('315.000 ₫');
  if (info.project.name !== 'desktop')
    await page.getByRole('button', { name: vi.reportByMonth, exact: true }).click();
  const bars = page.getByRole('region', { name: vi.reportByMonth, exact: true });
  await expect(bars.getByRole('table').locator('tbody tr')).toHaveCount(12);
  await expect(bars).toContainText('315.000 ₫');
  const expenseResponse = await context.request.get(
    `${testApiUrl}/reports/by-category?type=EXPENSE&year=2026`,
  );
  expect(expenseResponse.ok()).toBe(true);
  const expense = categoryReportResponseSchema.parse(await expenseResponse.json());
  expect(expense.total).toBe('315000');
  expect(expense.categories).toHaveLength(1);
  expect(expense.categories[0]?.category.name).toBe('Ăn uống');
  const monthlyResponse = await context.request.get(
    `${testApiUrl}/reports/monthly?type=EXPENSE&year=2026`,
  );
  expect(monthlyResponse.ok()).toBe(true);
  const monthly = monthlyReportResponseSchema.parse(await monthlyResponse.json());
  expect(monthly.total).toBe('315000');
  expect(monthly.months.find((month) => month.month === 12)?.amount).toBe('315000');
  await bars.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: info.outputPath('main-flow-reports-expense.png'),
    fullPage: false,
  });
  await page.getByRole('button', { name: vi.income, exact: true }).click();
  await expect(bars.getByText(vi.emptyReport, { exact: true })).toBeVisible();
  const incomeResponse = await context.request.get(
    `${testApiUrl}/reports/by-category?type=INCOME&year=2026`,
  );
  expect(incomeResponse.ok()).toBe(true);
  expect(categoryReportResponseSchema.parse(await incomeResponse.json()).total).toBe('0');
  const finalCalendar = await context.request.get(`${testApiUrl}/stats/calendar?month=2026-12`);
  expect(calendarResponseSchema.parse(await finalCalendar.json()).totals).toEqual(calendar.totals);
  await page.screenshot({ path: info.outputPath('main-flow-reports.png'), fullPage: false });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

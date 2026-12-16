import { mockSoloLedger } from './mock-ledger';
import { expect, test } from '@playwright/test';
import type { CategoryReportResponse, MonthlyReportResponse } from '@expense-tracker/shared';
import { vi } from '../src/lib/i18n/vi';

test('report filters, retained scope, exact huge money and responsive charts', async ({
  page,
  context,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-10T08:00:00Z'));
  const category = {
    id: 'c1',
    name: 'Đi lại và những chuyến đi thật dài cùng gia đình',
    type: 'EXPENSE' as const,
    icon: 'car',
    color: null,
    sortOrder: 0,
    archivedAt: '2026-12-09T00:00:00Z',
  };
  const december: CategoryReportResponse = {
    categories: [
      { category, amount: '400000' },
      {
        category: { ...category, id: 'c2', name: 'Ăn uống', icon: 'utensils', archivedAt: null },
        amount: '315000',
      },
    ],
    total: '715000',
  };
  const annual: CategoryReportResponse = {
    categories: [
      { category, amount: '2150000' },
      { category: { ...category, id: 'c2', name: 'Ăn uống', archivedAt: null }, amount: '315000' },
    ],
    total: '2465000',
  };
  const huge: CategoryReportResponse = {
    categories: [{ category, amount: '18446744073709551616' }],
    total: '18446744073709551616',
  };
  let releaseDecember!: () => void, releaseAnnual!: () => void;
  const decemberReady = new Promise<void>((resolve) => {
      releaseDecember = resolve;
    }),
    annualReady = new Promise<void>((resolve) => {
      releaseAnnual = resolve;
    });
  let annualSuccess = false;
  const categoryRequests: string[] = [];
  let monthlyRequests = 0;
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
  await context.route('**/api/v1/reports/by-category?*', async (route) => {
    categoryRequests.push(route.request().url());
    const query = new URL(route.request().url()).searchParams;
    if (query.get('year') === '0001')
      return route.fulfill({ json: { categories: [], total: '0' } });
    if (query.get('year') === '2025') return route.fulfill({ json: huge });
    if (query.get('type') === 'INCOME')
      return route.fulfill({
        json: {
          categories: [
            {
              category: { ...category, type: 'INCOME', name: 'Lương', archivedAt: null },
              amount: '12500000',
            },
          ],
          total: '12500000',
        },
      });
    if (query.has('month')) {
      await decemberReady;
      return route.fulfill({ json: december });
    }
    await annualReady;
    return route.fulfill(
      annualSuccess
        ? { json: annual }
        : { status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Chưa thể tải.' } } },
    );
  });
  await context.route('**/api/v1/reports/monthly?*', (route) => {
    monthlyRequests++;
    const query = new URL(route.request().url()).searchParams;
    const year = query.get('year'),
      income = query.get('type') === 'INCOME';
    const months = Array.from({ length: 12 }, (_, index) => ({
      month: index + 1,
      amount:
        year === '0001'
          ? '0'
          : year === '2025'
            ? index === 11
              ? huge.total
              : '0'
            : income
              ? index === 11
                ? '12500000'
                : '0'
              : index === 0
                ? '500000'
                : index === 10
                  ? '1250000'
                  : index === 11
                    ? '715000'
                    : '0',
    }));
    const report: MonthlyReportResponse = {
      months,
      total: months.reduce((sum, entry) => sum + BigInt(entry.amount), 0n).toString(),
    };
    return route.fulfill({ json: report });
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/reports');
  await expect(page.getByText(vi.loadingReport, { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('reports-loading.png'), fullPage: true });
  releaseDecember();
  const pie = page.getByRole('region', { name: vi.reportByCategory, exact: true }),
    bars = page.getByRole('region', { name: vi.reportByMonth, exact: true });
  await expect(pie.getByRole('table')).toHaveAccessibleName(
    vi.reportCategoryTable(vi.reportScope('EXPENSE', 2026, 12)),
  );
  await expect(pie).toContainText('715.000 ₫');
  await expect(pie).toContainText(vi.archivedSuffix);
  await expect(page.locator('.report-chart-container')).toHaveCount(
    info.project.name === 'desktop' ? 2 : 1,
  );
  if (info.project.name === 'desktop') {
    expect((await pie.boundingBox())!.x).toBeLessThan((await bars.boundingBox())!.x);
  } else if (info.project.name === 'tablet') {
    expect((await pie.locator('.report-figure').boundingBox())!.x).toBeLessThan(
      (await pie.locator('.report-table-wrap').boundingBox())!.x,
    );
  }
  await page.screenshot({ path: info.outputPath('reports-light.png'), fullPage: true });
  const monthlyBeforePeriodChange = monthlyRequests;
  await page.getByLabel(vi.reportPeriod).selectOption('');
  await expect(
    pie.getByText(vi.showingReportScope(vi.reportScope('EXPENSE', 2026, 12))),
  ).toBeVisible();
  await expect(pie.getByText(vi.loadingReportScope(vi.reportScope('EXPENSE', 2026)))).toBeVisible();
  await page.screenshot({ path: info.outputPath('reports-retained.png'), fullPage: true });
  releaseAnnual();
  await expect(pie.getByText(vi.reportFailedScope(vi.reportScope('EXPENSE', 2026)))).toBeVisible();
  await expect(pie.getByRole('table')).toHaveAccessibleName(
    vi.reportCategoryTable(vi.reportScope('EXPENSE', 2026, 12)),
  );
  await page.screenshot({ path: info.outputPath('reports-error.png'), fullPage: true });
  annualSuccess = true;
  await pie.getByRole('button', { name: vi.retry }).click();
  await expect(pie.getByRole('table')).toHaveAccessibleName(
    vi.reportCategoryTable(vi.reportScope('EXPENSE', 2026)),
  );
  await expect(pie).toContainText('2.465.000 ₫');
  expect(monthlyRequests).toBe(monthlyBeforePeriodChange);
  expect(new URL(categoryRequests.at(-1)!).searchParams.has('month')).toBe(false);
  await page.getByRole('button', { name: vi.income, exact: true }).click();
  await expect(pie).toContainText('12.500.000 ₫');
  await page.getByRole('button', { name: vi.expense, exact: true }).click();
  await expect(pie).toContainText('2.465.000 ₫');
  const before = categoryRequests.length;
  await page.getByLabel(vi.reportYear).fill('2025');
  expect(categoryRequests).toHaveLength(before);
  await page.getByRole('button', { name: vi.applyReportYear }).click();
  await expect(pie).toContainText('18.446.744.073.709.551.616 ₫');
  await expect(pie.getByRole('table')).toHaveAccessibleName(
    vi.reportCategoryTable(vi.reportScope('EXPENSE', 2025)),
  );
  await page.screenshot({ path: info.outputPath('reports-large-money.png'), fullPage: true });
  if (info.project.name !== 'desktop')
    await page.getByRole('button', { name: vi.reportByMonth, exact: true }).click();
  await expect(bars.getByRole('table').locator('tbody tr')).toHaveCount(12);
  await expect(bars).toContainText('18.446.744.073.709.551.616 ₫');
  const lastBar = bars.locator('.recharts-bar-rectangle').last();
  await lastBar.hover();
  await expect(bars.locator('.report-tooltip')).toContainText('18.446.744.073.709.551.616 ₫');
  await page.mouse.move(1, 1);
  await page.getByRole('button', { name: vi.darkTheme }).click();
  await page.screenshot({ path: info.outputPath('reports-dark.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByLabel(vi.reportYear).fill('1');
  await page.getByRole('button', { name: vi.applyReportYear }).click();
  await expect(bars.getByRole('table')).toHaveAccessibleName(
    vi.reportMonthlyTable(vi.reportScope('EXPENSE', 1)),
  );
  await expect(bars.getByText(vi.emptyReport, { exact: true })).toBeVisible();
  expect(new URL(categoryRequests.at(-1)!).searchParams.get('year')).toBe('0001');
  await page.screenshot({ path: info.outputPath('reports-empty.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

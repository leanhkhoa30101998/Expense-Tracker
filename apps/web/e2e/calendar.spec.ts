import { mockSoloLedger } from './mock-ledger';
import { expect, test } from '@playwright/test';
import { vi } from '../src/lib/i18n/vi';

test('calendar states, retained month, exact totals and touch swipe at each viewport', async ({
  page,
  context,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-09T08:00:00Z'));
  let releaseDecember: (() => void) | undefined, releaseJanuary: (() => void) | undefined;
  const decemberReady = new Promise<void>((resolve) => {
    releaseDecember = resolve;
  });
  const januaryReady = new Promise<void>((resolve) => {
    releaseJanuary = resolve;
  });
  let januarySuccess = false;
  await mockSoloLedger(context, 'calendar-user');
  await context.route('**/api/v1/me', (route) =>
    route.fulfill({
      json: {
        id: 'calendar-user',
        name: 'An Nguyễn',
        email: 'calendar@example.test',
        avatarUrl: null,
        timezone: 'Asia/Ho_Chi_Minh',
        createdAt: '2026-12-08T00:00:00Z',
      },
    }),
  );
  await context.route('**/api/v1/stats/calendar?*', async (route) => {
    const month = new URL(route.request().url()).searchParams.get('month');
    if (month === '2026-12') {
      await decemberReady;
      await route.fulfill({
        json: {
          days: [{ date: '2026-12-09', expense: '566000', income: '1200000' }],
          totals: { expense: '566000', income: '1200000' },
        },
      });
    } else if (month === '2027-01') {
      await januaryReady;
      await route.fulfill(
        januarySuccess
          ? {
              json: {
                days: [{ date: '2027-01-01', expense: '18446744073709551614', income: '0' }],
                totals: { expense: '18446744073709551614', income: '0' },
              },
            }
          : { status: 503, json: { error: { code: 'TEMPORARY_ERROR', message: 'Chưa thể tải.' } } },
      );
    } else await route.fulfill({ json: { days: [], totals: { expense: '0', income: '0' } } });
  });
  await context.route('**/api/v1/transactions?*', (route) =>
    route.fulfill({ json: { transactions: [], nextCursor: null } }),
  );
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
  await expect(page.getByText(vi.loadingCalendar)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('calendar-loading.png'), fullPage: true });
  releaseDecember!();
  await expect(page.getByRole('grid', { name: vi.monthTitle('2026-12') })).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi.calendarDate('2026-12-09', '566000', '1200000') }),
  ).toHaveAttribute('aria-current', 'date');
  const sizes = await page.locator('.calendar-day').evaluateAll((nodes) =>
    nodes.map((node) => ({
      width: node.getBoundingClientRect().width,
      height: node.getBoundingClientRect().height,
    })),
  );
  expect(sizes.every((size) => size.width >= 44 && size.height >= 44)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('calendar-light.png'), fullPage: true });
  await page.getByRole('button', { name: vi.nextMonth }).click();
  await expect(page.getByText(vi.showingCalendar('2026-12'))).toBeVisible();
  await expect(page.getByText(vi.updatingCalendar('2027-01'))).toBeVisible();
  await expect(page.getByRole('region', { name: vi.totalsForMonth('2026-12') })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('calendar-retained.png'), fullPage: true });
  releaseJanuary!();
  await expect(page.getByText(vi.calendarLoadErrorFor('2027-01'))).toBeVisible();
  await expect(page.getByRole('region', { name: vi.totalsForMonth('2026-12') })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('calendar-error.png'), fullPage: true });
  januarySuccess = true;
  await page.getByRole('button', { name: vi.retry }).click();
  await expect(page.getByRole('grid', { name: vi.monthTitle('2027-01') })).toBeVisible();
  await expect(page.getByRole('region', { name: vi.totalsForMonth('2027-01') })).toContainText(
    '18.446.744.073.709.551.614 ₫',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('calendar-large-total.png'), fullPage: true });
  await page.getByRole('button', { name: vi.previousYear }).click();
  await expect(page.getByText(vi.noActivityInMonth)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('calendar-empty.png'), fullPage: true });
  await page.getByRole('button', { name: vi.nextYear }).click();
  await expect(page.getByRole('grid', { name: vi.monthTitle('2027-01') })).toBeVisible();
  await page.getByRole('button', { name: vi.darkTheme }).click();
  await page.screenshot({ path: testInfo.outputPath('calendar-dark.png'), fullPage: true });
  const grid = page.getByRole('grid', { name: vi.monthTitle('2027-01') });
  await grid.scrollIntoViewIfNeeded();
  const box = (await grid.boundingBox())!;
  const y = Math.max(30, Math.min(page.viewportSize()!.height - 100, box.y + 70));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: box.x + box.width - 25, y }],
  });
  for (let step = 1; step <= 5; step++)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: box.x + box.width - 25 - ((box.width - 50) * step) / 5, y: y + 2 }],
    });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(page.getByRole('grid', { name: vi.monthTitle('2027-02') })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: vi.selectedDayTitle('2027-02-09') }),
  ).toBeVisible();
});

import { mockSoloLedger } from './mock-ledger';
import { expect, test } from '@playwright/test';
import { vi } from '../src/lib/i18n/vi';
import type { CreateTransactionInput, Transaction } from '@expense-tracker/shared';

test('create form choices, exact money, retry key and late completion at each viewport', async ({
  page,
  context,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-09T01:00:00Z'));
  const wallet = { id: 'w1', name: 'Chi tiêu', color: null, icon: 'wallet', archivedAt: null };
  const category = {
    id: 'c1',
    name: 'Ăn uống',
    type: 'EXPENSE' as const,
    icon: 'utensils',
    color: null,
    sortOrder: 0,
    archivedAt: null,
  };
  const categories = [
    category,
    ...Array.from({ length: 15 }, (_, index) => ({
      ...category,
      id: `c${index + 2}`,
      name: `Danh mục ${index + 2}`,
      icon: ['car', 'coffee', 'shopping-bag'][index % 3]!,
    })),
    { ...category, id: 'salary', name: 'Lương', type: 'INCOME' as const, icon: 'banknote' },
  ];
  const rows: Transaction[] = [];
  const keys: string[] = [];
  let failSave = true,
    hold = false,
    releaseSave: (() => void) | undefined;
  let options: 'loading' | 'error' | 'empty' | 'ready' = 'loading';
  let releaseOptions!: () => void;
  const optionsReady = new Promise<void>((resolve) => {
    releaseOptions = resolve;
  });
  await mockSoloLedger(context);
  await context.route('**/api/v1/me', (route) =>
    route.fulfill({
      json: {
        id: 'user',
        name: 'An Nguyễn',
        email: 'an@example.test',
        avatarUrl: null,
        timezone: 'Pacific/Honolulu',
        createdAt: '2026-12-09T00:00:00Z',
      },
    }),
  );
  await context.route('**/api/v1/wallets', async (route) => {
    await optionsReady;
    return route.fulfill(
      options === 'error'
        ? { status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Chưa thể tải' } } }
        : {
            json: {
              wallets:
                options === 'empty'
                  ? []
                  : [
                      {
                        ...wallet,
                        currency: 'VND',
                        initialBalance: '0',
                        balance: '0',
                        sortOrder: 0,
                        createdAt: '2026-12-09T00:00:00Z',
                      },
                    ],
              total: '0',
            },
          },
    );
  });
  await context.route('**/api/v1/categories', (route) => route.fulfill({ json: { categories } }));
  await context.route('**/api/v1/stats/calendar?*', (route) => {
    const expense = rows
      .filter((row) => row.type === 'EXPENSE')
      .reduce((sum, row) => sum + BigInt(row.amount), 0n)
      .toString();
    const income = rows
      .filter((row) => row.type === 'INCOME')
      .reduce((sum, row) => sum + BigInt(row.amount), 0n)
      .toString();
    return route.fulfill({
      json: {
        days: [{ date: '2026-12-08', expense, income }],
        totals: { expense, income },
      },
    });
  });
  await context.route('**/api/v1/transactions?*', (route) =>
    route.fulfill({ json: { transactions: rows, nextCursor: null } }),
  );
  await context.route('**/api/v1/transactions', async (route) => {
    const key = route.request().headers()['idempotency-key']!;
    keys.push(key);
    if (failSave) {
      failSave = false;
      return route.abort('failed');
    }
    const input = route.request().postDataJSON() as CreateTransactionInput;
    const result: Transaction = {
      ...input,
      note: input.note ?? null,
      id: `t${rows.length}`,
      createdAt: '2026-12-09T00:00:00Z',
      updatedAt: '2026-12-09T00:00:00Z',
      deletedAt: null,
      wallet,
      category: categories.find((item) => item.id === input.categoryId)!,
    };
    rows.push(result);
    if (hold)
      await new Promise<void>((resolve) => {
        releaseSave = resolve;
      });
    return route.fulfill({ status: 201, json: result });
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
  const add = page
    .getByRole('button', { name: vi.addEntry, exact: true })
    .filter({ visible: true });
  await expect(add).toBeVisible();
  if (info.project.name === 'desktop') await page.keyboard.press('n');
  else await add.click();
  const dialog = page.getByRole('dialog', { name: vi.addEntry });
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel(vi.transactionDate)).toHaveValue('2026-12-08');
  const originalViewport = page.viewportSize()!;
  for (const width of originalViewport.width < 768 ? [390, 414, 430] : [originalViewport.width]) {
    await page.setViewportSize({ ...originalViewport, width });
    const dateBounds = await page.getByLabel(vi.transactionDate).boundingBox();
    const walletBounds = await page.getByLabel(vi.walletTab, { exact: true }).boundingBox();
    expect(dateBounds).not.toBeNull();
    expect(walletBounds).not.toBeNull();
    expect(
      await page.getByLabel(vi.transactionDate).evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return [element.parentElement!, element.closest('form')!].every((parent) => {
          const container = parent.getBoundingClientRect();
          return bounds.left >= container.left && bounds.right <= container.right;
        });
      }),
    ).toBe(true);
    if (width < 768) {
      expect(dateBounds!.y + dateBounds!.height).toBeLessThanOrEqual(walletBounds!.y);
    } else {
      expect(dateBounds!.x + dateBounds!.width).toBeLessThanOrEqual(walletBounds!.x);
    }
  }
  await page.setViewportSize(originalViewport);
  await expect(page.getByText(vi.loadingChoices)).toBeVisible();
  await page.screenshot({ path: info.outputPath('create-loading.png'), fullPage: true });
  options = 'error';
  releaseOptions();
  await expect(page.getByText(vi.choicesFailed)).toBeVisible();
  await page.screenshot({ path: info.outputPath('create-options-error.png'), fullPage: true });
  options = 'empty';
  await page.getByRole('button', { name: vi.retry, exact: true }).click();
  await expect(page.getByText(vi.noActiveWallets, { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('create-empty.png'), fullPage: true });
  await page.keyboard.press('Escape');
  await expect(add).toBeFocused();
  options = 'ready';
  await page.reload();
  await add.click();
  await expect(page.getByRole('button', { name: 'Ăn uống', exact: true })).toBeVisible();
  await expect(page.getByText(vi.choicesFailed)).toHaveCount(0);
  await expect(page.getByText(vi.loadingChoices)).toHaveCount(0);
  await page.getByLabel(vi.amount, { exact: true }).pressSequentially('9007199254740993');
  await expect(page.getByLabel(vi.amount, { exact: true })).toHaveValue('9.007.199.254.740.993');
  await page.getByRole('button', { name: 'Ăn uống', exact: true }).click();
  if (info.project.name === 'phone') {
    const body = dialog.locator('.sheet-body');
    expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true,
    );
    const bounds = (await body.boundingBox())!;
    const cdp = await context.newCDPSession(page);
    for (let swipe = 0; swipe < 8; swipe++) {
      const x = Math.round(bounds.x + bounds.width / 2);
      const y = Math.round(bounds.y + bounds.height * 0.8);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let step = 1; step <= 12; step++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: y - Math.round((bounds.height * 0.6 * step) / 12) }],
        });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await page.screenshot({ path: info.outputPath('touch-scrolled-note.png'), fullPage: false });
    await cdp.detach();
    expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(page.getByLabel(vi.note, { exact: true })).toBeInViewport();
  }
  await page.getByLabel(vi.note, { exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByLabel(vi.note, { exact: true })).toBeInViewport();
  await page.getByLabel(vi.note, { exact: true }).fill('Bữa tối ngon');
  const sizes = await page.locator('.category-choice').evaluateAll((nodes) =>
    nodes.map((node) => ({
      w: node.getBoundingClientRect().width,
      h: node.getBoundingClientRect().height,
    })),
  );
  expect(sizes.every((size) => size.w >= 44 && size.h >= 44)).toBe(true);
  await page.getByRole('button', { name: vi.saveEntry }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: vi.saveEntry })).toBeInViewport();
  await page.screenshot({ path: info.outputPath('create-light.png'), fullPage: true });
  await page.getByRole('button', { name: vi.saveEntry }).click();
  await expect(page.getByText(vi.createFailed)).toBeVisible();
  await page.getByRole('button', { name: vi.saveEntry }).click();
  await expect(dialog).toHaveCount(0);
  expect(keys[0]).toBe(keys[1]);
  expect(rows).toHaveLength(1);
  await expect(add).toBeFocused();
  await expect(page.getByRole('region', { name: vi.totalsForMonth('2026-12') })).toContainText(
    '9.007.199.254.740.993 ₫',
  );
  await page.getByRole('button', { name: vi.darkTheme }).click();
  await add.click();
  await page.getByLabel(vi.amount, { exact: true }).fill('50000');
  await page.getByRole('button', { name: vi.income, exact: true }).click();
  await page.getByRole('button', { name: 'Lương', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ăn uống', exact: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('create-dark-income.png'), fullPage: true });
  await expect(page.getByLabel(vi.amount, { exact: true })).toHaveValue('50.000');
  await expect(page.getByRole('button', { name: vi.income, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: viewport.width < 768 ? 820 : 390, height: viewport.height });
  await expect(dialog).toHaveAttribute(
    'data-slot',
    viewport.width < 768 ? 'dialog-content' : 'drawer-content',
  );
  await page.setViewportSize(viewport);
  await expect(dialog).toHaveAttribute(
    'data-slot',
    viewport.width < 768 ? 'drawer-content' : 'dialog-content',
  );
  await expect(page.getByLabel(vi.amount, { exact: true })).toHaveValue('50.000');
  await expect(page.getByRole('button', { name: 'Lương', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  hold = true;
  await page.getByRole('button', { name: vi.saveEntry }).click();
  await expect(page.getByRole('button', { name: vi.saving })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await add.click();
  await expect(page.getByLabel(vi.amount, { exact: true })).toHaveValue('');
  expect(keys[2]).not.toBe(keys[1]);
  const response = page.waitForResponse(
    (result) => result.url().endsWith('/transactions') && result.status() === 201,
  );
  releaseSave!();
  await response;
  await expect(
    page.getByRole('region', { name: vi.totalsForMonth('2026-12'), includeHidden: true }),
  ).toContainText('50.000 ₫');
  await expect(page.getByRole('button', { name: vi.saveEntry })).toBeVisible();
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

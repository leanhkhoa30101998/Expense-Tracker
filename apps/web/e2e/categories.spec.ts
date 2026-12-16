import { mockSoloLedger } from './mock-ledger';
import { expect, test, type Locator } from '@playwright/test';
import type { Category } from '@expense-tracker/shared';
import { vi } from '../src/lib/i18n/vi';

test('category editor, safe hiding and persistent keyboard, mouse and touch order', async ({
  page,
  context,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let rows: Category[] = [
    {
      id: 'c1',
      type: 'EXPENSE',
      name: 'Ăn uống',
      icon: 'utensils',
      color: null,
      sortOrder: 0,
      archivedAt: null,
    },
    {
      id: 'c2',
      type: 'EXPENSE',
      name: 'Đi lại',
      icon: 'car',
      color: '#438568',
      sortOrder: 1,
      archivedAt: null,
    },
    {
      id: 'c3',
      type: 'EXPENSE',
      name: 'Nhà cửa',
      icon: 'house',
      color: '#8064b4',
      sortOrder: 2,
      archivedAt: null,
    },
    {
      id: 'i1',
      type: 'INCOME',
      name: 'Lương',
      icon: 'banknote',
      color: null,
      sortOrder: 0,
      archivedAt: null,
    },
  ];
  let ready!: () => void;
  const loading = new Promise<void>((resolve) => {
    ready = resolve;
  });
  let fail = true,
    orderFail = true,
    orderWrites = 0;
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
  await context.route('**/api/v1/categories', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as Pick<
        Category,
        'name' | 'type' | 'icon' | 'color'
      >;
      const category = { ...body, id: 'created', sortOrder: 3, archivedAt: null };
      rows.push(category);
      return route.fulfill({ status: 201, json: category });
    }
    await loading;
    if (fail)
      return route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Chưa thể tải.' } },
      });
    return route.fulfill({
      json: {
        categories: rows
          .filter((row) => !row.archivedAt)
          .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)),
      },
    });
  });
  await context.route('**/api/v1/categories/order', async (route) => {
    orderWrites++;
    const input = route.request().postDataJSON() as { id: string; sortOrder: number }[];
    expect(input.every((item) => rows.find((row) => row.id === item.id)?.type === 'EXPENSE')).toBe(
      true,
    );
    if (orderFail)
      return route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Chưa thể lưu.' } },
      });
    rows = rows.map((row) => {
      const rank = input.find((item) => item.id === row.id);
      return rank ? { ...row, sortOrder: rank.sortOrder } : row;
    });
    return route.fulfill({ status: 204 });
  });
  await context.route(/\/api\/v1\/categories\/(?!order)[^/?]+$/, (route) => {
    const id = route.request().url().split('/').at(-1)!;
    if (route.request().method() === 'DELETE') {
      rows = rows.map((row) =>
        row.id === id ? { ...row, archivedAt: '2026-12-09T00:00:00Z' } : row,
      );
      return route.fulfill({ status: 204 });
    }
    const input = route.request().postDataJSON() as Partial<Category>;
    rows = rows.map((row) => (row.id === id ? { ...row, ...input } : row));
    return route.fulfill({ json: rows.find((row) => row.id === id) });
  });
  await page.goto('/categories');
  await expect(page.getByText(vi.loadingCategories)).toBeVisible();
  await page.screenshot({ path: info.outputPath('categories-loading.png'), fullPage: true });
  ready();
  await expect(page.getByText(vi.categoriesFailed, { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('categories-error.png'), fullPage: true });
  fail = false;
  await page.getByRole('button', { name: vi.retry }).click();
  const names = () => page.locator('.managed-category-name');
  await expect(names()).toHaveText(['Ăn uống', 'Đi lại', 'Nhà cửa']);
  const handle = page.getByRole('button', { name: vi.reorderCategory('Ăn uống') });
  async function moveDown(target: Locator) {
    await expect(target).toBeEnabled();
    await target.scrollIntoViewIfNeeded();
    await target.focus();
    await page.keyboard.press('Space');
    await expect(target).toHaveAttribute('aria-pressed', 'true');
    // KeyboardSensor installs its document listener on the next task; allow layout measurements to settle.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await page.keyboard.press('ArrowDown');
    await expect
      .poll(() =>
        target
          .locator('..')
          .evaluate((node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).m42),
      )
      .toBeGreaterThan(20);
    await page.keyboard.press('Space');
  }
  await moveDown(handle);
  await expect(page.getByText(vi.orderFailed)).toBeVisible();
  await expect(names()).toHaveText(['Ăn uống', 'Đi lại', 'Nhà cửa']);
  orderFail = false;
  await moveDown(handle);
  await expect(names()).toHaveText(['Đi lại', 'Ăn uống', 'Nhà cửa']);
  await page.reload();
  await expect(names()).toHaveText(['Đi lại', 'Ăn uống', 'Nhà cửa']);
  const first = page.getByRole('button', { name: vi.reorderCategory('Đi lại') }),
    target = page.getByRole('button', { name: vi.reorderCategory('Nhà cửa') });
  await target.scrollIntoViewIfNeeded();
  await first.scrollIntoViewIfNeeded();
  let start = (await first.boundingBox())!,
    end = (await target.boundingBox())!;
  await page.mouse.move(start.x + 22, start.y + 22);
  await page.mouse.down();
  await page.mouse.move(start.x + 22, start.y + 30);
  await page.mouse.move(end.x + 22, end.y + 22, { steps: 12 });
  await page.mouse.up();
  await expect(names()).toHaveText(['Ăn uống', 'Nhà cửa', 'Đi lại']);
  if (info.project.name !== 'desktop') {
    const from = page.getByRole('button', { name: vi.reorderCategory('Ăn uống') }),
      to = page.getByRole('button', { name: vi.reorderCategory('Nhà cửa') });
    await to.scrollIntoViewIfNeeded();
    await from.scrollIntoViewIfNeeded();
    start = (await from.boundingBox())!;
    end = (await to.boundingBox())!;
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: start.x + 22, y: start.y + 22 }],
    });
    await page.waitForTimeout(220);
    for (let step = 1; step <= 8; step++)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: start.x + 22, y: start.y + 22 + ((end.y - start.y) * step) / 8 }],
      });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await expect(names()).toHaveText(['Nhà cửa', 'Ăn uống', 'Đi lại']);
  }
  expect(orderWrites).toBeGreaterThanOrEqual(3);
  await page.screenshot({ path: info.outputPath('categories-light.png'), fullPage: true });
  await page.getByRole('button', { name: vi.addCategory, exact: true }).click();
  await page.getByLabel(vi.categoryName).fill('Cà phê sách');
  await page.getByRole('button', { name: 'Cà phê', exact: true }).click();
  await page.getByRole('button', { name: 'Xanh lá', exact: true }).click();
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: viewport.width < 768 ? 820 : 390, height: viewport.height });
  await expect(page.getByLabel(vi.categoryName)).toHaveValue('Cà phê sách');
  await page.setViewportSize(viewport);
  await expect(page.getByLabel(vi.categoryName)).toHaveValue('Cà phê sách');
  await page.screenshot({ path: info.outputPath('category-form.png'), fullPage: true });
  await page.getByRole('button', { name: vi.saveCategory }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(names()).toContainText(['Cà phê sách']);
  await page.getByRole('button', { name: vi.editCategoryLabel('Cà phê sách') }).click();
  await page.getByLabel(vi.categoryName).fill('Cà phê cuối tuần');
  await page.getByRole('button', { name: vi.saveCategory }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(names()).toContainText(['Cà phê cuối tuần']);
  await page.getByRole('button', { name: vi.hideCategoryLabel('Cà phê cuối tuần') }).click();
  await expect(page.getByRole('button', { name: vi.cancel, exact: true })).toBeFocused();
  await page.screenshot({ path: info.outputPath('category-hide.png'), fullPage: true });
  await page.getByRole('button', { name: vi.hideCategory, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: vi.categoriesIntroduction })).toBeFocused();
  expect(rows.find((row) => row.id === 'created')?.archivedAt).not.toBeNull();
  await page.getByRole('button', { name: vi.income, exact: true }).click();
  await expect(names()).toHaveText(['Lương']);
  await page.getByRole('button', { name: vi.darkTheme }).click();
  await page.screenshot({ path: info.outputPath('categories-dark.png'), fullPage: true });
  rows = rows.filter((row) => row.type !== 'INCOME');
  await page.reload();
  await page.getByRole('button', { name: vi.income, exact: true }).click();
  await expect(page.getByText(vi.emptyCategories, { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('categories-empty.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

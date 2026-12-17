import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { categoriesResponseSchema, walletsResponseSchema } from '@expense-tracker/shared';
import { devLogin, testApiUrl } from './auth-fixture';

test('finds notes from Journal across dates and shows empty results', async ({ page, context }) => {
  await expect
    .poll(
      async () => {
        const response = await context.request.get(`${testApiUrl}/health`).catch(() => undefined);
        return response?.ok();
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  await devLogin(context, `search-${randomUUID()}@example.test`);
  const walletResponse = await context.request.get(`${testApiUrl}/wallets`);
  const categoryResponse = await context.request.get(`${testApiUrl}/categories?type=EXPENSE`);
  const { wallets } = walletsResponseSchema.parse(await walletResponse.json());
  const { categories } = categoriesResponseSchema.parse(await categoryResponse.json());
  const create = async (occurredOn: string, note: string) => {
    const response = await context.request.post(`${testApiUrl}/transactions`, {
      headers: {
        Origin: 'http://127.0.0.1:5173',
        'X-Client': 'web',
        'Idempotency-Key': randomUUID(),
      },
      data: {
        walletId: wallets[0]!.id,
        categoryId: categories[0]!.id,
        type: 'EXPENSE',
        occurredOn,
        amount: '42000',
        note,
      },
    });
    expect(response.status()).toBe(201);
  };
  await create('2026-12-10', 'Cà phê sáng cùng bạn');
  await create('2026-12-11', 'Mua cà phê mang về');
  await create('2026-12-12', 'Mua vé tàu');

  await page.goto('/');
  await page.getByRole('link', { name: 'Tìm ghi chú' }).click();
  await expect(page.getByRole('heading', { name: 'Tìm ghi chú giao dịch' })).toBeVisible();
  const query = page.getByLabel('Nội dung ghi chú');
  await query.fill('CÀ PHÊ');
  const submit = page.getByRole('button', { name: 'Tìm kiếm', exact: true });
  await submit.click();
  await expect(page.getByText('Cà phê sáng cùng bạn', { exact: true })).toBeVisible();
  await expect(page.getByText('Mua cà phê mang về', { exact: true })).toBeVisible();
  await expect(page.getByText('Mua vé tàu', { exact: true })).toHaveCount(0);
  expect(new URL(page.url()).search).toBe('');

  await query.fill('không có ghi chú nào trùng');
  await submit.click();
  await expect(page.getByText('Không tìm thấy giao dịch', { exact: true })).toBeVisible();
  await expect(page.getByText('Mua cà phê mang về', { exact: true })).toHaveCount(0);
});

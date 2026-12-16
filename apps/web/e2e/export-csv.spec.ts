import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { categoriesResponseSchema, walletsResponseSchema } from '@expense-tracker/shared';
import { devLogin, testApiUrl } from './auth-fixture';

test('downloads the selected dates as UTF-8 CSV with exact VND values', async ({
  page,
  context,
}) => {
  await expect
    .poll(
      async () => {
        const response = await context.request.get(`${testApiUrl}/health`).catch(() => undefined);
        return response?.ok();
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  await devLogin(context, `csv-${randomUUID()}@example.test`);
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
        amount: '9007199254740993',
        note,
      },
    });
    expect(response.status()).toBe(201);
  };
  await create('2026-12-10', '=Kiểm tra "ghi chú", có dấu');
  await create('2026-12-11', 'Ngoài khoảng ngày');

  await page.goto('/settings');
  const csvSection = page.getByRole('region', { name: 'Xuất giao dịch CSV' });
  await csvSection.getByLabel('Từ ngày', { exact: true }).fill('2026-12-10');
  await csvSection.getByLabel('Đến ngày', { exact: true }).fill('2026-12-10');
  const pending = page.waitForEvent('download');
  await csvSection.getByRole('button', { name: 'Tải tệp CSV', exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('giao-dich-2026-12-10-2026-12-10.csv');
  const bytes = await readFile(await download.path());
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const csv = bytes.toString('utf8');
  expect(csv).toContain('"9007199254740993"');
  expect(csv).toContain(`"'=Kiểm tra ""ghi chú"", có dấu"`);
  expect(csv).not.toContain('Ngoài khoảng ngày');
});

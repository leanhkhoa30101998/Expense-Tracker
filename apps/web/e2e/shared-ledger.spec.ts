import { randomUUID } from 'node:crypto';
import { expect, test, type BrowserContext } from '@playwright/test';
import { testApiUrl } from './auth-fixture';

const webUrl = 'http://127.0.0.1:5173';
const webHeaders = { Origin: webUrl, 'X-Client': 'web' };

function todayInLedgerTimezone() {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts();
  return ['year', 'month', 'day']
    .map((type) => parts.find((part) => part.type === type)?.value)
    .join('-');
}

async function getLedger(context: BrowserContext) {
  const response = await context.request.get(`${testApiUrl}/ledger`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as { id: string; members: { userId: string }[] };
}

async function seedAccount(context: BrowserContext, name: string) {
  const email = `ledger-${randomUUID()}@example.test`;
  const login = await context.request.post(`${testApiUrl}/auth/dev-login`, {
    headers: webHeaders,
    data: { email, name },
  });
  expect(login.ok()).toBeTruthy();
  const { user } = (await login.json()) as { user: { id: string } };
  const ledger = await getLedger(context);
  const [walletResponse, categoryResponse] = await Promise.all([
    context.request.get(`${testApiUrl}/wallets`),
    context.request.get(`${testApiUrl}/categories?type=EXPENSE`),
  ]);
  expect(walletResponse.ok()).toBeTruthy();
  expect(categoryResponse.ok()).toBeTruthy();
  const { wallets } = (await walletResponse.json()) as { wallets: { id: string }[] };
  const { categories } = (await categoryResponse.json()) as { categories: { id: string }[] };
  const note = `Lịch sử của ${name}`;
  const expense = await context.request.post(`${testApiUrl}/transactions`, {
    headers: { ...webHeaders, 'X-Ledger-Id': ledger.id, 'Idempotency-Key': randomUUID() },
    data: {
      note,
      walletId: wallets[0]!.id,
      categoryId: categories[0]!.id,
      type: 'EXPENSE',
      occurredOn: todayInLedgerTimezone(),
      amount: '45000',
    },
  });
  expect(expense.status()).toBe(201);
  return { name, email, note, id: user.id, walletId: wallets[0]!.id };
}

async function activeWalletIds(context: BrowserContext) {
  const response = await context.request.get(`${testApiUrl}/wallets`);
  expect(response.ok()).toBeTruthy();
  const { wallets } = (await response.json()) as { wallets: { id: string }[] };
  return wallets.map(({ id }) => id).sort();
}

async function activeCategoryLabels(context: BrowserContext) {
  const response = await context.request.get(`${testApiUrl}/categories`);
  expect(response.ok()).toBeTruthy();
  const { categories } = (await response.json()) as {
    categories: { type: string; name: string }[];
  };
  return categories.map(({ type, name }) => `${type}:${name}`).sort();
}

test('shares historical notes with four members, filters authors and handles departure', async ({
  page,
  browser,
}) => {
  test.setTimeout(75_000);
  await expect
    .poll(
      async () => {
        try {
          return (await page.request.get(`${testApiUrl}/health`)).ok();
        } catch {
          return false;
        }
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  const host = await seedAccount(page.context(), 'An');
  const hostLedgerId = (await getLedger(page.context())).id;
  const defaultCategories = await activeCategoryLabels(page.context());
  expect(defaultCategories.length).toBeGreaterThan(0);
  const guestContexts: BrowserContext[] = [];
  const guests = [];

  try {
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Thành viên trong sổ' })).toBeVisible();
    for (const [index, name] of ['Bình', 'Chi', 'Dũng'].entries()) {
      const context = await browser.newContext({ baseURL: webUrl, viewport: page.viewportSize() });
      guestContexts.push(context);
      const guest = await seedAccount(context, name);
      const guestPage = await context.newPage();
      guests.push({ ...guest, page: guestPage });

      const emailField = page.getByRole('textbox', { name: 'Email người được mời' });
      await emailField.fill(guest.email);
      const response = page.waitForResponse(
        (result) =>
          result.request().method() === 'POST' && result.url().endsWith('/ledger/invitations'),
        { timeout: 12_000 },
      );
      await emailField.press('Enter');
      const invitation = await response;
      expect(invitation.status()).toBe(201);
      const { token } = (await invitation.json()) as { token: string };
      const link = page.getByRole('textbox', { name: 'Liên kết lời mời' });
      await expect(link).toHaveValue(`${webUrl}/invitations/accept#${token}`);

      if (index === 0) await context.clearCookies();
      await guestPage.goto(await link.inputValue());
      if (index === 0) {
        await expect(
          guestPage.getByText('Đăng nhập bằng tài khoản nhận lời mời để tiếp tục.'),
        ).toBeVisible();
        expect(new URL(guestPage.url()).hash).toBe(`#${token}`);
        const login = await context.request.post(`${testApiUrl}/auth/dev-login`, {
          headers: webHeaders,
          data: { email: guest.email, name },
        });
        expect(login.ok()).toBeTruthy();
        await guestPage.reload();
      }
      await guestPage.getByRole('button', { name: 'Chấp nhận lời mời' }).click();
      await expect(guestPage.getByText(host.note, { exact: true })).toBeVisible();
      await expect(guestPage.getByText(guest.note, { exact: true })).toBeVisible();
      expect(new URL(guestPage.url()).hash).toBe('');
      expect((await getLedger(context)).id).toBe(hostLedgerId);
      expect((await getLedger(page.context())).members).toHaveLength(index + 2);
      expect(await activeCategoryLabels(context)).toEqual(defaultCategories);
      expect(await activeCategoryLabels(page.context())).toEqual(defaultCategories);
    }

    const selected = guests[1]!;
    await page.goto('/');
    await expect(page.getByText(selected.note, { exact: true })).toBeVisible();
    await page.getByRole('combobox', { name: 'Người ghi' }).selectOption(selected.id);
    await expect(page.getByText(selected.note, { exact: true })).toBeVisible();
    await expect(page.getByText(host.note, { exact: true })).toHaveCount(0);

    const editedNote = `${selected.note} do An chỉnh sửa`;
    await page.getByRole('button', { name: new RegExp(selected.note) }).click();
    const editor = page.getByRole('dialog');
    await editor.getByRole('textbox', { name: 'Ghi chú' }).fill(editedNote);
    await editor.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await expect(page.getByText(editedNote, { exact: true })).toBeVisible();

    await selected.page.goto('/settings');
    await selected.page.getByRole('button', { name: 'Rời sổ', exact: true }).click();
    await selected.page.getByRole('button', { name: 'Xác nhận rời sổ' }).click();
    await expect(selected.page.getByRole('button', { name: 'Rời sổ', exact: true })).toHaveCount(0);
    await selected.page.goto('/');
    await expect(selected.page.getByText(editedNote, { exact: true })).toBeVisible();
    await expect(selected.page.getByText(host.note, { exact: true })).toHaveCount(0);

    await page.reload();
    await expect(page.getByText(host.note, { exact: true })).toBeVisible();
    await expect(page.getByText(editedNote, { exact: true })).toHaveCount(0);
    expect((await getLedger(page.context())).members).toHaveLength(3);

    const removed = guests[0]!;
    await page.goto('/settings');
    await page.getByRole('button', { name: `Mời ${removed.name} rời sổ`, exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await expect(
      page.getByRole('button', { name: `Mời ${removed.name} rời sổ`, exact: true }),
    ).toHaveCount(0);
    expect((await getLedger(page.context())).members).toHaveLength(2);
    await removed.page.goto('/');
    await expect(removed.page.getByText(removed.note, { exact: true })).toBeVisible();
    await expect(removed.page.getByText(host.note, { exact: true })).toHaveCount(0);
    expect(await activeWalletIds(page.context())).toEqual(
      [host.walletId, guests[2]!.walletId].sort(),
    );
    expect(await activeWalletIds(removed.page.context())).toEqual([removed.walletId]);
    expect(await activeWalletIds(selected.page.context())).toEqual([selected.walletId]);
    expect(await activeCategoryLabels(page.context())).toEqual(defaultCategories);
    expect(await activeCategoryLabels(removed.page.context())).toEqual(defaultCategories);
    expect(await activeCategoryLabels(selected.page.context())).toEqual(defaultCategories);

    await selected.page.goto('/wallets');
    const hideWallet = selected.page.getByRole('button', { name: 'Ẩn ví Chi tiêu', exact: true });
    await hideWallet.click();
    await selected.page
      .getByRole('dialog')
      .getByRole('button', { name: 'Ẩn ví', exact: true })
      .click();
    await expect(hideWallet).toHaveCount(0);
    await selected.page.getByRole('button', { name: 'Xem ví đã ẩn' }).click();
    await selected.page.getByRole('button', { name: 'Khôi phục ví Chi tiêu' }).click();
    await expect(hideWallet).toBeVisible();
    const activeList = await selected.page.locator('.wallet-list').boundingBox();
    const archivedPanel = await selected.page
      .getByRole('region', { name: 'Ví đã ẩn' })
      .boundingBox();
    expect(archivedPanel!.y - (activeList!.y + activeList!.height)).toBeGreaterThanOrEqual(16);
    expect(
      await selected.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBe(true);
  } finally {
    await Promise.all(guestContexts.map((context) => context.close()));
  }
});

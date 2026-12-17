import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { vi } from '../src/lib/i18n/vi';
import { devLogin, testApiUrl } from './auth-fixture';

test('keeps the phone entry sheet and save action inside the keyboard viewport', async ({
  context,
  page,
}, info) => {
  test.skip(info.project.name !== 'phone', 'Mobile drawer only');
  await expect
    .poll(async () => (await context.request.get(`${testApiUrl}/health`).catch(() => null))?.ok())
    .toBe(true);
  await devLogin(context, `keyboard-${randomUUID()}@example.test`);
  await page.goto('/');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page
    .getByRole('button', { name: vi.addEntry, exact: true })
    .filter({ visible: true })
    .click();

  const dialog = page.getByRole('dialog', { name: vi.addEntry });
  const amount = dialog.getByLabel(vi.amount, { exact: true });
  const note = dialog.getByLabel(vi.note, { exact: true });
  const save = dialog.getByRole('button', { name: vi.saveEntry, exact: true });

  async function setViewport(height: number, offsetTop: number, event: 'scroll' | 'resize') {
    await page.evaluate(
      ({ height, offsetTop, event }) => {
        const viewport = window.visualViewport!;
        Object.defineProperties(viewport, {
          height: { configurable: true, value: height },
          offsetTop: { configurable: true, value: offsetTop },
        });
        viewport.dispatchEvent(new Event(event));
      },
      { height, offsetTop, event },
    );
  }

  async function expectFitted(top: number, height: number) {
    const box = await dialog.boundingBox();
    const action = await save.boundingBox();
    expect(box).not.toBeNull();
    expect(action).not.toBeNull();
    expect(box!.x).toBeCloseTo(0, 0);
    expect(box!.width).toBeCloseTo(390, 0);
    expect(box!.y).toBeGreaterThanOrEqual(top);
    expect(box!.y + box!.height).toBeCloseTo(top + height, 0);
    expect(action!.y).toBeGreaterThan(top);
    expect(action!.y + action!.height).toBeLessThanOrEqual(top + height);
  }

  await expect(amount).toHaveCSS('font-size', '24px');
  await amount.click();
  await setViewport(400, 0, 'resize');
  await expectFitted(0, 400);
  await amount.pressSequentially('20000');
  await expect(amount).toHaveValue('20.000');
  await dialog.getByRole('button', { name: 'Ăn uống', exact: true }).click();

  await expect(note).toHaveCSS('font-size', '16px');
  await note.fill('Ghi chú khi bàn phím đang mở');
  await setViewport(370, 28, 'resize');
  await setViewport(370, 54, 'scroll');
  await expectFitted(54, 370);

  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/transactions') && response.request().method() === 'POST',
  );
  await save.click();
  expect((await saved).status()).toBe(201);
  await expect(dialog).toHaveCount(0);
});

import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { vi } from '../src/lib/i18n/vi';
import { devLogin, testApiUrl } from './auth-fixture';

for (const { width, height, keyboardHeight } of [
  { width: 414, height: 896, keyboardHeight: 390 },
  { width: 320, height: 568, keyboardHeight: 260 },
]) {
  test(`keeps the entry sheet and save action inside the keyboard viewport at ${width}px`, async ({
    context,
    page,
  }, info) => {
    test.skip(info.project.name !== 'phone', 'Mobile drawer only');
    await expect
      .poll(async () => (await context.request.get(`${testApiUrl}/health`).catch(() => null))?.ok())
      .toBe(true);
    await devLogin(context, `keyboard-${randomUUID()}@example.test`);
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const calendar = page.locator('.calendar-grid');
    await expect(calendar).toBeVisible();
    expect(await calendar.evaluate((grid) => grid.scrollWidth)).toBeLessThanOrEqual(
      await calendar.evaluate((grid) => grid.clientWidth),
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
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
      expect(box!.width).toBeCloseTo(width, 0);
      expect(box!.y).toBeGreaterThanOrEqual(top);
      expect(box!.y + box!.height).toBeCloseTo(top + height, 0);
      const fields = await dialog.locator('fieldset').boundingBox();
      expect(fields!.y + fields!.height).toBeLessThanOrEqual(action!.y);
      expect(action!.y).toBeGreaterThan(top);
      expect(action!.y + action!.height).toBeLessThanOrEqual(top + height);
    }

    await expect(amount).toHaveCSS('font-size', '24px');
    await amount.click();
    await setViewport(keyboardHeight, 0, 'resize');
    await expectFitted(0, keyboardHeight);
    await amount.pressSequentially('20000');
    await expect(amount).toHaveValue('20.000');
    await dialog.getByRole('button', { name: 'Ăn uống', exact: true }).click();

    await expect(note).toHaveCSS('font-size', '16px');
    await note.fill('Ghi chú khi bàn phím đang mở');
    await setViewport(keyboardHeight - 18, 28, 'resize');
    await setViewport(keyboardHeight - 18, 54, 'scroll');
    await expectFitted(54, keyboardHeight - 18);
    const noteBox = (await note.boundingBox())!;
    const fieldBox = (await dialog.locator('fieldset').boundingBox())!;
    expect(noteBox.y).toBeGreaterThanOrEqual(fieldBox.y);
    expect(noteBox.y + noteBox.height).toBeLessThanOrEqual(fieldBox.y + fieldBox.height);

    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/transactions') && response.request().method() === 'POST',
    );
    await save.click();
    expect((await saved).status()).toBe(201);
    await expect(dialog).toHaveCount(0);
  });
}

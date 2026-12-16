import type { BrowserContext } from '@playwright/test';

export async function mockSoloLedger(context: BrowserContext, userId = 'user') {
  await context.route('**/api/v1/ledger', (route) =>
    route.fulfill({
      json: {
        id: 'test-ledger',
        viewerId: userId,
        requiresWriteScope: false,
        members: [{ userId, name: 'An Nguyễn', joinedAt: '2026-12-08T00:00:00Z' }],
      },
    }),
  );
}

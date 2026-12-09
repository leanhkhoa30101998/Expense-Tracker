import type { BrowserContext } from '@playwright/test';
export const testApiUrl = 'http://127.0.0.1:3001/api/v1';
export async function devLogin(context: BrowserContext, email = 'ui-smoke@example.test') {
  const response = await context.request.post(`${testApiUrl}/auth/dev-login`, {
    headers: { Origin: 'http://127.0.0.1:5173', 'X-Client': 'web' },
    data: { email, name: 'An Nguyễn' },
  });
  if (!response.ok()) throw new Error(`Development login failed: HTTP ${response.status()}.`);
}

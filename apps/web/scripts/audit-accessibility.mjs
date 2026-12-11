import { startFlow, desktopConfig } from 'lighthouse';
import { chromium } from '@playwright/test';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';

// Lighthouse's bundled Puppeteer adapter keeps one temporary browser profile/session.
// Only a redacted audit summary is saved; cookies, tokens and raw flow artifacts are not exported.
const require = createRequire(import.meta.url),
  lhRequire = createRequire(require.resolve('lighthouse/package.json'));
const { default: puppeteer } = await import(
  pathToFileURL(lhRequire.resolve('puppeteer-core')).href
);
const label = process.argv[2] ?? 'final';
if (!/^[a-z0-9-]+$/.test(label)) throw new Error('Use a simple audit label.');
const origin = process.env.A11Y_WEB_ORIGIN ?? 'http://127.0.0.1:5173';
if (!['127.0.0.1', 'localhost'].includes(new URL(origin).hostname))
  throw new Error('This synthetic audit is local-only.');
const browser = await puppeteer.launch({
  executablePath: chromium.executablePath(),
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const results = [];
const directory = new URL('../node_modules/a11y/', import.meta.url);
await mkdir(directory, { recursive: true });
async function saveSummary() {
  await writeFile(
    new URL(`${label}.json`, directory),
    JSON.stringify(
      { tool: 'Lighthouse 13.8.0 snapshot accessibility', storageReset: false, results },
      null,
      2,
    ) + '\n',
  );
}
try {
  const page = await browser.newPage();
  await page.goto(`${origin}/login`);
  await page.waitForSelector('h1');
  await page.evaluate(async () => {
    const api = 'http://127.0.0.1:3001/api/v1';
    async function request(path, method = 'GET', body) {
      const response = await globalThis.fetch(api + path, {
        method,
        credentials: 'include',
        headers: {
          'X-Client': 'web',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(method === 'POST' && path === '/transactions'
            ? { 'Idempotency-Key': globalThis.crypto.randomUUID() }
            : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) throw new Error(`Audit setup failed: HTTP ${response.status}`);
      return response.status === 204 ? undefined : response.json();
    }
    await request('/auth/dev-login', 'POST', {
      email: `a11y-${globalThis.crypto.randomUUID()}@example.test`,
      name: 'Kiểm thử truy cập',
    });
    const wallets = await request('/wallets'),
      categories = await request('/categories');
    const source = wallets.wallets[0],
      expense = categories.categories.filter((item) => item.type === 'EXPENSE'),
      income = categories.categories.find((item) => item.type === 'INCOME');
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    await request('/wallets', 'POST', {
      name: 'Tiết kiệm',
      currency: 'VND',
      initialBalance: '1000000',
      color: '#438568',
      icon: 'piggy-bank',
    });
    for (const [category, amount, type] of [
      [expense[0], '315000', 'EXPENSE'],
      [expense[1], '400000', 'EXPENSE'],
      [income, '500000', 'INCOME'],
    ])
      await request('/transactions', 'POST', {
        walletId: source.id,
        categoryId: category.id,
        type,
        amount,
        occurredOn: today,
        note: 'Dữ liệu kiểm thử truy cập',
      });
    await request(`/categories/${expense[1].id}`, 'DELETE');
  });
  for (const viewport of [
    { name: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true },
    { name: 'desktop', width: 1440, height: 900, isMobile: false, hasTouch: false },
  ]) {
    await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
    for (const theme of ['light', 'dark'])
      for (const route of ['/login', '/', '/wallets', '/reports', '/categories', '/settings']) {
        await page.goto(origin + route);
        await page.waitForSelector('h1');
        try {
          await page.waitForFunction(
            (currentRoute) => {
              const document = globalThis.document;
              if (currentRoute === '/login')
                return (
                  Boolean(document.querySelector('.login-action')) &&
                  !document.querySelector('.login-action .animate-spin')
                );
              const main = document.querySelector('.app-shell main');
              if (!main || main.querySelector('[role="alert"], [aria-busy="true"], .animate-spin'))
                return false;
              const has = (selector) => Boolean(main.querySelector(selector));
              switch (currentRoute) {
                case '/':
                  return (
                    has('[role="grid"] .calendar-day') &&
                    has('.transaction-row') &&
                    (globalThis.innerWidth < 1280 || has('.overview-wallet-total'))
                  );
                case '/wallets':
                  return has('.wallets-total strong') && has('.wallet-card');
                case '/reports': {
                  const count = globalThis.innerWidth >= 1280 ? 2 : 1;
                  return (
                    main.querySelectorAll('.report-table tbody tr').length > 0 &&
                    main.querySelectorAll('.report-table').length === count &&
                    main.querySelectorAll('.report-chart-container svg').length >= count
                  );
                }
                case '/categories':
                  return has('.managed-category-name');
                case '/settings':
                  return Boolean(
                    main.querySelector('.settings-profile p')?.textContent?.includes('@'),
                  );
                default:
                  return false;
              }
            },
            { timeout: 15000 },
            route,
          );
        } catch {
          throw new Error(`Audit content not ready: ${viewport.name} ${theme} ${route}.`);
        }
        await page.evaluate((desired) => {
          const app = globalThis.document.querySelector('.app-theme');
          if (app && app.classList.contains('dark') !== (desired === 'dark'))
            globalThis.document.querySelector('.header-actions button[aria-label]')?.click();
        }, theme);
        await page.waitForFunction(
          (desired) =>
            globalThis.document.querySelector('.app-theme')?.classList.contains('dark') ===
            (desired === 'dark'),
          {},
          theme,
        );
        await page.evaluate(async () => {
          await globalThis.document.fonts.ready;
          await new Promise((resolve) =>
            globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve)),
          );
        });
        const flow = await startFlow(page, {
          name: `${viewport.name} ${theme} ${route}`,
          ...(viewport.isMobile ? {} : { config: desktopConfig }),
          flags: {
            onlyCategories: ['accessibility'],
            screenEmulation: { disabled: true },
            disableStorageReset: true,
          },
        });
        await flow.snapshot();
        const output = await flow.createFlowResult(),
          lhr = output.steps[0].lhr;
        const failures = Object.values(lhr.audits)
          .filter((audit) => audit.score === 0)
          .map((audit) => ({
            id: audit.id,
            title: audit.title,
            details: audit.details?.items?.map((item) => ({
              selector: item.node?.selector,
              explanation: item.node?.explanation,
              related: item.relatedData?.map((value) => ({
                selector: value.node?.selector,
                explanation: value.node?.explanation,
              })),
            })),
          }));
        const result = {
          route,
          viewport: viewport.name,
          theme,
          score: Math.round((lhr.categories.accessibility.score ?? 0) * 100),
          failures,
        };
        results.push(result);
        await saveSummary();
        console.log(JSON.stringify(result));
      }
  }
} finally {
  await browser.close();
}
await saveSummary();
if (
  label !== 'baseline' &&
  results.some((result) => result.score < 90 || result.failures.length > 0)
)
  process.exitCode = 1;

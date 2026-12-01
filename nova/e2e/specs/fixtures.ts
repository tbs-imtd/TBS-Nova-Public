import { test as base, expect } from '@playwright/test';
import type { BrowserContext } from '@playwright/test';
import localUser from '../config';
import { bootstrapAuthenticatedPage } from '../setup/authenticate';
import path from 'path';

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3080';
const storageStatePath = path.resolve(process.cwd(), 'e2e/storageState.json');

export const test = base.extend<object, { authenticatedContext: BrowserContext }>({
  authenticatedContext: [
    async ({ browser }, use, workerInfo) => {
      const context = await browser.newContext({
        storageState: workerInfo.project.use.storageState ?? storageStatePath,
      });
      const page = await context.newPage();
      await page.goto(`${baseURL}/c/new`, { timeout: 15_000 });
      if (new URL(page.url()).pathname === '/login') {
        await bootstrapAuthenticatedPage(page, baseURL, localUser);
      }
      await page.close();

      await use(context);
      await context.close();
    },
    { scope: 'worker' },
  ],
  page: async ({ authenticatedContext }, runPage) => {
    // The authenticated context is shared; each test chooses its own language.
    // Start in English so a preceding French test cannot change later selectors.
    await authenticatedContext.addCookies([{ name: 'lang', value: 'en', url: baseURL }]);
    const page = await authenticatedContext.newPage();
    await runPage(page);
    await page.close();
  },
});

export { expect };

import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

export const runAxe = async (page: Page, include?: string) => {
  const builder = new AxeBuilder({ page });
  const results = include ? await builder.include(include).analyze() : await builder.analyze();
  expect(results.violations).toEqual([]);
};

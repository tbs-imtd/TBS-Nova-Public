import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';

const openDataControls = async (page: Page) => {
  await page.goto('http://localhost:3080/', { timeout: 5000 });
  await page.getByTestId('nav-user').click();
  await page.getByText('Settings').click();
  await page.getByRole('tab', { name: 'Data controls' }).click();
};

test.describe('Key suite', () => {
  test('Data controls exposes revoke keys action', async ({ page }) => {
    await openDataControls(page);

    await expect(page.getByRole('button', { name: 'Revoke' })).toBeVisible();
  });

  test('Revoke keys confirmation opens and can be dismissed from Settings', async ({ page }) => {
    await openDataControls(page);

    await page.getByRole('button', { name: 'Revoke' }).click();
    await expect(page.getByText('Revoke Keys')).toBeVisible();
    await expect(page.getByText('Are you sure you want to revoke all keys?')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByText('Revoke Keys')).toHaveCount(0);
  });
});

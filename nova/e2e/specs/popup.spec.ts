import { expect, test } from './fixtures';

test.describe('Controls suite', () => {
  test('Controls panel shows the main Nova tools', async ({ page }) => {
    await page.goto('http://localhost:3080/', { timeout: 5000 });

    await expect(page.getByRole('navigation', { name: 'Controls' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Agent Builder' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Prompts' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Memories' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Attach Knowledge Bases' })).toBeVisible();
  });
});

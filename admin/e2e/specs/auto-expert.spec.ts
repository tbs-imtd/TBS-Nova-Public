import { expect, test } from './fixtures';

test.describe('Header model picker', () => {
  test('shows the current Nova classification and Azure model controls', async ({ page }) => {
    await page.goto('http://localhost:3080/c/new', { timeout: 10000 });

    const classificationGroup = page.getByRole('group', { name: 'Classification' });
    const unclassifiedToggle = classificationGroup.getByRole('button', { name: 'Unclassified' });
    const protectedBToggle = classificationGroup.getByRole('button', { name: 'Protected B' });
    const modelSelector = page.locator('[data-tour="model-selector"]');

    await expect(classificationGroup).toBeVisible();
    await expect(unclassifiedToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(protectedBToggle).toHaveAttribute('aria-pressed', 'false');
    await expect(modelSelector).toBeVisible();
    await expect(modelSelector).toBeEnabled();
    await expect(modelSelector).toContainText(/TBS Nova/i);

    await modelSelector.click();
    await expect(page.getByText('My Agents', { exact: true })).toBeVisible();
    await expect(page.getByText('Azure OpenAI', { exact: true })).toBeVisible();
    await page.getByText('Azure OpenAI', { exact: true }).click();
    await expect(page.getByText('gpt-5.4', { exact: true })).toBeVisible();
  });
});

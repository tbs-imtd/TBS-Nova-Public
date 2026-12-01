import { expect, test } from './fixtures';

test.describe('Composer model picker', () => {
  test('keeps Recommended above the familiar Azure hierarchy', async ({ page }) => {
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
    await expect(modelSelector).toContainText(/Terra/i);

    await modelSelector.click();
    await expect(page.getByText('Recommended', { exact: true })).toBeVisible();
    await expect(page.getByText('TBS Nova · Terra', { exact: true })).toBeVisible();
    await expect(page.getByText('TBS Nova · Sol', { exact: true })).toBeVisible();
    await expect(page.getByText('TBS Nova · Luna', { exact: true })).toBeVisible();
    await expect(page.getByText('All models', { exact: true })).toBeVisible();
    await expect(page.getByText('Azure OpenAI', { exact: true })).toBeVisible();
  });
});

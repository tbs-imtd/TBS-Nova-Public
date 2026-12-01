import type { Page, Response } from '@playwright/test';

import { expect, test } from './fixtures';

const initialUrl = 'http://localhost:3080/c/new';
const navigationTimeout = 10_000;
const generationTimeout = 60_000;
const knowledgeBaseName = 'Collective Agreements';
const question = "What's the latest annual pay rate for it03 step 2";
const expectedSourceUrl =
  'https://www.canada.ca/en/treasury-board-secretariat/topics/pay/collective-agreements/it.html';

const waitForServerStream = async (response: Response) => {
  const endpointCheck = response.url().includes('/api/agents');
  return endpointCheck && response.status() === 200;
};

const waitForConversationUrl = async (page: Page) => {
  await expect(page).toHaveURL(/\/c\/[0-9a-fA-F-]+$/, { timeout: generationTimeout });
};

const waitForGenerationToFinish = async (page: Page) => {
  await expect(page.getByRole('button', { name: 'Regenerate' })).toBeVisible({
    timeout: generationTimeout,
  });
};

test.describe('Knowledge base suite', () => {
  test('Collective agreements RAG shows the pay answer with its source link', async ({ page }) => {
    test.setTimeout(120_000);

    await page.goto(initialUrl, { timeout: navigationTimeout });

    const input = page.getByTestId('text-input');
    await expect(input).toBeVisible();

    await page.getByRole('button', { name: 'Attach Knowledge Bases' }).click();

    const knowledgeBaseCheckbox = page.getByRole('checkbox', { name: knowledgeBaseName });
    await expect(knowledgeBaseCheckbox).toBeVisible({ timeout: generationTimeout });

    if (!(await knowledgeBaseCheckbox.isChecked())) {
      await knowledgeBaseCheckbox.check();
    }

    await expect(knowledgeBaseCheckbox).toBeChecked();
    await expect(page.locator(`button[aria-label="${knowledgeBaseName}"]`)).toBeVisible();

    await input.click();
    await input.fill(question);

    const [response] = await Promise.all([
      page.waitForResponse(waitForServerStream),
      input.press('Enter'),
    ]);

    expect(response.status()).toBe(200);
    await waitForConversationUrl(page);
    await waitForGenerationToFinish(page);

    const assistantMessage = page.locator('.message-content').last();
    await expect(assistantMessage).toContainText(/Sources:/i);

    const sourceLink = assistantMessage.locator(`a[href="${expectedSourceUrl}"]`);
    await expect(sourceLink).toBeVisible();
    await expect(sourceLink).toHaveText(expectedSourceUrl);
    await expect(
      assistantMessage.locator('li').filter({ hasText: expectedSourceUrl }),
    ).toBeVisible();
  });
});

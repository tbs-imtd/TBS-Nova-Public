import '@librechat/backend/db/models';
import { connectDb } from '@librechat/backend/db/connect';
import { findUser, deleteConvos, deleteMessages } from '@librechat/backend/models';
import { expect, test } from './fixtures';
import type { Response, Page } from '@playwright/test';
import localUser from '../config';

const basePath = 'http://localhost:3080/c/';
const initialUrl = `${basePath}new`;
const navigationTimeout = 10_000;

function isUUID(uuid: string) {
  const regex = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
  return regex.test(uuid);
}

const waitForServerStream = async (response: Response) => {
  const endpointCheck = response.url().includes(`/api/agents`);
  return endpointCheck && response.status() === 200;
};

const waitForConversationUrl = async (page: Page) => {
  await expect(page).toHaveURL(/\/c\/[0-9a-fA-F-]+$/, { timeout: 30_000 });
};

const waitForGenerationToFinish = async (page: Page) => {
  await expect(page.getByRole('button', { name: 'Regenerate' })).toBeVisible({ timeout: 30_000 });
};

const expectNewConversationRoute = (page: Page) => {
  const url = new URL(page.url());
  expect(url.pathname).toBe('/c/new');
};

async function clearConvos() {
  let db: Awaited<ReturnType<typeof connectDb>> | undefined;

  try {
    db = await connectDb();
    const foundUser = await findUser({ email: localUser.email });

    if (!foundUser) {
      return;
    }

    const userId = foundUser._id;

    try {
      await deleteConvos(userId, {});
    } catch (error) {
      if (
        !(error instanceof Error) ||
        error.message !== 'Conversation not found or already deleted.'
      ) {
        throw error;
      }
    }

    await deleteMessages({ user: userId });
  } finally {
    if (db?.connection) {
      await db.connection.close();
    }
  }
}

test.beforeAll(async () => {
  test.setTimeout(120000);
  console.log('🤖: clearing conversations before message tests.');
  await clearConvos();
});

test.beforeEach(async ({ page }) => {
  await page.goto(initialUrl, { timeout: navigationTimeout });
});

test.describe('Messaging suite', () => {
  test('textbox should be focused after generation, test expected navigation, & test editing messages', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const message = 'hi';
    const input = page.getByTestId('text-input');

    await page.goto(initialUrl, { timeout: navigationTimeout });
    await expect(input).toBeVisible();
    await input.click();
    await input.fill(message);

    const [response] = await Promise.all([
      page.waitForResponse(waitForServerStream),
      input.press('Enter'),
    ]);
    expect(response.status()).toBe(200);
    await waitForConversationUrl(page);
    await waitForGenerationToFinish(page);

    await page.waitForTimeout(250);
    const isTextboxFocused = await page.evaluate(() => {
      return document.activeElement === document.querySelector('[data-testid="text-input"]');
    });
    expect(isTextboxFocused).toBeTruthy();

    await page.getByTestId('nav-new-chat-button').click();
    expectNewConversationRoute(page);

    await page.getByTestId('convo-item').first().click({ timeout: 10_000 });
    const finalUrl = page.url();
    const conversationId = finalUrl.split(basePath).pop() ?? '';
    expect(isUUID(conversationId)).toBeTruthy();

    const editText = 'All work and no play makes Johnny a poor boy';
    const editButton = page.locator('[id^="edit-"]').first();

    await editButton.click({ force: true });
    const textEditor = page.getByTestId('message-text-editor');
    await textEditor.click();
    await textEditor.fill(editText);
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    const updatedTextElement = page.getByText(editText);
    await expect(updatedTextElement).toBeVisible();

    await editButton.click({ force: true });
    const [editResponse] = await Promise.all([
      page.waitForResponse(waitForServerStream),
      page.getByRole('button', { name: 'Save & Submit' }).click(),
    ]);
    expect(editResponse.status()).toBe(200);
    await waitForGenerationToFinish(page);

    // The generated message should include the edited text
    const currentTextContent = await updatedTextElement.innerText();
    expect(currentTextContent.includes(editText)).toBeTruthy();
  });

  test('message should stop and continue', async ({ page }) => {
    const message = 'write me a 10 stanza poem about space';
    const input = page.getByTestId('text-input');

    await page.goto(initialUrl, { timeout: navigationTimeout });
    await expect(input).toBeVisible();
    await input.click();
    await input.fill(message);

    const [response] = await Promise.all([
      page.waitForResponse(waitForServerStream),
      input.press('Enter'),
    ]);
    expect(response.status()).toBe(200);
    await waitForConversationUrl(page);

    const stopButton = page.getByRole('button', { name: 'Stop' });
    const continueButton = page.getByRole('button', { name: 'Continue' });
    const regenerateButton = page.getByRole('button', { name: 'Regenerate' });

    await Promise.race([
      stopButton.waitFor({ state: 'visible', timeout: 15_000 }),
      regenerateButton.waitFor({ state: 'visible', timeout: 15_000 }),
    ]);

    if (await stopButton.isVisible().catch(() => false)) {
      await stopButton.click();
      await Promise.race([
        continueButton.waitFor({ state: 'visible', timeout: 15_000 }),
        regenerateButton.waitFor({ state: 'visible', timeout: 15_000 }),
      ]);

      if (await continueButton.isVisible().catch(() => false)) {
        const [continueResponse] = await Promise.all([
          page.waitForResponse(waitForServerStream),
          continueButton.click(),
        ]);
        expect(continueResponse.status()).toBe(200);
      }
    }

    await waitForGenerationToFinish(page);
  });

  test('Page navigations', async ({ page }) => {
    await page.goto(initialUrl, { timeout: navigationTimeout });
    const input = page.getByTestId('text-input');
    await expect(input).toBeVisible();
    await input.fill('navigation smoke test');

    const [response] = await Promise.all([
      page.waitForResponse(waitForServerStream),
      input.press('Enter'),
    ]);
    expect(response.status()).toBe(200);
    await waitForConversationUrl(page);
    await waitForGenerationToFinish(page);

    const savedConversationUrl = page.url();
    await page.getByTestId('convo-item').first().click({ timeout: 10_000 });
    const currentUrl = page.url();
    const conversationId = currentUrl.split(basePath).pop() ?? '';
    expect(isUUID(conversationId)).toBeTruthy();
    await page.getByTestId('nav-new-chat-button').click();
    expectNewConversationRoute(page);
    await page.getByTestId('convo-item').first().click({ timeout: 10_000 });
    expect(page.url()).toBe(savedConversationUrl);
  });
});

import type { Page, Response } from '@playwright/test';
import { expect } from '@playwright/test';

const navigationTimeout = 10_000;
const generationTimeout = 30_000;

export const protectedBLabel = 'Protected B';
export const protectedBDefaultAgentLabel = 'TBS Nova Protected B';
export const protectedBSwitchBlockedText =
  'Protected B chats cannot switch to non-Protected-B models or agents.';
export const protectedBDisabledViewOnlyText =
  'Protected B chats are view-only while the feature is disabled.';
export const protectedBUploadDisabledText =
  'This protected document cannot be uploaded because Protected B uploads are currently disabled.';

export const waitForAgentResponse = async (response: Response) =>
  response.url().includes('/api/agents') && response.status() === 200;

export const waitForConversationUrl = async (page: Page) => {
  await expect(page).toHaveURL(/\/c\/[0-9a-fA-F-]+$/, { timeout: generationTimeout });
};

export const waitForGenerationToFinish = async (page: Page) => {
  await expect(page.getByRole('button', { name: 'Regenerate' })).toBeVisible({
    timeout: generationTimeout,
  });
};

export const openNewChat = async (page: Page) => {
  await page.goto('http://localhost:3080/c/new', { timeout: navigationTimeout });
  await expect(page.getByTestId('text-input')).toBeVisible();
};

export const selectProtectedBClassification = async (page: Page) => {
  const toggle = page.getByRole('button', { name: protectedBLabel, exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.classification-badge')).toContainText(protectedBLabel);
};

export const sendMessage = async (page: Page, message: string) => {
  const input = page.getByTestId('text-input');
  await expect(input).toBeVisible();
  await input.fill(message);

  const [response] = await Promise.all([
    page.waitForResponse(waitForAgentResponse),
    page.getByTestId('send-button').click(),
  ]);

  expect(response.status()).toBe(200);
  await waitForConversationUrl(page);
  await waitForGenerationToFinish(page);
};

export const openSettingsDialog = async (page: Page) => {
  await page.goto('http://localhost:3080/', { timeout: navigationTimeout });
  await page.getByTestId('nav-user').click();
  await page.getByText('Settings').click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
};

export const uploadViaAttachMenu = async ({
  page,
  filePath,
  uploadLabel = 'Upload as Text',
}: {
  page: Page;
  filePath: string;
  uploadLabel?: string | RegExp;
}) => {
  await expect(page.locator('#attach-file-menu-button')).toBeVisible();
  await page.locator('#attach-file-menu-button').click();

  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: uploadLabel }).click(),
  ]);

  await fileChooser.setFiles(filePath);
};

import { expect, test } from './fixtures';
import localUser from '../config';
import {
  clearTestUserConversations,
  getProtectedBSettings,
  protectedBDocumentPdfPath,
  restoreProtectedBConfig,
  seedProtectedBConfig,
  seedLockedProtectedBConversation,
} from '../setup/protectedB';
import {
  openNewChat,
  protectedBDefaultAgentLabel,
  protectedBDisabledViewOnlyText,
  protectedBLabel,
  protectedBUploadDisabledText,
  selectProtectedBClassification,
  uploadViaAttachMenu,
} from './helpers/chat';

type ProtectedBSnapshot = Awaited<ReturnType<typeof getProtectedBSettings>>;

test.describe('Protected B suite', () => {
  test.describe.configure({ mode: 'serial' });

  let originalSettings: ProtectedBSnapshot;

  test.beforeEach(async ({ page }) => {
    originalSettings = await getProtectedBSettings(page.context().request);
    await clearTestUserConversations(localUser.email);
  });

  test.afterEach(async ({ page }) => {
    await restoreProtectedBConfig(page.context().request, originalSettings);
  });

  test('starts a Protected B chat and switches to the Protected B default agent', async ({
    page,
  }) => {
    await seedProtectedBConfig(page.context().request, { enabled: true });
    await openNewChat(page);

    await page.getByTestId('text-input').fill('Protected B routing smoke test');
    await selectProtectedBClassification(page);

    await expect(page.locator('.classification-badge')).toContainText(protectedBLabel);
    await expect(page.getByRole('button', { name: /Select a model/i }).first()).toContainText(
      protectedBDefaultAgentLabel,
    );
  });

  test('locks the chat after the first Protected B reply and blocks switching back', async ({
    page,
  }) => {
    const settings = await seedProtectedBConfig(page.context().request, { enabled: true });
    const conversationId = await seedLockedProtectedBConversation({
      email: localUser.email,
      defaultAgentId: settings.defaultAgentId,
    });
    await page.goto(`http://localhost:3080/c/${conversationId}`, { timeout: 10_000 });

    await expect(page.locator('.classification-badge')).toContainText(protectedBLabel);
    await expect(page.getByRole('button', { name: 'Send classification options' })).toHaveCount(0);

    const classificationGroup = page.getByRole('group', { name: 'Classification' });
    const unclassifiedToggle = classificationGroup.getByRole('button', { name: 'Unclassified' });
    const protectedBToggle = classificationGroup.getByRole('button', { name: 'Protected B' });
    await expect(unclassifiedToggle).toBeDisabled();
    await expect(unclassifiedToggle).toHaveAttribute('aria-disabled', 'true');
    await expect(protectedBToggle).toBeDisabled();
    await expect(protectedBToggle).toHaveAttribute('aria-pressed', 'true');

    const modelSelector = page.locator('[data-tour="model-selector"]').first();
    await expect(modelSelector).toContainText(protectedBDefaultAgentLabel);
    await modelSelector.click();
    await expect(page.getByRole('button', { name: protectedBDefaultAgentLabel })).toBeVisible();
    await expect(page.getByRole('button', { name: /^TBS Nova$/ })).toHaveCount(0);

    await expect(page.locator('.classification-badge')).toContainText(protectedBLabel);
  });

  test('makes an existing Protected B chat read-only when the feature is disabled', async ({
    page,
  }) => {
    const settings = await seedProtectedBConfig(page.context().request, { enabled: true });
    const conversationId = await seedLockedProtectedBConversation({
      email: localUser.email,
      defaultAgentId: settings.defaultAgentId,
    });

    await seedProtectedBConfig(page.context().request, { enabled: false });
    await page.goto(`http://localhost:3080/c/${conversationId}`, { timeout: 10_000 });

    await expect(page.getByTestId('text-input')).toBeDisabled();
    await expect(page.getByText(protectedBDisabledViewOnlyText)).toBeVisible();
    await expect(page.getByTestId('send-button')).toHaveCount(0);
  });

  test('promotes the conversation after uploading a Protected B document', async ({ page }) => {
    await seedProtectedBConfig(page.context().request, { enabled: true });
    await openNewChat(page);

    await uploadViaAttachMenu({
      page,
      filePath: protectedBDocumentPdfPath,
    });

    await expect(page.locator('.classification-badge')).toContainText(protectedBLabel);
    await expect(page.getByRole('button', { name: /Select a model/i }).first()).toContainText(
      protectedBDefaultAgentLabel,
    );
  });

  test('rejects Protected B uploads when the feature is disabled', async ({ page }) => {
    await seedProtectedBConfig(page.context().request, { enabled: false });
    await openNewChat(page);

    await uploadViaAttachMenu({
      page,
      filePath: protectedBDocumentPdfPath,
    });

    await expect(page.getByText(protectedBUploadDisabledText).first()).toBeVisible();
    await expect(page.locator('.classification-badge')).not.toContainText(protectedBLabel);
  });
});

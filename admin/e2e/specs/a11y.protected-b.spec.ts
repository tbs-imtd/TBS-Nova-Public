import { expect, test } from './fixtures';
import localUser from '../config';
import {
  clearTestUserConversations,
  getProtectedBSettings,
  restoreProtectedBConfig,
  seedProtectedBConfig,
  seedLockedProtectedBConversation,
} from '../setup/protectedB';
import { runAxe } from './helpers/a11y';
import {
  openNewChat,
  protectedBDisabledViewOnlyText,
  protectedBLabel,
  selectProtectedBClassification,
} from './helpers/chat';

type ProtectedBSnapshot = Awaited<ReturnType<typeof getProtectedBSettings>>;

test.describe('Accessibility Protected B', () => {
  test.describe.configure({ mode: 'serial' });

  let originalSettings: ProtectedBSnapshot | null = null;

  test.beforeEach(async ({ page }) => {
    originalSettings = await getProtectedBSettings(page.context().request);
    await clearTestUserConversations(localUser.email);
  });

  test.afterEach(async ({ page }) => {
    if (originalSettings) {
      await restoreProtectedBConfig(page.context().request, originalSettings);
    }
  });

  test('Protected B composer state should not have any automatically detectable accessibility issues', async ({
    page,
  }) => {
    await seedProtectedBConfig(page.context().request, { enabled: true });
    await openNewChat(page);

    await page.getByTestId('text-input').fill('Protected B accessibility smoke test');
    await selectProtectedBClassification(page);

    await expect(page.locator('.classification-badge')).toContainText(protectedBLabel);
    await runAxe(page, '#app-main-content');
    await runAxe(page, 'form');
  });

  test('Disabled Protected B conversations should remain accessible in read-only mode', async ({
    page,
  }) => {
    const settings = await seedProtectedBConfig(page.context().request, { enabled: true });
    const conversationId = await seedLockedProtectedBConversation({
      email: localUser.email,
      defaultAgentId: settings.defaultAgentId,
    });

    await seedProtectedBConfig(page.context().request, { enabled: false });
    await page.goto(`http://localhost:3080/c/${conversationId}`, { timeout: 10_000 });

    await expect(page.getByText(protectedBDisabledViewOnlyText)).toBeVisible();
    await runAxe(page, '#app-main-content');
  });
});

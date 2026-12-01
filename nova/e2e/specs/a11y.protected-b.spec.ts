import { expect, test } from './fixtures';
import localUser from '../config';
import en from '../../client/src/locales/en/translation.json';
import fr from '../../client/src/locales/fr/translation.json';
import { getE2EBaseURL } from '../setup/env';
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

  for (const language of ['en', 'fr'] as const) {
    test(`Caveats tab is keyboard accessible and stays in place in ${language}`, async ({
      page,
    }) => {
      const translations = language === 'en' ? en : fr;
      await seedProtectedBConfig(page.context().request, {
        enabled: true,
        cabinetConfidenceCaveatEnabled: true,
      });
      await page.context().addCookies([{ name: 'lang', value: language, url: getE2EBaseURL() }]);
      await page.goto('/c/new');

      for (const label of [translations.com_ui_accept, translations.com_ui_tour_welcome_explore]) {
        const onboardingAction = page.getByRole('button', { name: label, exact: true });
        const isVisible = await onboardingAction.waitFor({ state: 'visible', timeout: 5_000 }).then(
          () => true,
          () => false,
        );
        if (isVisible) {
          await onboardingAction.click();
        }
      }

      const unclassified = page.getByRole('button', {
        name: translations.com_ui_classification_unclassified,
        exact: true,
      });
      const protectedB = page.getByRole('button', {
        name: translations.com_ui_classification_protected_b,
        exact: true,
      });
      const caveats = page.getByRole('button', {
        name: translations.com_ui_protected_b_caveats,
        exact: true,
      });

      await protectedB.focus();
      await page.keyboard.press('Tab');
      await expect(caveats).toBeFocused();
      await expect(page.getByRole('tooltip')).toContainText(
        translations.com_ui_protected_b_caveats_description,
      );
      await expect(unclassified).toHaveAttribute('aria-pressed', 'true');
      await runAxe(page, 'header');

      await page.keyboard.press('Escape');
      await expect(page.getByRole('tooltip')).toBeHidden();
      await expect(caveats).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('tooltip')).toBeVisible();
      await expect(unclassified).toHaveAttribute('aria-pressed', 'true');

      const initialPosition = await caveats.boundingBox();
      expect(initialPosition).not.toBeNull();
      await protectedB.click();
      await expect(protectedB).toHaveAttribute('aria-pressed', 'true');
      const selectedPosition = await caveats.boundingBox();
      expect(selectedPosition).not.toBeNull();
      expect(selectedPosition?.x).toBeCloseTo(initialPosition?.x ?? 0, 1);
      expect(selectedPosition?.y).toBeCloseTo(initialPosition?.y ?? 0, 1);
      await expect(caveats).toHaveCSS('background-color', 'rgb(251, 233, 234)');
      await expect(caveats).toHaveCSS('color', 'rgb(143, 15, 20)');
      await runAxe(page, 'header');

      await unclassified.click();
      await expect(unclassified).toHaveAttribute('aria-pressed', 'true');
      const restoredPosition = await caveats.boundingBox();
      expect(restoredPosition?.x).toBeCloseTo(initialPosition?.x ?? 0, 1);
      expect(restoredPosition?.y).toBeCloseTo(initialPosition?.y ?? 0, 1);
      await expect(caveats).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await expect(caveats).toHaveCSS('color', 'rgb(38, 55, 74)');
    });
  }

  test('Caveats tab stays hidden while the administrator setting is off', async ({ page }) => {
    await seedProtectedBConfig(page.context().request, {
      enabled: true,
      cabinetConfidenceCaveatEnabled: false,
    });
    await openNewChat(page);

    await expect(page.getByRole('button', { name: protectedBLabel, exact: true })).toBeEnabled();
    await expect(
      page.getByRole('button', { name: en.com_ui_protected_b_caveats, exact: true }),
    ).toHaveCount(0);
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

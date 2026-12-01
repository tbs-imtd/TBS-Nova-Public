import { expect, test } from './fixtures';
import { runAxe } from './helpers/a11y';
import en from '../../client/src/locales/en/translation.json';
import fr from '../../client/src/locales/fr/translation.json';

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3080';

for (const [language, locale] of Object.entries({ en, fr })) {
  for (const width of [1280, 390]) {
    test(`Custom-agent step confirmation supports keyboard use in ${language} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript(() => localStorage.setItem('navVisible', 'false'));
      await page.context().addCookies([{ name: 'lang', value: language, url: baseURL }]);
      await page.route('**/api/banner', (route) => route.fulfill({ json: null }));
      await page.route('**/api/user/settings/onboarding-tours', (route) =>
        route.fulfill({ json: { tours: [] } }),
      );
      let saveRequests = 0;
      await page.route('**/api/agents', async (route) => {
        if (route.request().method() !== 'POST') {
          await route.continue();
          return;
        }
        saveRequests++;
        expect(route.request().postDataJSON().recursion_limit).toBe(500);
        // Keep the form open after exercising the save, without persisting a fixture agent.
        await route.fulfill({ status: 400, json: { message: locale.com_ui_error } });
      });
      await page.goto(`${baseURL}/agents/new?tab=configure`);
      await page
        .getByPlaceholder(locale.com_agents_builder_identity_name_placeholder_en)
        .fill('Step limit fixture');
      const save = page.getByRole('button', {
        name: locale.com_agents_builder_create_button,
        exact: true,
      });
      await page.getByRole('button', { name: locale.com_agents_builder_advanced_heading }).click();
      const input = page.getByRole('spinbutton', { name: locale.com_ui_agent_recursion_limit });
      await expect(input).toHaveAttribute('max', '500');
      await input.fill('50');
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await input.fill('500');
      await expect(input).toHaveValue('500');
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await save.click();
      expect(saveRequests).toBe(0);

      const dialog = page.getByRole('alertdialog', {
        name: locale.com_ui_agent_steps_warning_title,
      });
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAccessibleDescription(
        locale.com_ui_agent_steps_warning_description.replace('{{steps}}', '500'),
      );
      const cancel = dialog.getByRole('button', { name: locale.com_ui_cancel, exact: true });
      const confirm = dialog.getByRole('button', { name: locale.com_ui_confirm, exact: true });
      await expect(cancel).toBeFocused();
      await runAxe(page, '[role="alertdialog"]');
      expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
      await page.keyboard.press('Escape');
      await expect(save).toBeFocused();
      await expect(input).toHaveValue('500');
      expect(saveRequests).toBe(0);

      await save.click();
      await expect(cancel).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(confirm).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(cancel).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(confirm).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(input).toHaveValue('500');
      await expect.poll(() => saveRequests).toBe(1);
      await expect(save).toBeEnabled();

      await input.fill('200');
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await save.click();
      await expect(dialog).toBeVisible();
      await cancel.click();
      expect(saveRequests).toBe(1);
      await expect(input).toHaveValue('200');
      await expect(save).toBeFocused();
    });
  }
}

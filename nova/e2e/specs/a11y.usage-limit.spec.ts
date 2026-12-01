import { expect, test } from './fixtures';
import { runAxe } from './helpers/a11y';
import en from '../../client/src/locales/en/translation.json';
import fr from '../../client/src/locales/fr/translation.json';

const chatUrl = `${process.env.E2E_BASE_URL ?? 'http://localhost:3080'}/c/new`;

for (const [language, locale] of Object.entries({ en, fr })) {
  test(`Exhausted usage notice remains accessible in ${language}`, async ({ page }) => {
    await page.context().addCookies([{ name: 'lang', value: language, url: chatUrl }]);
    await page.route('**/api/banner', (route) => route.fulfill({ json: null }));
    await page.route('**/api/balance', (route) =>
      route.fulfill({
        json: {
          usage: 1000,
          quota: 1000,
          remaining: 0,
          usagePercentage: 100,
          canResetUsage: true,
          usageResetCount: 0,
          usageResetLimit: 1,
        },
      }),
    );
    await page.goto(chatUrl);

    const notice = page
      .getByRole('status')
      .filter({ hasText: locale.com_ui_usage_warning_exhausted });
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(locale.com_ui_usage_reset_or_free_models);
    await runAxe(page, '[role="status"]');

    const action = notice.getByRole('button', {
      name: locale.com_ui_usage_limit_adjustment_action,
    });
    await action.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: locale.com_ui_usage_limit_adjustment_title });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(action).toBeFocused();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(notice).toBeVisible();
    await runAxe(page, '[role="status"]');
    expect(await notice.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
  });
}

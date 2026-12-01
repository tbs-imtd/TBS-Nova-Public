import { expect, test } from '@playwright/test';
import { runAxe } from './helpers/a11y';
import en from '../../client/src/locales/en/translation.json';
import fr from '../../client/src/locales/fr/translation.json';

for (const [language, locale] of Object.entries({ en, fr })) {
  test(`Usage email settings and unsubscribe work with keyboard (${language})`, async ({
    page,
  }) => {
    let enabled = true;
    let unsubscribeCalls = 0;
    const token = 'a'.repeat(64);
    const user = {
      id: '507f1f77bcf86cd799439011',
      username: 'fixture',
      name: 'Fixture user',
      email: 'fixture@example.com',
      provider: 'local',
      role: 'USER',
      termsAccepted: true,
      accountType: 'Plus',
    };
    await page.addInitScript((lang) => {
      localStorage.setItem('i18nextLng', lang);
      document.cookie = `lang=${lang}; path=/`;
    }, language);
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/user/usage-email/unsubscribe') {
        expect(route.request().method()).toBe('POST');
        expect(route.request().postDataJSON()).toEqual({ token });
        enabled = false;
        unsubscribeCalls++;
        return route.fulfill({ json: { enabled } });
      }
      if (url.pathname === '/api/user/usage-email') {
        if (route.request().method() === 'PATCH') enabled = route.request().postDataJSON().enabled;
        return route.fulfill({ json: { enabled } });
      }
      if (url.pathname === '/api/auth/refresh')
        return route.fulfill({ json: { user, token: 'fixture-token' } });
      if (url.pathname === '/api/user') return route.fulfill({ json: user });
      if (url.pathname === '/api/config')
        return route.fulfill({
          json: {
            appTitle: 'Nova',
            emailLoginEnabled: true,
            socialLogins: [],
            interface: { modelSelect: false, endpointsMenu: false },
            balance: { enabled: false },
          },
        });
      if (url.pathname.startsWith('/api/roles/'))
        return route.fulfill({ json: { name: 'USER', permissions: {} } });
      if (url.pathname === '/api/endpoints')
        return route.fulfill({ json: { agents: { userProvide: false } } });
      if (url.pathname === '/api/models') return route.fulfill({ json: { agents: [] } });
      if (url.pathname === '/api/convos')
        return route.fulfill({
          json: { conversations: [], pageNumber: 1, pageSize: 25, pages: 1 },
        });
      if (url.pathname === '/api/agents')
        return route.fulfill({ json: { data: [], has_more: false } });
      if (['/api/presets', '/api/files', '/api/tags', '/api/knowledgebases'].includes(url.pathname))
        return route.fulfill({ json: [] });
      if (url.pathname === '/api/banner') return route.fulfill({ json: null });
      if (url.pathname.includes('onboarding-tour')) return route.fulfill({ json: { tours: [] } });
      if (url.pathname.includes('notifications'))
        return route.fulfill({ json: { notifications: [], unreadCount: 0 } });
      return route.fulfill({ json: {} });
    });
    await page.goto(`/usage-email/unsubscribe#${token}`);
    await expect(page.getByRole('status')).toHaveText(
      locale.com_ui_usage_email_unsubscribe_success,
    );
    expect(new URL(page.url()).hash).toBe('');
    expect(unsubscribeCalls).toBe(1);
    await runAxe(page, 'main');
    await page.setViewportSize({ width: 390, height: 844 });
    await runAxe(page, 'main');
    await page.screenshot({
      path: `/tmp/usage-email-unsubscribe-${language}-mobile.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/c/new');
    await page.getByRole('button', { name: locale.com_nav_account_settings, exact: true }).click();
    await page.getByRole('menuitem', { name: locale.com_nav_settings }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('tab', { name: locale.com_nav_setting_account, exact: true }).click();
    const toggle = dialog.getByRole('switch', {
      name: locale.com_ui_usage_email_setting,
      exact: true,
    });
    await expect(toggle).not.toBeChecked();
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toBeChecked();
    await expect.poll(() => enabled).toBe(true);
    await runAxe(page, '[role="dialog"]');
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: locale.com_nav_account_settings, exact: true }).click();
    await page.getByRole('menuitem', { name: locale.com_nav_settings }).click();
    await dialog.getByRole('tab', { name: locale.com_nav_setting_account, exact: true }).click();
    await expect(toggle).toBeVisible();
    await expect(toggle).toBeChecked();
    await runAxe(page, '[role="dialog"]');
    await page.screenshot({
      path: `/tmp/usage-email-setting-${language}-mobile.png`,
      fullPage: true,
    });
  });
}

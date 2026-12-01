import { expect, test } from '@playwright/test';
import type { CommandCenterSettings } from 'librechat-data-provider';
import { runAxe } from './helpers/a11y';

test.use({ storageState: { cookies: [], origins: [] } });

for (const language of ['en', 'fr'] as const) {
  test(`Command Center toggle is accessible and saves with the keyboard (${language})`, async ({
    page,
  }) => {
    let enabled = true;
    const user = {
      id: '507f1f77bcf86cd799439011',
      name: 'Admin fixture',
      email: 'admin@example.com',
      role: 'ADMIN',
      provider: 'local',
      termsAccepted: true,
    };
    await page.addInitScript((lang) => {
      localStorage.setItem('i18nextLng', lang);
      document.cookie = `lang=${lang}; path=/`;
    }, language);
    // Isolate the UI from live authentication, configuration, and user data.
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/admin/command-center') {
        if (route.request().method() === 'PUT') {
          const settings = route.request().postDataJSON() as CommandCenterSettings;
          enabled = settings.enabled;
        }
        return route.fulfill({ json: { enabled } });
      }
      if (path === '/api/auth/refresh')
        return route.fulfill({ json: { token: 'fixture-token', user } });
      if (path === '/api/user') return route.fulfill({ json: user });
      if (path.startsWith('/api/roles/'))
        return route.fulfill({ json: { name: 'ADMIN', permissions: {} } });
      if (path === '/api/config')
        return route.fulfill({
          json: {
            appTitle: 'Nova',
            emailLoginEnabled: true,
            socialLogins: [],
            interface: {},
          },
        });
      if (path.includes('notifications'))
        return route.fulfill({ json: { notifications: [], unreadCount: 0 } });
      return route.fulfill({ json: {} });
    });
    await page.goto('/d/admin/command-center');
    const name =
      language === 'en'
        ? 'Enable Command Center for all users'
        : 'Activer le Centre de commande pour tous les utilisateurs';
    const toggle = page.getByRole('switch', { name });
    await expect(toggle).toBeChecked();
    await expect(page.getByRole('switch')).toHaveCount(1);
    await runAxe(page, 'main');
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).not.toBeChecked();
    expect(enabled).toBe(false);
    await expect(page.getByRole('status')).toContainText(
      language === 'en' ? 'saved' : 'enregistré',
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await runAxe(page, 'main');
  });
}

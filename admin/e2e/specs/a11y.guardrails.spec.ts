import { expect, test } from '@playwright/test';
import { runAxe } from './helpers/a11y';

test.use({ storageState: { cookies: [], origins: [] } });
test.setTimeout(90000);

for (const language of ['en', 'fr'] as const) {
  test(`guardrail monitoring supports keyboard inspection without content (${language})`, async ({
    page,
  }) => {
    const user = {
      id: '507f1f77bcf86cd799439011',
      name: 'Admin fixture',
      email: 'admin@example.invalid',
      role: 'ADMIN',
      provider: 'local',
      termsAccepted: true,
    };
    await page.addInitScript((lang) => {
      localStorage.setItem('i18nextLng', lang);
      document.cookie = `lang=${lang}; path=/`;
    }, language);
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/admin/guardrails')
        return route.fulfill({
          json: {
            totalBlocks: 2,
            totalUsers: 1,
            trend: [{ date: '2026-11-13', count: 2 }],
            rules: [{ rule: 'jailbreak', count: 2 }],
            users: [
              {
                userId: user.id,
                name: 'Example User',
                count: 2,
                latestBlockAt: '2026-11-14T12:00:00.000Z',
              },
            ],
            nextCursor: null,
          },
        });
      if (path === '/api/admin/guardrails/events')
        return route.fulfill({
          json: {
            totalBlocks: 2,
            rules: [
              { rule: 'jailbreak', count: 2 },
              { rule: 'violence', count: 1 },
            ],
            events:
              new URL(route.request().url()).searchParams.get('rule') === 'violence'
                ? [{ occurredAt: '2026-11-12T12:00:00.000Z', rules: ['jailbreak', 'violence'] }]
                : [
                    { occurredAt: '2026-11-13T12:00:00.000Z', rules: ['jailbreak'] },
                    { occurredAt: '2026-11-12T12:00:00.000Z', rules: ['jailbreak', 'violence'] },
                  ],
            nextCursor: null,
          },
        });
      if (path === '/api/auth/refresh')
        return route.fulfill({ json: { token: 'fixture-token', user } });
      if (path === '/api/user') return route.fulfill({ json: user });
      if (path.startsWith('/api/roles/'))
        return route.fulfill({ json: { name: 'ADMIN', permissions: {} } });
      if (path === '/api/config')
        return route.fulfill({
          json: { appTitle: 'Nova', emailLoginEnabled: true, socialLogins: [], interface: {} },
        });
      if (path.includes('notifications'))
        return route.fulfill({ json: { notifications: [], unreadCount: 0 } });
      return route.fulfill({ json: {} });
    });
    await page.goto('/d/admin/guardrails');
    await page
      .getByRole('combobox', { name: language === 'en' ? 'Guardrail type' : 'Type de garde-fou' })
      .selectOption('jailbreak');
    const inspect = page.getByRole('button', {
      name: language === 'en' ? '2 Details for Example User' : '2 Détails pour Example User',
    });
    await expect(inspect).toBeVisible();
    const latest = page.getByRole('button', {
      name: language === 'en' ? 'Latest block (ET)' : 'Dernier blocage (HE)',
    });
    await latest.focus();
    await page.keyboard.press('Enter');
    await expect(latest).toBeFocused();
    await expect(page.locator('th[aria-sort="descending"]')).toContainText(
      language === 'en' ? 'Latest block (ET)' : 'Dernier blocage (HE)',
    );
    await runAxe(page, 'main');
    await inspect.focus();
    await page.keyboard.press('Enter');
    const heading = page.getByRole('heading', {
      name: language === 'en' ? 'Blocks for Example User' : 'Blocages de Example User',
    });
    const drawer = page.getByRole('dialog', {
      name: language === 'en' ? 'Blocks for Example User' : 'Blocages de Example User',
    });
    await expect(drawer).toBeVisible();
    const bounds = await drawer.boundingBox();
    expect(bounds).not.toBeNull();
    expect(
      Math.abs((bounds?.x ?? 0) + (bounds?.width ?? 0) - (page.viewportSize()?.width ?? 0)),
    ).toBeLessThanOrEqual(1);
    expect(bounds?.y).toBe(0);
    expect(bounds?.height).toBe(page.viewportSize()?.height);
    await expect(heading).toBeFocused();
    // Event times are shown in Eastern time with a localized zone abbreviation.
    const zone = language === 'en' ? 'EST' : 'HNE';
    await expect(
      page.getByRole('button', { name: language === 'en' ? 'Close' : 'Fermer', exact: true }),
    ).toBeVisible();
    await expect(page.getByText(`2026-11-13 07:00:00 ${zone}`)).toBeVisible();
    const timeSort = drawer.getByRole('button', {
      name: language === 'en' ? 'Time (ET)' : 'Heure (HE)',
    });
    await timeSort.focus();
    await page.keyboard.press('Enter');
    await expect(timeSort).toBeFocused();
    await expect(drawer.locator('th[aria-sort="ascending"]')).toContainText(
      language === 'en' ? 'Time (ET)' : 'Heure (HE)',
    );
    const breakdown = page.getByRole('table', {
      name:
        language === 'en'
          ? 'Guardrail counts for this user'
          : 'Totaux par garde-fou pour cet utilisateur',
    });
    const violence = breakdown.getByRole('button', {
      name:
        language === 'en' ? 'Show Violence blocks (1)' : 'Afficher les blocages pour Violence (1)',
    });
    await violence.focus();
    await page.keyboard.press('Enter');
    await expect(violence).toBeFocused();
    await expect(page.getByText(`2026-11-12 07:00:00 ${zone}`)).toBeVisible();
    await expect(page.getByText(`2026-11-13 07:00:00 ${zone}`)).toHaveCount(0);
    await page
      .getByRole('button', {
        name:
          language === 'en'
            ? 'All blocks for this user (2)'
            : 'Tous les blocages de cet utilisateur (2)',
      })
      .click();
    await expect(page.getByText(`2026-11-13 07:00:00 ${zone}`)).toBeVisible();
    await runAxe(page, '[role="dialog"]');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await runAxe(page, '[role="dialog"]');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(inspect).toBeFocused();
    const tableToggle = page.getByText(
      language === 'en' ? 'View trend data table' : 'Afficher le tableau des tendances',
      { exact: true },
    );
    await tableToggle.focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('table', {
        name: language === 'en' ? 'Blocks over time' : 'Blocages au fil du temps',
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await runAxe(page, 'main');
    await page.setViewportSize({ width: 320, height: 568 });
    const roster = page.getByRole('table', {
      name: language === 'en' ? 'Users with blocks' : 'Utilisateurs avec des blocages',
      exact: true,
    });
    await expect
      .poll(() =>
        roster.evaluate((table) => {
          const panel = table.parentElement;
          return panel ? table.offsetWidth <= panel.clientWidth : false;
        }),
      )
      .toBe(true);
    const preset = page.getByRole('button', {
      name: language === 'en' ? 'Last 30 Days' : '30 derniers jours',
      exact: true,
    });
    await preset.click();
    await page
      .getByRole('button', {
        name: language === 'en' ? 'Custom Range...' : 'Plage personnalisée...',
      })
      .click();
    const start = page.getByLabel(language === 'en' ? 'Start Date' : 'Date de début', {
      exact: true,
    });
    await expect(start).toBeFocused();
    const picker = page.locator(`[id="${await preset.getAttribute('aria-controls')}"]`);
    const pickerBounds = await picker.boundingBox();
    expect(pickerBounds?.x).toBeGreaterThanOrEqual(0);
    expect((pickerBounds?.x ?? 0) + (pickerBounds?.width ?? 0)).toBeLessThanOrEqual(320);
    await runAxe(page, 'main');
    await page.keyboard.press('Escape');
    await expect(start).toHaveCount(0);
    await expect(preset).toBeFocused();
  });
}

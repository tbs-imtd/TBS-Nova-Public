import { expect, test } from './fixtures';
import type { TStartupConfig } from 'librechat-data-provider';
import type { Page } from '@playwright/test';
import en from '../../client/src/locales/en/translation.json';
import fr from '../../client/src/locales/fr/translation.json';
import { runAxe } from './helpers/a11y';

const commandCenterUrl = `${process.env.E2E_BASE_URL ?? 'http://localhost:3080'}/command-center`;

const localDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Toronto',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

async function mockCommandCenter(page: Page, completed = false) {
  await page.route('**/api/command-center/calendar/sources?**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: 'shared-calendar',
          name: 'Program calendar',
          color: 'lightBlue',
          isDefault: false,
          canEdit: false,
          ownerName: 'Program Office',
        },
      ]),
    }),
  );
  await page.route('**/api/command-center?**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        date: localDate,
        firstName: 'Nathalie',
        connectionState: 'connected',
        connectionReason: null,
        preferences: {
          layout: [
            { id: 'yesterday', x: 0, y: 0, w: 7, h: 5 },
            { id: 'calendar', x: 7, y: 0, w: 5, h: 14 },
            { id: 'actions', x: 0, y: 5, w: 7, h: 9 },
            { id: 'inbrief', x: 0, y: 14, w: 7, h: 8 },
            { id: 'deadlines', x: 7, y: 14, w: 5, h: 5 },
          ],
          hidden: [],
          widgetSettings: { calendar: { calendarId: null } },
        },
        yesterday: {
          en: 'Planning and review work was completed.',
          fr: 'Les travaux de planification et d’examen ont été terminés.',
        },
        yesterdayMetrics: [],
        actions: [
          {
            id: 'action-1',
            title: { en: 'Review the brief', fr: 'Examiner le dossier' },
            status: 'open',
            dueAt: null,
            snoozedUntil: null,
            source: 'manual',
            sourceLabel: null,
            createdAt: `${localDate}T12:00:00.000Z`,
          },
        ],
        calendar: [
          {
            id: 'event-1',
            title: 'Architecture review',
            start: `${localDate}T13:00:00.000Z`,
            end: `${localDate}T14:00:00.000Z`,
            isAllDay: false,
            isPrivate: false,
            location: 'Room 100',
            joinUrl: null,
            showAs: 'busy',
            responseStatus: 'accepted',
            isCancelled: false,
            conflict: false,
          },
        ],
        calendarWorkingHours: {
          daysOfWeek: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
          startTime: '08:00:00.0000000',
          endTime: '16:00:00.0000000',
          timeZone: 'Eastern Standard Time',
        },
        deadlines: [],
        inBrief: [],
        generatedAt: `${localDate}T10:00:00.000Z`,
        calendarUpdatedAt: `${localDate}T10:00:00.000Z`,
        latestDailyJob: completed
          ? {
              id: 'daily-job-1',
              type: 'daily_refresh',
              status: 'succeeded',
              attempts: 1,
              failureCode: null,
              availableAt: `${localDate}T09:00:00.000Z`,
              completedAt: `${localDate}T10:00:00.000Z`,
            }
          : null,
      }),
    }),
  );
}

async function acceptTermsIfRequired(page: Page) {
  const acceptButton = page.getByRole('button', { name: /^(I accept|J'accepte)$/ });
  try {
    await acceptButton.waitFor({ state: 'visible', timeout: 5_000 });
  } catch {
    return;
  }
  await acceptButton.click();
}

async function dismissWelcomeTourIfRequired(page: Page) {
  const exploreButton = page.getByRole('button', {
    name: /^(Explore on my own|Explorer de façon autonome)$/,
  });
  try {
    await exploreButton.waitFor({ state: 'visible', timeout: 5_000 });
  } catch {
    return;
  }
  await exploreButton.click();
}

test.describe('Command Center accessibility', () => {
  for (const [language, locale] of [
    ['en-US', en],
    ['fr-FR', fr],
  ] as const) {
    test(`completed daily briefing has an explanation and keyboard access in ${language}`, async ({
      page,
    }) => {
      await mockCommandCenter(page, true);
      await page.context().addCookies([{ name: 'lang', value: language, url: commandCenterUrl }]);
      await page.goto(commandCenterUrl, { timeout: 15_000 });
      await acceptTermsIfRequired(page);
      await dismissWelcomeTourIfRequired(page);
      const main = page.getByRole('main');
      const dailyRefresh = main.getByRole('button', {
        name: locale.com_ui_command_center_run_daily_refresh,
      });
      await expect(dailyRefresh).toBeDisabled();
      await expect(dailyRefresh).toHaveAccessibleDescription(
        locale.com_ui_command_center_daily_refresh_already_completed,
      );
      const brief = main.getByRole('button', { name: locale.com_ui_command_center_brief_me });
      await brief.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(
        main.getByRole('button', { name: locale.com_ui_command_center_customize }),
      ).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(brief).toBeFocused();
      await runAxe(page, 'main');
    });
  }

  test('default, settings, customization, calendar dialog, and mobile states pass axe', async ({
    page,
  }) => {
    await mockCommandCenter(page);
    await page.goto(commandCenterUrl, { timeout: 15_000 });
    await acceptTermsIfRequired(page);
    await dismissWelcomeTourIfRequired(page);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
    await runAxe(page, 'main');

    const calendarSettings = main.getByRole('button', { name: 'Calendar settings' });
    await calendarSettings.click();
    await expect(calendarSettings).toHaveAttribute('aria-expanded', 'true');
    const timeline = main.getByLabel('Calendar timeline');
    await timeline.focus();
    await page.keyboard.press('Control+End');
    await expect
      .poll(() =>
        timeline.evaluate((element) => {
          const shell = element.closest('section');
          return (
            !!shell &&
            element.getBoundingClientRect().bottom <= shell.getBoundingClientRect().bottom
          );
        }),
      )
      .toBe(true);
    await expect
      .poll(() =>
        timeline.evaluate((element) =>
          Math.abs(element.scrollHeight - element.clientHeight - element.scrollTop),
        ),
      )
      .toBeLessThanOrEqual(1);
    await runAxe(page, 'main');
    await calendarSettings.click();

    await main.getByRole('button', { name: 'Customize' }).click();
    await expect(main.getByRole('heading', { name: 'Add widgets' })).toBeVisible();
    await expect(
      main.getByRole('button', { name: /^Move widget.*Outlook calendar$/i }),
    ).toHaveAttribute('aria-describedby', /move-instructions/);
    await runAxe(page, 'main');
    await main.getByRole('button', { name: 'Done' }).click();

    const firstEvent = main.getByLabel('Calendar timeline').getByRole('button').first();
    if ((await firstEvent.count()) > 0) {
      await firstEvent.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await runAxe(page);
      await page.keyboard.press('Escape');
      await expect(firstEvent).toBeFocused();
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(main).toBeVisible();
    await runAxe(page, 'main');
    const viewportFits = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(viewportFits).toBeTruthy();
  });

  test('French Command Center passes axe with localized accessible names', async ({ page }) => {
    await mockCommandCenter(page);
    await page.context().addCookies([{ name: 'lang', value: 'fr-FR', url: commandCenterUrl }]);
    await page.goto(commandCenterUrl, { timeout: 15_000 });
    await acceptTermsIfRequired(page);
    await dismissWelcomeTourIfRequired(page);

    const main = page.getByRole('main');
    await expect(main.getByRole('button', { name: 'Paramètres du calendrier' })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Personnaliser' })).toBeVisible();
    await runAxe(page, 'main');
  });
});

test('disabled Command Center has no menu entry and rejects direct navigation', async ({
  page,
}) => {
  await page.route('**/api/config*', async (route) => {
    const response = await route.fetch();
    const config = (await response.json()) as TStartupConfig;
    await route.fulfill({ response, json: { ...config, commandCenter: { enabled: false } } });
  });
  await page.goto(commandCenterUrl);
  await acceptTermsIfRequired(page);
  await dismissWelcomeTourIfRequired(page);
  await expect(page).toHaveURL(/\/c\/new/);
  await expect(page.getByTestId('command-center-button')).toHaveCount(0);
});

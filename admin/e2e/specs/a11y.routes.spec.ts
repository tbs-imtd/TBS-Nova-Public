import { expect, test } from './fixtures';
import { runAxe } from './helpers/a11y';
import { openNewChat, openSettingsDialog } from './helpers/chat';

test.describe('Accessibility routes', () => {
  test('Landing page should not have any automatically detectable accessibility issues', async ({
    page,
  }) => {
    await page.goto('http://localhost:3080/', { timeout: 10_000 });
    await runAxe(page, '#app-main-content');
  });

  test('Authenticated chat shell should not have any automatically detectable accessibility issues', async ({
    page,
  }) => {
    await openNewChat(page);
    await runAxe(page, '#app-main-content');
    await runAxe(page, 'form');
  });

  test('Settings modal should not have any automatically detectable accessibility issues', async ({
    page,
  }) => {
    await openSettingsDialog(page);

    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await runAxe(page);
  });
});

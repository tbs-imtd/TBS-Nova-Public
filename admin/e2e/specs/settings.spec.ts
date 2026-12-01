import { expect, test } from './fixtures';

test.describe('Settings suite', () => {
  test('Last selected conversation setup persists in localStorage', async ({ page }) => {
    await page.goto('http://localhost:3080/', { timeout: 5000 });
    await page.evaluate(() =>
      window.localStorage.setItem(
        'lastConversationSetup_0',
        JSON.stringify({
          conversationId: 'new',
          title: 'New Chat',
          endpoint: 'openAI',
          createdAt: '',
          updatedAt: '',
        }),
      ),
    );
    await page.goto('http://localhost:3080/', { timeout: 5000 });

    const lastConvoSetup = await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem('lastConversationSetup_0') ?? '{}'),
    );

    expect(lastConvoSetup.endpoint).toEqual('openAI');
    expect(lastConvoSetup.conversationId).toEqual('new');
  });
});

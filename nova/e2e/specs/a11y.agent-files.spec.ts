import { expect, test } from './fixtures';
import type { TStartupConfig } from 'librechat-data-provider';
import en from '../../client/src/locales/en/translation.json';
import fr from '../../client/src/locales/fr/translation.json';
import { getE2EBaseURL } from '../setup/env';
import { getAccessToken, requestJson } from './mock/helpers';
import { runAxe } from './helpers/a11y';

for (const [language, locale] of Object.entries({ en, fr })) {
  for (const editing of [false, true]) {
    test(`Agent file capabilities stay enabled without checkboxes in ${language} (${editing ? 'edit' : 'create'})`, async ({
      page,
    }) => {
      const baseURL = getE2EBaseURL();
      await page.context().addCookies([{ name: 'lang', value: language, url: baseURL }]);
      await page.route('**/api/banner', (route) => route.fulfill({ json: null }));
      await page.route('**/api/user/settings/onboarding-tours', (route) =>
        route.fulfill({ json: { tours: [] } }),
      );
      await page.route(/\/api\/config(?:\?.*)?$/, async (route) => {
        const response = await route.fetch();
        const config: TStartupConfig = await response.json();
        await route.fulfill({
          response,
          json: {
            ...config,
            classificationPolicies: {
              ...config.classificationPolicies,
              unclassified: {
                enabled: true,
                allowedModels: { openAI: ['gpt-4.1'] },
                allowedTools: ['execute_code', 'file_search'],
                allowActions: false,
              },
            },
          },
        });
      });
      await page.goto('/agents/new?tab=configure');
      const accept = page.getByRole('button', { name: locale.com_ui_accept, exact: true });
      if (
        await accept.waitFor({ state: 'visible', timeout: 3000 }).then(
          () => true,
          () => false,
        )
      ) {
        await accept.click();
      }

      let agentId: string | undefined;
      try {
        if (editing) {
          const token = await getAccessToken(page);
          const agent = await requestJson<{ id: string }>(page, {
            path: '/api/agents',
            method: 'POST',
            token,
            body: {
              name: 'Agent file capability fixture',
              provider: 'openAI',
              model: 'gpt-4.1',
              tools: [],
            },
          });
          agentId = agent.id;
          await page.goto(`/agents/${encodeURIComponent(agentId)}/edit?tab=configure`);
        } else {
          await page
            .getByPlaceholder(locale.com_agents_builder_identity_name_placeholder_en)
            .fill('Agent file capability fixture');
        }

        await expect(
          page.getByText(locale.com_agents_code_interpreter_title, { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole('checkbox', { name: locale.com_agents_work_with_files }),
        ).toHaveCount(0);
        await expect(
          page.getByRole('checkbox', { name: locale.com_agents_enable_file_search }),
        ).toHaveCount(0);
        if (editing) {
          const meter = page.getByRole('meter', {
            name: locale.com_agents_file_context_usage_label,
          });
          await expect(meter).toBeVisible();
          await expect(meter).toHaveAttribute('aria-valuenow', '0');
          const uploadContext = page.getByRole('button', {
            name: locale.com_ui_upload_file_context,
          });
          await uploadContext.focus();
          await expect(uploadContext).toBeFocused();
          await expect(
            page.getByRole('button', { name: locale.com_ui_upload_file_search }),
          ).toBeEnabled();
          await expect(
            page.getByRole('button', { name: locale.com_ui_upload_code_environment }),
          ).toBeEnabled();
        }

        let saves = 0;
        const savePath = agentId ? `**/api/agents/${agentId}` : '**/api/agents';
        await page.route(savePath, async (route) => {
          if (!['POST', 'PATCH'].includes(route.request().method())) {
            await route.continue();
            return;
          }
          expect(route.request().postDataJSON().tools).toEqual(
            expect.arrayContaining(['execute_code', 'file_search']),
          );
          saves++;
          // Exercise keyboard submission without persisting the save.
          await route.fulfill({ status: 400, json: { message: locale.com_ui_error } });
        });
        const save = page.getByRole('button', {
          name: editing
            ? locale.com_agents_builder_save_changes
            : locale.com_agents_builder_create_button,
          exact: true,
        });
        await save.focus();
        await expect(save).toBeFocused();
        await runAxe(page, '#agent-builder-panel-configure');
        await page.keyboard.press('Enter');
        await expect.poll(() => saves).toBe(1);
      } finally {
        if (agentId) {
          await requestJson(page, {
            path: `/api/agents/${encodeURIComponent(agentId)}`,
            method: 'DELETE',
            token: await getAccessToken(page),
            body: { confirmationName: 'Agent file capability fixture' },
          });
        }
      }
    });
  }

  test(`Agent editor retries a failed load without saving default settings in ${language}`, async ({
    page,
  }, testInfo) => {
    const baseURL = getE2EBaseURL();
    await page.context().addCookies([{ name: 'lang', value: language, url: baseURL }]);
    await page.route('**/api/banner', (route) => route.fulfill({ json: null }));
    await page.route('**/api/user/settings/onboarding-tours', (route) =>
      route.fulfill({ json: { tours: [] } }),
    );
    await page.goto('/agents/new?tab=configure');
    const token = await getAccessToken(page);
    const fixtureName = 'Agent load recovery fixture';
    const instructions = 'Keep these synthetic private instructions after retry.';
    const agent = await requestJson<{ id: string }>(page, {
      path: '/api/agents',
      method: 'POST',
      token,
      body: { name: fixtureName, instructions, provider: 'openAI', model: 'gpt-4.1', tools: [] },
    });
    let failLoad = true;
    let updates = 0;
    try {
      await page.route(`**/api/agents/${agent.id}/expanded`, async (route) => {
        if (failLoad) {
          await route.fulfill({ status: 503, json: { message: 'Synthetic private server error' } });
          return;
        }
        await route.continue();
      });
      await page.route(`**/api/agents/${agent.id}`, async (route) => {
        if (route.request().method() !== 'PATCH') {
          await route.continue();
          return;
        }
        expect(route.request().postDataJSON()).toEqual(expect.objectContaining({ instructions }));
        updates++;
        await route.fulfill({ status: 400, json: { message: locale.com_ui_error } });
      });
      await page.goto(`/agents/${encodeURIComponent(agent.id)}/edit?tab=configure`);
      const alert = page.getByRole('alert');
      await expect(alert).toContainText(locale.com_agents_error_generic);
      await expect(alert).not.toContainText('Synthetic private server error');
      await expect(
        page.getByPlaceholder(locale.com_agents_builder_identity_name_placeholder_en),
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: locale.com_agents_builder_save_changes, exact: true }),
      ).toHaveCount(0);
      expect(updates).toBe(0);
      await runAxe(page, '[role="alert"]');
      await testInfo.attach(`agent-load-error-${language}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });

      failLoad = false;
      const retry = alert.getByRole('button', { name: locale.com_ui_retry, exact: true });
      await retry.focus();
      await expect(retry).toBeFocused();
      await page.keyboard.press('Enter');
      const name = page.getByPlaceholder(locale.com_agents_builder_identity_name_placeholder_en);
      await expect(name).toHaveValue(fixtureName);
      await name.fill('Renamed after a successful retry');
      const save = page.getByRole('button', {
        name: locale.com_agents_builder_save_changes,
        exact: true,
      });
      await save.focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => updates).toBe(1);
    } finally {
      await requestJson(page, {
        path: `/api/agents/${encodeURIComponent(agent.id)}`,
        method: 'DELETE',
        token,
        body: { confirmationName: fixtureName },
      });
    }
  });
}

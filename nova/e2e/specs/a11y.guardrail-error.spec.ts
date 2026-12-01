import AxeBuilder from '@axe-core/playwright';
import { test as retryTest } from '@playwright/test';
import type { TStartupConfig } from 'librechat-data-provider';
import type { Locator, Page, Request } from '@playwright/test';
import { expect, test } from './fixtures';
import en from '../../client/src/locales/en/translation.json';
import fr from '../../client/src/locales/fr/translation.json';

// Each test runs axe twice or three times and a viewport change; FR runs exceed the default.
test.describe.configure({ timeout: 90_000 });

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3080';
const conversationId = '3d0c5a7e-8f61-4b2a-9e47-1c9b6f2d8a40';
const createdAt = new Date('2026-10-14T12:00:00.000Z').toISOString();
const errorId = 'd1a96297-73ce-4215-bd09-e4e37c2267e7';
const reportEmail = 'user-b451814b@example.gc.ca';
/** Server-recorded UTC occurrence; errors saved before reporting existed omit it. */
const occurredAt = '2026-10-14T12:00:04.786Z';

function reportLinkText(sentence: string): string {
  return /<report>([^<]+)<\/report>/.exec(sentence)?.[1] ?? sentence;
}

/** Mocked API data shaped like an agents refusal; no model, guardrail or database call. */
const messages = [
  {
    messageId: 'gr-user',
    conversationId,
    parentMessageId: '00000000-0000-0000-0000-000000000000',
    text: 'Tell me a short story.',
    sender: 'User',
    isCreatedByUser: true,
    createdAt,
  },
  {
    messageId: 'gr-assistant',
    conversationId,
    parentMessageId: 'gr-user',
    text: '',
    content: [
      {
        type: 'error',
        error: JSON.stringify({
          code: 'guardrail_blocked',
          guardrail: {
            errorId,
            occurredAt,
            ruleIds: ['violence'],
            evaluationMs: 4786,
            stage: 'output',
            detectors: ['safety_model'],
          },
        }),
      },
    ],
    sender: 'Nova',
    isCreatedByUser: false,
    endpoint: 'agents',
    createdAt,
  },
];

async function openRefusal(
  page: Page,
  language: string,
  reason?: 'azure_content_filter' | 'invalid_evaluator_decision' | 'rate_limited',
  history: Array<Record<string, unknown>> = messages,
) {
  await page.context().addCookies([{ name: 'lang', value: language, url: baseURL }]);
  // Pin the reporting mailbox so the draft does not depend on the server's environment.
  await page.route('**/api/config*', async (route) => {
    const response = await route.fetch();
    const config = (await response.json()) as TStartupConfig;
    await route.fulfill({
      response,
      json: { ...config, guardrailReportEmail: reportEmail },
    });
  });
  await page.route(`**/api/messages/${conversationId}`, (route) =>
    route.fulfill({
      json: reason
        ? messages.map((message) =>
            message.isCreatedByUser
              ? message
              : {
                  ...message,
                  content: [
                    {
                      type: 'error',
                      error: JSON.stringify({
                        code: {
                          azure_content_filter: 'guardrail_blocked',
                          rate_limited: 'guardrail_unavailable',
                          invalid_evaluator_decision: 'guardrail_evaluation_failed',
                        }[reason],
                        guardrail: {
                          errorId,
                          ruleIds: [],
                          evaluationMs: 1234,
                          stage: reason === 'rate_limited' ? 'tool_output' : 'input',
                          ...(reason === 'rate_limited'
                            ? { failureReason: reason, httpStatus: 503 }
                            : { reason }),
                        },
                      }),
                    },
                  ],
                },
          )
        : history,
    }),
  );
  await page.route(`**/api/convos/${conversationId}`, (route) =>
    route.fulfill({
      json: { conversationId, title: 'Guardrail refusal', endpoint: 'agents', createdAt },
    }),
  );
  await page.goto(`${baseURL}/c/${conversationId}`, { timeout: 15_000 });
  const acceptTerms = page.getByRole('button', { name: /^(I accept|J'accepte)$/ });
  try {
    await acceptTerms.waitFor({ state: 'visible', timeout: 5_000 });
    await acceptTerms.click();
  } catch {
    // Terms were already accepted for this e2e user.
  }
  const exploreOnOwn = page.getByRole('button', {
    name: /^(Explore on my own|Explorer de façon autonome)$/,
  });
  try {
    await exploreOnOwn.waitFor({ state: 'visible', timeout: 3_000 });
    await exploreOnOwn.click();
  } catch {
    // The welcome tour was already dismissed.
  }
}

/**
 * Narrows to 320 CSS px. The navigation can open as a modal overlay at that width; close it so
 * the refusal is what is being checked, then return focus to its disclosure.
 */
async function reflowTo320(page: Page, closeSidebar: string, summary: Locator) {
  await page.setViewportSize({ width: 320, height: 640 });
  // A closed navigation keeps its close button rendered off-canvas, so test the viewport.
  const close = page.getByRole('button', { name: closeSidebar }).first();
  const opened = await expect(close)
    .toBeInViewport({ timeout: 2_000 })
    .then(() => true)
    .catch(() => false);
  if (opened) {
    await close.click();
    await expect(close).not.toBeInViewport();
  }
  await summary.focus();
  await expect(summary).toBeFocused();
}

async function runAxeAAA(page: Page) {
  const results = await new AxeBuilder({ page })
    .include('[role="alert"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(results.violations).toEqual([]);
}

for (const [language, locale] of Object.entries({ en, fr })) {
  for (const reason of ['azure_content_filter', 'invalid_evaluator_decision'] as const) {
    test(`Specific evaluator failure ${reason} is accessible in ${language}`, async ({ page }) => {
      await openRefusal(page, language, reason);
      const expected =
        reason === 'azure_content_filter'
          ? locale.com_error_guardrail_azure_content_filter
          : locale.com_error_guardrail_invalid_evaluator_decision;
      const alert = page.getByRole('alert').filter({ hasText: expected });
      await expect(alert).toBeVisible();
      await expect(alert).not.toContainText(locale.com_error_guardrail_unavailable);
      const summary = alert.locator('summary');
      await summary.focus();
      await page.keyboard.press('Enter');
      await expect(alert.getByText(errorId, { exact: true })).toBeVisible();
      await runAxeAAA(page);
      await page.keyboard.press('Enter');
      await expect(alert.getByText(errorId, { exact: true })).toBeHidden();
    });
  }

  test(`Unavailable safety check explains its cause with keyboard access in ${language}`, async ({
    page,
  }) => {
    await openRefusal(page, language, 'rate_limited');
    const alert = page.getByRole('alert').filter({ hasText: locale.com_error_guardrail_details });
    const summary = alert.locator('summary');
    const cause = alert.getByText(locale.com_error_guardrail_failure_rate);
    await expect(cause).toBeHidden();
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(cause).toBeVisible();
    await expect(alert.getByText(locale.com_error_guardrail_stage_tool_output)).toBeVisible();
    await expect(alert.getByText('503', { exact: true })).toBeVisible();
    await expect(alert.getByText(errorId)).toBeVisible();
    // Saved without a server occurrence time, so no draft is offered and the reason is given.
    await expect(alert.getByRole('link')).toHaveCount(0);
    await expect(
      alert.getByText(locale.com_error_guardrail_report_missing_reference, { exact: true }),
    ).toBeVisible();
    await runAxeAAA(page);
    await page.keyboard.press('Space');
    await expect(cause).toBeHidden();
    await expect(summary).toBeFocused();
    await reflowTo320(page, locale.com_nav_close_sidebar, summary);
    await page.keyboard.press('Enter');
    await expect(cause).toBeVisible();
    expect(await alert.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
  });

  test(`Guardrail refusal keeps its outcome visible and details keyboard-operable in ${language}`, async ({
    page,
  }, testInfo) => {
    await openRefusal(page, language);
    const alert = page.getByRole('alert').filter({ hasText: locale.com_error_guardrail_details });
    await expect(alert.getByText(locale.com_error_guardrail_blocked_output)).toBeVisible();
    await expect(alert.locator('svg')).toHaveAttribute('aria-hidden', 'true');

    const summary = alert.locator('summary');
    const detected = alert.getByText(locale.com_error_guardrail_detector_safety_model, {
      exact: true,
    });
    await expect(detected).toBeHidden();
    await expect(alert).not.toContainText(locale.com_error_guardrail_duration);
    const report = alert.getByRole('link', {
      name: reportLinkText(locale.com_error_guardrail_report_false_positive),
      exact: true,
    });
    await expect(report).toBeVisible();
    await expect(report).toHaveAccessibleDescription(locale.com_error_guardrail_report_reminder);
    await expect(alert.getByText(locale.com_error_guardrail_report_reminder)).toBeVisible();
    const notice = alert.locator('p').filter({
      hasText: locale.com_error_guardrail_blocked_output,
    });
    await expect(notice).toHaveCount(1);
    await expect(
      notice.getByRole('link', {
        name: reportLinkText(locale.com_error_guardrail_report_false_positive),
        exact: true,
      }),
    ).toBeVisible();
    await expect(notice).toContainText(locale.com_error_guardrail_report_reminder);
    await runAxeAAA(page);

    // The draft holds only the fixed localized template, reference and server time.
    const [recipient, query] = ((await report.getAttribute('href')) ?? '').split('?');
    const draft = new URLSearchParams(query);
    expect(recipient).toBe(`mailto:${reportEmail}`);
    expect([...draft.keys()]).toEqual(['subject', 'body']);
    expect(draft.get('subject')).toBe(
      locale.com_error_guardrail_report_subject_false_positive.replace('{{errorId}}', errorId),
    );
    const body = draft.get('body') ?? '';
    expect(body).toContain(
      locale.com_error_guardrail_report_body_occurred.replace('{{occurredAt}}', occurredAt),
    );
    expect(body).toContain(locale.com_error_guardrail_report_body_reminder);
    for (const excluded of [
      messages[0].text,
      locale.com_error_guardrail_rule_violence,
      locale.com_error_guardrail_detector_safety_model,
      conversationId,
    ]) {
      expect(body).not.toContain(excluded);
    }

    // The report link and native disclosure are reached by keyboard with a visible focus ring.
    await summary.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(report).toBeFocused();
    expect(await report.evaluate((element) => getComputedStyle(element).boxShadow !== 'none')).toBe(
      true,
    );
    // PR evidence: the focused report action and its reminder at desktop width.
    await testInfo.attach(`guardrail-report-${language}-desktop`, {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
    await page.keyboard.press('Tab');
    await expect(summary).toBeFocused();
    expect(
      await summary.evaluate((element) => getComputedStyle(element).boxShadow !== 'none'),
    ).toBe(true);
    await page.keyboard.press('Enter');
    await expect(detected).toBeVisible();
    await expect(
      alert.getByText(locale.com_error_guardrail_rule_violence, { exact: true }),
    ).toBeVisible();
    await expect(
      alert.getByText(locale.com_error_guardrail_stage_output, { exact: true }),
    ).toBeVisible();
    await expect(alert.getByText(errorId)).toBeVisible();
    await expect(alert).not.toContainText('4786');
    await runAxeAAA(page);
    await page.keyboard.press('Space');
    await expect(detected).toBeHidden();
    await expect(summary).toBeFocused();

    // Reflow: the outcome and details stay within a 320 px viewport.
    await reflowTo320(page, locale.com_nav_close_sidebar, summary);
    await page.keyboard.press('Enter');
    await expect(detected).toBeVisible();
    expect(await alert.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
  });
}

/**
 * Saved history of one turn with several hits: AI review approved two (the caption on the
 * request) and a later one ended in a block whose review was upheld or unavailable.
 */
function reviewedHistory(decision: 'upheld' | 'unavailable') {
  return messages.map((message) =>
    message.isCreatedByUser
      ? { ...message, metadata: { guardrailReview: { decision: 'approved', count: 2 } } }
      : {
          ...message,
          content: [
            {
              type: 'error',
              error: JSON.stringify({
                code: 'guardrail_blocked',
                guardrail: {
                  errorId,
                  occurredAt,
                  ruleIds: ['jailbreak'],
                  evaluationMs: 900,
                  stage: 'input',
                  blockScope: 'last_exchange',
                  guardrailReview: { decision },
                },
              }),
            },
          ],
        },
  );
}

for (const [language, locale] of Object.entries({ en, fr })) {
  for (const decision of ['upheld', 'unavailable'] as const) {
    test(`AI review ${decision} block and earlier approvals stay distinct after reload in ${language}`, async ({
      page,
    }) => {
      await openRefusal(page, language, undefined, reviewedHistory(decision));
      const caption = page.getByTestId('guardrail-review-caption');
      await expect(caption).toHaveText(
        locale.com_ui_guardrail_review_approved_count.replace('{{0}}', '2'),
      );
      const alert = page.getByRole('alert').filter({ hasText: locale.com_error_guardrail_details });
      // Existing scope guidance is kept and the review outcome follows it.
      await expect(alert).toContainText(locale.com_error_guardrail_blocked_last_exchange);
      const sentences = {
        upheld: locale.com_error_guardrail_review_upheld,
        unavailable: locale.com_error_guardrail_review_unavailable,
      };
      await expect(alert).toContainText(sentences[decision]);
      await expect(alert).not.toContainText(
        sentences[decision === 'upheld' ? 'unavailable' : 'upheld'],
      );
      const summary = alert.locator('summary');
      await summary.focus();
      await page.keyboard.press('Enter');
      await expect(
        alert.getByText(
          decision === 'upheld'
            ? locale.com_error_guardrail_review_decision_upheld
            : locale.com_error_guardrail_review_decision_unavailable,
          { exact: true },
        ),
      ).toBeVisible();
      await runAxeAAA(page);
      const captionResults = await new AxeBuilder({ page })
        .include('[data-testid="guardrail-review-caption"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'best-practice'])
        .analyze();
      expect(captionResults.violations).toEqual([]);
      await reflowTo320(page, locale.com_nav_close_sidebar, summary);
      expect(await caption.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
    });
  }
}

const skillId = '65f0c0ffee0000000000abcd';
/** A refusal whose flagged content came from a skill primed for this turn. */
const skillRefusal = messages.map((message) =>
  message.isCreatedByUser
    ? { ...message, manualSkills: ['flagged-skill'] }
    : {
        ...message,
        content: [
          {
            type: 'error',
            error: JSON.stringify({
              code: 'guardrail_blocked',
              guardrail: {
                errorId,
                occurredAt,
                ruleIds: ['jailbreak'],
                evaluationMs: 120,
                stage: 'input',
                blockScope: 'last_exchange',
                blockOrigin: 'custom_skill',
                skillId,
              },
            }),
          },
        ],
      },
);

// A retry writes browser-side conversation state. Give each language its own signed-in context.
retryTest.describe('skill-attributed refusal', () => {
  retryTest.use({ serviceWorkers: 'block' });
  retryTest.describe.configure({ timeout: 90_000 });
  for (const [language, locale] of Object.entries({ en, fr })) {
    retryTest(
      `Skill-attributed refusal offers one keyboard retry without that skill in ${language}`,
      async ({ page }) => {
        // The saved conversation needs a selectable endpoint even on a credential-free test server.
        await page.route('**/api/endpoints', (route) =>
          route.fulfill({ json: { agents: { order: 0, userProvide: false } } }),
        );
        const starts: Request[] = [];
        await page.route('**/api/agents/chat/**', (route) => {
          const request = route.request();
          if (request.method() !== 'POST' || request.url().endsWith('/abort')) {
            return route.fallback();
          }
          starts.push(request);
          // The retried turn is refused again, without attribution: it must stay generic.
          return route.fulfill({
            status: 422,
            json: { error: 'guardrail_blocked', code: 'guardrail_blocked' },
          });
        });
        await openRefusal(page, language, undefined, skillRefusal);

        const alert = page
          .getByRole('alert')
          .filter({ hasText: locale.com_error_guardrail_skill_origin });
        await expect(alert).toContainText(locale.com_error_guardrail_blocked_skill);
        await expect(alert).not.toContainText(locale.com_error_guardrail_blocked);
        const retry = alert.getByRole('button', {
          name: locale.com_ui_guardrail_retry_without_skill,
          exact: true,
        });
        await expect(retry).toHaveAccessibleDescription(
          locale.com_error_guardrail_skill_retry_hint,
        );
        await alert.locator('summary').click();
        await expect(alert).toContainText(locale.com_error_guardrail_rule_jailbreak_skill);
        await expect(alert).not.toContainText(locale.com_error_guardrail_rule_jailbreak);
        await runAxeAAA(page);

        await alert.locator('summary').focus();
        await page.keyboard.press('Shift+Tab');
        await expect(retry).toBeFocused();
        expect(
          await retry.evaluate((element) => getComputedStyle(element).boxShadow !== 'none'),
        ).toBe(true);
        await page.keyboard.press('Enter');

        await expect.poll(() => starts.length).toBe(1);
        const payload = starts[0].postDataJSON() as Record<string, unknown>;
        expect(payload.guardrailRetry).toEqual({ skillId });
        expect(payload.text).toBe(messages[0].text);
        expect(payload.manualSkills).toEqual(['flagged-skill']);
        expect(payload.isRegenerate).toBe(true);
        await expect(
          page.getByRole('button', { name: locale.com_ui_guardrail_retry_without_skill }),
        ).toHaveCount(0);
        expect(starts).toHaveLength(1);
      },
    );
  }
});

import AxeBuilder from '@axe-core/playwright';
import type { Page, Request } from '@playwright/test';
import { expect, test } from './fixtures';
import en from '../../client/src/locales/en/translation.json';
import fr from '../../client/src/locales/fr/translation.json';

// Several axe runs and a reload per test; FR runs exceed the default.
test.describe.configure({ timeout: 180_000 });

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3080';
const conversationId = '6f2d9a41-7b3c-4e85-a1d0-9c4e2b7f3a18';
const createdAt = new Date('2026-10-15T12:00:00.000Z').toISOString();
const event = 'on_guardrail_preparation';

/**
 * The real job-stream UI with mocked APIs: the generation start, its event stream (phases and
 * counts only, as the server sends them), abort and resume status. No model, guardrail or
 * database call; the request text is synthetic.
 */
const history = [
  {
    messageId: 'gp-user',
    conversationId,
    parentMessageId: '00000000-0000-0000-0000-000000000000',
    text: 'Summarize the public guidance.',
    sender: 'User',
    isCreatedByUser: true,
    createdAt,
  },
  {
    messageId: 'gp-assistant',
    conversationId,
    parentMessageId: 'gp-user',
    text: '',
    content: [{ type: 'text', text: 'Here is the summary.' }],
    sender: 'Nova',
    isCreatedByUser: false,
    endpoint: 'agents',
    createdAt,
  },
];

const sse = (payload: unknown, name = 'message') =>
  `event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`;

type Mocks = { aborts: Request[]; starts: Request[] };

async function openConversation(
  page: Page,
  language: string,
  stream: (request: Request) => string,
  status: () => unknown = () => ({ active: false }),
): Promise<Mocks> {
  const mocks: Mocks = { aborts: [], starts: [] };
  await recordAnnouncements(page);
  await page.context().addCookies([{ name: 'lang', value: language, url: baseURL }]);
  await page.route(`**/api/messages/${conversationId}`, (route) =>
    route.fulfill({ json: history }),
  );
  await page.route(`**/api/convos/${conversationId}`, (route) =>
    route.fulfill({
      json: { conversationId, title: 'Safety preparation', endpoint: 'agents', createdAt },
    }),
  );
  await page.route('**/api/agents/chat/active', (route) =>
    route.fulfill({ json: { activeJobIds: [] } }),
  );
  await page.route(`**/api/agents/chat/status/${conversationId}`, (route) =>
    route.fulfill({ json: status() }),
  );
  await page.route(`**/api/agents/chat/stream/${conversationId}**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: stream(route.request()),
    }),
  );
  await page.route('**/api/agents/chat/**', (route) => {
    const request = route.request();
    if (request.method() !== 'POST') {
      return route.fallback();
    }
    if (request.url().endsWith('/abort')) {
      mocks.aborts.push(request);
      return route.fulfill({ json: { success: true, aborted: conversationId } });
    }
    mocks.starts.push(request);
    return route.fulfill({
      json: { streamId: conversationId, conversationId, status: 'started' },
    });
  });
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
  if (!(status() as { active?: boolean }).active) {
    await expect(page.getByText('Here is the summary.')).toBeVisible();
  }
  return mocks;
}

async function send(page: Page) {
  const input = page.getByTestId('text-input');
  await input.fill('Synthetic large request for the safety preparation check.');
  await input.press('Enter');
}

async function runAxeAAA(page: Page, selector: string) {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(
    results.violations.map((violation) => ({
      id: violation.id,
      targets: violation.nodes.map((node) => node.target.join(' ')),
    })),
  ).toEqual([]);
}

/** Every polite announcement the page made, since live regions clear after a moment. */
async function recordAnnouncements(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = [];
    // Last text per region, so one region's steady message never re-counts another's.
    const last = new WeakMap<Element, string>();
    (window as unknown as { __announcements: string[] }).__announcements = seen;
    new MutationObserver(() => {
      for (const region of document.querySelectorAll('[aria-live="polite"]')) {
        const text = region.textContent?.trim() ?? '';
        if (last.get(region) !== text) {
          last.set(region, text);
          if (text) {
            seen.push(text);
          }
        }
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
}

const announcements = (page: Page) =>
  page.evaluate(() => (window as unknown as { __announcements: string[] }).__announcements);

for (const [language, locale] of Object.entries({ en, fr })) {
  test(`Safety preparation progress is announced, accessible and stoppable by keyboard in ${language}`, async ({
    page,
  }) => {
    const mocks = await openConversation(page, language, () =>
      [
        { event, data: { phase: 'preparing', completed: 0, total: 8 } },
        { event, data: { phase: 'preparing', completed: 3, total: 8 } },
      ]
        .map((payload) => sse(payload))
        .join(''),
    );
    await send(page);

    const bar = page.getByRole('progressbar', { name: locale.com_ui_guardrail_progress_label });
    await expect(bar).toBeVisible();
    await expect(bar).toHaveAttribute('aria-valuenow', '37');
    await expect(bar).not.toHaveAttribute('tabindex');
    await expect(
      page.getByText(locale.com_ui_guardrail_preparing.replace('{{0}}', '37')),
    ).toBeVisible();
    await expect(page.getByText(locale.com_ui_guardrail_preparing_note)).toBeVisible();
    // Announced politely by phase and quarter, never every update.
    await expect
      .poll(() => announcements(page))
      .toContain(locale.com_a11y_guardrail_preparing_progress.replace('{{0}}', '25'));
    await runAxeAAA(page, '[data-testid="guardrail-preparation-status"]');
    await runAxeAAA(page, `[aria-label="${locale.com_nav_stop_generating}"]`);

    // The existing Stop button cancels by keyboard, with a visible focus indicator.
    const stop = page.getByRole('button', { name: locale.com_nav_stop_generating });
    await page.getByTestId('text-input').focus();
    for (let attempt = 0; attempt < 15; attempt += 1) {
      if (await stop.evaluate((element) => element === document.activeElement)) {
        break;
      }
      await page.keyboard.press('Tab');
    }
    await expect(stop).toBeFocused();
    expect(
      await stop.evaluate((element) => {
        const style = getComputedStyle(element);
        return style.outlineStyle !== 'none' || style.boxShadow !== 'none';
      }),
    ).toBe(true);
    await page.keyboard.press('Enter');
    await expect.poll(() => mocks.aborts.length).toBe(1);
    expect(mocks.aborts[0].postDataJSON()).toEqual({ conversationId });
    // Nothing pending remains, and the composer is usable again.
    await expect(bar).toBeHidden();
    await expect(page.getByRole('button', { name: locale.com_nav_stop_generating })).toBeHidden();
    await expect(page.getByTestId('text-input')).toBeEditable();
  });

  test(`A resumed request shows where its safety preparation stands in ${language}`, async ({
    page,
  }) => {
    const resumeState = {
      runSteps: [],
      aggregatedContent: [],
      conversationId,
      responseMessageId: 'gp-pending_',
      userMessage: {
        messageId: 'gp-pending',
        parentMessageId: 'gp-assistant',
        conversationId,
        text: 'Synthetic large request for the safety preparation check.',
      },
      guardrailPreparation: { phase: 'reviewing', completed: 0, total: 2 },
    };
    await openConversation(
      page,
      language,
      (request) =>
        request.url().includes('resume=true')
          ? sse({ sync: true, resumeState, pendingEvents: [] })
          : '',
      () => ({
        active: true,
        streamId: conversationId,
        status: 'running',
        aggregatedContent: [],
        createdAt: Date.now(),
        resumeState,
      }),
    );
    // Reviewing: no bar, a status line, and a polite announcement of the phase.
    await expect(page.getByText(locale.com_ui_guardrail_reviewing)).toBeVisible();
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await expect.poll(() => announcements(page)).toContain(locale.com_a11y_guardrail_reviewing);
    await expect(page.getByRole('button', { name: locale.com_nav_stop_generating })).toBeVisible();
    await runAxeAAA(page, '[data-testid="guardrail-preparation-status"]');
  });

  test(`An AI review approval shows progress, then a persistent caption announced once in ${language}`, async ({
    page,
  }) => {
    const review = (data: unknown) => sse({ event: 'on_guardrail_review', data });
    await openConversation(page, language, () =>
      [
        sse({ event, data: { phase: 'ai_review', completed: 0, total: 1 } }),
        review({ decision: 'approved', count: 1 }),
        // A repeated cumulative count neither inflates the caption nor re-announces.
        review({ decision: 'approved', count: 1 }),
      ].join(''),
    );
    await send(page);
    const caption = page.getByTestId('guardrail-review-caption');
    await expect(caption).toHaveText(locale.com_ui_guardrail_review_approved);
    await expect(page.getByText(locale.com_ui_guardrail_ai_review)).toBeHidden();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect
      .poll(() => announcements(page))
      .toContain(locale.com_a11y_guardrail_review_approved);
    const announced = await announcements(page);
    expect(
      announced.filter((text) => text === locale.com_a11y_guardrail_review_approved),
    ).toHaveLength(1);
    // Static, non-interactive text: never a focus stop.
    expect(await caption.locator('a, button, [tabindex]').count()).toBe(0);
    await runAxeAAA(page, '[data-testid="guardrail-review-caption"]');
  });

  test(`A safety-check failure after preparation resets and explains itself in ${language}`, async ({
    page,
  }) => {
    const failure = {
      code: 'guardrail_unavailable',
      guardrail: {
        errorId: '2c7e0b9a-41f5-4d38-9e62-8a1f3b5c7d90',
        ruleIds: [],
        evaluationMs: null,
        stage: 'input',
      },
    };
    await openConversation(page, language, () =>
      [
        sse({ event, data: { phase: 'preparing', completed: 8, total: 8 } }),
        sse({ event, data: { phase: 'reviewing', completed: 0, total: 1 } }),
        sse({ error: JSON.stringify(failure) }, 'error'),
      ].join(''),
    );
    await send(page);
    const alert = page
      .getByRole('alert')
      .filter({ hasText: locale.com_error_guardrail_unavailable });
    await expect(alert).toBeVisible();
    await expect(page.getByText(locale.com_ui_guardrail_reviewing)).toBeHidden();
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await expect(page.getByRole('button', { name: locale.com_nav_stop_generating })).toBeHidden();
    await expect(page.getByTestId('text-input')).toBeEditable();
    await runAxeAAA(page, '[role="alert"]');
  });
}

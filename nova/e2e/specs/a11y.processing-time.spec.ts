import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import en from '../../client/src/locales/en/translation.json';
import fr from '../../client/src/locales/fr/translation.json';

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3080';
const conversationId = '7b1f9a52-3c1e-4f55-9d8e-5c2b8a6e0f11';
const createdAt = new Date('2026-10-13T12:00:00.000Z').toISOString();

const categories = ['guardrail', 'model', 'tool'] as const;
const longLabel = `file_search.${'long_connector_name_'.repeat(3)}`.slice(0, 64);

/** Mocked API data: no model, guardrail, or database call is needed to render the footer. */
const messages = [
  {
    messageId: 'pt-user',
    conversationId,
    parentMessageId: '00000000-0000-0000-0000-000000000000',
    text: 'Summarize the public guidance.',
    sender: 'User',
    isCreatedByUser: true,
    createdAt,
  },
  {
    messageId: 'pt-assistant',
    conversationId,
    parentMessageId: 'pt-user',
    text: '',
    content: [{ type: 'text', text: 'Here is the summary.' }],
    sender: 'Nova',
    isCreatedByUser: false,
    endpoint: 'agents',
    createdAt,
    processingTiming: {
      version: 1,
      totalMs: 12_440,
      status: 'completed',
      mode: 'response',
      complete: false,
      droppedSpans: 2,
      spans: [
        // A host tool call containing its measured output check (the only nesting Nova records
        // with a real parent today), a model call that starts exactly when the tool call ends
        // (sequential), and a tool call with no recorded end (open).
        {
          id: 's1',
          category: 'tool',
          label: 'web_search',
          startMs: 0,
          durationMs: 5_000,
          attempt: 1,
          outcome: 'success',
        },
        {
          id: 's2',
          parentId: 's1',
          category: 'guardrail',
          stage: 'tool_output',
          startMs: 4_600,
          durationMs: 300,
          attempt: 1,
          outcome: 'success',
        },
        {
          id: 's3',
          category: 'model',
          label: 'gpt-4o',
          startMs: 5_000,
          durationMs: 1_000,
          attempt: 1,
          outcome: 'success',
        },
        {
          id: 's4',
          category: 'tool',
          // The longest label the parser accepts, to check the compact row ellipsizes it.
          label: longLabel,
          startMs: 5_200,
          attempt: 1,
          outcome: 'incomplete',
        },
        // Overlapping filler calls make the list long enough to scroll.
        ...Array.from({ length: 20 }, (_, index) => ({
          id: `s${index + 5}`,
          category: categories[index % 3],
          ...(index % 3 === 0 && { stage: 'output' }),
          ...(index % 3 === 1 && { label: 'gpt-4o' }),
          ...(index % 3 === 2 && { label: 'web_search' }),
          startMs: 6_000 + index * 200,
          durationMs: 300,
          attempt: 1,
          outcome: index === 5 ? 'error' : 'success',
        })),
      ],
    },
  },
];

/**
 * The detailed report is an opt-in display preference (off by default). Specs that inspect the
 * report enable it intentionally, the way the Settings switch stores it.
 */
async function openTimedConversation(page: Page, language: string, showDetails = true) {
  // Tests in a worker share one browser context (and its localStorage), so each page sets the
  // preference explicitly, once: a reload in the same tab keeps what the Settings switch stored.
  await page.addInitScript((value) => {
    if (window.sessionStorage.getItem('e2e-processing-details') === null) {
      window.sessionStorage.setItem('e2e-processing-details', value);
      window.localStorage.setItem('showProcessingDetails', value);
    }
  }, String(showDetails));
  await page.context().addCookies([{ name: 'lang', value: language, url: baseURL }]);
  await page.route(`**/api/messages/${conversationId}`, (route) =>
    route.fulfill({ json: messages }),
  );
  await page.route(`**/api/convos/${conversationId}`, (route) =>
    route.fulfill({
      json: { conversationId, title: 'Processing time', endpoint: 'agents', createdAt },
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

async function runAxeAAA(page: Page) {
  const results = await new AxeBuilder({ page })
    .include('[data-testid="processing-time"]')
    .include('[role="dialog"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(results.violations).toEqual([]);
}

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box as Box;
}

/** Checks the waterfall geometry against the mocked spans on the shared 0-to-12 440 ms axis. */
async function expectWaterfall(dialog: Locator, locale: typeof en, code: string) {
  const fill = (key: keyof typeof en, value: string) => locale[key].replace('{{0}}', value);
  const axis = dialog.getByTestId('processing-time-axis');
  await expect(axis).toHaveAttribute('aria-hidden', 'true');
  const half = new Intl.NumberFormat(code, { minimumFractionDigits: 1 }).format(6.2);
  await expect(axis).toContainText(fill('com_ui_processing_time_seconds', half));
  await expect(dialog.getByTestId('processing-time-bar')).toHaveCount(24);

  // Every track spans the same horizontal axis.
  const tracks = dialog.getByTestId('processing-time-track');
  const first = await boxOf(tracks.first());
  for (const index of [1, 2, 3, 23]) {
    const track = await boxOf(tracks.nth(index));
    expect(Math.abs(track.x - first.x)).toBeLessThan(1);
    expect(Math.abs(track.width - first.width)).toBeLessThan(1);
  }
  const at = (ms: number) => first.x + (first.width * ms) / 12_440;

  const bars = dialog.getByTestId('processing-time-bar');
  const tool = await boxOf(bars.nth(0));
  const check = await boxOf(bars.nth(1));
  const model = await boxOf(bars.nth(2));
  const open = await boxOf(bars.nth(3));
  expect(Math.abs(tool.x - at(0))).toBeLessThan(1.5);
  expect(Math.abs(tool.x + tool.width - at(5_000))).toBeLessThan(1.5);
  // The nested check sits within the tool call's interval.
  expect(check.x).toBeGreaterThanOrEqual(tool.x);
  expect(check.x + check.width).toBeLessThanOrEqual(tool.x + tool.width);
  // Sequential: the model call starts where the tool call ends, with no overlap.
  expect(Math.abs(model.x - (tool.x + tool.width))).toBeLessThan(1.5);
  // No recorded end: starts at its start offset; the uncertain range runs to the end of the axis.
  await expect(bars.nth(3)).toHaveAttribute('data-open', 'true');
  expect(Math.abs(open.x - at(5_200))).toBeLessThan(1.5);
  expect(Math.abs(open.x + open.width - (first.x + first.width))).toBeLessThan(1.5);

  // Compact rows: one line each, the same height, with no start/end/status text on the row.
  const rows = dialog.getByRole('option');
  const heights = await rows.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().height),
  );
  const lineHeight = await rows
    .first()
    .evaluate((element) => parseFloat(getComputedStyle(element).lineHeight));
  for (const height of heights) {
    expect(Math.abs(height - heights[0])).toBeLessThan(1);
    expect(height).toBeLessThan(lineHeight * 2);
  }
  // Start, end, and status live only in the visually hidden description, never on the row.
  const visibleText = await rows.evaluateAll((elements) =>
    elements.map((element) =>
      Array.from(element.children)
        .filter((child) => !child.classList.contains('sr-only'))
        .map((child) => child.textContent)
        .join(''),
    ),
  );
  for (const text of visibleText) {
    expect(text).not.toContain(fill('com_ui_processing_time_started_at', ''));
  }

  // The long label is ellipsized inside its column; the full name stays in the accessible name.
  const longName = dialog.getByTestId('processing-time-label').nth(3);
  await expect(longName).toHaveText(longLabel);
  expect(await longName.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
    true,
  );
  expect(await rows.nth(3).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true,
  );
  const nameOf = (key: keyof typeof en, label: string) => `${locale[key]} · ${label}`;
  await expect(rows.nth(3)).toHaveAccessibleName(
    `${nameOf('com_ui_processing_time_category_tool', longLabel)}, ${locale.com_ui_processing_time_outcome_incomplete}`,
  );
  const seconds = (value: number) =>
    fill(
      'com_ui_processing_time_seconds',
      new Intl.NumberFormat(code, { minimumFractionDigits: 1 }).format(value),
    );
  await expect(rows.nth(3)).toHaveAccessibleDescription(
    fill('com_ui_processing_time_started_at', seconds(5.2)),
  );
  // The nested check names its measured parent in its description, not on the visible row.
  await expect(rows.nth(1)).toHaveAccessibleDescription(
    [
      fill('com_ui_processing_time_started_at', seconds(4.6)),
      fill('com_ui_processing_time_ended_at', seconds(4.9)),
      locale.com_ui_processing_time_outcome_success,
      fill(
        'com_ui_processing_time_inside',
        nameOf('com_ui_processing_time_category_tool', 'web_search'),
      ),
    ].join(' · '),
  );
}

for (const [language, locale] of Object.entries({ en, fr })) {
  test(`Response processing time details are keyboard, hover, and screen-reader accessible in ${language}`, async ({
    page,
  }) => {
    // Covers keyboard, hover, pointer, and narrow-viewport flows in one session.
    test.setTimeout(90_000);
    await openTimedConversation(page, language);
    const trigger = page.getByTestId('processing-time');
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    const duration = locale.com_ui_processing_time_seconds.replace(
      '{{0}}',
      new Intl.NumberFormat(language, { minimumFractionDigits: 1 }).format(12.4),
    );
    // The fixture's call details are incomplete, but the measured total carries no marker.
    await expect(trigger).toHaveText(locale.com_ui_processing_time.replace('{{0}}', duration));
    await expect(page.getByText(locale.com_ui_processing_time_unavailable_note)).toHaveCount(0);

    // Keyboard focus opens the details without moving focus.
    await page.getByText('Here is the summary.').click();
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await page.keyboard.press('Tab');
      if (await trigger.evaluate((element) => element === document.activeElement)) {
        break;
      }
    }
    await expect(trigger).toBeFocused();
    const dialog = page.getByRole('dialog', { name: locale.com_ui_processing_time_report });
    await expect(dialog).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(
      dialog.getByRole('heading', { level: 2, name: locale.com_ui_processing_time_report }),
    ).toBeVisible();
    await expect(dialog.getByTestId('processing-time-total')).toHaveText(
      locale.com_ui_processing_time_total.replace('{{0}}', duration),
    );
    const list = dialog.getByRole('listbox', { name: locale.com_ui_processing_time_calls });
    const options = list.getByRole('option');
    await expect(options).toHaveCount(24);
    await expectWaterfall(dialog, locale, language);
    // Only the two short notes: overlapping bars, and details that are unavailable (a call with
    // no recorded end, dropped calls, partial coverage). Nesting and the missing end are
    // explained per call in the detail panel and accessible descriptions instead.
    await expect(dialog).toContainText(locale.com_ui_processing_time_overlap_note);
    await expect(dialog).toContainText(locale.com_ui_processing_time_unavailable_note);
    await runAxeAAA(page);

    // Tab enters the scrollable list at its first call; arrows move through calls and the one
    // detail panel follows the selection. Escape closes and restores focus to the trigger.
    const details = dialog.getByTestId('processing-time-call-details');
    await expect(details).toHaveText(locale.com_ui_processing_time_select_hint);
    await page.keyboard.press('Tab');
    await expect(options.first()).toBeFocused();
    await expect(options.first()).toHaveAttribute('aria-selected', 'true');
    const toolName = `${locale.com_ui_processing_time_category_tool} · web_search`;
    await expect(details).toContainText(toolName);
    await page.keyboard.press('ArrowDown');
    await expect(options.nth(1)).toBeFocused();
    await expect(details).toContainText(
      locale.com_ui_processing_time_inside.replace('{{0}}', toolName),
    );
    await runAxeAAA(page);
    await page.keyboard.press('End');
    await expect(options.last()).toBeFocused();
    // Focus scrolled the last call into view inside the scrollable list.
    expect(
      await list.evaluate((element) => {
        const scroller = element.parentElement!;
        return scroller.scrollHeight > scroller.clientHeight && scroller.scrollTop > 0;
      }),
    ).toBe(true);
    // Hover previews a call without changing the keyboard selection.
    await options.nth(3).hover();
    await expect(details).toContainText(longLabel);
    await expect(options.last()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    // Hover opens and persists while the pointer moves onto the details.
    await page.mouse.move(0, 0);
    await trigger.hover();
    await expect(dialog).toBeVisible();
    await dialog.hover();
    await page.waitForTimeout(600);
    await expect(dialog).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(dialog).toBeHidden();

    // Focus inside hover-opened details keeps them open after the pointer leaves.
    await trigger.hover();
    await expect(dialog).toBeVisible();
    await options.first().focus();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(600);
    await expect(dialog).toBeVisible();
    await expect(options.first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    // A narrow viewport keeps the trigger and details within the screen.
    await page.setViewportSize({ width: 320, height: 640 });
    // The mobile navigation drawer may open over the chat after the resize; dismiss it until
    // the trigger is the topmost element under its own center.
    await expect(async () => {
      await page.mouse.click(300, 320);
      await trigger.scrollIntoViewIfNeeded();
      expect(
        await trigger.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
          return element.contains(hit);
        }),
      ).toBe(true);
    }).toPass({ timeout: 10_000 });
    // The action row wraps rather than pushing the trigger past the screen edge (reflow).
    await expect
      .poll(() => trigger.evaluate((element) => element.getBoundingClientRect().right))
      .toBeLessThanOrEqual(320);
    expect(
      await trigger.evaluate(
        (element) => element.parentElement!.scrollWidth <= element.parentElement!.clientWidth,
      ),
    ).toBe(true);
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 320).toBe(true);
    // Nothing spills outside the popover when the viewport is short.
    expect(await dialog.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(
      true,
    );
    await expectWaterfall(dialog, locale, language);
    const lastBar = await boxOf(dialog.getByTestId('processing-time-bar').nth(3));
    expect(lastBar.x + lastBar.width).toBeLessThanOrEqual(box!.x + box!.width);
    // Selecting a call by pointer shows its details without closing the popover.
    await options.nth(2).click();
    await expect(details).toContainText(locale.com_ui_processing_time_category_model);
    await expect(dialog).toBeVisible();
    await runAxeAAA(page);
  });
}

test('Response processing time details meet AAA checks in the dark theme', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('color-theme', 'dark'));
  await page.emulateMedia({ colorScheme: 'dark' });
  await openTimedConversation(page, 'en');
  await expect(page.locator('html')).toHaveClass(/dark/);

  const trigger = page.getByTestId('processing-time');
  await trigger.click();
  await expect(page.getByRole('dialog', { name: en.com_ui_processing_time_report })).toBeVisible();
  await runAxeAAA(page);
});

test('Processing details are off by default and turned on from Settings', async ({ page }) => {
  test.setTimeout(90_000);
  await openTimedConversation(page, 'en', false);
  const total = page.getByTestId('processing-time');
  const report = page.getByRole('dialog', { name: en.com_ui_processing_time_report });

  // Off: the total is plain, non-interactive text with no report on hover, focus, or click.
  // The fixture's call details are incomplete; the measured total still carries no marker.
  await expect(total).toBeVisible();
  await expect(total).toHaveText(en.com_ui_processing_time.replace('{{0}}', '12.4 s'));
  expect(await total.evaluate((element) => element.tagName)).toBe('SPAN');
  await expect(total).not.toHaveAttribute('aria-expanded');
  await expect(total).not.toHaveAttribute('tabindex');
  await total.hover();
  await page.waitForTimeout(600);
  await total.click();
  await expect(report).toHaveCount(0);
  const offResults = await new AxeBuilder({ page })
    .include('[data-testid="processing-time"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(offResults.violations).toEqual([]);

  // Turn the switch on from Settings with the keyboard.
  await page.getByTestId('nav-user').click();
  await page.getByRole('menuitem', { name: en.com_nav_settings }).click();
  const settings = page.getByRole('dialog', { name: /Settings/ });
  await settings.getByRole('tab', { name: en.com_nav_setting_general }).click();
  const toggle = settings.getByRole('switch', { name: en.com_nav_show_processing_details });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle).toHaveAccessibleDescription(en.com_nav_show_processing_details_desc);
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();

  // The message already on screen updates without a reload, and the total opens the report.
  await expect(total).toHaveAttribute('aria-expanded', 'false');
  await total.click();
  await expect(report).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(report).toBeHidden();

  // The preference survives a reload.
  await page.reload();
  await expect(total).toHaveAttribute('aria-expanded', 'false');
});

import { expect, test } from './fixtures';
import type { Locator, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright'; // 1

const runAxe = async (page: Page, include?: string) => {
  const builder = new AxeBuilder({ page });
  const results = include ? await builder.include(include).analyze() : await builder.analyze();
  expect(results.violations).toEqual([]);
};

const focusWithKeyboard = async (page: Page, locator: Locator, attempts = 12) => {
  // Use keyboard navigation so :focus-visible styles are applied in the same way users experience them.
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await page.keyboard.press('Tab');
    const isFocused = await locator.evaluate((element) => element === document.activeElement);
    if (isFocused) {
      return true;
    }
  }
  return false;
};

const blurActiveElement = async (page: Page) => {
  await page.evaluate(() => {
    const activeElement = document.activeElement;
    if (activeElement instanceof HTMLElement) {
      activeElement.blur();
    }
  });
};

const expectVisibleFocusIndicator = async (locator: Locator) => {
  const focusStyles = await locator.evaluate((element) => {
    const styles = window.getComputedStyle(element);
    return {
      outlineStyle: styles.outlineStyle,
      outlineWidth: styles.outlineWidth,
      boxShadow: styles.boxShadow,
    };
  });

  const hasOutline =
    focusStyles.outlineStyle !== 'none' &&
    focusStyles.outlineWidth !== '0px' &&
    focusStyles.outlineWidth !== '0';
  const hasRing = focusStyles.boxShadow !== 'none';

  expect(hasOutline || hasRing).toBeTruthy();
};

const expectInsetRingWithoutOutline = async (locator: Locator) => {
  const focusStyles = await locator.evaluate((element) => {
    const styles = window.getComputedStyle(element);
    return {
      outlineStyle: styles.outlineStyle,
      outlineWidth: styles.outlineWidth,
      boxShadow: styles.boxShadow,
    };
  });

  // Left sidebar rows should use a single inset ring, not a second browser outline.
  const hasOutline =
    focusStyles.outlineStyle !== 'none' &&
    focusStyles.outlineWidth !== '0px' &&
    focusStyles.outlineWidth !== '0';
  expect(hasOutline).toBeFalsy();
  expect(focusStyles.boxShadow).toContain('inset');
};

const openFirstConversationIfAvailable = async (page: Page) => {
  const firstConversationIcon = page.getByTestId('convo-icon').first();
  const hasConversation = (await firstConversationIcon.count()) > 0;
  if (!hasConversation) {
    return false;
  }

  // Open a real conversation so conversation-scoped controls (like export) can render.
  await firstConversationIcon.click();
  await expect(page).toHaveURL(/\/c\/(?!new|search).+/);
  return true;
};

const expectPanelActionLabel = async (locator: Locator, expectedPanelText: RegExp) => {
  const ariaLabel = await locator.getAttribute('aria-label');
  expect(ariaLabel).not.toBeNull();
  if (!ariaLabel) {
    return;
  }

  // Toggle labels should communicate both the action (open/close) and the target panel.
  expect(ariaLabel).toMatch(/open|close/i);
  expect(ariaLabel).toMatch(expectedPanelText);
};

test('Landing page should not have any automatically detectable accessibility issues', async ({
  page,
}) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });
  await runAxe(page, '#app-main-content');
});

test('Skip-to-main-content should focus the main content container without navigation', async ({
  page,
}) => {
  await page.goto('http://localhost:3080/c/new', { timeout: 10000 });
  const originalUrl = page.url();
  const skipLink = page.getByRole('link', { name: 'Skip to main content' });

  await blurActiveElement(page);
  const skipFocused = await focusWithKeyboard(page, skipLink, 200);
  expect(skipFocused).toBeTruthy();
  await expect(skipLink).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.locator('#app-main-content')).toBeFocused();
  expect(page.url()).toBe(originalUrl);
});

test('Conversation page should be accessible', async ({ page }) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const input = page.getByTestId('text-input');
  await expect(input).toBeVisible();
  await input.click();
  await input.fill('Hi!');
  await page.getByTestId('send-button').click();

  const logRegion = page.locator('[role="log"][aria-live="polite"]');
  await expect(logRegion).toBeVisible();

  await runAxe(page, '#app-main-content');
  await runAxe(page, 'form');
  await runAxe(page, '[role="log"]');
});

test('Disabled send button should remain keyboard focusable and expose aria-disabled', async ({
  page,
}) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const input = page.getByTestId('text-input');
  await expect(input).toBeVisible();
  await input.fill('');

  const sendButton = page.getByTestId('send-button');
  await expect(sendButton).toHaveAttribute('aria-disabled', 'true');

  const hasNativeDisabled = await sendButton.evaluate((element) =>
    element.hasAttribute('disabled'),
  );
  expect(hasNativeDisabled).toBe(false);

  await sendButton.focus();
  await expect(sendButton).toBeFocused();
});

test('Pressing Enter with empty input should not submit the chat form', async ({ page }) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const input = page.getByTestId('text-input');
  await expect(input).toBeVisible();
  await input.fill('');

  await page.evaluate(() => {
    const testWindow = window as Window & { __chatSubmitCount?: number };
    testWindow.__chatSubmitCount = 0;

    const textInput = document.querySelector('[data-testid="text-input"]');
    const chatForm = textInput?.closest('form');
    if (!chatForm) {
      return;
    }

    // Track form submissions directly so keyboard Enter behavior can be asserted without network coupling.
    chatForm.addEventListener('submit', () => {
      testWindow.__chatSubmitCount = (testWindow.__chatSubmitCount ?? 0) + 1;
    });
  });

  await input.focus();
  await page.keyboard.press('Enter');

  const submitCount = await page.evaluate(() => {
    const testWindow = window as Window & { __chatSubmitCount?: number };
    return testWindow.__chatSubmitCount ?? 0;
  });

  expect(submitCount).toBe(0);
  await expect(page.getByTestId('send-button')).toHaveAttribute('aria-disabled', 'true');
});

test('Left-side chat form controls should expose a visible focus style', async ({ page }) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const input = page.getByTestId('text-input');
  await expect(input).toBeVisible();
  await input.click();
  await expect(input).toBeFocused();

  const attachControl = page.locator('[id="attach-file-menu-button"], [id="attach-file"]').first();
  await expect(attachControl).toBeVisible();
  const attachControlFocused = await focusWithKeyboard(page, attachControl, 6);

  expect(attachControlFocused).toBeTruthy();
  await expect(attachControl).toBeFocused();
  await expectVisibleFocusIndicator(attachControl);
});

test('Header theme menu trigger should expose a single visible focus ring', async ({ page }) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const themeMenuTrigger = page.locator('#theme-menu-button');
  test.skip(
    (await themeMenuTrigger.count()) === 0,
    'Theme selection no longer renders as a chat-header trigger.',
  );
  await expect(themeMenuTrigger).toBeVisible();

  const themeFocused = await focusWithKeyboard(page, themeMenuTrigger, 40);
  expect(themeFocused).toBeTruthy();
  await expect(themeMenuTrigger).toBeFocused();
  await expectVisibleFocusIndicator(themeMenuTrigger);
  await expectInsetRingWithoutOutline(themeMenuTrigger);
});

test('Header help menu trigger should expose a single visible focus ring', async ({ page }) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const helpMenuTrigger = page.locator('#help-menu-button');
  test.skip(
    (await helpMenuTrigger.count()) === 0,
    'Help no longer renders as a chat-header trigger.',
  );
  await expect(helpMenuTrigger).toBeVisible();

  const helpFocused = await focusWithKeyboard(page, helpMenuTrigger, 40);
  expect(helpFocused).toBeTruthy();
  await expect(helpMenuTrigger).toBeFocused();
  await expectVisibleFocusIndicator(helpMenuTrigger);
  await expectInsetRingWithoutOutline(helpMenuTrigger);
});

test('Header language toggle should expose a single visible focus ring', async ({ page }) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const languageToggle = page
    .getByRole('button', { name: /language|langue|français|english|com_nav_language/i })
    .first();
  await expect(languageToggle).toBeVisible();

  await blurActiveElement(page);
  const languageFocused = await focusWithKeyboard(page, languageToggle, 160);
  expect(languageFocused).toBeTruthy();
  await expect(languageToggle).toBeFocused();
  await expectVisibleFocusIndicator(languageToggle);
  await expectInsetRingWithoutOutline(languageToggle);
});

test('Header classification mode toggles should expose single visible focus rings', async ({
  page,
}) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const headerControls = page.locator('[data-header-controls]').first();
  const unclassifiedToggle = headerControls.getByRole('button', { name: /^Unclassified$/i });
  const protectedBToggle = headerControls.getByRole('button', { name: /^Protected B$/i });
  await expect(unclassifiedToggle).toBeVisible();
  await expect(protectedBToggle).toBeVisible();

  await blurActiveElement(page);
  const unclassifiedFocused = await focusWithKeyboard(page, unclassifiedToggle, 160);
  expect(unclassifiedFocused).toBeTruthy();
  await expect(unclassifiedToggle).toBeFocused();
  await expectVisibleFocusIndicator(unclassifiedToggle);
  await expectInsetRingWithoutOutline(unclassifiedToggle);

  const protectedBDisabled =
    (await protectedBToggle.isDisabled()) ||
    (await protectedBToggle.getAttribute('aria-disabled')) === 'true';
  if (protectedBDisabled) {
    await expect(protectedBToggle).toHaveAttribute('aria-disabled', 'true');
    return;
  }

  const protectedBFocused = await focusWithKeyboard(page, protectedBToggle, 40);
  expect(protectedBFocused).toBeTruthy();
  await expect(protectedBToggle).toBeFocused();
  await expectVisibleFocusIndicator(protectedBToggle);
  await expectInsetRingWithoutOutline(protectedBToggle);
});

test('Header model selector should expose a single visible focus ring', async ({ page }) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const modelSelector = page.locator('[data-tour="model-selector"]').first();
  await expect(modelSelector).toBeVisible();

  await blurActiveElement(page);
  const selectorFocused = await focusWithKeyboard(page, modelSelector, 160);
  expect(selectorFocused).toBeTruthy();
  await expect(modelSelector).toBeFocused();
  await expectVisibleFocusIndicator(modelSelector);
  await expectInsetRingWithoutOutline(modelSelector);
});

test('Header export menu trigger should expose a single visible focus ring when present', async ({
  page,
}) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const openedConversation = await openFirstConversationIfAvailable(page);
  test.skip(
    !openedConversation,
    'Export menu requires at least one existing conversation in the sidebar.',
  );

  const exportMenuTrigger = page.locator('#export-menu-button');
  const hasExportMenu = (await exportMenuTrigger.count()) > 0;
  test.skip(!hasExportMenu, 'Export menu is only visible for active/exportable conversations.');

  const exportFocused = await focusWithKeyboard(page, exportMenuTrigger, 40);
  expect(exportFocused).toBeTruthy();
  await expect(exportMenuTrigger).toBeFocused();
  await expectVisibleFocusIndicator(exportMenuTrigger);
  await expectInsetRingWithoutOutline(exportMenuTrigger);
});

test('Left sidebar conversation items should expose a visible focus style', async ({ page }) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const convoItems = page.getByTestId('convo-item');
  const conversationCount = await convoItems.count();
  test.skip(conversationCount === 0, 'Sidebar focus test requires at least one conversation row.');

  const convoItem = convoItems.first();
  await expect(convoItem).toBeVisible();

  const convoFocused = await focusWithKeyboard(page, convoItem, 30);
  expect(convoFocused).toBeTruthy();
  await expect(convoItem).toBeFocused();
  await expectVisibleFocusIndicator(convoItem);
  await expectInsetRingWithoutOutline(convoItem);
});

test('Left sidebar tabbing should keep a single visible focus ring across rows', async ({
  page,
}) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const convoItems = page.getByTestId('convo-item');
  const conversationCount = await convoItems.count();
  test.skip(
    conversationCount === 0,
    'Sidebar tabbing test requires at least one conversation row.',
  );

  // On fresh accounts, history may contain fewer than three rows.
  const distinctRowsTarget = Math.min(3, conversationCount);

  const firstConvo = convoItems.first();
  await expect(firstConvo).toBeVisible();

  const firstFocused = await focusWithKeyboard(page, firstConvo, 40);
  expect(firstFocused).toBeTruthy();
  await expect(firstConvo).toBeFocused();
  await expectInsetRingWithoutOutline(firstConvo);

  const firstTop = await firstConvo.evaluate((element) =>
    Math.round(element.getBoundingClientRect().top),
  );
  const visitedRowTops = [firstTop];

  // Keep tabbing through history rows and verify focus styling remains consistent further down the list.
  for (let attempt = 0; attempt < 40 && visitedRowTops.length < distinctRowsTarget; attempt += 1) {
    await page.keyboard.press('Tab');
    const focusedRows = page.locator('[data-testid="convo-item"]:focus');
    if ((await focusedRows.count()) === 0) {
      continue;
    }

    const focusedConvo = focusedRows.first();
    await expectInsetRingWithoutOutline(focusedConvo);

    const top = await focusedConvo.evaluate((element) =>
      Math.round(element.getBoundingClientRect().top),
    );

    if (!visitedRowTops.some((visitedTop) => Math.abs(visitedTop - top) <= 2)) {
      visitedRowTops.push(top);
    }
  }

  expect(visitedRowTops.length).toBeGreaterThanOrEqual(distinctRowsTarget);
});

test('Mobile navigation toggle should expose correct accessibility state', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const mobileToggle = page.getByTestId('mobile-header-new-chat-button');
  await expect(mobileToggle).toHaveAttribute('aria-controls', 'chat-history-nav');

  const initialExpanded = await mobileToggle.getAttribute('aria-expanded');
  if (initialExpanded === 'true') {
    const mobileMask = page.locator('#mobile-nav-mask-toggle');
    await expect(mobileMask).toHaveAttribute('aria-controls', 'chat-history-nav');
    await mobileMask.evaluate((element) => (element as HTMLButtonElement).click());
  } else {
    await mobileToggle.click();
  }

  await expect(mobileToggle).toHaveAttribute(
    'aria-expanded',
    initialExpanded === 'true' ? 'false' : 'true',
  );
});

test('Left chat history toggle should expose semantics, focus, and panel-specific action text', async ({
  page,
}) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const chatHistoryToggle = page.locator('#toggle-left-nav');
  await expect(chatHistoryToggle).toBeVisible();
  await expect(chatHistoryToggle).toHaveAttribute('aria-controls', 'chat-history-nav');
  await expect(chatHistoryToggle).toHaveAttribute('aria-expanded');
  await expectPanelActionLabel(chatHistoryToggle, /chat history/i);

  const toggleFocused = await focusWithKeyboard(page, chatHistoryToggle, 80);
  expect(toggleFocused).toBeTruthy();
  await expect(chatHistoryToggle).toBeFocused();
  await expectVisibleFocusIndicator(chatHistoryToggle);
});

test('Right controls panel toggle should expose semantics and visible focus', async ({ page }) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const controlsToggle = page.locator('#toggle-right-nav');
  await expect(controlsToggle).toBeVisible();
  await expect(controlsToggle).toHaveAttribute('aria-controls', 'controls-nav');
  await expect(controlsToggle).toHaveAttribute('aria-expanded');
  await expectPanelActionLabel(controlsToggle, /controls/i);

  const toggleFocused = await focusWithKeyboard(page, controlsToggle, 20);
  expect(toggleFocused).toBeTruthy();
  await expect(controlsToggle).toBeFocused();
  await expectVisibleFocusIndicator(controlsToggle);
});

test('Panel landmarks should expose heading structure for navigation', async ({ page }) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const chatHistoryNav = page.locator('#chat-history-nav');
  await expect(chatHistoryNav).toHaveAttribute('aria-labelledby', 'chat-history-heading');
  await expect(page.locator('#chat-history-heading')).toContainText(/chat history/i);

  const controlsNav = page.locator('#controls-nav');
  await expect(controlsNav).toHaveAttribute('aria-labelledby', 'controls-nav-heading');
  await expect(page.locator('#controls-nav-heading')).toContainText(/controls/i);

  // Artifacts panel is conditional; validate heading semantics only when rendered.
  const artifactsPanel = page.locator('#artifacts-panel');
  if ((await artifactsPanel.count()) > 0) {
    await expect(artifactsPanel).toHaveAttribute('aria-labelledby', 'artifacts-panel-heading');
    await expect(page.locator('#artifacts-panel-heading')).toContainText(/artifacts/i);
  }
});

test('Right controls panel nav items should expose a visible focus style', async ({ page }) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const controlsToggle = page.locator('#toggle-right-nav');
  await expect(controlsToggle).toBeVisible();

  const toggleFocused = await focusWithKeyboard(page, controlsToggle, 20);
  expect(toggleFocused).toBeTruthy();
  await expect(controlsToggle).toBeFocused();

  const expanded = await controlsToggle.getAttribute('aria-expanded');
  if (expanded !== 'true') {
    await page.keyboard.press('Enter');
  }

  const firstPanelTrigger = page.locator('#controls-nav button[aria-controls^="panel-"]').first();
  await expect(firstPanelTrigger).toBeVisible();

  const panelTriggerFocused = await focusWithKeyboard(page, firstPanelTrigger, 20);
  expect(panelTriggerFocused).toBeTruthy();
  await expect(firstPanelTrigger).toBeFocused();
  await expectVisibleFocusIndicator(firstPanelTrigger);
});

test('Account dropdown items should expose a visible focus style', async ({ page }) => {
  await page.goto('http://localhost:3080/', { timeout: 10000 });

  const accountMenuTrigger = page.getByTestId('nav-user');
  await expect(accountMenuTrigger).toBeVisible();

  // Open with keyboard so the dropdown enters its keyboard-navigation mode.
  await accountMenuTrigger.focus();
  await page.keyboard.press('Enter');

  const firstSelectItem = page.locator('.select-item').first();
  await expect(firstSelectItem).toBeVisible();

  // Ariakit select uses arrow keys to move focus through options.
  let selectItemFocused = false;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await page.keyboard.press('ArrowDown');
    const focusedCount = await page.locator('.select-item:focus').count();
    if (focusedCount > 0) {
      selectItemFocused = true;
      break;
    }
  }

  expect(selectItemFocused).toBeTruthy();
  const focusedSelectItem = page.locator('.select-item:focus').first();
  await expect(focusedSelectItem).toBeFocused();
  await expectVisibleFocusIndicator(focusedSelectItem);
});

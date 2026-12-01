import path from 'path';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type {
  TContentSafetyThresholds,
  TGuardrailReviewerModels,
  TGuardrailsEnabledByClassification,
  TAdminGuardrailReviewerModelsResponse,
  TAdminGuardrailsEnablementResponse,
  TAdminContentSafetyThresholdsResponse,
} from 'librechat-data-provider';
import { runAxe } from './helpers/a11y';

/** Set locally to write PR screenshots; CI leaves it unset so the suite never writes files. */
const screenshotDir = process.env.CAPTURE_SCREENSHOTS_DIR;

const user = {
  id: '507f1f77bcf86cd799439011',
  name: 'Admin fixture',
  email: 'admin@example.com',
  role: 'ADMIN',
  provider: 'local',
  termsAccepted: true,
};

const savedThresholds: TContentSafetyThresholds = {
  unclassified: { hate: 'medium', sexual: 'medium', violence: 'medium', selfHarm: 'low' },
  protected_b: { hate: 'medium', sexual: 'low', violence: 'low', selfHarm: 'low' },
};
const savedResponse: TAdminContentSafetyThresholdsResponse = {
  thresholds: savedThresholds,
  updatedAt: '2026-11-02T14:30:00.000Z',
  updatedBy: user.id,
  updatedByName: user.name,
  updatedByEmail: user.email,
};

/** Clearly fake fixtures for the other Security panel cards so the page renders as in production. */
const fixtures: Record<string, unknown> = {
  '/api/admin/security/overview': { totalUsers: 42, bannedUsersCount: 0, bannedUsers: [] },
  '/api/admin/retention-policy': {
    standardConversationRetentionDays: 30,
    updatedAt: '2026-10-20T13:00:00.000Z',
    updatedBy: user.id,
  },
  '/api/admin/security/protected-b': {
    policies: {
      protected_b: {
        enabled: true,
        allowedModels: { azureOpenAI: ['fixture-model-a'] },
        allowedTools: ['file_search'],
        allowActions: false,
        defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
      },
      unclassified: {
        enabled: true,
        allowedModels: {},
        allowedTools: ['file_search', 'web_search'],
        allowActions: false,
        defaultAgentId: null,
      },
    },
    cabinetConfidenceCaveatEnabled: false,
    updatedAt: '2026-10-28T18:45:00.000Z',
    updatedBy: user.id,
    updatedByName: user.name,
    updatedByEmail: user.email,
    availableModels: { azureOpenAI: ['fixture-model-a', 'fixture-model-b'] },
    availableTools: ['file_search', 'web_search'],
  },
  '/api/endpoints': { agents: { capabilities: ['actions', 'file_search', 'web_search'] } },
  '/api/config': { appTitle: 'Nova', emailLoginEnabled: true, socialLogins: [], interface: {} },
  '/api/user': user,
  '/api/auth/refresh': { token: 'fixture-token', user },
};

/** Rows in display order (Azure AI Content Safety Studio order), per classification group. */
const text = {
  en: {
    title: 'Content Safety filter strength',
    caption: 'Filter strength by category and classification',
    classifications: ['Unclassified', 'Protected B'],
    rows: ['Violence', 'Self-harm', 'Sexual', 'Hate'],
    sliderName: (category: string, classification: string) =>
      `${category} filter strength, ${classification}`,
    valueText: (strength: number) => `Strength ${strength} of 7`,
    effect: (text: number, image: number) =>
      `Blocks text scores of ${text} or higher and image scores of ${image} or higher.`,
    savedValue: (strength: number) => `Saved value: strength ${strength} of 7`,
    direction: ['Low — blocks less', 'High — blocks more'],
    save: 'Save',
    unsaved: 'You have unsaved changes.',
    saved: 'Content Safety thresholds saved.',
    updatedBy: 'Last changed by: Admin fixture (admin@example.com)',
    confirmTitle: 'Loosen Content Safety screening?',
    change:
      'Hate, Protected B: strength 4 to 1 (blocks text scores of 7 or higher and image scores of 6 or higher)',
    cancel: 'Cancel',
    confirm: 'Save and loosen',
    conflict: 'Another administrator saved new thresholds while you were editing',
    loadSaved: 'Load saved values',
  },
  fr: {
    title: 'Intensité du filtrage de Sécurité du contenu',
    caption: 'Intensité du filtrage par catégorie et classification',
    classifications: ['Non classifié', 'Protégé B'],
    rows: ['Violence', 'Automutilation', 'Contenu sexuel', 'Haine'],
    sliderName: (category: string, classification: string) =>
      `Intensité du filtrage pour ${category}, ${classification}`,
    valueText: (strength: number) => `Intensité ${strength} sur 7`,
    effect: (text: number, image: number) =>
      `Bloque le texte à partir du score ${text} et les images à partir du score ${image}.`,
    savedValue: (strength: number) => `Valeur enregistrée : intensité ${strength} sur 7`,
    direction: ['Faible — bloque moins', 'Élevée — bloque davantage'],
    save: 'Sauvegarder',
    unsaved: 'Vous avez des modifications non enregistrées.',
    saved: 'Seuils de Sécurité du contenu enregistrés.',
    updatedBy: 'Dernière modification par : Admin fixture (admin@example.com)',
    confirmTitle: 'Assouplir le filtrage de Sécurité du contenu?',
    change:
      'Haine, Protégé B : intensité 4 à 1 (bloque le texte à partir du score 7 et les images à partir du score 6)',
    cancel: 'Annuler',
    confirm: 'Enregistrer et assouplir',
    conflict: 'Un autre administrateur a enregistré de nouveaux seuils pendant vos modifications',
    loadSaved: 'Charger les valeurs enregistrées',
  },
} as const;

type Language = keyof typeof text;

/** Legacy stored levels keep their cutoffs (low 2, medium 4, high 6) as strengths 6, 4 and 2. */
const levelStrength = { low: 6, medium: 4, high: 2 } as const;
/**
 * Independent oracle for the minimum blocked Azure scores by strength: text is 8 - strength;
 * images (scored 0, 2, 4 or 6) round down to even, never below 2.
 */
const cutoffs: Record<number, readonly [text: number, image: number]> = {
  1: [7, 6],
  2: [6, 6],
  3: [5, 4],
  4: [4, 4],
  5: [3, 2],
  6: [2, 2],
  7: [1, 2],
};
const displayCategories = ['violence', 'selfHarm', 'sexual', 'hate'] as const;

const openSecurityPanel = async (page: Page, language: Language, theme: 'light' | 'dark') => {
  await page.addInitScript(
    ([lang, colorTheme]) => {
      localStorage.setItem('i18nextLng', lang);
      localStorage.setItem('color-theme', colorTheme);
      document.cookie = `lang=${lang}; path=/`;
    },
    [language, theme] as const,
  );
  const api = await mockApi(page);
  await page.goto('/d/admin/security');
  const card = page.getByRole('region', { name: text[language].title, exact: true });
  return { ...api, card };
};

const sliderFor = (card: Locator, language: Language) => (row: number, group: 0 | 1) => {
  const t = text[language];
  return card.getByRole('slider', {
    name: t.sliderName(t.rows[row], t.classifications[group]),
    exact: true,
  });
};

/**
 * Checks the native value, the spoken value text, the visible strength, direction and cutoff
 * lines and, for an unsaved change, the saved strength it replaces.
 */
const expectLevel = async (
  slider: Locator,
  language: Language,
  strength: number,
  savedStrength?: number,
) => {
  const t = text[language];
  const effect = t.effect(...cutoffs[strength]);
  const saved = savedStrength == null ? null : t.savedValue(savedStrength);
  await expect(slider).toHaveValue(String(strength));
  await expect(slider).toHaveAttribute('aria-valuetext', t.valueText(strength));
  await expect(slider).toHaveAccessibleDescription(saved ? `${effect} ${saved}` : effect);
  const row = slider.locator('xpath=ancestor::li[1]');
  await expect(row).toContainText(t.valueText(strength));
  await expect(row).toContainText(t.direction[0]);
  await expect(row).toContainText(t.direction[1]);
  await expect(row).toContainText(effect);
  if (saved) {
    await expect(row).toContainText(saved);
  } else {
    // The saved line is only shown for an unsaved change; match its text without the number.
    await expect(row).not.toContainText(t.savedValue(strength).split(/\d/)[0]);
  }
};

const capture = async (target: Locator, name: string) => {
  if (!screenshotDir) {
    return;
  }
  await target.screenshot({ path: path.join(screenshotDir, name), animations: 'disabled' });
};

type SaveRequest = { thresholds: TContentSafetyThresholds; expectedUpdatedAt: string | null };
type EnablementSaveRequest = {
  enabled: TGuardrailsEnabledByClassification;
  expectedUpdatedAt: string | null;
};
type ReviewerSaveRequest = { models: TGuardrailReviewerModels; expectedUpdatedAt: string | null };

/**
 * Fulfils every API call the Admin Center shell and Security panel make; the server has none.
 * Like the API, a save must name the stored version or it gets a 409; accepted saves persist.
 */
const mockApi = async (page: Page) => {
  const saves: SaveRequest[] = [];
  const enablementSaves: EnablementSaveRequest[] = [];
  // Unsaved: both classifications read as on, Nova's default.
  let enablementResponse: TAdminGuardrailsEnablementResponse = {
    enabled: { unclassified: true, protected_b: true },
    updatedAt: null,
    updatedBy: null,
    updatedByName: null,
    updatedByEmail: null,
  };
  // The saved Protected B reviewer is no longer eligible, so the card must warn about it.
  let reviewerResponse: TAdminGuardrailReviewerModelsResponse = {
    models: { unclassified: null, protected_b: 'azureOpenAI:fixture-retired' },
    options: {
      unclassified: [
        { id: 'azureOpenAI:fixture-model-a', label: 'Fixture model A', labelFr: 'Modèle fictif A' },
        { id: 'azureOpenAI:fixture-model-b', label: 'Fixture model B' },
      ],
      protected_b: [
        { id: 'azureOpenAI:fixture-model-a', label: 'Fixture model A', labelFr: 'Modèle fictif A' },
      ],
    },
    catalogueAvailable: true,
    updatedAt: '2026-11-10T12:00:00.000Z',
    updatedBy: user.id,
    updatedByName: user.name,
    updatedByEmail: user.email,
  };
  const reviewerSaves: ReviewerSaveRequest[] = [];
  let thresholdsResponse = savedResponse;
  const saveAs = (thresholds: TContentSafetyThresholds, updatedAt: string, name: string) => {
    thresholdsResponse = {
      thresholds,
      updatedAt,
      updatedBy: name === user.name ? user.id : '507f1f77bcf86cd799439012',
      updatedByName: name,
      updatedByEmail: name === user.name ? user.email : 'other.admin@example.com',
    };
  };
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (pathname === '/api/admin/security/content-safety-thresholds') {
      if (request.method() === 'PUT') {
        const body = request.postDataJSON() as SaveRequest;
        if (body.expectedUpdatedAt !== thresholdsResponse.updatedAt) {
          return route.fulfill({
            status: 409,
            json: { error_code: 'CONTENT_SAFETY_THRESHOLDS_CONFLICT', message: 'Conflict' },
          });
        }
        saves.push(body);
        saveAs(body.thresholds, '2026-11-16T15:00:00.000Z', user.name);
      }
      return route.fulfill({ json: thresholdsResponse });
    }
    if (pathname === '/api/admin/security/guardrails-enablement') {
      if (request.method() === 'PUT') {
        const body = request.postDataJSON() as EnablementSaveRequest;
        if (body.expectedUpdatedAt !== enablementResponse.updatedAt) {
          return route.fulfill({
            status: 409,
            json: { error_code: 'GUARDRAILS_ENABLEMENT_CONFLICT', message: 'Conflict' },
          });
        }
        enablementSaves.push(body);
        enablementResponse = {
          enabled: body.enabled,
          updatedAt: `2026-11-16T15:0${enablementSaves.length}:00.000Z`,
          updatedBy: user.id,
          updatedByName: user.name,
          updatedByEmail: user.email,
        };
      }
      return route.fulfill({ json: enablementResponse });
    }
    if (pathname === '/api/admin/security/guardrail-reviewer-models') {
      if (request.method() === 'PUT') {
        const body = request.postDataJSON() as ReviewerSaveRequest;
        if (body.expectedUpdatedAt !== reviewerResponse.updatedAt) {
          return route.fulfill({
            status: 409,
            json: { error_code: 'GUARDRAIL_REVIEWER_MODELS_CONFLICT', message: 'Conflict' },
          });
        }
        reviewerSaves.push(body);
        reviewerResponse = {
          ...reviewerResponse,
          models: body.models,
          updatedAt: `2026-11-16T16:0${reviewerSaves.length}:00.000Z`,
        };
      }
      return route.fulfill({ json: reviewerResponse });
    }
    if (pathname in fixtures) {
      return route.fulfill({ json: fixtures[pathname] });
    }
    if (pathname.startsWith('/api/roles/')) {
      return route.fulfill({ json: { name: 'ADMIN', permissions: {} } });
    }
    if (pathname.includes('notifications')) {
      return route.fulfill({ json: { notifications: [], unreadCount: 0 } });
    }
    return route.fulfill({ json: {} });
  });
  /** Simulates another administrator saving from a different page. */
  const otherAdminSaves = (thresholds: TContentSafetyThresholds) =>
    saveAs(thresholds, '2026-11-16T15:05:00.000Z', 'Other admin fixture');
  return { saves, enablementSaves, reviewerSaves, otherAdminSaves };
};

for (const language of ['en', 'fr'] as const) {
  test.describe(`Content Safety thresholds (${language})`, () => {
    test.use({
      storageState: { cookies: [], origins: [] },
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: 'light',
      locale: language === 'fr' ? 'fr-CA' : 'en-CA',
      timezoneId: 'America/Toronto',
    });

    test('card and loosening confirmation are accessible by keyboard', async ({ page }) => {
      const t = text[language];
      const { saves, otherAdminSaves, card } = await openSecurityPanel(page, language, 'light');
      const thresholds = card.getByRole('group', { name: t.caption, exact: true });
      await expect(thresholds).toBeVisible();
      await expect(card.getByText(t.updatedBy)).toBeVisible();

      await expect(card.getByRole('heading', { level: 4 })).toHaveText([...t.classifications]);
      const slider = sliderFor(card, language);
      for (let group = 0; group < 2; group++) {
        const classificationGroup = thresholds.getByRole('group', {
          name: t.classifications[group],
          exact: true,
        });
        await expect(classificationGroup.getByRole('slider')).toHaveCount(4);
        await expect(classificationGroup.locator('label')).toHaveText([...t.rows]);
      }
      const classifications = ['unclassified', 'protected_b'] as const;
      for (let row = 0; row < displayCategories.length; row++) {
        for (const group of [0, 1] as const) {
          const level = savedThresholds[classifications[group]][displayCategories[row]];
          await expectLevel(slider(row, group), language, levelStrength[level]);
        }
      }

      await runAxe(page, 'main');
      await runAxe(page, 'section[aria-labelledby="content-safety-thresholds-title"]');
      await runAxe(page);
      await capture(card, `security-card-${language}.png`);

      // Keyboard only: the Protected B group follows the Unclassified group in the tab order.
      await slider(3, 0).focus();
      await page.keyboard.press('Tab');
      await expect(slider(0, 1)).toBeFocused();
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Tab');
      }
      const protectedBHate = slider(3, 1);
      await expect(protectedBHate).toBeFocused();
      // ArrowRight strengthens; End and Home reach the strongest and weakest ends.
      await page.keyboard.press('ArrowRight');
      await expectLevel(protectedBHate, language, 5, 4);
      await expect(card.getByRole('status').filter({ hasText: t.unsaved })).toBeVisible();
      await page.keyboard.press('End');
      await expectLevel(protectedBHate, language, 7, 4);
      await page.keyboard.press('ArrowRight');
      await expectLevel(protectedBHate, language, 7, 4);
      await page.keyboard.press('Home');
      await expectLevel(protectedBHate, language, 1, 4);
      await page.keyboard.press('ArrowLeft');
      await expectLevel(protectedBHate, language, 1, 4);

      await page.keyboard.press('Tab');
      const save = card.getByRole('button', { name: t.save, exact: true });
      await expect(save).toBeFocused();
      if (language === 'en') {
        await capture(card, 'security-card-dirty-en.png');
      }

      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: t.confirmTitle });
      await expect(dialog).toBeVisible();
      await expect
        .poll(() => dialog.evaluate((node) => node.contains(document.activeElement)))
        .toBe(true);
      await expect(dialog.getByRole('button', { name: t.cancel, exact: true })).toBeFocused();
      await expect(dialog.getByRole('listitem')).toHaveText([t.change]);
      await runAxe(page, '[role="dialog"]');
      await capture(dialog, `confirm-loosen-${language}.png`);

      // Escape cancels without saving and returns focus to Save.
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(save).toBeFocused();
      expect(saves).toEqual([]);

      await page.keyboard.press('Enter');
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Tab');
      await expect(dialog.getByRole('button', { name: t.confirm, exact: true })).toBeFocused();
      await page.keyboard.press('Enter');

      await expect(dialog).toBeHidden();
      await expect
        .poll(() => saves)
        .toEqual([
          {
            thresholds: {
              unclassified: savedThresholds.unclassified,
              protected_b: { ...savedThresholds.protected_b, hate: '7' },
            },
            expectedUpdatedAt: savedResponse.updatedAt,
          },
        ]);
      await expect(card.getByRole('status').filter({ hasText: t.saved })).toBeVisible();
      await expectLevel(protectedBHate, language, 1);
      // Save is disabled once the values match the server, so focus returns to the card heading.
      await expect(card.getByRole('heading', { name: t.title, exact: true })).toBeFocused();
      await expect(save).toBeDisabled();

      // A stale page cannot overwrite another administrator's newer save.
      const newer = {
        ...savedThresholds,
        unclassified: { ...savedThresholds.unclassified, sexual: 'low' },
      } satisfies TContentSafetyThresholds;
      otherAdminSaves(newer);
      const unclassifiedViolence = slider(0, 0);
      await unclassifiedViolence.focus();
      await page.keyboard.press('ArrowRight');
      await expectLevel(unclassifiedViolence, language, 5, 4);
      // Three more Unclassified sliders and four Protected B sliders, then Save.
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press('Tab');
      }
      await expect(save).toBeFocused();
      await page.keyboard.press('Enter');

      await expect(card.getByRole('alert').filter({ hasText: t.conflict })).toBeVisible();
      expect(saves).toHaveLength(1);
      // The draft is kept and focus returns to Save once the newer values are refetched.
      await expectLevel(unclassifiedViolence, language, 5, 4);
      await expect(save).toBeFocused();
      await runAxe(page, 'main');

      const loadSaved = card.getByRole('button', { name: t.loadSaved, exact: true });
      await loadSaved.focus();
      await page.keyboard.press('Enter');
      await expect(unclassifiedViolence).toBeFocused();
      await expectLevel(unclassifiedViolence, language, 4);
      await expectLevel(slider(2, 0), language, 6);
      await expect(card.getByRole('alert')).toHaveCount(0);
    });
  });
}

const enablementText = {
  en: {
    title: 'Nova guardrail screening',
    toggle: (classification: string) => `Screen ${classification} requests`,
    on: 'On: Nova screens these requests.',
    off: 'Off: Nova does not screen these requests.',
    confirmTitle: 'Turn off guardrail screening?',
    change: 'Protected B: screening off',
    confirm: 'Save and turn off',
    saved: 'Guardrail screening saved.',
  },
  fr: {
    title: 'Filtrage des garde-fous de Nova',
    toggle: (classification: string) => `Filtrer les requêtes ${classification}`,
    on: 'Activé : Nova filtre ces requêtes.',
    off: 'Désactivé : Nova ne filtre pas ces requêtes.',
    confirmTitle: 'Désactiver le filtrage des garde-fous?',
    change: 'Protégé B : filtrage désactivé',
    confirm: 'Enregistrer et désactiver',
    saved: 'Filtrage des garde-fous enregistré.',
  },
} as const;

for (const language of ['en', 'fr'] as const) {
  test.describe(`Guardrail screening switches (${language})`, () => {
    test.use({
      storageState: { cookies: [], origins: [] },
      viewport: { width: 1280, height: 900 },
      colorScheme: 'light',
      locale: language === 'fr' ? 'fr-CA' : 'en-CA',
      timezoneId: 'America/Toronto',
    });

    test('turns one classification off and back on by keyboard', async ({ page }) => {
      const t = text[language];
      const e = enablementText[language];
      const { enablementSaves } = await openSecurityPanel(page, language, 'light');
      const card = page.getByRole('region', { name: e.title, exact: true });
      const toggle = (group: 0 | 1) =>
        card.getByRole('checkbox', { name: e.toggle(t.classifications[group]), exact: true });
      await expect(toggle(0)).toBeChecked();
      await expect(toggle(1)).toBeChecked();
      await expect(toggle(1)).toHaveAccessibleDescription(e.on);
      await runAxe(page, 'section[aria-labelledby="guardrails-enablement-title"]');

      // The label makes the pointer target at least 44 by 44 CSS pixels (WCAG 2.5.5).
      const target = await card
        .locator('label[for="guardrails-enablement-protected_b"]')
        .boundingBox();
      expect(target?.height).toBeGreaterThanOrEqual(44);
      expect(target?.width).toBeGreaterThanOrEqual(44);

      await toggle(1).focus();
      await page.keyboard.press('Space');
      await expect(toggle(1)).not.toBeChecked();
      await expect(toggle(1)).toHaveAccessibleDescription(e.off);
      // The other classification is independent.
      await expect(toggle(0)).toBeChecked();
      await expect(card.getByRole('status').filter({ hasText: t.unsaved })).toBeVisible();

      await page.keyboard.press('Tab');
      const save = card.getByRole('button', { name: t.save, exact: true });
      await expect(save).toBeFocused();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: e.confirmTitle });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('listitem')).toHaveText([e.change]);
      await runAxe(page, '[role="dialog"]');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(save).toBeFocused();
      expect(enablementSaves).toEqual([]);

      await page.keyboard.press('Enter');
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Tab');
      await expect(dialog.getByRole('button', { name: e.confirm, exact: true })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect
        .poll(() => enablementSaves)
        .toEqual([
          { enabled: { unclassified: true, protected_b: false }, expectedUpdatedAt: null },
        ]);
      await expect(card.getByRole('status').filter({ hasText: e.saved })).toBeVisible();
      await expect(card.getByRole('heading', { name: e.title, exact: true })).toBeFocused();

      // Restoring needs no confirmation and saves against the new version.
      await toggle(1).focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect.poll(() => enablementSaves.length).toBe(2);
      expect(enablementSaves[1]).toEqual({
        enabled: { unclassified: true, protected_b: true },
        expectedUpdatedAt: '2026-11-16T15:01:00.000Z',
      });
      await expect(toggle(1)).toBeChecked();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await runAxe(page, 'section[aria-labelledby="guardrails-enablement-title"]');
    });
  });
}

const reviewerText = {
  en: {
    title: 'AI review of guardrail blocks',
    group: 'Review model for each classification',
    select: (classification: string) => `Review model, ${classification}`,
    none: 'None (AI review disabled)',
    modelA: 'Fixture model A',
    staleOption: 'azureOpenAI:fixture-retired (no longer eligible)',
    staleWarning:
      'Warning: azureOpenAI:fixture-retired is no longer available or enabled for Protected B and cannot be saved. Choose None or another model.',
    savedNone: 'Saved: None (AI review disabled)',
    saved: 'Guardrail review models saved.',
  },
  fr: {
    title: 'Révision par IA des blocages des garde-fous',
    group: 'Modèle de révision pour chaque classification',
    select: (classification: string) => `Modèle de révision, ${classification}`,
    none: 'Aucun (révision par IA désactivée)',
    modelA: 'Modèle fictif A',
    staleOption: 'azureOpenAI:fixture-retired (n’est plus admissible)',
    staleWarning:
      'Avertissement : azureOpenAI:fixture-retired n’est plus disponible ni activé pour Protégé B et ne peut pas être enregistré. Choisissez Aucun ou un autre modèle.',
    savedNone: 'Enregistré : Aucun (révision par IA désactivée)',
    saved: 'Modèles de révision des garde-fous enregistrés.',
  },
} as const;

for (const language of ['en', 'fr'] as const) {
  test.describe(`Guardrail reviewer models (${language})`, () => {
    test.use({
      storageState: { cookies: [], origins: [] },
      viewport: { width: 1280, height: 900 },
      colorScheme: 'light',
      locale: language === 'fr' ? 'fr-CA' : 'en-CA',
      timezoneId: 'America/Toronto',
    });

    test('clears a stale choice and picks a model by keyboard', async ({ page }) => {
      const t = text[language];
      const r = reviewerText[language];
      const { reviewerSaves } = await openSecurityPanel(page, language, 'light');
      const card = page.getByRole('region', { name: r.title, exact: true });
      const group = card.getByRole('group', { name: r.group, exact: true });
      const picker = (index: 0 | 1) =>
        group.getByRole('combobox', { name: r.select(t.classifications[index]), exact: true });

      await expect(picker(0)).toHaveValue('');
      await expect(picker(0)).toHaveAccessibleDescription(r.savedNone);
      await expect(picker(1)).toHaveValue('azureOpenAI:fixture-retired');
      await expect(picker(1)).toHaveAttribute('aria-invalid', 'true');
      await expect(picker(1).locator('option:checked')).toHaveText(r.staleOption);
      await expect(card.getByText(r.staleWarning, { exact: true })).toBeVisible();
      // Each picker lists None plus only its own classification's eligible models.
      await expect(picker(1).locator('option')).toHaveText([r.none, r.modelA, r.staleOption]);
      await runAxe(page, 'section[aria-labelledby="guardrail-reviewer-title"]');

      // Native selects are reached in order with Tab and keep a 44px pointer target.
      await picker(0).focus();
      await page.keyboard.press('Tab');
      await expect(picker(1)).toBeFocused();
      const box = await picker(1).boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      await picker(1).selectOption({ label: r.none });
      await expect(picker(1)).not.toHaveAttribute('aria-invalid');
      await expect(card.getByText(r.staleWarning, { exact: true })).toHaveCount(0);
      await picker(0).selectOption({ label: r.modelA });
      await expect(card.getByRole('status').filter({ hasText: t.unsaved })).toBeVisible();

      await picker(1).focus();
      await page.keyboard.press('Tab');
      const save = card.getByRole('button', { name: t.save, exact: true });
      await expect(save).toBeFocused();
      await page.keyboard.press('Enter');
      await expect
        .poll(() => reviewerSaves)
        .toEqual([
          {
            models: { unclassified: 'azureOpenAI:fixture-model-a', protected_b: null },
            expectedUpdatedAt: '2026-11-10T12:00:00.000Z',
          },
        ]);
      await expect(card.getByRole('status').filter({ hasText: r.saved })).toBeVisible();
      await expect(card.getByRole('heading', { name: r.title, exact: true })).toBeFocused();
      await runAxe(page, 'section[aria-labelledby="guardrail-reviewer-title"]');
    });
  });
}

test.describe('Content Safety thresholds (en, dark theme and narrow screen)', () => {
  test.use({
    storageState: { cookies: [], origins: [] },
    deviceScaleFactor: 2,
    colorScheme: 'dark',
    locale: 'en-CA',
    timezoneId: 'America/Toronto',
  });

  test('stays accessible in the dark theme', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const { card } = await openSecurityPanel(page, 'en', 'dark');
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    await expectLevel(sliderFor(card, 'en')(0, 0), 'en', 4);
    await runAxe(page, 'section[aria-labelledby="content-safety-thresholds-title"]');
    await capture(card, 'security-card-dark-en.png');
  });

  test('reflows at 400px without horizontal scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 900 });
    const { card } = await openSecurityPanel(page, 'en', 'light');
    const slider = sliderFor(card, 'en')(0, 0);
    await expectLevel(slider, 'en', 4);
    expect(await card.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    // The whole input is the pointer target, at least 44 by 44 CSS pixels (WCAG 2.5.5).
    const box = await slider.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
    await runAxe(page, 'section[aria-labelledby="content-safety-thresholds-title"]');
    await capture(card, 'security-card-narrow-en.png');
  });
});

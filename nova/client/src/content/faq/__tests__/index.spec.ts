import {
  enContent,
  frContent,
  getFAQContent,
  validateFAQContent,
  validateFAQLocaleParity,
} from '..';

const contentText = (content: typeof enContent) => JSON.stringify(content);

describe('FAQ academy content', () => {
  it('returns localized content for English and French locales', () => {
    expect(getFAQContent({ langcode: 'fr-CA' }).title).toBe(frContent.title);
    expect(getFAQContent({ langcode: 'en-CA' }).title).toBe(enContent.title);
  });

  it('returns classification guidance based on the enabled workflow', () => {
    const disabledText = contentText(
      getFAQContent({ langcode: 'en-CA', protectedBEnabled: false }),
    );
    const enabledText = contentText(getFAQContent({ langcode: 'en-CA', protectedBEnabled: true }));

    expect(disabledText).toContain('approved for **Unclassified** information only');
    expect(enabledText).toContain('Protected B workflow with the Protected B agent selected');
    expect(enabledText).toContain('cannot be downgraded back to Unclassified');
  });

  it('validates ids, freshness metadata, sources, and locale structure', () => {
    expect(validateFAQContent(enContent)).toEqual([]);
    expect(validateFAQContent(frContent)).toEqual([]);
    expect(validateFAQLocaleParity(enContent, frContent)).toEqual([]);
  });

  it('adds current research, agent, accessibility, memory, and mode guidance', () => {
    const categoryIds = enContent.categories.map((category) => category.id);
    expect(categoryIds).toEqual(
      expect.arrayContaining([
        'research-evidence',
        'agents-workflows',
        'accessibility-official-languages',
      ]),
    );

    const itemIds = enContent.categories.flatMap((category) =>
      category.items.map((item) => item.id),
    );
    expect(itemIds).toEqual(
      expect.arrayContaining(['cp-8', 'fd-6', 'mf-6', 'mf-7', 're-1', 'aw-4', 'ol-2']),
    );
  });

  it('separates Protected B source analysis from Unclassified public research tools', () => {
    const getItem = (content: typeof enContent, categoryId: string, itemId: string) =>
      content.categories
        .find((category) => category.id === categoryId)
        ?.items.find((item) => item.id === itemId);
    const enResearch = getItem(enContent, 'research-evidence', 're-1');
    const frResearch = getItem(frContent, 'research-evidence', 're-1');
    const enPrivacy = getItem(enContent, 'privacy-security', 'ps-1');
    const enArtifacts = getItem(enContent, 'models-features', 'mf-4');
    const frArtifacts = getItem(frContent, 'models-features', 'mf-4');

    expect(enResearch?.answer).toContain('neither is available in Protected B');
    expect(enResearch?.answer).toContain('attached a file or selected a Knowledge Base');
    expect(frResearch?.answer).toContain('aucun n’est disponible dans Protégé B');
    expect(frResearch?.answer).toContain('un fichier ou une base de connaissances est sélectionné');
    expect(enPrivacy?.question).toBe(
      'Can I enter Protected B information? What about classified information?',
    );
    expect(enArtifacts?.answer).toContain('Artifacts are available only in Work mode');
    expect(frArtifacts?.answer).toContain('artefacts sont disponibles seulement en mode Travail');
  });

  it('removes stale volatile product claims in both languages', () => {
    const combinedText = `${contentText(enContent)} ${contentText(frContent)}`;
    expect(combinedText).not.toMatch(/GPT-4o|GPT-4\.1|GPT-4o-mini|Anthropic \(Claude\)/);
    expect(combinedText).not.toMatch(/20 MB per file|20 Mo par fichier/);
    expect(combinedText).not.toContain('planned for a future release');
    expect(combinedText).not.toContain('prévue pour une version future');
    expect(combinedText).not.toContain('There is no bulk delete option at this time');
    expect(combinedText).not.toContain('pas d’option de suppression en masse');
    expect(combinedText).not.toContain('the AI won’t remember previous chats');
    expect(combinedText).not.toContain('ne se souviendra pas des discussions précédentes');
  });

  it('marks configuration-dependent answers and links them to learning', () => {
    const modelsCategory = enContent.categories.find(
      (category) => category.id === 'models-features',
    );
    const modeItem = modelsCategory?.items.find((item) => item.id === 'mf-6');
    expect(modeItem?.applicability.verificationStatus).toBe('verify-in-current-config');
    expect(modeItem?.relatedModuleIds).toContain('getting-started');
    expect(modeItem?.relatedLabIds).toContain('choose-the-right-nova');
    expect(modeItem?.relatedRoute).toBe('/c/new');
  });

  it('keeps support placeholders and current source registries in both locales', () => {
    expect(enContent.contactDescription).toContain('{{SUPPORT_TEAMS_CHANNEL}}');
    expect(frContent.contactDescription).toContain('{{SUPPORT_TEAMS_CHANNEL}}');
    expect(enContent.sources.map((source) => source.id)).toContain('gc-agentic-ai-guide');
    expect(frContent.sources.map((source) => source.id)).toContain('gc-agentic-ai-guide');
    expect(enContent.sources.map((source) => source.id)).toContain('nova-data-handling-notice');
    expect(frContent.sources.map((source) => source.id)).toContain('nova-data-handling-notice');
  });
});

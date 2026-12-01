import { enContent, frContent, getLearningHubContent } from '..';

const contentText = (content: typeof enContent) => JSON.stringify(content);

describe('Learning Hub content', () => {
  it('returns French content for fr locales', () => {
    expect(getLearningHubContent({ langcode: 'fr-CA' }).title).toBe(frContent.title);
  });

  it('returns English content for non-fr locales', () => {
    expect(getLearningHubContent({ langcode: 'en-CA' }).title).toBe(enContent.title);
  });

  it('returns Protected B learning guidance only when enabled', () => {
    const enabledContent = getLearningHubContent({
      langcode: 'en-CA',
      protectedBEnabled: true,
    });
    const disabledContent = getLearningHubContent({
      langcode: 'en-CA',
      protectedBEnabled: false,
    });

    expect(enabledContent.disclaimer).toContain('Protected B');
    expect(enabledContent.disclaimer).not.toBe(disabledContent.disclaimer);
    expect(disabledContent.disclaimer).toContain('unclassified');
  });

  it('includes Protected A, one-way promotion, and blocked upload guidance when enabled', () => {
    const enabledText = contentText(
      getLearningHubContent({
        langcode: 'en-CA',
        protectedBEnabled: true,
      }),
    );

    expect(enabledText).toContain('Protected A or Protected B material');
    expect(enabledText).toContain('Unclassified chat can become a Protected B chat');
    expect(enabledText).toContain('cannot be downgraded back to Unclassified');
    expect(enabledText).toContain('Unclassified, Protected A, and Protected B');
    expect(enabledText).toContain('Cabinet Confidences');
    expect(enabledText).toContain('Litigation Privilege');
    expect(enabledText).toContain('Negotiations Confidence');
    expect(enabledText).toContain('Solicitor-Client Privilege');
    expect(enabledText).toContain('Secret');
  });

  it('keeps module ids aligned between English and French', () => {
    const enIds = enContent.modules.map((module) => module.id);
    const frIds = frContent.modules.map((module) => module.id);
    expect(frIds).toEqual(enIds);
    expect(enIds.length).toBeGreaterThanOrEqual(9);
  });

  it('includes new modules in both locales', () => {
    const newModuleIds = ['getting-started', 'files-and-documents', 'multi-turn-conversations'];
    const enIds = enContent.modules.map((module) => module.id);
    const frIds = frContent.modules.map((module) => module.id);
    expect(enIds).toEqual(expect.arrayContaining(newModuleIds));
    expect(frIds).toEqual(expect.arrayContaining(newModuleIds));
  });

  it('has icon field on all modules', () => {
    for (const module of enContent.modules) {
      expect(module.icon).toBeTruthy();
    }
    for (const module of frContent.modules) {
      expect(module.icon).toBeTruthy();
    }
  });

  it('includes official OpenAI prompting resources in both locales', () => {
    const requiredLinks = [
      'https://help.openai.com/en/articles/6654000-best-practices-for-prompt-engineering-with-the-openai-api',
      'https://developers.openai.com/cookbook/examples/gpt-5/gpt-5-2_prompting_guide/',
      'https://developers.openai.com/cookbook/examples/gpt-5/gpt-5_prompting_guide/',
    ];

    const enLinks = enContent.resources.map((resource) => resource.href);
    const frLinks = frContent.resources.map((resource) => resource.href);

    expect(enLinks).toEqual(expect.arrayContaining(requiredLinks));
    expect(frLinks).toEqual(expect.arrayContaining(requiredLinks));
  });

  it('uses current Government of Canada guidance URLs', () => {
    const enGovResource = enContent.resources.find(
      (resource) => resource.id === 'tbs-responsible-ai',
    );
    const frGovResource = frContent.resources.find(
      (resource) => resource.id === 'tbs-responsible-ai',
    );

    expect(enGovResource?.href).toBe(
      'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/guide-use-generative-ai.html',
    );
    expect(frGovResource?.href).toBe(
      'https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/innovations-gouvernementales-numeriques/utilisation-responsable-ai/guide-utilisation-intelligence-artificielle-generative.html',
    );
  });
});

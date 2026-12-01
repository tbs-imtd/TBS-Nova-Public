import { enContent as enFAQContent, frContent as frFAQContent } from '../../faq';
import {
  enContent,
  frContent,
  getLearningHubContent,
  validateAcademyRelationships,
  validateLearningHubContent,
  validateLearningLocaleParity,
} from '..';

const contentText = (content: typeof enContent) => JSON.stringify(content);

describe('Learning Hub academy content', () => {
  it('returns localized content for English and French locales', () => {
    expect(getLearningHubContent({ langcode: 'fr-CA' }).title).toBe(frContent.title);
    expect(getLearningHubContent({ langcode: 'en-CA' }).title).toBe(enContent.title);
  });

  it('returns Protected B guidance only when that workflow is enabled', () => {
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
    expect(enabledContent.modules[0].applicability.classifications).toContain('protected-b');
    expect(disabledContent.modules[0].applicability.classifications).toEqual(['unclassified']);
  });

  it('ships the complete academy structure in both locales', () => {
    expect(enContent.modules).toHaveLength(12);
    expect(enContent.paths).toHaveLength(8);
    expect(enContent.labs).toHaveLength(10);
    expect(enContent.knowledgeChecks).toHaveLength(10);
    expect(frContent.modules).toHaveLength(enContent.modules.length);
    expect(frContent.paths).toHaveLength(enContent.paths.length);
    expect(frContent.labs).toHaveLength(enContent.labs.length);
    expect(frContent.knowledgeChecks).toHaveLength(enContent.knowledgeChecks.length);
  });

  it('validates ids, governance, sources, dates, durations, and internal relationships', () => {
    expect(validateLearningHubContent(enContent)).toEqual([]);
    expect(validateLearningHubContent(frContent)).toEqual([]);
    expect(validateLearningLocaleParity(enContent, frContent)).toEqual([]);
    expect(validateAcademyRelationships(enContent, enFAQContent)).toEqual([]);
    expect(validateAcademyRelationships(frContent, frFAQContent)).toEqual([]);
  });

  it('provides required metadata on every module', () => {
    for (const module of enContent.modules) {
      expect(module.durationMinutes).toBeGreaterThan(0);
      expect(module.roles.length).toBeGreaterThan(0);
      expect(module.applicability.capabilities.length).toBeGreaterThan(0);
      expect(module.governance.owner).toBeTruthy();
      expect(module.governance.sourceIds.length).toBeGreaterThan(0);
      expect(Date.parse(module.governance.reviewBy)).toBeGreaterThanOrEqual(
        Date.parse(module.governance.lastVerifiedAt),
      );
    }
  });

  it('provides safe, localized starter content for every practice lab', () => {
    for (let index = 0; index < enContent.labs.length; index += 1) {
      const enLab = enContent.labs[index];
      const frLab = frContent.labs[index];
      expect(enLab.starterPrompt.length).toBeGreaterThan(80);
      expect(enLab.disposableConversation).toBe(true);
      expect(frLab?.id).toBe(enLab.id);
      expect(frLab?.starterPrompt.length).toBeGreaterThan(80);
      expect(frLab?.starterPrompt).not.toBe(enLab.starterPrompt);
    }
  });

  it('provides localized capability explanations for inline learning', () => {
    for (const capability of Object.keys(enContent.labels.capabilityLabels)) {
      const id = capability as keyof typeof enContent.labels.capabilityDescriptions;
      expect(enContent.labels.capabilityDescriptions[id].length).toBeGreaterThan(40);
      expect(frContent.labels.capabilityDescriptions[id].length).toBeGreaterThan(40);
      expect(frContent.labels.capabilityDescriptions[id]).not.toBe(
        enContent.labels.capabilityDescriptions[id],
      );
    }
  });

  it('states the classification and mode boundaries for research tools and Artifacts', () => {
    expect(enContent.labels.capabilityDescriptions['web-search']).toContain(
      'unavailable in Protected B',
    );
    expect(enContent.labels.capabilityDescriptions['deep-research']).toContain(
      'unavailable in Protected B',
    );
    expect(enContent.labels.capabilityDescriptions['source-analysis']).toContain(
      'In Protected B only',
    );
    expect(enContent.labels.capabilityDescriptions['source-analysis']).toContain(
      'at least one source',
    );
    expect(enContent.labels.capabilityDescriptions.artifacts).toContain('Work mode only');
    expect(frContent.labels.capabilityDescriptions['web-search']).toContain(
      'pas disponible dans Protégé B',
    );
    expect(frContent.labels.capabilityDescriptions['source-analysis']).toContain(
      'Dans Protégé B seulement',
    );
    expect(frContent.labels.capabilityDescriptions.artifacts).toContain('mode Travail seulement');
  });

  it('includes current authoritative and external learning sources', () => {
    const sourceIds = enContent.sources.map((source) => source.id);
    expect(sourceIds).toEqual(
      expect.arrayContaining([
        'nova-data-handling-notice',
        'gc-generative-ai-guide',
        'gc-agentic-ai-guide',
        'csps-generative-ai',
        'gc-ai-strategy',
        'openai-current-model-guide',
        'openai-workspace-agents',
      ]),
    );
    expect(
      enContent.sources.find((source) => source.id === 'nova-data-handling-notice')?.href,
    ).toBe('#privacy');
    expect(
      frContent.sources.find((source) => source.id === 'gc-generative-ai-daily-work')?.href,
    ).toContain('ia-generative-votre-travail-quotidien.html');
  });

  it('removes retired model-specific and false no-internet guidance', () => {
    const combinedText = `${contentText(enContent)} ${contentText(frContent)}`;
    expect(combinedText).not.toMatch(/GPT-5\.2|gpt-5-2|GPT-4o|GPT-4\.1/);
    expect(combinedText).not.toContain('does not have access to the internet');
    expect(combinedText).not.toContain("n'a pas accès à Internet");
  });
});

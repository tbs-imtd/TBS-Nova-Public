import {
  ACADEMY_LAST_VERIFIED_AT,
  ACADEMY_POLICY_REVIEW_BY,
  ACADEMY_PRODUCT_REVIEW_BY,
} from '../learning/academy.shared';
import type {
  ContentVerificationStatus,
  LearningCapability,
  LearningClassification,
  LearningLabId,
  LearningModuleId,
  LearningRole,
} from '../learning/types';
import type {
  FAQCategoryId,
  FAQItemDraft,
  FAQItemMetadata,
  FAQItemMetadataResolver,
} from './types';

type FAQMetadataText = {
  availabilityByCategory: Record<FAQCategoryId, string>;
  categoryKeywords: Record<FAQCategoryId, string[]>;
  productUpdateTrigger: string;
  policyUpdateTrigger: string;
};

const defaultModulesByCategory: Record<FAQCategoryId, LearningModuleId[]> = {
  'getting-started': ['getting-started'],
  'privacy-security': ['policy-and-security'],
  'conversations-prompts': ['prompt-engineering', 'multi-turn-conversations'],
  'files-documents': ['files-and-documents'],
  'models-features': ['getting-started', 'advanced-operations'],
  'research-evidence': ['research-and-evidence'],
  'agents-workflows': ['agents-skills-and-workflows'],
  'accessibility-official-languages': ['accessibility-and-official-languages'],
  troubleshooting: ['getting-started'],
  'policies-responsible-use': ['policy-and-security', 'review-and-quality'],
};

const capabilitiesByCategory: Record<FAQCategoryId, LearningCapability[]> = {
  'getting-started': ['chat', 'work', 'classification'],
  'privacy-security': ['classification', 'protected-b', 'memory', 'human-review'],
  'conversations-prompts': ['chat', 'work', 'memory', 'human-review'],
  'files-documents': ['files', 'knowledge-bases', 'source-analysis', 'human-review'],
  'models-features': ['chat', 'work', 'reasoning-effort', 'code-interpreter', 'artifacts'],
  'research-evidence': ['web-search', 'deep-research', 'source-analysis', 'human-review'],
  'agents-workflows': ['agents', 'agent-builder', 'skills', 'subagents', 'human-review'],
  'accessibility-official-languages': ['bilingual-output', 'accessibility', 'human-review'],
  troubleshooting: ['chat', 'work', 'files'],
  'policies-responsible-use': ['classification', 'bilingual-output', 'human-review'],
};

const configuredCategories = new Set<FAQCategoryId>([
  'files-documents',
  'models-features',
  'research-evidence',
  'agents-workflows',
]);

const policyCategories = new Set<FAQCategoryId>([
  'privacy-security',
  'accessibility-official-languages',
  'policies-responsible-use',
]);

const sourceIdsByCategory: Record<FAQCategoryId, string[]> = {
  'getting-started': ['nova-current-interface', 'nova-terms'],
  'privacy-security': ['nova-terms', 'nova-data-handling-notice', 'gc-generative-ai-guide'],
  'conversations-prompts': ['nova-current-interface', 'nova-terms'],
  'files-documents': ['nova-current-interface', 'nova-terms'],
  'models-features': ['nova-current-interface', 'openai-current-model-guide'],
  'research-evidence': ['nova-current-interface', 'gc-generative-ai-guide', 'openai-deep-research'],
  'agents-workflows': ['nova-current-interface', 'nova-terms'],
  'accessibility-official-languages': ['gc-generative-ai-guide', 'gc-digital-standards'],
  troubleshooting: ['nova-current-interface'],
  'policies-responsible-use': [
    'nova-terms',
    'gc-generative-ai-guide',
    'gc-generative-ai-daily-work',
  ],
};

const relatedModulesByItem: Record<string, LearningModuleId[]> = {
  'cp-1': ['multi-turn-conversations', 'context-engineering'],
  'cp-3': ['prompt-engineering'],
  'cp-7': ['prompt-engineering'],
  'cp-8': ['context-engineering'],
  'fd-4': ['files-and-documents', 'review-and-quality'],
  'fd-6': ['files-and-documents', 'context-engineering'],
  'mf-6': ['getting-started', 'advanced-operations'],
  'mf-7': ['context-engineering', 'advanced-operations'],
  're-3': ['research-and-evidence', 'review-and-quality'],
  'aw-4': ['agents-skills-and-workflows', 'review-and-quality'],
  'ol-2': ['accessibility-and-official-languages', 'review-and-quality'],
  'pr-2': ['review-and-quality'],
};

const relatedLabsByItem: Record<string, LearningLabId[]> = {
  'ps-1': ['choose-the-right-nova'],
  'ps-2': ['choose-the-right-nova'],
  'cp-3': ['prompt-lab'],
  'cp-8': ['memory-lab'],
  'fd-4': ['file-analysis-lab'],
  'fd-6': ['file-analysis-lab'],
  'mf-6': ['choose-the-right-nova'],
  'mf-7': ['reasoning-effort-lab'],
  're-1': ['deep-research-mission'],
  're-2': ['deep-research-mission'],
  're-3': ['source-and-citation-lab'],
  're-4': ['deep-research-mission'],
  'aw-1': ['agent-builder-studio'],
  'aw-2': ['agent-builder-studio'],
  'aw-3': ['agent-builder-studio'],
  'aw-4': ['agent-builder-studio'],
  'aw-5': ['agent-builder-studio', 'quality-red-team-challenge'],
  'ol-1': ['bilingual-accessibility-review'],
  'ol-2': ['bilingual-accessibility-review'],
  'ol-3': ['bilingual-accessibility-review'],
  'pr-2': ['quality-red-team-challenge'],
  'pr-3': ['quality-red-team-challenge'],
};

const routeByItem: Record<string, string> = {
  'gs-4': '/c/new',
  'gs-6': '/d/learn',
  'cp-7': '/prompts',
  'fd-1': '/c/new',
  'fd-6': '/c/new',
  'mf-6': '/c/new',
  'mf-7': '/c/new',
  're-1': '/c/new',
  're-2': '/c/new',
  're-4': '/c/new',
  'aw-1': '/agents',
  'aw-2': '/skills',
  'aw-4': '/agents/new',
  'ol-1': '/c/new',
};

const allEmployeeRoles: LearningRole[] = ['all-employees'];
const advancedRoles: LearningRole[] = ['analyst', 'digital-it', 'champion', 'administrator'];

const getRoles = (categoryId: FAQCategoryId): LearningRole[] =>
  categoryId === 'agents-workflows' ? advancedRoles : allEmployeeRoles;

const getVerificationStatus = (categoryId: FAQCategoryId): ContentVerificationStatus =>
  configuredCategories.has(categoryId) ? 'verify-in-current-config' : 'verified';

export const createFAQMetadataResolver = (
  protectedBEnabled: boolean,
  text: FAQMetadataText,
): FAQItemMetadataResolver => {
  const classifications: LearningClassification[] = protectedBEnabled
    ? ['unclassified', 'protected-b']
    : ['unclassified'];

  return (item: FAQItemDraft, categoryId: FAQCategoryId): FAQItemMetadata => {
    const verificationStatus = getVerificationStatus(categoryId);
    const isPolicy = policyCategories.has(categoryId);

    return {
      keywords: [...text.categoryKeywords[categoryId], item.question],
      roles: getRoles(categoryId),
      relatedModuleIds: relatedModulesByItem[item.id] ?? defaultModulesByCategory[categoryId],
      relatedLabIds: relatedLabsByItem[item.id] ?? [],
      relatedRoute: routeByItem[item.id],
      applicability: {
        modes: categoryId === 'agents-workflows' ? ['work'] : ['chat', 'work'],
        classifications,
        capabilities: capabilitiesByCategory[categoryId],
        availabilityNote: text.availabilityByCategory[categoryId],
        verificationStatus,
      },
      governance: {
        owner: 'Nova Product and Enablement / Produit et habilitation Nova',
        lastVerifiedAt: ACADEMY_LAST_VERIFIED_AT,
        reviewBy: isPolicy ? ACADEMY_POLICY_REVIEW_BY : ACADEMY_PRODUCT_REVIEW_BY,
        sourceIds: sourceIdsByCategory[categoryId],
        verificationStatus,
        updateTrigger: isPolicy ? text.policyUpdateTrigger : text.productUpdateTrigger,
      },
    };
  };
};

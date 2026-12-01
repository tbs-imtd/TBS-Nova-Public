import type {
  ContentGovernance,
  ContentVerificationStatus,
  LearningClassification,
  LearningLab,
  LearningLabId,
  LearningModuleId,
  LearningModuleMetadata,
} from './types';

type LearningLabDraft = Omit<LearningLab, 'instructionIds'>;

const LAB_INSTRUCTION_IDS: Record<LearningLabId, string[]> = {
  'choose-the-right-nova': ['select-scenario', 'choose-workflow', 'review-choice'],
  'prompt-lab': ['rewrite-request', 'compare-responses', 'apply-rubric'],
  'source-and-citation-lab': [
    'review-source-packet',
    'verify-claim-support',
    'correct-evidence-matrix',
  ],
  'deep-research-mission': ['scope-question', 'review-plan', 'inspect-citations'],
  'file-analysis-lab': ['upload-synthetic-files', 'extract-with-locations', 'validate-sample'],
  'memory-lab': ['classify-context', 'inspect-memory', 'predict-new-conversation'],
  'reasoning-effort-lab': ['run-effort-comparison', 'compare-results', 'choose-setting'],
  'agent-builder-studio': ['complete-design-brief', 'minimize-capabilities', 'test-boundaries'],
  'bilingual-accessibility-review': ['compare-languages', 'record-issues', 'check-accessibility'],
  'quality-red-team-challenge': ['review-package', 'identify-risks', 'define-closure-evidence'],
};

export const attachLabInstructionIds = (labs: LearningLabDraft[]): LearningLab[] =>
  labs.map((lab) => ({ ...lab, instructionIds: LAB_INSTRUCTION_IDS[lab.id] }));

export const ACADEMY_CONTENT_VERSION = '2026.07.31';
export const ACADEMY_LAST_VERIFIED_AT = '2026-07-31';
export const ACADEMY_PRODUCT_REVIEW_BY = '2026-08-31';
export const ACADEMY_POLICY_REVIEW_BY = '2026-10-31';

type AcademyMetadataText = {
  standardAvailability: string;
  configuredAvailability: string;
  protectedAvailability: string;
  productUpdateTrigger: string;
  policyUpdateTrigger: string;
};

const createGovernance = (
  sourceIds: string[],
  verificationStatus: ContentVerificationStatus,
  updateTrigger: string,
  reviewBy = ACADEMY_PRODUCT_REVIEW_BY,
): ContentGovernance => ({
  owner: 'Nova Product and Enablement / Produit et habilitation Nova',
  lastVerifiedAt: ACADEMY_LAST_VERIFIED_AT,
  reviewBy,
  sourceIds,
  verificationStatus,
  updateTrigger,
});

export const createModuleMetadata = (
  protectedBEnabled: boolean,
  text: AcademyMetadataText,
): Record<LearningModuleId, LearningModuleMetadata> => {
  const classifications: LearningClassification[] = protectedBEnabled
    ? ['unclassified', 'protected-b']
    : ['unclassified'];
  const productGovernance = (sourceIds: string[], configured = false) =>
    createGovernance(
      sourceIds,
      configured ? 'verify-in-current-config' : 'verified',
      text.productUpdateTrigger,
    );
  const policyGovernance = (sourceIds: string[]) =>
    createGovernance(sourceIds, 'verified', text.policyUpdateTrigger, ACADEMY_POLICY_REVIEW_BY);

  return {
    'getting-started': {
      checklistItemIds: ['classification-boundary', 'navigation-basics', 'first-prompt-review'],
      durationMinutes: 15,
      difficulty: 'foundational',
      prerequisiteModuleIds: [],
      roles: ['all-employees'],
      applicability: {
        modes: ['chat', 'work'],
        classifications,
        capabilities: ['chat', 'work', 'classification', 'reasoning-effort', 'human-review'],
        availabilityNote: text.standardAvailability,
        verificationStatus: 'verified',
      },
      governance: productGovernance(['nova-current-interface', 'nova-terms', 'csps-generative-ai']),
      relatedFAQItemIds: ['gs-1', 'gs-4', 'mf-6', 'mf-7'],
      relatedRoute: '/c/new',
      knowledgeCheckIds: ['check-classification-and-mode'],
      labIds: ['choose-the-right-nova'],
    },
    'prompt-engineering': {
      checklistItemIds: ['structured-prompt', 'classification-check', 'surface-assumptions'],
      durationMinutes: 30,
      difficulty: 'foundational',
      prerequisiteModuleIds: ['getting-started'],
      roles: ['all-employees'],
      applicability: {
        modes: ['chat', 'work'],
        classifications,
        capabilities: ['chat', 'work', 'bilingual-output', 'human-review'],
        availabilityNote: text.standardAvailability,
        verificationStatus: 'verified',
      },
      governance: productGovernance(['gc-generative-ai-guide', 'openai-current-model-guide']),
      relatedFAQItemIds: ['cp-3', 'cp-7'],
      relatedRoute: '/prompts',
      knowledgeCheckIds: ['check-prompt-quality'],
      labIds: ['prompt-lab'],
    },
    'files-and-documents': {
      checklistItemIds: ['approved-files', 'verify-extraction', 'specific-analysis-request'],
      durationMinutes: 35,
      difficulty: 'intermediate',
      prerequisiteModuleIds: ['getting-started'],
      roles: ['all-employees', 'analyst', 'program-delivery'],
      applicability: {
        modes: ['chat', 'work'],
        classifications,
        capabilities: ['files', 'knowledge-bases', 'source-analysis', 'human-review'],
        availabilityNote: text.configuredAvailability,
        verificationStatus: 'verify-in-current-config',
      },
      governance: productGovernance(['nova-current-interface', 'nova-terms'], true),
      relatedFAQItemIds: ['fd-1', 'fd-2', 'fd-3', 'fd-5', 'fd-6'],
      relatedRoute: '/c/new',
      knowledgeCheckIds: ['check-file-evidence'],
      labIds: ['file-analysis-lab'],
    },
    'context-engineering': {
      checklistItemIds: ['approved-context', 'clarify-missing-data', 'decision-ready-output'],
      durationMinutes: 30,
      difficulty: 'intermediate',
      prerequisiteModuleIds: ['prompt-engineering'],
      roles: ['all-employees', 'analyst'],
      applicability: {
        modes: ['chat', 'work'],
        classifications,
        capabilities: ['memory', 'reasoning-effort', 'knowledge-bases', 'human-review'],
        availabilityNote: text.configuredAvailability,
        verificationStatus: 'verify-in-current-config',
      },
      governance: productGovernance(['nova-current-interface', 'nova-terms'], true),
      relatedFAQItemIds: ['cp-1', 'cp-4', 'cp-8', 'ps-8'],
      relatedRoute: '/c/new',
      knowledgeCheckIds: ['check-memory-boundaries', 'check-reasoning-effort'],
      labIds: ['memory-lab', 'reasoning-effort-lab'],
    },
    'multi-turn-conversations': {
      checklistItemIds: ['specific-feedback', 'start-fresh', 'preserve-substance'],
      durationMinutes: 25,
      difficulty: 'intermediate',
      prerequisiteModuleIds: ['prompt-engineering'],
      roles: ['all-employees'],
      applicability: {
        modes: ['chat', 'work'],
        classifications,
        capabilities: ['chat', 'work', 'memory', 'human-review'],
        availabilityNote: text.standardAvailability,
        verificationStatus: 'verified',
      },
      governance: productGovernance(['nova-current-interface']),
      relatedFAQItemIds: ['cp-1', 'cp-2', 'cp-5'],
      relatedRoute: '/c/new',
      knowledgeCheckIds: ['check-prompt-quality'],
      labIds: ['prompt-lab'],
    },
    'policy-and-security': {
      checklistItemIds: [
        'sanitize-inputs',
        'confirm-classification',
        'human-review',
        'source-traceability',
      ],
      durationMinutes: 35,
      difficulty: 'foundational',
      prerequisiteModuleIds: ['getting-started'],
      roles: ['all-employees', 'manager-executive', 'champion', 'administrator'],
      applicability: {
        modes: ['chat', 'work'],
        classifications,
        capabilities: ['classification', 'protected-b', 'human-review'],
        availabilityNote: protectedBEnabled
          ? text.protectedAvailability
          : text.standardAvailability,
        verificationStatus: 'verified',
      },
      governance: policyGovernance([
        'nova-terms',
        'gc-generative-ai-guide',
        'gc-generative-ai-daily-work',
      ]),
      relatedFAQItemIds: ['ps-1', 'ps-2', 'ps-3', 'ps-4', 'pr-2', 'pr-4'],
      knowledgeCheckIds: ['check-classification-and-mode', 'check-human-review'],
      labIds: ['choose-the-right-nova', 'quality-red-team-challenge'],
    },
    'branch-playbooks': {
      checklistItemIds: [
        'match-workflow-audience',
        'include-constraints-approvals',
        'accountable-owner-review',
      ],
      durationMinutes: 45,
      difficulty: 'intermediate',
      prerequisiteModuleIds: ['prompt-engineering', 'policy-and-security'],
      roles: [
        'analyst',
        'manager-executive',
        'communications',
        'finance-procurement',
        'human-resources',
        'program-delivery',
        'digital-it',
      ],
      applicability: {
        modes: ['chat', 'work'],
        classifications,
        capabilities: ['chat', 'work', 'files', 'bilingual-output', 'human-review'],
        availabilityNote: text.standardAvailability,
        verificationStatus: 'verified',
      },
      governance: productGovernance(['gc-generative-ai-daily-work']),
      relatedFAQItemIds: ['pr-2', 'pr-3'],
      relatedRoute: '/c/new',
      knowledgeCheckIds: ['check-human-review'],
      labIds: ['bilingual-accessibility-review', 'quality-red-team-challenge'],
    },
    'review-and-quality': {
      checklistItemIds: [
        'verify-high-impact-claims',
        'validate-policy-statements',
        'bound-recommendation',
      ],
      durationMinutes: 35,
      difficulty: 'intermediate',
      prerequisiteModuleIds: ['prompt-engineering'],
      roles: ['all-employees', 'manager-executive', 'champion'],
      applicability: {
        modes: ['chat', 'work'],
        classifications,
        capabilities: ['source-analysis', 'bilingual-output', 'accessibility', 'human-review'],
        availabilityNote: text.standardAvailability,
        verificationStatus: 'verified',
      },
      governance: policyGovernance(['gc-generative-ai-guide', 'gc-generative-ai-daily-work']),
      relatedFAQItemIds: ['pr-2', 'pr-3', 're-3', 'ol-2'],
      knowledgeCheckIds: ['check-source-quality', 'check-human-review'],
      labIds: ['source-and-citation-lab', 'quality-red-team-challenge'],
    },
    'advanced-operations': {
      checklistItemIds: ['enabled-features-only', 'prompt-ownership', 'version-updates'],
      durationMinutes: 55,
      difficulty: 'advanced',
      prerequisiteModuleIds: ['context-engineering', 'review-and-quality'],
      roles: ['analyst', 'digital-it', 'champion', 'administrator'],
      applicability: {
        modes: ['work'],
        classifications,
        capabilities: ['work', 'code-interpreter', 'artifacts', 'skills', 'human-review'],
        availabilityNote: text.configuredAvailability,
        verificationStatus: 'verify-in-current-config',
      },
      governance: productGovernance(['nova-current-interface', 'openai-current-model-guide'], true),
      relatedFAQItemIds: ['mf-3', 'mf-4', 'mf-6'],
      relatedRoute: '/c/new',
      knowledgeCheckIds: ['check-reasoning-effort', 'check-human-review'],
      labIds: ['reasoning-effort-lab', 'quality-red-team-challenge'],
    },
    'research-and-evidence': {
      checklistItemIds: [
        'select-sufficient-workflow',
        'review-plan',
        'inspect-sources',
        'separate-evidence-inference',
      ],
      durationMinutes: 45,
      difficulty: 'intermediate',
      prerequisiteModuleIds: ['getting-started', 'review-and-quality'],
      roles: ['analyst', 'manager-executive', 'communications', 'program-delivery'],
      applicability: {
        modes: ['chat', 'work'],
        classifications,
        capabilities: ['web-search', 'deep-research', 'source-analysis', 'human-review'],
        availabilityNote: text.configuredAvailability,
        verificationStatus: 'verify-in-current-config',
      },
      governance: productGovernance(
        ['nova-current-interface', 'openai-deep-research', 'gc-generative-ai-guide'],
        true,
      ),
      relatedFAQItemIds: ['re-1', 're-2', 're-3', 're-4'],
      relatedRoute: '/c/new',
      knowledgeCheckIds: ['check-source-quality', 'check-research-plan'],
      labIds: ['source-and-citation-lab', 'deep-research-mission'],
    },
    'agents-skills-and-workflows': {
      checklistItemIds: [
        'simplest-reusable-component',
        'define-boundaries',
        'minimum-capabilities',
        'evaluate-cases',
        'accountable-human',
      ],
      durationMinutes: 60,
      difficulty: 'advanced',
      prerequisiteModuleIds: ['context-engineering', 'review-and-quality'],
      roles: ['analyst', 'digital-it', 'champion', 'administrator'],
      applicability: {
        modes: ['work'],
        classifications,
        capabilities: ['agents', 'agent-builder', 'skills', 'subagents', 'human-review'],
        availabilityNote: text.configuredAvailability,
        verificationStatus: 'verify-in-current-config',
      },
      governance: productGovernance(
        [
          'nova-current-interface',
          'nova-terms',
          'gc-agentic-ai-guide',
          'gc-ai-strategy',
          'openai-workspace-agents',
        ],
        true,
      ),
      relatedFAQItemIds: ['aw-1', 'aw-2', 'aw-3', 'aw-4', 'aw-5'],
      relatedRoute: '/agents/new',
      knowledgeCheckIds: ['check-agent-governance'],
      labIds: ['agent-builder-studio', 'quality-red-team-challenge'],
    },
    'accessibility-and-official-languages': {
      checklistItemIds: [
        'equivalent-meaning',
        'qualified-terminology-review',
        'accessible-structure',
        'human-language-review',
      ],
      durationMinutes: 30,
      difficulty: 'foundational',
      prerequisiteModuleIds: ['prompt-engineering'],
      roles: ['all-employees', 'communications', 'manager-executive'],
      applicability: {
        modes: ['chat', 'work'],
        classifications,
        capabilities: ['bilingual-output', 'accessibility', 'human-review'],
        availabilityNote: text.standardAvailability,
        verificationStatus: 'verified',
      },
      governance: policyGovernance(['gc-generative-ai-guide', 'gc-digital-standards']),
      relatedFAQItemIds: ['ol-1', 'ol-2', 'ol-3', 'mf-5'],
      relatedRoute: '/c/new',
      knowledgeCheckIds: ['check-bilingual-accessibility'],
      labIds: ['bilingual-accessibility-review'],
    },
  };
};

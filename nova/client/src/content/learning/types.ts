export type LearningAudience = 'beginner' | 'intermediate' | 'pro';

export type LearningRole =
  | 'all-employees'
  | 'analyst'
  | 'manager-executive'
  | 'communications'
  | 'finance-procurement'
  | 'human-resources'
  | 'program-delivery'
  | 'digital-it'
  | 'champion'
  | 'administrator';

export type LearningDifficulty = 'foundational' | 'intermediate' | 'advanced';

export type LearningMode = 'chat' | 'work';

export type LearningClassification = 'unclassified' | 'protected-b';

export type LearningCapability =
  | 'chat'
  | 'work'
  | 'classification'
  | 'protected-b'
  | 'files'
  | 'knowledge-bases'
  | 'memory'
  | 'reasoning-effort'
  | 'web-search'
  | 'deep-research'
  | 'source-analysis'
  | 'agents'
  | 'agent-builder'
  | 'skills'
  | 'subagents'
  | 'code-interpreter'
  | 'artifacts'
  | 'bilingual-output'
  | 'accessibility'
  | 'human-review';

export type ContentVerificationStatus = 'verified' | 'verify-in-current-config';

export type LearningModuleId =
  | 'getting-started'
  | 'prompt-engineering'
  | 'files-and-documents'
  | 'context-engineering'
  | 'multi-turn-conversations'
  | 'policy-and-security'
  | 'branch-playbooks'
  | 'review-and-quality'
  | 'advanced-operations'
  | 'research-and-evidence'
  | 'agents-skills-and-workflows'
  | 'accessibility-and-official-languages';

export type LearningPathId =
  | 'first-15-minutes'
  | 'everyday-nova'
  | 'research-and-evidence'
  | 'create-and-analyze'
  | 'agents-and-workflows'
  | 'responsible-public-service-ai'
  | 'role-based-playbooks'
  | 'champion-and-administrator';

export type LearningLabId =
  | 'choose-the-right-nova'
  | 'prompt-lab'
  | 'source-and-citation-lab'
  | 'deep-research-mission'
  | 'file-analysis-lab'
  | 'memory-lab'
  | 'reasoning-effort-lab'
  | 'agent-builder-studio'
  | 'bilingual-accessibility-review'
  | 'quality-red-team-challenge';

export type KnowledgeCheckId =
  | 'check-classification-and-mode'
  | 'check-prompt-quality'
  | 'check-source-quality'
  | 'check-research-plan'
  | 'check-file-evidence'
  | 'check-memory-boundaries'
  | 'check-reasoning-effort'
  | 'check-agent-governance'
  | 'check-bilingual-accessibility'
  | 'check-human-review';

export type LearningPromptTemplate = {
  id: string;
  title: string;
  description: string;
  template: string;
  branch: string;
};

export type LearningScenario = {
  id: string;
  title: string;
  branch: string;
  audience: LearningAudience;
  situation: string;
  approach: string[];
  samplePrompt: string;
  checks: string[];
};

export type LearningSection = {
  title: string;
  body: string;
};

export type LearningApplicability = {
  modes: LearningMode[];
  classifications: LearningClassification[];
  capabilities: LearningCapability[];
  availabilityNote: string;
  verificationStatus: ContentVerificationStatus;
};

export type ContentGovernance = {
  owner: string;
  lastVerifiedAt: string;
  reviewBy: string;
  sourceIds: string[];
  verificationStatus: ContentVerificationStatus;
  updateTrigger: string;
};

export type LearningModuleDraft = {
  id: LearningModuleId;
  title: string;
  summary: string;
  icon: string;
  audiences: LearningAudience[];
  objectives: string[];
  sections: LearningSection[];
  templates: LearningPromptTemplate[];
  scenarios: LearningScenario[];
  checklist: string[];
};

export type LearningModuleMetadata = {
  checklistItemIds: string[];
  durationMinutes: number;
  difficulty: LearningDifficulty;
  prerequisiteModuleIds: LearningModuleId[];
  roles: LearningRole[];
  applicability: LearningApplicability;
  governance: ContentGovernance;
  relatedFAQItemIds: string[];
  relatedRoute?: string;
  knowledgeCheckIds: KnowledgeCheckId[];
  labIds: LearningLabId[];
};

export type LearningModule = LearningModuleDraft & LearningModuleMetadata;

export type LearningResourceLink = {
  id: string;
  label: string;
  description: string;
  href: string;
};

export type LearningSourceKind =
  | 'nova-product'
  | 'nova-policy'
  | 'government-guidance'
  | 'external-learning';

export type LearningSource = {
  id: string;
  label: string;
  publisher: string;
  href: string;
  kind: LearningSourceKind;
  lastReviewedAt: string;
};

export type LearningPath = {
  id: LearningPathId;
  title: string;
  summary: string;
  icon: string;
  audiences: LearningAudience[];
  roles: LearningRole[];
  difficulty: LearningDifficulty;
  durationMinutes: number;
  prerequisitePathIds: LearningPathId[];
  moduleIds: LearningModuleId[];
  labIds: LearningLabId[];
  outcomes: string[];
  recommended: boolean;
};

export type LearningLabMode = 'guided' | 'challenge' | 'comparison' | 'simulation';

export type LearningProgressStatus = 'not-started' | 'in-progress' | 'completed';

export type LearningAvailabilityStatus = 'available' | 'conditional' | 'unavailable';

export type LearningLab = {
  id: LearningLabId;
  title: string;
  summary: string;
  mode: LearningLabMode;
  difficulty: LearningDifficulty;
  durationMinutes: number;
  roles: LearningRole[];
  capabilities: LearningCapability[];
  classifications: LearningClassification[];
  objectives: string[];
  instructionIds: string[];
  instructions: string[];
  successCriteria: string[];
  starterPrompt: string;
  syntheticContext?: string;
  relatedModuleIds: LearningModuleId[];
  relatedFAQItemIds: string[];
  knowledgeCheckIds: KnowledgeCheckId[];
  relatedRoute?: string;
  requiresLiveModel: boolean;
  disposableConversation: boolean;
  syntheticAssetIds: string[];
};

export type LearningKnowledgeCheckChoice = {
  id: string;
  label: string;
};

export type LearningKnowledgeCheck = {
  id: KnowledgeCheckId;
  prompt: string;
  choices: LearningKnowledgeCheckChoice[];
  correctChoiceIds: string[];
  explanation: string;
  relatedModuleId: LearningModuleId;
};

export type LearningExperienceLabels = {
  pathsTitle: string;
  pathsSubtitle: string;
  labsTitle: string;
  labsSubtitle: string;
  searchPlaceholder: string;
  noResultsMessage: string;
  recommendedLabel: string;
  minutesLabel: string;
  startPathLabel: string;
  startLabLabel: string;
  continueLabel: string;
  progressLabel: string;
  prerequisitesLabel: string;
  objectivesLabel: string;
  knowledgeCheckLabel: string;
  knowledgeCheckTitle: string;
  markCompleteLabel: string;
  completedLabel: string;
  resetProgressLabel: string;
  submitAnswerLabel: string;
  tryAgainLabel: string;
  correctLabel: string;
  reviewAnswerLabel: string;
  instructionsLabel: string;
  successCriteriaLabel: string;
  practiceSafetyLabel: string;
  openInNovaLabel: string;
  sourcesLabel: string;
  sourceLabel: string;
  reviewedLabel: string;
  relatedFAQLabel: string;
  lastVerifiedLabel: string;
  verificationRequiredLabel: string;
  audienceLabels: Record<LearningAudience, string>;
  capabilityLabels: Record<LearningCapability, string>;
  capabilityDescriptions: Record<LearningCapability, string>;
  roleLabels: Record<LearningRole, string>;
  difficultyLabels: Record<LearningDifficulty, string>;
  modeLabels: Record<LearningMode, string>;
  classificationLabels: Record<LearningClassification, string>;
  verificationStatusLabels: Record<ContentVerificationStatus, string>;
  labModeLabels: Record<LearningLabMode, string>;
  progressStatusLabels: Record<LearningProgressStatus, string>;
  availabilityStatusLabels: Record<LearningAvailabilityStatus, string>;
};

export type LearningHubContentDraft = {
  title: string;
  subtitle: string;
  disclaimer: string;
  modules: LearningModuleDraft[];
  resources: LearningResourceLink[];
};

export type LearningHubContent = Omit<LearningHubContentDraft, 'modules'> & {
  contentVersion: string;
  labels: LearningExperienceLabels;
  modules: LearningModule[];
  paths: LearningPath[];
  labs: LearningLab[];
  knowledgeChecks: LearningKnowledgeCheck[];
  sources: LearningSource[];
};

export type LearningAcademyExtension = {
  contentVersion: string;
  labels: LearningExperienceLabels;
  additionalModules: LearningModuleDraft[];
  moduleMetadata: Record<LearningModuleId, LearningModuleMetadata>;
  paths: LearningPath[];
  labs: LearningLab[];
  knowledgeChecks: LearningKnowledgeCheck[];
  sources: LearningSource[];
};

import enContent, { getEnContent } from './en';
import frContent, { getFrContent } from './fr';
import type { LearningHubContent } from './types';
export {
  validateAcademyRelationships,
  validateFAQContent,
  validateFAQLocaleParity,
  validateLearningHubContent,
  validateLearningLocaleParity,
} from './validation';
export type { ContentValidationIssue, ContentValidationIssueCode } from './validation';

const isFrench = (langcode?: string) => (langcode ?? '').toLowerCase().startsWith('fr');

type GetLearningHubContentOptions = {
  langcode?: string;
  protectedBEnabled?: boolean;
};

export const getLearningHubContent = ({
  langcode,
  protectedBEnabled = false,
}: GetLearningHubContentOptions = {}): LearningHubContent =>
  isFrench(langcode) ? getFrContent(protectedBEnabled) : getEnContent(protectedBEnabled);

export { enContent, frContent, getEnContent, getFrContent };
export type {
  ContentGovernance,
  ContentVerificationStatus,
  KnowledgeCheckId,
  LearningAcademyExtension,
  LearningApplicability,
  LearningAudience,
  LearningAvailabilityStatus,
  LearningCapability,
  LearningClassification,
  LearningDifficulty,
  LearningExperienceLabels,
  LearningHubContent,
  LearningHubContentDraft,
  LearningKnowledgeCheck,
  LearningKnowledgeCheckChoice,
  LearningLab,
  LearningLabId,
  LearningLabMode,
  LearningMode,
  LearningModule,
  LearningModuleDraft,
  LearningModuleId,
  LearningModuleMetadata,
  LearningPath,
  LearningPathId,
  LearningProgressStatus,
  LearningPromptTemplate,
  LearningResourceLink,
  LearningRole,
  LearningScenario,
  LearningSection,
  LearningSource,
  LearningSourceKind,
} from './types';

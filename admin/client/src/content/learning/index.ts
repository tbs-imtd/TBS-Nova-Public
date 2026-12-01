import enContent, { getEnContent } from './en';
import frContent, { getFrContent } from './fr';
import type { LearningHubContent } from './types';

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
  LearningAudience,
  LearningHubContent,
  LearningModule,
  LearningModuleId,
  LearningPromptTemplate,
  LearningResourceLink,
  LearningScenario,
  LearningSection,
} from './types';

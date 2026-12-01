import type {
  LearningAcademyExtension,
  LearningHubContent,
  LearningHubContentDraft,
  LearningModule,
} from './types';

export const buildLearningHubContent = (
  draft: LearningHubContentDraft,
  extension: LearningAcademyExtension,
): LearningHubContent => {
  const modules: LearningModule[] = [...draft.modules, ...extension.additionalModules].map(
    (module) => ({
      ...module,
      ...extension.moduleMetadata[module.id],
    }),
  );

  return {
    ...draft,
    contentVersion: extension.contentVersion,
    labels: extension.labels,
    modules,
    paths: extension.paths,
    labs: extension.labs,
    knowledgeChecks: extension.knowledgeChecks,
    sources: extension.sources,
  };
};

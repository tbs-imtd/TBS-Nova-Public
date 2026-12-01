import type { FAQContent } from '../faq/types';
import type { LearningHubContent } from './types';

export type ContentValidationIssueCode =
  | 'duplicate-id'
  | 'invalid-duration'
  | 'invalid-date'
  | 'missing-reference'
  | 'missing-governance'
  | 'missing-practice-content'
  | 'invalid-stable-id'
  | 'locale-structure-mismatch';

export type ContentValidationIssue = {
  code: ContentValidationIssueCode;
  path: string;
  message: string;
};

type Identifiable = { id: string };

const duplicateIdIssues = (items: Identifiable[], path: string): ContentValidationIssue[] => {
  const seen = new Set<string>();
  const duplicateIds = new Set<string>();

  for (const item of items) {
    if (seen.has(item.id)) {
      duplicateIds.add(item.id);
      continue;
    }
    seen.add(item.id);
  }

  return [...duplicateIds].map((id) => ({
    code: 'duplicate-id',
    path: `${path}.${id}`,
    message: `Duplicate id: ${id}`,
  }));
};

const missingReferenceIssue = (path: string, id: string): ContentValidationIssue => ({
  code: 'missing-reference',
  path,
  message: `Referenced id does not exist: ${id}`,
});

const stableIdIssues = (
  ids: string[],
  localizedItems: string[],
  path: string,
): ContentValidationIssue[] => {
  if (
    ids.length !== localizedItems.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => id.trim().length === 0)
  ) {
    return [
      {
        code: 'invalid-stable-id',
        path,
        message: 'Localized progress items require one unique, non-empty stable id each.',
      },
    ];
  }
  return [];
};

const governanceIssues = (
  path: string,
  governance: LearningHubContent['modules'][number]['governance'],
  sourceIds: Set<string>,
): ContentValidationIssue[] => {
  const issues: ContentValidationIssue[] = [];
  if (!governance.owner || governance.sourceIds.length === 0 || !governance.updateTrigger) {
    issues.push({
      code: 'missing-governance',
      path,
      message: 'Content requires an owner, sources, and an update trigger.',
    });
  }

  const lastVerifiedTime = Date.parse(governance.lastVerifiedAt);
  const reviewByTime = Date.parse(governance.reviewBy);
  if (
    Number.isNaN(lastVerifiedTime) ||
    Number.isNaN(reviewByTime) ||
    reviewByTime < lastVerifiedTime
  ) {
    issues.push({
      code: 'invalid-date',
      path,
      message: 'Governance dates must be valid and reviewBy cannot precede lastVerifiedAt.',
    });
  }

  for (const sourceId of governance.sourceIds) {
    if (!sourceIds.has(sourceId)) {
      issues.push(missingReferenceIssue(`${path}.sourceIds`, sourceId));
    }
  }

  return issues;
};

export const validateLearningHubContent = (
  content: LearningHubContent,
): ContentValidationIssue[] => {
  const issues: ContentValidationIssue[] = [
    ...duplicateIdIssues(content.modules, 'modules'),
    ...duplicateIdIssues(content.paths, 'paths'),
    ...duplicateIdIssues(content.labs, 'labs'),
    ...duplicateIdIssues(content.knowledgeChecks, 'knowledgeChecks'),
    ...duplicateIdIssues(content.sources, 'sources'),
  ];
  const moduleIds = new Set(content.modules.map((module) => module.id));
  const pathIds = new Set(content.paths.map((path) => path.id));
  const labIds = new Set(content.labs.map((lab) => lab.id));
  const knowledgeCheckIds = new Set(content.knowledgeChecks.map((check) => check.id));
  const sourceIds = new Set(content.sources.map((source) => source.id));
  const templateIds = content.modules.flatMap((module) => module.templates);
  const scenarioIds = content.modules.flatMap((module) => module.scenarios);
  issues.push(...duplicateIdIssues(templateIds, 'templates'));
  issues.push(...duplicateIdIssues(scenarioIds, 'scenarios'));

  for (const module of content.modules) {
    const path = `modules.${module.id}`;
    issues.push(...stableIdIssues(module.checklistItemIds, module.checklist, `${path}.checklist`));
    if (module.durationMinutes <= 0) {
      issues.push({
        code: 'invalid-duration',
        path: `${path}.durationMinutes`,
        message: 'Module duration must be greater than zero.',
      });
    }
    issues.push(...governanceIssues(`${path}.governance`, module.governance, sourceIds));
    for (const prerequisiteId of module.prerequisiteModuleIds) {
      if (!moduleIds.has(prerequisiteId)) {
        issues.push(missingReferenceIssue(`${path}.prerequisiteModuleIds`, prerequisiteId));
      }
    }
    for (const labId of module.labIds) {
      if (!labIds.has(labId)) {
        issues.push(missingReferenceIssue(`${path}.labIds`, labId));
      }
    }
    for (const checkId of module.knowledgeCheckIds) {
      if (!knowledgeCheckIds.has(checkId)) {
        issues.push(missingReferenceIssue(`${path}.knowledgeCheckIds`, checkId));
      }
    }
  }

  for (const path of content.paths) {
    const itemPath = `paths.${path.id}`;
    if (path.durationMinutes <= 0) {
      issues.push({
        code: 'invalid-duration',
        path: `${itemPath}.durationMinutes`,
        message: 'Path duration must be greater than zero.',
      });
    }
    for (const prerequisiteId of path.prerequisitePathIds) {
      if (!pathIds.has(prerequisiteId)) {
        issues.push(missingReferenceIssue(`${itemPath}.prerequisitePathIds`, prerequisiteId));
      }
    }
    for (const moduleId of path.moduleIds) {
      if (!moduleIds.has(moduleId)) {
        issues.push(missingReferenceIssue(`${itemPath}.moduleIds`, moduleId));
      }
    }
    for (const labId of path.labIds) {
      if (!labIds.has(labId)) {
        issues.push(missingReferenceIssue(`${itemPath}.labIds`, labId));
      }
    }
  }

  for (const lab of content.labs) {
    const path = `labs.${lab.id}`;
    issues.push(...stableIdIssues(lab.instructionIds, lab.instructions, `${path}.instructions`));
    if (lab.durationMinutes <= 0) {
      issues.push({
        code: 'invalid-duration',
        path: `${path}.durationMinutes`,
        message: 'Lab duration must be greater than zero.',
      });
    }
    if (!lab.starterPrompt.trim() || !lab.disposableConversation) {
      issues.push({
        code: 'missing-practice-content',
        path,
        message: 'Labs require a localized starter prompt and a disposable practice context.',
      });
    }
    for (const moduleId of lab.relatedModuleIds) {
      if (!moduleIds.has(moduleId)) {
        issues.push(missingReferenceIssue(`${path}.relatedModuleIds`, moduleId));
      }
    }
    for (const checkId of lab.knowledgeCheckIds) {
      if (!knowledgeCheckIds.has(checkId)) {
        issues.push(missingReferenceIssue(`${path}.knowledgeCheckIds`, checkId));
      }
    }
  }

  for (const check of content.knowledgeChecks) {
    if (!moduleIds.has(check.relatedModuleId)) {
      issues.push(
        missingReferenceIssue(`knowledgeChecks.${check.id}.relatedModuleId`, check.relatedModuleId),
      );
    }
    const choiceIds = new Set(check.choices.map((choice) => choice.id));
    for (const correctChoiceId of check.correctChoiceIds) {
      if (!choiceIds.has(correctChoiceId)) {
        issues.push(
          missingReferenceIssue(`knowledgeChecks.${check.id}.correctChoiceIds`, correctChoiceId),
        );
      }
    }
  }

  return issues;
};

export const validateFAQContent = (content: FAQContent): ContentValidationIssue[] => {
  const issues: ContentValidationIssue[] = [
    ...duplicateIdIssues(content.categories, 'categories'),
    ...duplicateIdIssues(content.sources, 'sources'),
  ];
  const allItems = content.categories.flatMap((category) => category.items);
  const sourceIds = new Set(content.sources.map((source) => source.id));
  issues.push(...duplicateIdIssues(allItems, 'faqItems'));

  for (const category of content.categories) {
    for (const item of category.items) {
      const path = `categories.${category.id}.items.${item.id}`;
      if (item.keywords.length === 0) {
        issues.push({
          code: 'missing-governance',
          path: `${path}.keywords`,
          message: 'FAQ items require search keywords.',
        });
      }
      issues.push(...governanceIssues(`${path}.governance`, item.governance, sourceIds));
    }
  }

  return issues;
};

const structureMismatch = (path: string): ContentValidationIssue => ({
  code: 'locale-structure-mismatch',
  path,
  message: 'English and French content ids or relationships are not aligned.',
});

const sameIds = (left: Identifiable[], right: Identifiable[]) =>
  left.length === right.length && left.every((item, index) => item.id === right[index]?.id);

const sameStrings = (left: string[], right: string[]) =>
  left.length === right.length && left.every((item, index) => item === right[index]);

export const validateLearningLocaleParity = (
  english: LearningHubContent,
  french: LearningHubContent,
): ContentValidationIssue[] => {
  const issues: ContentValidationIssue[] = [];
  if (!sameIds(english.modules, french.modules)) {
    issues.push(structureMismatch('modules'));
  }
  if (!sameIds(english.paths, french.paths)) {
    issues.push(structureMismatch('paths'));
  }
  if (!sameIds(english.labs, french.labs)) {
    issues.push(structureMismatch('labs'));
  }
  if (!sameIds(english.knowledgeChecks, french.knowledgeChecks)) {
    issues.push(structureMismatch('knowledgeChecks'));
  }
  if (!sameIds(english.sources, french.sources)) {
    issues.push(structureMismatch('sources'));
  }

  for (let index = 0; index < english.modules.length; index += 1) {
    const enModule = english.modules[index];
    const frModule = french.modules[index];
    if (
      !frModule ||
      !sameStrings(enModule.prerequisiteModuleIds, frModule.prerequisiteModuleIds) ||
      !sameStrings(enModule.labIds, frModule.labIds) ||
      !sameStrings(enModule.checklistItemIds, frModule.checklistItemIds) ||
      !sameStrings(enModule.knowledgeCheckIds, frModule.knowledgeCheckIds)
    ) {
      issues.push(structureMismatch(`modules.${enModule.id}`));
    }
  }

  for (let index = 0; index < english.paths.length; index += 1) {
    const enPath = english.paths[index];
    const frPath = french.paths[index];
    if (
      !frPath ||
      !sameStrings(enPath.moduleIds, frPath.moduleIds) ||
      !sameStrings(enPath.labIds, frPath.labIds) ||
      !sameStrings(enPath.prerequisitePathIds, frPath.prerequisitePathIds)
    ) {
      issues.push(structureMismatch(`paths.${enPath.id}`));
    }
  }

  for (let index = 0; index < english.labs.length; index += 1) {
    const enLab = english.labs[index];
    const frLab = french.labs[index];
    if (!frLab || !sameStrings(enLab.instructionIds, frLab.instructionIds)) {
      issues.push(structureMismatch(`labs.${enLab.id}.instructionIds`));
    }
  }

  return issues;
};

export const validateFAQLocaleParity = (
  english: FAQContent,
  french: FAQContent,
): ContentValidationIssue[] => {
  const issues: ContentValidationIssue[] = [];
  if (!sameIds(english.categories, french.categories)) {
    issues.push(structureMismatch('faq.categories'));
    return issues;
  }

  for (let index = 0; index < english.categories.length; index += 1) {
    const enCategory = english.categories[index];
    const frCategory = french.categories[index];
    if (!frCategory || !sameIds(enCategory.items, frCategory.items)) {
      issues.push(structureMismatch(`faq.categories.${enCategory.id}.items`));
    }
  }

  return issues;
};

export const validateAcademyRelationships = (
  learning: LearningHubContent,
  faq: FAQContent,
): ContentValidationIssue[] => {
  const issues: ContentValidationIssue[] = [];
  const moduleIds = new Set(learning.modules.map((module) => module.id));
  const labIds = new Set(learning.labs.map((lab) => lab.id));
  const faqItemIds = new Set(
    faq.categories.flatMap((category) => category.items.map((item) => item.id)),
  );

  for (const module of learning.modules) {
    for (const faqItemId of module.relatedFAQItemIds) {
      if (!faqItemIds.has(faqItemId)) {
        issues.push(missingReferenceIssue(`modules.${module.id}.relatedFAQItemIds`, faqItemId));
      }
    }
  }

  for (const lab of learning.labs) {
    for (const faqItemId of lab.relatedFAQItemIds) {
      if (!faqItemIds.has(faqItemId)) {
        issues.push(missingReferenceIssue(`labs.${lab.id}.relatedFAQItemIds`, faqItemId));
      }
    }
  }

  for (const category of faq.categories) {
    for (const item of category.items) {
      for (const moduleId of item.relatedModuleIds) {
        if (!moduleIds.has(moduleId)) {
          issues.push(
            missingReferenceIssue(
              `faq.categories.${category.id}.items.${item.id}.relatedModuleIds`,
              moduleId,
            ),
          );
        }
      }
      for (const labId of item.relatedLabIds) {
        if (!labIds.has(labId)) {
          issues.push(
            missingReferenceIssue(
              `faq.categories.${category.id}.items.${item.id}.relatedLabIds`,
              labId,
            ),
          );
        }
      }
    }
  }

  return issues;
};

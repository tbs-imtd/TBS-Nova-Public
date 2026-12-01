import {
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Clock3,
  ExternalLink,
  FlaskConical,
  RefreshCw,
} from 'lucide-react';
import type {
  LearningHubContent,
  LearningKnowledgeCheck,
  LearningLab,
  LearningModule,
  LearningPromptTemplate,
  LearningResourceLink,
  LearningSource,
} from '~/content/learning';
import type { LearningProgress } from './useLearningProgress';
import type { LearningPathNavContext } from './learningNavigation';
import { getLegacyChecklistItemProgressKey, hasCompletedLearningItem } from './useLearningProgress';
import type { LearningCompletionRequirement } from './components';
import {
  ActivityCompletionFooter,
  AudienceBadge,
  ChecklistSection,
  ContentSections,
  ObjectivesSection,
  ResourcesSection,
  ScenariosSection,
  TemplatesGrid,
} from './components';
import KnowledgeCheckCard from './components/KnowledgeCheckCard';
import { useLocalize } from '~/hooks';

export default function LearningHubModuleDetail({
  module,
  content,
  progress,
  pathNav,
  onNavigateHref,
  onGoToLanding,
  onCopyTemplate,
  onTryTemplate,
  onOpenResource,
  onOpenSource,
  onOpenRelatedRoute,
  onSelectLab,
  onToggleChecklistItem,
  onKnowledgeCheckComplete,
  onComplete,
}: {
  module: LearningModule;
  content: LearningHubContent;
  progress: LearningProgress;
  pathNav?: LearningPathNavContext;
  onNavigateHref?: (href: string) => void;
  onGoToLanding: () => void;
  onCopyTemplate: (module: LearningModule, template: LearningPromptTemplate) => void;
  onTryTemplate: (module: LearningModule, template: LearningPromptTemplate) => void;
  onOpenResource: (resource: LearningResourceLink) => void;
  onOpenSource: (source: LearningSource) => void;
  onOpenRelatedRoute: (route: string) => void;
  onSelectLab: (lab: LearningLab) => void;
  onToggleChecklistItem: (item: string, legacyItems: string[]) => void;
  onKnowledgeCheckComplete: (
    check: LearningKnowledgeCheck,
    result: { correctAnswers: number; totalQuestions: number; selectedChoiceIds: string[] },
  ) => void;
  onComplete: () => void;
}) {
  const localize = useLocalize();
  const completedChecklist = progress.checklistByModule[module.id] ?? [];
  const isCompleted = progress.completedModuleIds.includes(module.id);
  const knowledgeChecks = module.knowledgeCheckIds.reduce<LearningKnowledgeCheck[]>(
    (checks, checkId) => {
      const check = content.knowledgeChecks.find((candidate) => candidate.id === checkId);
      if (check) {
        checks.push(check);
      }
      return checks;
    },
    [],
  );
  const relatedLabs = module.labIds.reduce<LearningLab[]>((labs, labId) => {
    const lab = content.labs.find((candidate) => candidate.id === labId);
    if (lab) {
      labs.push(lab);
    }
    return labs;
  }, []);
  const sources = module.governance.sourceIds.reduce<LearningSource[]>((items, sourceId) => {
    const source = content.sources.find((candidate) => candidate.id === sourceId);
    if (source) {
      items.push(source);
    }
    return items;
  }, []);
  const completedChecklistCount = module.checklist.reduce((count, item, index) => {
    const progressKey = module.checklistItemIds[index];
    const legacyItems = [getLegacyChecklistItemProgressKey(index), item];
    return hasCompletedLearningItem(completedChecklist, progressKey, legacyItems)
      ? count + 1
      : count;
  }, 0);
  const hasCompletedChecklist = completedChecklistCount === module.checklist.length;
  const passedCheckCount = knowledgeChecks.reduce((count, check) => {
    const result = progress.knowledgeChecks[check.id];
    return result != null && result.correctAnswers === result.totalQuestions ? count + 1 : count;
  }, 0);
  const hasCompletedChecks = passedCheckCount === knowledgeChecks.length;
  const canComplete = hasCompletedChecklist && hasCompletedChecks;
  const completionRequirements: LearningCompletionRequirement[] = [];
  if (module.checklist.length > 0) {
    completionRequirements.push({
      id: 'checklist',
      label: localize('com_ui_learning_module_checklist'),
      met: completedChecklistCount,
      total: module.checklist.length,
    });
  }
  if (knowledgeChecks.length > 0) {
    completionRequirements.push({
      id: 'knowledge-checks',
      label: localize('com_ui_learning_knowledge_check'),
      met: passedCheckCount,
      total: knowledgeChecks.length,
    });
  }

  return (
    <article className="mx-auto w-full max-w-5xl space-y-6 pb-10">
      <nav className="flex items-center gap-1.5 text-xs text-text-secondary">
        {pathNav && onNavigateHref ? (
          <button
            type="button"
            onClick={() => onNavigateHref(pathNav.pathHref)}
            className="font-medium transition hover:text-text-primary"
          >
            {pathNav.pathTitle}
          </button>
        ) : (
          <button
            type="button"
            onClick={onGoToLanding}
            className="font-medium transition hover:text-text-primary"
          >
            {localize('com_ui_learning_all_modules')}
          </button>
        )}
        <ChevronRight className="h-3 w-3" aria-hidden="true" />
        <span className="truncate font-medium text-text-primary">{module.title}</span>
      </nav>

      <header className="rounded-2xl border border-border-light bg-surface-secondary px-5 py-6 md:px-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-surface-primary px-2 py-1">
                <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                {module.durationMinutes} {content.labels.minutesLabel}
              </span>
              <span className="rounded-md bg-surface-primary px-2 py-1 font-medium">
                {content.labels.difficultyLabels[module.difficulty]}
              </span>
              {module.audiences.map((audience) => (
                <AudienceBadge key={audience} audience={audience} />
              ))}
            </div>
            <h2 className="text-balance text-2xl font-semibold tracking-tight text-text-primary">
              {module.title}
            </h2>
            <p className="mt-2 max-w-3xl text-pretty text-sm leading-relaxed text-text-secondary">
              {module.summary}
            </p>
          </div>
          {module.relatedRoute != null || isCompleted ? (
            <div className="flex items-center gap-2">
              {module.relatedRoute ? (
                <button
                  type="button"
                  onClick={() => onOpenRelatedRoute(module.relatedRoute ?? '/c/new')}
                  aria-label={`${localize('com_ui_learning_open_in_nova')} (${localize('com_ui_learning_opens_new_tab')})`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-xs font-semibold text-text-primary transition hover:bg-surface-hover"
                >
                  {localize('com_ui_learning_open_in_nova')}
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
              {isCompleted ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-green-600/30 bg-green-50 px-3 py-2 text-xs font-semibold text-green-700 dark:bg-green-950/20 dark:text-green-300">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {localize('com_ui_learning_completed')}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="mt-5 grid gap-3 border-t border-border-light pt-4 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold text-text-primary">
              {content.labels.progressLabel}
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              {completedChecklistCount}/{module.checklist.length}{' '}
              {localize('com_ui_learning_checklist_progress')}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold text-text-primary">
              {content.labels.lastVerifiedLabel}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-text-secondary">
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {module.governance.lastVerifiedAt}
              {module.governance.verificationStatus === 'verify-in-current-config'
                ? ` · ${content.labels.verificationRequiredLabel}`
                : ''}
            </p>
          </div>
        </div>
      </header>

      <section className="rounded-xl border border-border-light px-4 py-3 text-sm text-text-secondary">
        <p className="font-medium text-text-primary">{module.applicability.availabilityNote}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {module.applicability.capabilities.map((capability) => (
            <span key={capability} className="rounded-md bg-surface-secondary px-2 py-1 text-xs">
              {content.labels.capabilityLabels[capability]}
            </span>
          ))}
        </div>
      </section>

      <ObjectivesSection objectives={module.objectives} />
      <ContentSections sections={module.sections} />

      <TemplatesGrid
        templates={module.templates}
        onCopy={(template) => onCopyTemplate(module, template)}
        onTryIt={(template) => onTryTemplate(module, template)}
      />

      <ScenariosSection scenarios={module.scenarios} />

      {relatedLabs.length > 0 ? (
        <section>
          <div className="mb-3 flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-text-secondary" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-text-primary">{content.labels.labsTitle}</h2>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {relatedLabs.map((lab) => (
              <button
                key={lab.id}
                type="button"
                onClick={() => onSelectLab(lab)}
                className="rounded-xl border border-border-light bg-surface-secondary p-4 text-left transition hover:border-border-medium hover:bg-surface-hover"
              >
                <span className="text-sm font-semibold text-text-primary">{lab.title}</span>
                <span className="mt-1 block text-xs leading-relaxed text-text-secondary">
                  {lab.summary}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <ChecklistSection
        checklist={module.checklist}
        itemIds={module.checklistItemIds}
        completedItems={completedChecklist}
        onToggle={onToggleChecklistItem}
      />

      {knowledgeChecks.map((check) => (
        <KnowledgeCheckCard
          key={check.id}
          check={check}
          previousResult={progress.knowledgeChecks[check.id]}
          onComplete={(result) => onKnowledgeCheckComplete(check, result)}
        />
      ))}

      {sources.length > 0 ? (
        <section className="rounded-xl border border-border-light p-4">
          <h2 className="text-sm font-semibold text-text-primary">{content.labels.sourcesLabel}</h2>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {sources.map((source) => (
              <button
                key={source.id}
                type="button"
                onClick={() => onOpenSource(source)}
                className="flex items-start justify-between gap-3 rounded-xl bg-surface-secondary p-3 text-left transition hover:bg-surface-hover"
              >
                <span>
                  <span className="block text-sm font-medium text-text-primary">
                    {source.label}
                  </span>
                  <span className="mt-1 block text-xs text-text-secondary">{source.publisher}</span>
                </span>
                <ExternalLink
                  className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <ResourcesSection resources={content.resources} onOpenResource={onOpenResource} />

      <ActivityCompletionFooter
        hintId="module-complete-hint"
        hint={localize('com_ui_learning_module_complete_hint')}
        isCompleted={isCompleted}
        canComplete={canComplete}
        requirements={completionRequirements}
        onComplete={onComplete}
        pathNav={pathNav}
        onNavigateHref={onNavigateHref}
      />
    </article>
  );
}

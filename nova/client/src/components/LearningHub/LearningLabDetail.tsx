import {
  ArrowDown,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock3,
  FlaskConical,
  ShieldCheck,
} from 'lucide-react';
import type { LearningCapabilityStatus } from './learningCapabilities';
import type {
  LearningHubContent,
  LearningKnowledgeCheck,
  LearningLab,
  LearningModule,
} from '~/content/learning';
import type { LearningProgress } from './useLearningProgress';
import type { LearningPathNavContext } from './learningNavigation';
import { getLegacyLabStepProgressKey, hasCompletedLearningItem } from './useLearningProgress';
import type { LearningCompletionRequirement } from './components/ActivityCompletionFooter';
import ActivityCompletionFooter from './components/ActivityCompletionFooter';
import AvailabilityBadge from './components/AvailabilityBadge';
import KnowledgeCheckCard from './components/KnowledgeCheckCard';
import PracticePromptWorkspace from './components/PracticePromptWorkspace';
import { getExperienceAvailability } from './learningCapabilities';
import { scrollLearningElementIntoView } from './learningScroll';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const focusPracticeWorkspace = () => {
  const workspace = document.getElementById('learning-practice-workspace');
  if (!workspace) {
    return;
  }
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  scrollLearningElementIntoView(workspace, {
    behavior: prefersReducedMotion ? 'auto' : 'smooth',
  });
  workspace.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true });
};

export default function LearningLabDetail({
  lab,
  content,
  checks,
  progress,
  capabilityStatuses,
  pathNav,
  onNavigateHref,
  onGoBack,
  onOpenInNova,
  onSelectModule,
  onToggleStep,
  onKnowledgeCheckComplete,
  onComplete,
}: {
  lab: LearningLab;
  content: LearningHubContent;
  checks: LearningKnowledgeCheck[];
  progress: LearningProgress;
  capabilityStatuses: LearningCapabilityStatus[];
  pathNav?: LearningPathNavContext;
  onNavigateHref?: (href: string) => void;
  onGoBack: () => void;
  onOpenInNova: (prompt: string) => void;
  onSelectModule: (module: LearningModule) => void;
  onToggleStep: (step: string, legacySteps: string[]) => void;
  onKnowledgeCheckComplete: (
    check: LearningKnowledgeCheck,
    result: { correctAnswers: number; totalQuestions: number; selectedChoiceIds: string[] },
  ) => void;
  onComplete: () => void;
}) {
  const localize = useLocalize();
  const completedSteps = progress.labStepsByLab[lab.id] ?? [];
  const isCompleted = progress.completedLabIds.includes(lab.id);
  const completedChecks = checks.filter((check) => {
    const result = progress.knowledgeChecks[check.id];
    return result != null && result.correctAnswers === result.totalQuestions;
  }).length;
  const completedStepCount = lab.instructions.reduce((count, step, index) => {
    const progressKey = lab.instructionIds[index];
    const legacySteps = [getLegacyLabStepProgressKey(index), step];
    return hasCompletedLearningItem(completedSteps, progressKey, legacySteps) ? count + 1 : count;
  }, 0);
  const allStepsComplete = completedStepCount === lab.instructions.length;
  const allChecksComplete = checks.length === 0 || completedChecks === checks.length;
  const canComplete = allStepsComplete && allChecksComplete;
  const completionRequirements: LearningCompletionRequirement[] = [];
  if (lab.instructions.length > 0) {
    completionRequirements.push({
      id: 'steps',
      label: localize('com_ui_learning_instructions'),
      met: completedStepCount,
      total: lab.instructions.length,
    });
  }
  if (checks.length > 0) {
    completionRequirements.push({
      id: 'knowledge-checks',
      label: localize('com_ui_learning_knowledge_check'),
      met: completedChecks,
      total: checks.length,
    });
  }
  const availability = getExperienceAvailability(capabilityStatuses, lab.capabilities);
  const relatedModules = lab.relatedModuleIds.reduce<LearningModule[]>((modules, moduleId) => {
    const module = content.modules.find((candidate) => candidate.id === moduleId);
    if (module) {
      modules.push(module);
    }
    return modules;
  }, []);

  return (
    <article className="mx-auto w-full max-w-5xl pb-10">
      <button
        type="button"
        onClick={() => (pathNav && onNavigateHref ? onNavigateHref(pathNav.pathHref) : onGoBack())}
        className="mb-5 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-text-secondary transition hover:bg-surface-hover hover:text-text-primary"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        {pathNav ? pathNav.pathTitle : localize('com_ui_learning_back_to_practice')}
      </button>

      <header className="overflow-hidden rounded-2xl border border-border-light bg-surface-secondary">
        <div className="grid gap-5 px-5 py-5 md:grid-cols-[minmax(0,1fr),220px] md:px-7 md:py-6">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs font-medium text-text-secondary">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-surface-primary px-2 py-1">
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                {content.labels.labModeLabels[lab.mode]}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-surface-primary px-2 py-1">
                <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                {lab.durationMinutes} {content.labels.minutesLabel}
              </span>
              <span className="rounded-md bg-surface-primary px-2 py-1">
                {content.labels.difficultyLabels[lab.difficulty]}
              </span>
            </div>
            <h2 className="text-balance text-2xl font-semibold tracking-tight text-text-primary md:text-3xl">
              {lab.title}
            </h2>
            <p className="mt-3 max-w-2xl text-pretty text-sm leading-relaxed text-text-secondary">
              {lab.summary}
            </p>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-border-light bg-surface-primary p-4">
            <div>
              <AvailabilityBadge state={availability} />
              <p className="mt-2 text-xs leading-relaxed text-text-secondary">
                {lab.capabilities
                  .map((capability) => content.labels.capabilityLabels[capability])
                  .join(', ')}
              </p>
            </div>
            <p className="mt-4 text-xs font-medium text-text-primary">
              {completedStepCount}/{lab.instructions.length}{' '}
              {localize('com_ui_learning_checklist_progress')}
            </p>
            <button
              type="button"
              onClick={focusPracticeWorkspace}
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-gc-navy underline-offset-4 hover:underline dark:text-gc-navy-light"
            >
              {localize('com_ui_learning_jump_to_workspace')}
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <div className="mt-4 flex items-start gap-3 rounded-xl border border-border-light bg-surface-primary px-4 py-3 text-sm text-text-secondary">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-text-primary" aria-hidden="true" />
        <div>
          <p className="font-semibold text-text-primary">
            {localize('com_ui_learning_practice_safety')}
          </p>
          <p className="mt-0.5 leading-relaxed">{lab.syntheticContext ?? lab.summary}</p>
        </div>
      </div>

      <div className="mt-4 scroll-mt-4" id="learning-practice-workspace">
        <PracticePromptWorkspace
          initialPrompt={lab.starterPrompt}
          onContinueInChat={availability === 'unavailable' ? undefined : onOpenInNova}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.45fr),minmax(260px,0.75fr)]">
        <div className="space-y-6">
          <section>
            <h2 className="text-base font-semibold text-text-primary">
              {localize('com_ui_learning_instructions')}
            </h2>
            <div className="mt-3 space-y-2">
              {lab.instructions.map((step, index) => {
                const progressKey = lab.instructionIds[index];
                const legacySteps = [getLegacyLabStepProgressKey(index), step];
                const checked = hasCompletedLearningItem(completedSteps, progressKey, legacySteps);
                return (
                  <label
                    key={progressKey}
                    className={cn(
                      'relative flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3.5 text-sm transition-colors',
                      checked
                        ? 'border-green-600/30 bg-green-50 text-green-950 dark:bg-green-950/20 dark:text-green-100'
                        : 'border-border-light bg-surface-secondary text-text-secondary hover:border-border-medium',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleStep(progressKey, legacySteps)}
                      className="peer sr-only"
                    />
                    <span
                      className={cn(
                        'flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border text-xs font-semibold peer-focus-visible:ring-2 peer-focus-visible:ring-gc-navy peer-focus-visible:ring-offset-2 dark:peer-focus-visible:ring-gc-navy-light',
                        checked
                          ? 'border-green-600 bg-green-600 text-white'
                          : 'border-border-medium bg-surface-primary text-text-secondary',
                      )}
                      aria-hidden="true"
                    >
                      {checked ? <Check className="h-3.5 w-3.5" /> : index + 1}
                    </span>
                    <span className="pt-0.5 leading-relaxed">{step}</span>
                  </label>
                );
              })}
            </div>
          </section>

          {checks.map((check) => (
            <KnowledgeCheckCard
              key={check.id}
              check={check}
              previousResult={progress.knowledgeChecks[check.id]}
              onComplete={(result) => onKnowledgeCheckComplete(check, result)}
            />
          ))}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <section className="rounded-2xl border border-border-light bg-surface-secondary p-5">
            <h2 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_learning_success_criteria')}
            </h2>
            <ul className="mt-3 space-y-2.5 text-sm text-text-secondary">
              {lab.successCriteria.map((criterion) => (
                <li key={criterion} className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{criterion}</span>
                </li>
              ))}
            </ul>
          </section>

          {relatedModules.length > 0 ? (
            <section className="rounded-2xl border border-border-light p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                {localize('com_ui_learning_related_modules')}
              </h2>
              <div className="mt-2 space-y-1">
                {relatedModules.map((module) => (
                  <button
                    key={module.id}
                    type="button"
                    onClick={() => onSelectModule(module)}
                    className="block w-full rounded-lg px-2 py-2 text-left text-sm font-medium text-text-primary transition hover:bg-surface-hover"
                  >
                    {module.title}
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </aside>
      </div>

      <div className="mt-6">
        <ActivityCompletionFooter
          hintId="lab-complete-hint"
          hint={localize('com_ui_learning_lab_complete_hint')}
          isCompleted={isCompleted}
          canComplete={canComplete}
          requirements={completionRequirements}
          onComplete={onComplete}
          pathNav={pathNav}
          onNavigateHref={onNavigateHref}
        />
      </div>
    </article>
  );
}

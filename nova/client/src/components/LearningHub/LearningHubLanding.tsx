import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock3,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

import type { TLearningAchievements } from 'librechat-data-provider';
import type {
  LearningAudience,
  LearningHubContent,
  LearningModule,
  LearningPath,
  LearningPathId,
  LearningResourceLink,
  LearningRole,
} from '~/content/learning';
import LearningAchievementsStrip from './components/LearningAchievementsStrip';
import LearningSky from './components/LearningSky';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import type { LearningCapabilityStatus } from './learningCapabilities';
import type { LearningHubSection } from './learningNavigation';
import { learningRoleValues, rankLearningPaths } from './learningPersonalization';
import type { LearningProgress } from './useLearningProgress';
import { getPathProgressSummary } from './pathProgress';

export default function LearningHubLanding({
  content,
  progress,
  achievements,
  capabilityStatuses,
  onOpenHref,
  onSelectPath,
  onSelectModule,
  onSelectSection,
  onOpenResource,
  onUpdatePreferences,
  onResetProgress,
}: {
  content: LearningHubContent;
  progress: LearningProgress;
  achievements: TLearningAchievements | null;
  capabilityStatuses: LearningCapabilityStatus[];
  onOpenHref: (href: string) => void;
  onSelectPath: (path: LearningPath) => void;
  onSelectModule: (module: LearningModule) => void;
  onSelectSection: (section: LearningHubSection) => void;
  onOpenResource: (resource: LearningResourceLink) => void;
  onUpdatePreferences: (preferences: NonNullable<LearningProgress['preferences']>) => void;
  onResetProgress: () => void;
}) {
  const localize = useLocalize();
  const rankedPaths = rankLearningPaths(content.paths, progress.preferences);
  const recommendedPath = rankedPaths[0];
  const recommendedPaths = rankedPaths.slice(0, 4);
  const availableCapabilities = capabilityStatuses.reduce(
    (count, capability) => count + Number(capability.state === 'available'),
    0,
  );
  const pathProgress = recommendedPath
    ? getPathProgressSummary(recommendedPath, progress)
    : { complete: 0, total: 0, percentage: 0 };
  const pathStarted = recommendedPath
    ? progress.startedPathIds.includes(recommendedPath.id) || pathProgress.complete > 0
    : false;

  return (
    <div className="mx-auto w-full max-w-6xl pb-10">
      {achievements != null ? (
        <div className="mb-6">
          <LearningAchievementsStrip achievements={achievements} content={content} />
        </div>
      ) : null}
      <section className="mb-8" aria-labelledby="learning-sky-title">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="learning-sky-title" className="text-sm font-semibold text-text-primary">
            {localize('com_ui_learning_sky_title')}
          </h2>
          <p className="text-xs text-text-secondary">{localize('com_ui_learning_sky_subtitle')}</p>
        </div>
        <LearningSky content={content} progress={progress} onOpenHref={onOpenHref} />
      </section>
      <section className="border-b border-border-light pb-7" aria-labelledby="academy-home-title">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gc-navy dark:text-gc-navy-light">
              {localize('com_ui_learning_academy_title')}
            </p>
            <h2
              id="academy-home-title"
              className="mt-2 text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl"
            >
              {localize('com_ui_learning_home_heading')}
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-text-secondary">
              {localize('com_ui_learning_home_description')}
            </p>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-text-secondary">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2
                className="h-3.5 w-3.5 text-green-600 dark:text-green-400"
                aria-hidden="true"
              />
              {availableCapabilities} {localize('com_ui_learning_capabilities_available_short')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {localize('com_ui_learning_content_version')} {content.contentVersion}
            </span>
          </div>
        </div>
      </section>

      <details className="group border-b border-border-light py-4">
        <summary
          data-tour-anchor="learning-personalization"
          className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg px-1 py-1 text-sm font-medium text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy"
        >
          <span>
            {localize('com_ui_learning_personalize')}
            <span className="ml-2 text-xs font-normal text-text-secondary">
              {localize('com_ui_learning_optional')}
            </span>
          </span>
          <ChevronDown
            className="h-4 w-4 text-text-secondary transition group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="mt-4 grid gap-4 rounded-xl bg-surface-secondary p-4 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end">
          <label className="text-xs font-medium text-text-primary">
            {localize('com_ui_learning_your_role')}
            <select
              value={progress.preferences?.role ?? ''}
              onChange={(event) => {
                const value = event.target.value;
                onUpdatePreferences({ role: value ? (value as LearningRole) : undefined });
              }}
              className="mt-1.5 h-10 w-full rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary"
            >
              <option value="">{localize('com_ui_learning_no_preference')}</option>
              {learningRoleValues.map((role) => (
                <option key={role} value={role}>
                  {content.labels.roleLabels[role]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-text-primary">
            {localize('com_ui_learning_your_confidence')}
            <select
              value={progress.preferences?.confidence ?? ''}
              onChange={(event) => {
                const value = event.target.value;
                onUpdatePreferences({
                  confidence: value ? (value as LearningAudience) : undefined,
                });
              }}
              className="mt-1.5 h-10 w-full rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary"
            >
              <option value="">{localize('com_ui_learning_no_preference')}</option>
              {(Object.keys(content.labels.audienceLabels) as LearningAudience[]).map(
                (audience) => (
                  <option key={audience} value={audience}>
                    {content.labels.audienceLabels[audience]}
                  </option>
                ),
              )}
            </select>
          </label>
          <label className="text-xs font-medium text-text-primary">
            {localize('com_ui_learning_your_goal')}
            <select
              value={progress.preferences?.goalPathId ?? ''}
              onChange={(event) => {
                const value = event.target.value;
                onUpdatePreferences({ goalPathId: value ? (value as LearningPathId) : undefined });
              }}
              className="mt-1.5 h-10 w-full rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary"
            >
              <option value="">{localize('com_ui_learning_no_preference')}</option>
              {content.paths.map((path) => (
                <option key={path.id} value={path.id}>
                  {path.title}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={onResetProgress}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border-light bg-surface-primary px-3 text-xs font-medium text-text-secondary transition hover:bg-surface-hover hover:text-text-primary"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            {localize('com_ui_learning_reset_progress')}
          </button>
        </div>
      </details>

      {recommendedPath && (
        <section className="grid gap-8 border-b border-border-light py-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,0.75fr)]">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              <Sparkles
                className="h-4 w-4 text-gc-navy dark:text-gc-navy-light"
                aria-hidden="true"
              />
              {pathStarted
                ? localize('com_ui_learning_resume_learning')
                : localize('com_ui_learning_recommended_start')}
            </div>
            <h3 className="mt-3 text-xl font-semibold text-text-primary">
              {recommendedPath.title}
            </h3>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">
              {recommendedPath.summary}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-text-secondary">
              <span className="inline-flex items-center gap-1.5">
                <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                {recommendedPath.durationMinutes} {content.labels.minutesLabel}
              </span>
              <span>{content.labels.difficultyLabels[recommendedPath.difficulty]}</span>
              <span>
                {recommendedPath.moduleIds.length}{' '}
                {localize(
                  recommendedPath.moduleIds.length === 1
                    ? 'com_ui_learning_module_singular'
                    : 'com_ui_learning_search_type_module',
                )}
              </span>
              <span>
                {recommendedPath.labIds.length}{' '}
                {localize(
                  recommendedPath.labIds.length === 1
                    ? 'com_ui_learning_lab_singular'
                    : 'com_ui_learning_search_type_lab',
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSelectPath(recommendedPath)}
              className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-lg bg-surface-submit px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy focus-visible:ring-offset-2"
            >
              {pathStarted ? content.labels.continueLabel : content.labels.startPathLabel}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div
            data-tour-anchor="learning-progress"
            className="self-center border-l-2 border-border-light pl-5"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-text-primary">{content.labels.progressLabel}</span>
              <span className="text-text-secondary">{pathProgress.percentage}%</span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={pathProgress.percentage}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={content.labels.progressLabel}
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-tertiary"
            >
              <div
                className="h-full rounded-full bg-gc-navy transition-[width] duration-300 dark:bg-gc-navy-light"
                style={{ width: `${pathProgress.percentage}%` }}
              />
            </div>
            <p className="mt-3 text-xs leading-5 text-text-secondary">
              {pathProgress.complete} {localize('com_ui_learning_of')} {pathProgress.total}{' '}
              {localize('com_ui_learning_activities_complete')}
            </p>
          </div>
        </section>
      )}

      <section className="grid gap-8 border-b border-border-light py-8 lg:grid-cols-2">
        <div>
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-text-primary">
                {localize('com_ui_learning_paths_for_goals')}
              </h3>
              <p className="mt-1 text-sm text-text-secondary">
                {localize('com_ui_learning_paths_for_goals_description')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectSection('paths')}
              className="shrink-0 text-xs font-medium text-gc-navy hover:underline dark:text-gc-navy-light"
            >
              {localize('com_ui_learning_view_all')}
            </button>
          </div>
          <div className="divide-y divide-border-light border-y border-border-light">
            {recommendedPaths.map((path) => (
              <button
                key={path.id}
                type="button"
                onClick={() => onSelectPath(path)}
                className="group flex w-full items-center justify-between gap-4 py-3.5 text-left"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-text-primary group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                    {path.title}
                  </span>
                  <span className="mt-0.5 block text-xs text-text-secondary">
                    {path.durationMinutes} {content.labels.minutesLabel} ·{' '}
                    {content.labels.difficultyLabels[path.difficulty]}
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>

        <div data-tour-anchor="learning-quick-actions">
          <h3 className="text-base font-semibold text-text-primary">
            {localize('com_ui_learning_quick_actions')}
          </h3>
          <p className="mt-1 text-sm text-text-secondary">
            {localize('com_ui_learning_quick_actions_description')}
          </p>
          <div className="mt-4 divide-y divide-border-light border-y border-border-light">
            {(
              [
                [
                  'practice',
                  'com_ui_learning_quick_practice',
                  'com_ui_learning_quick_practice_description',
                ],
                [
                  'capabilities',
                  'com_ui_learning_quick_capabilities',
                  'com_ui_learning_quick_capabilities_description',
                ],
                [
                  'support',
                  'com_ui_learning_quick_support',
                  'com_ui_learning_quick_support_description',
                ],
              ] as const
            ).map(([section, titleKey, descriptionKey]) => (
              <button
                key={section}
                type="button"
                onClick={() => onSelectSection(section)}
                className="group flex w-full items-center justify-between gap-4 py-3.5 text-left"
              >
                <span>
                  <span className="block text-sm font-medium text-text-primary group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                    {localize(titleKey)}
                  </span>
                  <span className="mt-0.5 block text-xs text-text-secondary">
                    {localize(descriptionKey)}
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="py-8">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-text-primary">
              {localize('com_ui_learning_explore_topics')}
            </h3>
            <p className="mt-1 text-sm text-text-secondary">
              {localize('com_ui_learning_explore_topics_description')}
            </p>
          </div>
          <BookOpen className="h-5 w-5 text-text-secondary" aria-hidden="true" />
        </div>
        <div className="grid border-y border-border-light sm:grid-cols-2">
          {content.modules.map((module, index) => (
            <button
              key={module.id}
              type="button"
              onClick={() => onSelectModule(module)}
              className={cn(
                'group flex items-start justify-between gap-4 border-border-light py-4 text-left sm:px-4',
                index % 2 === 0 ? 'sm:border-r sm:pl-0' : 'sm:pr-0',
                index > 0 && 'border-t',
                index === 1 && 'sm:border-t-0',
              )}
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium text-text-primary group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                  {module.title}
                </span>
                <span className="mt-1 line-clamp-2 block text-xs leading-5 text-text-secondary">
                  {module.summary}
                </span>
              </span>
              <span className="shrink-0 text-xs text-text-secondary">
                {module.durationMinutes} {content.labels.minutesLabel}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border-light pt-5">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
            {content.labels.sourcesLabel}
          </span>
          {content.resources.slice(0, 4).map((resource) => (
            <button
              key={resource.id}
              type="button"
              onClick={() => onOpenResource(resource)}
              className="text-xs font-medium text-gc-navy hover:underline dark:text-gc-navy-light"
            >
              {resource.label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

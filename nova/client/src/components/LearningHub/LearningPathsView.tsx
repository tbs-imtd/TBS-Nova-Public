import {
  Award,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  Clock3,
  ExternalLink,
  FlaskConical,
  Route,
} from 'lucide-react';

import type {
  LearningCapability,
  LearningHubContent,
  LearningLab,
  LearningModule,
  LearningPath,
} from '~/content/learning/types';
import { useLocalize } from '~/hooks';
import type { LearningCapabilityStatus } from './learningCapabilities';
import { getExperienceAvailability } from './learningCapabilities';
import type { LearningProgress } from './useLearningProgress';
import { getPathProgressSummary } from './pathProgress';
import AvailabilityBadge from './components/AvailabilityBadge';
import { rankLearningPaths } from './learningPersonalization';

const getPathCapabilities = (
  path: LearningPath,
  modules: LearningModule[],
  labs: LearningLab[],
): LearningCapability[] => {
  const capabilities = new Set<LearningCapability>();
  const moduleIds = new Set(path.moduleIds);
  const labIds = new Set(path.labIds);

  for (const module of modules) {
    if (!moduleIds.has(module.id)) {
      continue;
    }
    for (const capability of module.applicability.capabilities) {
      capabilities.add(capability);
    }
  }
  for (const lab of labs) {
    if (!labIds.has(lab.id)) {
      continue;
    }
    for (const capability of lab.capabilities) {
      capabilities.add(capability);
    }
  }

  return Array.from(capabilities);
};

function PathList({
  content,
  progress,
  capabilityStatuses,
  onSelectPath,
}: {
  content: LearningHubContent;
  progress: LearningProgress;
  capabilityStatuses: LearningCapabilityStatus[];
  onSelectPath: (path: LearningPath) => void;
}) {
  const localize = useLocalize();

  return (
    <div className="mx-auto w-full max-w-5xl pb-10">
      <header className="border-b border-border-light pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gc-navy dark:text-gc-navy-light">
          {localize('com_ui_learning_nav_paths')}
        </p>
        <h2 className="mt-2 text-2xl font-semibold text-text-primary">
          {content.labels.pathsTitle}
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">
          {content.labels.pathsSubtitle}
        </p>
      </header>

      <div className="divide-y divide-border-light">
        {rankLearningPaths(content.paths, progress.preferences).map((path) => {
          const pathProgress = getPathProgressSummary(path, progress);
          const pathCapabilities = getPathCapabilities(path, content.modules, content.labs);
          const availability = getExperienceAvailability(capabilityStatuses, pathCapabilities);
          const hasProgress =
            progress.startedPathIds.includes(path.id) || pathProgress.complete > 0;

          return (
            <button
              key={path.id}
              type="button"
              onClick={() => onSelectPath(path)}
              className="group grid w-full gap-4 py-5 text-left sm:grid-cols-[minmax(0,1fr)_180px_24px] sm:items-center"
            >
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-semibold text-text-primary group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                    {path.title}
                  </span>
                  {path.recommended && (
                    <span className="rounded-full bg-gc-navy/10 px-2 py-0.5 text-[11px] font-semibold text-gc-navy dark:bg-gc-navy-light/10 dark:text-gc-navy-light">
                      {content.labels.recommendedLabel}
                    </span>
                  )}
                  <AvailabilityBadge state={availability} />
                </span>
                <span className="mt-1.5 block max-w-2xl text-sm leading-5 text-text-secondary">
                  {path.summary}
                </span>
                <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-text-secondary">
                  <span>
                    {path.durationMinutes} {content.labels.minutesLabel}
                  </span>
                  <span>{content.labels.difficultyLabels[path.difficulty]}</span>
                  <span>
                    {path.moduleIds.length}{' '}
                    {localize(
                      path.moduleIds.length === 1
                        ? 'com_ui_learning_module_singular'
                        : 'com_ui_learning_search_type_module',
                    )}
                  </span>
                  <span>
                    {path.labIds.length}{' '}
                    {localize(
                      path.labIds.length === 1
                        ? 'com_ui_learning_lab_singular'
                        : 'com_ui_learning_search_type_lab',
                    )}
                  </span>
                </span>
              </span>

              <span>
                <span className="flex items-center justify-between text-xs text-text-secondary">
                  <span>
                    {hasProgress ? content.labels.continueLabel : content.labels.progressLabel}
                  </span>
                  <span>{pathProgress.percentage}%</span>
                </span>
                <span
                  role="progressbar"
                  aria-valuenow={pathProgress.percentage}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={content.labels.progressLabel}
                  className="mt-2 block h-1.5 overflow-hidden rounded-full bg-surface-tertiary"
                >
                  <span
                    className="block h-full rounded-full bg-gc-navy transition-[width] dark:bg-gc-navy-light"
                    style={{ width: `${pathProgress.percentage}%` }}
                  />
                </span>
              </span>
              <ArrowRight
                className="hidden h-4 w-4 text-text-secondary sm:block"
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PathDetail({
  path,
  content,
  progress,
  capabilityStatuses,
  onBack,
  onStartPath,
  canViewCertificate,
  onViewCertificate,
  onSelectPath,
  onSelectModule,
  onSelectLab,
  onOpenHref,
}: {
  path: LearningPath;
  content: LearningHubContent;
  progress: LearningProgress;
  capabilityStatuses: LearningCapabilityStatus[];
  onBack: () => void;
  onStartPath: (path: LearningPath) => void;
  canViewCertificate: boolean;
  onViewCertificate: (path: LearningPath) => void;
  onSelectPath: (path: LearningPath) => void;
  onSelectModule: (module: LearningModule) => void;
  onSelectLab: (lab: LearningLab) => void;
  onOpenHref: (href: string) => void;
}) {
  const localize = useLocalize();
  const pathModules = path.moduleIds
    .map((id) => content.modules.find((module) => module.id === id))
    .filter((module): module is LearningModule => module != null);
  const pathLabs = path.labIds
    .map((id) => content.labs.find((lab) => lab.id === id))
    .filter((lab): lab is LearningLab => lab != null);
  const prerequisitePaths = path.prerequisitePathIds
    .map((id) => content.paths.find((candidate) => candidate.id === id))
    .filter((candidate): candidate is LearningPath => candidate != null);
  const pathProgress = getPathProgressSummary(path, progress);
  const capabilities = getPathCapabilities(path, content.modules, content.labs);
  const availability = getExperienceAvailability(capabilityStatuses, capabilities);
  const sourceIds = new Set(pathModules.flatMap((module) => module.governance.sourceIds));
  const sources = content.sources.filter((source) => sourceIds.has(source.id));
  const lastVerifiedAt = pathModules.reduce(
    (oldest, module) =>
      !oldest || module.governance.lastVerifiedAt < oldest
        ? module.governance.lastVerifiedAt
        : oldest,
    '',
  );
  const firstIncompleteModule = pathModules.find(
    (module) => !progress.completedModuleIds.includes(module.id),
  );
  const firstIncompleteLab = pathLabs.find((lab) => !progress.completedLabIds.includes(lab.id));
  const isPathCompleted = progress.completedPathIds.includes(path.id);
  let actionLabel = content.labels.startPathLabel;
  if (isPathCompleted) {
    actionLabel = localize('com_ui_learning_completed');
  } else if (pathProgress.percentage === 100) {
    actionLabel = content.labels.markCompleteLabel;
  } else if (pathProgress.complete > 0) {
    actionLabel = content.labels.continueLabel;
  }

  const startOrContinue = () => {
    onStartPath(path);
    if (firstIncompleteModule) {
      onSelectModule(firstIncompleteModule);
      return;
    }
    if (firstIncompleteLab) {
      onSelectLab(firstIncompleteLab);
    }
  };

  return (
    <article className="mx-auto w-full max-w-4xl pb-10">
      <button
        type="button"
        onClick={onBack}
        className="mb-5 inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary transition hover:text-text-primary"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        {localize('com_ui_learning_all_paths')}
      </button>

      <header className="border-b border-border-light pb-7">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-text-secondary">
            {content.labels.difficultyLabels[path.difficulty]}
          </span>
          <span className="text-text-secondary">·</span>
          <span className="inline-flex items-center gap-1.5 text-text-secondary">
            <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
            {path.durationMinutes} {content.labels.minutesLabel}
          </span>
          <AvailabilityBadge state={availability} />
        </div>
        <h2 className="mt-3 text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
          {path.title}
        </h2>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-text-secondary">{path.summary}</p>
        <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={startOrContinue}
            disabled={isPathCompleted}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-surface-submit px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:cursor-default disabled:opacity-60"
          >
            {isPathCompleted ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            )}
            {actionLabel}
          </button>
          {canViewCertificate ? (
            <button
              type="button"
              onClick={() => onViewCertificate(path)}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border-medium bg-surface-primary px-4 py-2 text-sm font-medium text-text-primary transition hover:bg-surface-hover"
            >
              <Award className="h-4 w-4" aria-hidden="true" />
              {localize('com_ui_learning_view_certificate')}
            </button>
          ) : null}
          <div className="min-w-44 flex-1 sm:max-w-xs">
            <div className="flex justify-between text-xs text-text-secondary">
              <span>{content.labels.progressLabel}</span>
              <span>
                {pathProgress.complete}/{pathProgress.total}
              </span>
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
                className="h-full rounded-full bg-gc-navy transition-[width] dark:bg-gc-navy-light"
                style={{ width: `${pathProgress.percentage}%` }}
              />
            </div>
          </div>
        </div>
      </header>

      <section className="grid gap-8 border-b border-border-light py-7 lg:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold text-text-primary">
            {content.labels.objectivesLabel}
          </h3>
          <ul className="mt-3 space-y-2.5">
            {path.outcomes.map((outcome) => (
              <li key={outcome} className="flex gap-2.5 text-sm leading-5 text-text-secondary">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400"
                  aria-hidden="true"
                />
                <span>{outcome}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-text-primary">
            {localize('com_ui_learning_path_applies_to')}
          </h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {path.roles.map((role) => (
              <span
                key={role}
                className="rounded-full bg-surface-secondary px-2.5 py-1 text-xs text-text-secondary"
              >
                {content.labels.roleLabels[role]}
              </span>
            ))}
          </div>
          <h3 className="mt-5 text-sm font-semibold text-text-primary">
            {localize('com_ui_learning_required_capabilities')}
          </h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {capabilities.map((capability) => (
              <span
                key={capability}
                className="rounded-full border border-border-light px-2.5 py-1 text-xs text-text-secondary"
              >
                {content.labels.capabilityLabels[capability]}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="border-b border-border-light py-7">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-text-primary">
              {localize('com_ui_learning_path_curriculum')}
            </h3>
            <p className="mt-1 text-sm text-text-secondary">
              {localize('com_ui_learning_path_curriculum_description')}
            </p>
          </div>
          <Route className="h-5 w-5 text-text-secondary" aria-hidden="true" />
        </div>

        <div className="mt-4 divide-y divide-border-light border-y border-border-light">
          {pathModules.map((module, index) => {
            const isCompleted = progress.completedModuleIds.includes(module.id);
            return (
              <button
                key={module.id}
                type="button"
                onClick={() => onSelectModule(module)}
                className="group flex w-full items-start gap-3 py-4 text-left"
              >
                {isCompleted ? (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle
                    className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
                    aria-hidden="true"
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium uppercase tracking-wide text-text-secondary">
                    {localize('com_ui_learning_search_type_module')} {index + 1}
                  </span>
                  <span className="mt-0.5 block text-sm font-medium text-text-primary group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                    {module.title}
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-text-secondary">
                    {module.summary}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-text-secondary">
                  {module.durationMinutes} {content.labels.minutesLabel}
                </span>
              </button>
            );
          })}

          {pathLabs.map((lab) => {
            const isCompleted = progress.completedLabIds.includes(lab.id);
            return (
              <button
                key={lab.id}
                type="button"
                onClick={() => onSelectLab(lab)}
                className="group flex w-full items-start gap-3 py-4 text-left"
              >
                {isCompleted ? (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400"
                    aria-hidden="true"
                  />
                ) : (
                  <FlaskConical
                    className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
                    aria-hidden="true"
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium uppercase tracking-wide text-text-secondary">
                    {content.labels.labModeLabels[lab.mode]}
                  </span>
                  <span className="mt-0.5 block text-sm font-medium text-text-primary group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                    {lab.title}
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-text-secondary">
                    {lab.summary}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-text-secondary">
                  {lab.durationMinutes} {content.labels.minutesLabel}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {(prerequisitePaths.length > 0 || sources.length > 0) && (
        <section className="grid gap-8 py-7 lg:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold text-text-primary">
              {content.labels.prerequisitesLabel}
            </h3>
            {prerequisitePaths.length === 0 ? (
              <p className="mt-2 text-sm text-text-secondary">
                {localize('com_ui_learning_no_prerequisites')}
              </p>
            ) : (
              <div className="mt-2 space-y-1">
                {prerequisitePaths.map((prerequisite) => (
                  <button
                    key={prerequisite.id}
                    type="button"
                    onClick={() => onSelectPath(prerequisite)}
                    className="block text-sm font-medium text-gc-navy hover:underline dark:text-gc-navy-light"
                  >
                    {prerequisite.title}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-text-primary">
                {content.labels.sourcesLabel}
              </h3>
              {lastVerifiedAt && (
                <span className="text-xs text-text-secondary">
                  {content.labels.lastVerifiedLabel} {lastVerifiedAt}
                </span>
              )}
            </div>
            <div className="mt-2 space-y-2">
              {sources.map((source) => (
                <button
                  key={source.id}
                  type="button"
                  onClick={() => onOpenHref(source.href)}
                  className="flex w-full items-start justify-between gap-3 text-left text-sm text-gc-navy hover:underline dark:text-gc-navy-light"
                >
                  <span>{source.label}</span>
                  {!source.href.startsWith('/') && (
                    <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}
    </article>
  );
}

export default function LearningPathsView({
  content,
  selectedPath,
  progress,
  capabilityStatuses,
  onBack,
  onStartPath,
  canViewCertificate,
  onViewCertificate,
  onSelectPath,
  onSelectModule,
  onSelectLab,
  onOpenHref,
}: {
  content: LearningHubContent;
  selectedPath: LearningPath | null;
  progress: LearningProgress;
  capabilityStatuses: LearningCapabilityStatus[];
  onBack: () => void;
  onStartPath: (path: LearningPath) => void;
  canViewCertificate: boolean;
  onViewCertificate: (path: LearningPath) => void;
  onSelectPath: (path: LearningPath) => void;
  onSelectModule: (module: LearningModule) => void;
  onSelectLab: (lab: LearningLab) => void;
  onOpenHref: (href: string) => void;
}) {
  if (!selectedPath) {
    return (
      <PathList
        content={content}
        progress={progress}
        capabilityStatuses={capabilityStatuses}
        onSelectPath={onSelectPath}
      />
    );
  }

  return (
    <PathDetail
      path={selectedPath}
      content={content}
      progress={progress}
      capabilityStatuses={capabilityStatuses}
      onBack={onBack}
      onStartPath={onStartPath}
      canViewCertificate={canViewCertificate}
      onViewCertificate={onViewCertificate}
      onSelectPath={onSelectPath}
      onSelectModule={onSelectModule}
      onSelectLab={onSelectLab}
      onOpenHref={onOpenHref}
    />
  );
}

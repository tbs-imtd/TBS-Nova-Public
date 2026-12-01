import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  FlaskConical,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

import type { LearningHubContent, LearningLab } from '~/content/learning/types';
import { useLocalize } from '~/hooks';
import type { LearningCapabilityStatus } from './learningCapabilities';
import { getExperienceAvailability } from './learningCapabilities';
import type { LearningProgress } from './useLearningProgress';
import AvailabilityBadge from './components/AvailabilityBadge';

export default function LearningPracticeOverview({
  content,
  progress,
  capabilityStatuses,
  onSelectLab,
}: {
  content: LearningHubContent;
  progress: LearningProgress;
  capabilityStatuses: LearningCapabilityStatus[];
  onSelectLab: (lab: LearningLab) => void;
}) {
  const localize = useLocalize();
  const completedCount = content.labs.reduce(
    (count, lab) => count + Number(progress.completedLabIds.includes(lab.id)),
    0,
  );

  return (
    <div className="mx-auto w-full max-w-5xl pb-10">
      <header className="border-b border-border-light pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gc-navy dark:text-gc-navy-light">
          {localize('com_ui_learning_nav_practice')}
        </p>
        <div className="mt-2 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-2xl font-semibold text-text-primary">{content.labels.labsTitle}</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">
              {content.labels.labsSubtitle}
            </p>
          </div>
          <div className="shrink-0 text-xs text-text-secondary">
            {completedCount} {localize('com_ui_learning_of')} {content.labs.length}{' '}
            {localize('com_ui_learning_completed').toLocaleLowerCase()}
          </div>
        </div>
      </header>

      <div className="my-5 flex gap-3 rounded-xl bg-surface-secondary px-4 py-3 text-sm text-text-secondary">
        <ShieldCheck
          className="mt-0.5 h-4 w-4 shrink-0 text-gc-navy dark:text-gc-navy-light"
          aria-hidden="true"
        />
        <div>
          <div className="font-medium text-text-primary">
            {localize('com_ui_learning_practice_safety')}
          </div>
          <p className="mt-0.5 text-xs leading-5">
            {localize('com_ui_learning_practice_safety_description')}
          </p>
        </div>
      </div>

      <div className="divide-y divide-border-light border-y border-border-light">
        {content.labs.map((lab) => {
          const availability = getExperienceAvailability(capabilityStatuses, lab.capabilities);
          const isCompleted = progress.completedLabIds.includes(lab.id);
          return (
            <button
              key={lab.id}
              type="button"
              onClick={() => onSelectLab(lab)}
              className="group grid w-full gap-4 py-5 text-left sm:grid-cols-[32px_minmax(0,1fr)_auto_20px] sm:items-start"
            >
              <span className="hidden pt-0.5 sm:block">
                {isCompleted ? (
                  <CheckCircle2
                    className="h-5 w-5 text-green-600 dark:text-green-400"
                    aria-hidden="true"
                  />
                ) : (
                  <FlaskConical className="h-5 w-5 text-text-secondary" aria-hidden="true" />
                )}
              </span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-text-primary group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                    {lab.title}
                  </span>
                  {isCompleted && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-green-700 dark:text-green-300">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      {localize('com_ui_learning_completed')}
                    </span>
                  )}
                </span>
                <span className="mt-1.5 block max-w-2xl text-sm leading-5 text-text-secondary">
                  {lab.summary}
                </span>
                <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
                  <span>{content.labels.labModeLabels[lab.mode]}</span>
                  <span>{content.labels.difficultyLabels[lab.difficulty]}</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                    {lab.durationMinutes} {content.labels.minutesLabel}
                  </span>
                  {lab.requiresLiveModel && (
                    <span className="inline-flex items-center gap-1">
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      {localize('com_ui_learning_live_nova')}
                    </span>
                  )}
                </span>
              </span>
              <AvailabilityBadge state={availability} className="w-fit" />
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

import { Check, CheckCircle2, Circle } from 'lucide-react';
import type { LearningPathNavContext } from '../learningNavigation';
import PathActivityNav from './PathActivityNav';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** One gate on completing an activity, reported as live progress rather than prose. */
export type LearningCompletionRequirement = {
  id: string;
  label: string;
  met: number;
  total: number;
};

/**
 * End-of-activity footer for module and lab detail pages. The completion action sits
 * directly above the path's previous/next navigation so finishing an activity and moving
 * on is a single gesture, rather than a scroll back up to the header and down again.
 * The nav row is absent when the activity was opened outside a path.
 */
export default function ActivityCompletionFooter({
  hintId,
  hint,
  isCompleted,
  canComplete,
  requirements = [],
  onComplete,
  pathNav,
  onNavigateHref,
}: {
  hintId: string;
  hint: string;
  isCompleted: boolean;
  canComplete: boolean;
  /** Shown until the activity is complete, so "what is left" is never a guess. */
  requirements?: LearningCompletionRequirement[];
  onComplete: () => void;
  pathNav?: LearningPathNavContext;
  onNavigateHref?: (href: string) => void;
}) {
  const localize = useLocalize();
  const showHint = !canComplete && !isCompleted;

  return (
    <section className="rounded-2xl border border-border-light bg-surface-secondary">
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        {isCompleted ? null : (
          <div className="min-w-0 space-y-2">
            {showHint ? (
              <p id={hintId} className="text-xs leading-relaxed text-text-secondary">
                {hint}
              </p>
            ) : null}
            {requirements.length > 0 ? (
              <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                {requirements.map((requirement) => {
                  const met = requirement.met >= requirement.total;
                  return (
                    <li
                      key={requirement.id}
                      className={cn(
                        'inline-flex items-center gap-1.5 text-xs font-medium',
                        met ? 'text-green-700 dark:text-green-300' : 'text-text-secondary',
                      )}
                    >
                      {met ? (
                        <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Circle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">{requirement.label}</span>
                      <span className="tabular-nums">
                        {requirement.met}/{requirement.total}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        )}
        {isCompleted ? (
          <p className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-green-700 dark:text-green-300 sm:ml-auto">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            {localize('com_ui_learning_completed')}
          </p>
        ) : (
          <button
            type="button"
            onClick={onComplete}
            disabled={!canComplete}
            aria-describedby={showHint ? hintId : undefined}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-surface-submit px-5 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 sm:ml-auto"
          >
            {localize('com_ui_learning_mark_complete')}
          </button>
        )}
      </div>
      {pathNav && onNavigateHref ? (
        <PathActivityNav
          pathNav={pathNav}
          onNavigateHref={onNavigateHref}
          emphasizeNext={isCompleted}
        />
      ) : null}
    </section>
  );
}

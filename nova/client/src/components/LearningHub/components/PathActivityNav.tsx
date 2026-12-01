import { ArrowLeft, ArrowRight, Flag } from 'lucide-react';
import type { LearningPathNavContext } from '../learningNavigation';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * Previous/next row for a path activity. Rendered as the lower half of
 * ActivityCompletionFooter, so the card chrome belongs to the footer rather than here.
 */
export default function PathActivityNav({
  pathNav,
  onNavigateHref,
  emphasizeNext = false,
}: {
  pathNav: LearningPathNavContext;
  onNavigateHref: (href: string) => void;
  /** Draws the eye to the forward destination once the current activity is complete. */
  emphasizeNext?: boolean;
}) {
  const localize = useLocalize();
  const isPathEnd = pathNav.next == null;
  const forward = pathNav.next ?? { title: pathNav.pathTitle, href: pathNav.pathHref };
  const getForwardLabel = () => {
    if (pathNav.next) {
      return localize('com_ui_learning_next_activity');
    }
    return pathNav.pathComplete
      ? localize('com_ui_learning_path_finished')
      : localize('com_ui_learning_return_to_path');
  };
  const forwardLabel = getForwardLabel();

  return (
    <nav
      aria-label={pathNav.pathTitle}
      className="flex items-stretch justify-between gap-3 border-t border-border-light p-2"
    >
      {pathNav.previous ? (
        <button
          type="button"
          onClick={() => onNavigateHref(pathNav.previous?.href ?? pathNav.pathHref)}
          className="inline-flex min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-left transition hover:bg-surface-hover"
        >
          <ArrowLeft className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-xs font-medium text-text-secondary">
              {localize('com_ui_learning_previous_activity')}
            </span>
            <span className="block truncate text-sm font-semibold text-text-primary">
              {pathNav.previous.title}
            </span>
          </span>
        </button>
      ) : (
        <span aria-hidden="true" />
      )}
      <button
        type="button"
        onClick={() => onNavigateHref(forward.href)}
        className={cn(
          'inline-flex min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-right transition hover:bg-surface-hover',
          emphasizeNext && 'bg-surface-tertiary ring-1 ring-border-medium',
        )}
      >
        <span className="min-w-0">
          <span className="block text-xs font-medium text-text-secondary">{forwardLabel}</span>
          <span className="block truncate text-sm font-semibold text-text-primary">
            {forward.title}
          </span>
        </span>
        {isPathEnd ? (
          <Flag className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
        ) : (
          <ArrowRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
        )}
      </button>
    </nav>
  );
}

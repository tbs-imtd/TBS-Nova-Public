import { memo, useEffect } from 'react';
import type { GuardrailPreparationProgress } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useLiveAnnouncer } from '~/Providers/AnnouncerContext';
import { useLocalize } from '~/hooks';
import NovaStarIcon from './NovaStarIcon';

/** Polite announcements at the start, each quarter, and the review; never every update. */
const ANNOUNCED_QUARTERS = 4;

/**
 * Phases shown as a single status line without a bar. `ai_review` is the AI review of a flagged
 * hit: it states only that a review is under way, never what was flagged or by which model, and
 * implies no outcome until the server reports one.
 */
const textPhases: Partial<
  Record<
    GuardrailPreparationProgress['phase'],
    { visible: TranslationKeys; announced: TranslationKeys }
  >
> = {
  reviewing: { visible: 'com_ui_guardrail_reviewing', announced: 'com_a11y_guardrail_reviewing' },
  ai_review: { visible: 'com_ui_guardrail_ai_review', announced: 'com_a11y_guardrail_ai_review' },
};

/**
 * Shown in place of the thinking indicator while a large context is safety-checked before
 * first use. Phases and a percentage only; no sizes, timings or technical details. The bar is
 * informational and not focusable; the existing Stop button cancels. No motion: the icon does
 * not spin and the bar animates only when the user allows motion.
 */
const GuardrailPreparationStatus = memo(
  ({ progress }: { progress: GuardrailPreparationProgress }) => {
    const localize = useLocalize();
    const { announcePolite } = useLiveAnnouncer();
    const percent =
      progress.total > 0 ? Math.floor((progress.completed / progress.total) * 100) : 0;
    const quarter =
      progress.phase === 'preparing' ? Math.floor((percent * ANNOUNCED_QUARTERS) / 100) : -1;

    const textPhase = textPhases[progress.phase];

    useEffect(() => {
      let message: string;
      if (textPhase) {
        message = localize(textPhase.announced);
      } else if (quarter <= 0) {
        message = localize('com_a11y_guardrail_preparing');
      } else {
        message = localize('com_a11y_guardrail_preparing_progress', {
          0: String(Math.min(100, quarter * (100 / ANNOUNCED_QUARTERS))),
        });
      }
      announcePolite({ message, isStatus: true });
      // Announce only phase and quarter changes.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [progress.phase, quarter]);

    if (textPhase) {
      return (
        <div
          data-testid="guardrail-preparation-status"
          data-phase={progress.phase}
          className="text-message flex min-h-[20px] items-center gap-1.5"
        >
          <NovaStarIcon size={14} className="text-text-primary" />
          <span className="text-text-primary">{localize(textPhase.visible)}</span>
        </div>
      );
    }
    return (
      <div
        data-testid="guardrail-preparation-status"
        className="text-message flex min-h-[20px] flex-col gap-1.5"
      >
        <div className="flex items-center gap-1.5">
          <NovaStarIcon size={14} className="text-text-primary" />
          <span className="text-text-primary">
            {localize('com_ui_guardrail_preparing', { 0: String(percent) })}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={localize('com_ui_guardrail_progress_label')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="h-2 w-full max-w-xs overflow-hidden rounded-full border border-border-heavy bg-surface-primary"
        >
          <div
            className="h-full bg-text-primary motion-safe:transition-[width] motion-safe:duration-300"
            style={{ width: `${percent}%` }}
          />
        </div>
        <span className="text-sm text-text-primary">
          {localize('com_ui_guardrail_preparing_note')}
        </span>
      </div>
    );
  },
);

GuardrailPreparationStatus.displayName = 'GuardrailPreparationStatus';

export default GuardrailPreparationStatus;

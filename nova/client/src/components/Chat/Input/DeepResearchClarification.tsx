import { memo, useCallback, useMemo, useState } from 'react';
import { AlertCircle, ListChecks, Play, RefreshCw, Sparkles, X } from 'lucide-react';
import type { SyntheticEvent } from 'react';
import type {
  DeepResearchClarificationDraft,
  DeepResearchClarificationPayload,
} from '~/utils/deepResearchClarification';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import { buildDeepResearchClarificationPayload } from '~/utils/deepResearchClarification';

type DeepResearchClarificationProps = {
  draft: DeepResearchClarificationDraft | null;
  error?: string | null;
  isLoading?: boolean;
  isRTL: boolean;
  onCancel: () => void;
  onRetry?: () => void;
  onSkip: () => void;
  onSubmit: (payload: DeepResearchClarificationPayload) => void;
};

function DeepResearchClarification({
  draft,
  error,
  isLoading = false,
  isRTL,
  onCancel,
  onRetry,
  onSkip,
  onSubmit,
}: DeepResearchClarificationProps) {
  const localize = useLocalize();
  const [answersById, setAnswersById] = useState<Partial<Record<string, string>>>({});
  const buildPayload = useCallback(
    (forceDefaults: boolean) =>
      draft
        ? buildDeepResearchClarificationPayload({
            draft,
            answersById,
            localize,
            forceDefaults,
          })
        : null,
    [answersById, draft, localize],
  );
  const answeredCount = useMemo(
    () => Object.values(answersById).filter((answer) => answer?.trim()).length,
    [answersById],
  );
  const hasDefaults = useMemo(
    () => draft?.questions.some((question) => question.defaultAnswer?.trim()) === true,
    [draft],
  );
  const fillSuggestedAnswers = useCallback(() => {
    if (!draft) {
      return;
    }

    setAnswersById((current) =>
      draft.questions.reduce<Partial<Record<string, string>>>((next, question) => {
        if (!question.defaultAnswer?.trim() || current[question.id]?.trim()) {
          return next;
        }
        return {
          ...next,
          [question.id]: question.defaultAnswer,
        };
      }, current),
    );
  }, [draft]);
  const stopComposerFocus = useCallback((event: SyntheticEvent) => {
    event.stopPropagation();
  }, []);

  return (
    <div
      className="mx-3 mt-2 rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-2.5 text-sm text-text-primary shadow-sm sm:p-3"
      role="region"
      aria-label={localize('com_ui_deep_research_clarification_title')}
      onClick={stopComposerFocus}
      onMouseDown={stopComposerFocus}
    >
      <div className={cn('flex items-start gap-2', isRTL && 'flex-row-reverse text-right')}>
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-cyan-500/25 bg-surface-primary text-cyan-700 dark:text-cyan-300">
          {error ? (
            <AlertCircle className="size-4" aria-hidden="true" />
          ) : (
            <ListChecks className="size-4" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold">
                {isLoading
                  ? localize('com_ui_deep_research_clarification_loading_title')
                  : localize('com_ui_deep_research_clarification_title')}
              </div>
              <p className="mt-0.5 text-xs text-text-secondary">
                {error ||
                  (isLoading
                    ? localize('com_ui_deep_research_clarification_loading_description')
                    : localize('com_ui_deep_research_clarification_description'))}
              </p>
            </div>
            <button
              type="button"
              onClick={onCancel}
              aria-label={localize('com_ui_deep_research_clarification_cancel')}
              className="rounded-full p-1 text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          {isLoading && (
            <div className="mt-3 flex items-center gap-2 text-xs font-medium text-cyan-700 dark:text-cyan-300">
              <span className="size-2 rounded-full bg-cyan-500 motion-safe:animate-ping" />
              <span>{localize('com_ui_deep_research_clarification_loading_status')}</span>
            </div>
          )}
          {draft && !isLoading && !error && (
            <>
              <div className="mt-2.5 grid gap-1.5">
                {draft.questions.map((question) => (
                  <label key={question.id} className="grid gap-1">
                    <span className="text-xs font-medium text-text-primary">
                      {question.question}
                    </span>
                    <input
                      type="text"
                      value={answersById[question.id] ?? ''}
                      placeholder={question.placeholder ?? question.defaultAnswer ?? ''}
                      onChange={(event) =>
                        setAnswersById((current) => ({
                          ...current,
                          [question.id]: event.target.value,
                        }))
                      }
                      className="h-8 rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary outline-none transition-colors placeholder:text-text-tertiary focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 sm:h-9"
                    />
                  </label>
                ))}
              </div>
              <div
                className={cn(
                  'mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5',
                  isRTL && 'justify-end',
                )}
              >
                <button
                  type="button"
                  onClick={() => {
                    const payload = buildPayload(false);
                    if (payload) {
                      onSubmit(payload);
                    }
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-cyan-600/40 bg-cyan-600 px-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-cyan-700 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary sm:h-9"
                >
                  <Sparkles className="size-4" aria-hidden="true" />
                  <span>{localize('com_ui_deep_research_clarification_start_with_brief')}</span>
                </button>
                <button
                  type="button"
                  onClick={onSkip}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border-medium bg-transparent px-3 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary sm:h-9"
                >
                  <Play className="size-4" aria-hidden="true" />
                  <span>{localize('com_ui_deep_research_clarification_start_now')}</span>
                </button>
                {hasDefaults && (
                  <button
                    type="button"
                    onClick={fillSuggestedAnswers}
                    className="inline-flex h-8 items-center rounded-full px-1 text-xs font-medium text-cyan-700 underline-offset-2 transition-colors hover:text-cyan-900 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary dark:text-cyan-300 dark:hover:text-cyan-200"
                  >
                    {localize('com_ui_deep_research_clarification_use_defaults')}
                  </button>
                )}
                <span className="text-xs text-text-tertiary" aria-live="polite">
                  {localize('com_ui_deep_research_clarification_answered_var', {
                    0: answeredCount,
                    1: draft.questions.length,
                  })}
                </span>
              </div>
            </>
          )}
          {error && !isLoading && (
            <div className={cn('mt-3 flex flex-wrap items-center gap-2', isRTL && 'justify-end')}>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-cyan-600/40 bg-cyan-600 px-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-cyan-700 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary"
                >
                  <RefreshCw className="size-4" aria-hidden="true" />
                  <span>{localize('com_ui_deep_research_clarification_retry')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onSkip}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border-medium bg-transparent px-3 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary"
              >
                <Play className="size-4" aria-hidden="true" />
                <span>{localize('com_ui_deep_research_clarification_start_now')}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default memo(DeepResearchClarification);

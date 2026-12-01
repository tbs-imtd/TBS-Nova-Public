import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, CircleAlert, RotateCcw, WandSparkles } from 'lucide-react';

import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export type PromptReviewCriterion = 'task' | 'constraints' | 'format' | 'verification';

export type PromptReview = {
  criteria: Array<{ criterion: PromptReviewCriterion; met: boolean }>;
  ready: boolean;
};

const CONSTRAINT_TERMS = [
  'must',
  'only',
  'do not',
  'include',
  'exclude',
  'should',
  'seulement',
  'ne ',
  'doit',
  'inclure',
  'exclure',
  'utilisez',
];

const FORMAT_TERMS = [
  'table',
  'list',
  'brief',
  'summary',
  'matrix',
  'bullet',
  'section',
  'format',
  'json',
  'csv',
  'tableau',
  'liste',
  'note',
  'résumé',
  'matrice',
  'puce',
];

const VERIFICATION_TERMS = [
  'verify',
  'cite',
  'source',
  'flag',
  'uncertain',
  'review',
  'validate',
  'evidence',
  'vérif',
  'citez',
  'signalez',
  'incertain',
  'révis',
  'valid',
  'preuve',
];

const includesTerm = (text: string, terms: string[]) => terms.some((term) => text.includes(term));

export const evaluatePracticePrompt = (prompt: string): PromptReview => {
  const normalized = prompt.trim().toLocaleLowerCase();
  const wordCount = normalized.split(/\s+/).filter(Boolean).length;
  const criteria: PromptReview['criteria'] = [
    { criterion: 'task', met: normalized.length >= 80 && wordCount >= 12 },
    {
      criterion: 'constraints',
      met: includesTerm(normalized, CONSTRAINT_TERMS) || normalized.split('\n').length >= 3,
    },
    { criterion: 'format', met: includesTerm(normalized, FORMAT_TERMS) },
    { criterion: 'verification', met: includesTerm(normalized, VERIFICATION_TERMS) },
  ];

  return { criteria, ready: criteria.every(({ met }) => met) };
};

const criterionLabelKeys: Record<PromptReviewCriterion, string> = {
  task: 'com_ui_learning_workspace_task',
  constraints: 'com_ui_learning_workspace_constraints',
  format: 'com_ui_learning_workspace_format',
  verification: 'com_ui_learning_workspace_verification',
};

export default function PracticePromptWorkspace({
  initialPrompt,
  onContinueInChat,
}: {
  initialPrompt: string;
  onContinueInChat?: (prompt: string) => void;
}) {
  const localize = useLocalize();
  const [draft, setDraft] = useState(initialPrompt);
  const [review, setReview] = useState<PromptReview | null>(null);

  useEffect(() => {
    setDraft(initialPrompt);
    setReview(null);
  }, [initialPrompt]);

  const updateDraft = (value: string) => {
    setDraft(value);
    setReview(null);
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-border-light bg-surface-primary">
      <div className="border-b border-border-light bg-surface-secondary px-5 py-4 md:px-6">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gc-navy/10 text-gc-navy dark:bg-gc-navy-light/10 dark:text-gc-navy-light">
            <WandSparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-text-primary">
              {localize('com_ui_learning_workspace_title')}
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-text-secondary">
              {localize('com_ui_learning_workspace_description')}
            </p>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1.35fr),minmax(250px,0.65fr)]">
        <div className="p-5 md:p-6">
          <label
            htmlFor="learning-practice-prompt"
            className="text-xs font-semibold text-text-primary"
          >
            {localize('com_ui_learning_workspace_prompt_label')}
          </label>
          <textarea
            id="learning-practice-prompt"
            value={draft}
            onChange={(event) => updateDraft(event.target.value)}
            className="mt-2 min-h-56 w-full resize-y rounded-xl border border-border-medium bg-surface-secondary px-4 py-3 font-mono text-sm leading-6 text-text-primary outline-none transition focus:border-gc-navy focus:ring-2 focus:ring-gc-navy/20 dark:focus:border-gc-navy-light dark:focus:ring-gc-navy-light/20"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setReview(evaluatePracticePrompt(draft))}
              disabled={draft.trim().length === 0}
              className="rounded-lg bg-surface-submit px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50"
            >
              {localize('com_ui_learning_workspace_check_draft')}
            </button>
            <button
              type="button"
              onClick={() => updateDraft(initialPrompt)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-text-secondary transition hover:bg-surface-hover hover:text-text-primary active:translate-y-px"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {localize('com_ui_learning_workspace_reset')}
            </button>
            {onContinueInChat && (
              <button
                type="button"
                onClick={() => onContinueInChat(draft)}
                disabled={draft.trim().length === 0}
                aria-label={`${localize('com_ui_learning_workspace_continue_chat')} (${localize('com_ui_learning_opens_new_tab')})`}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border-medium px-3 py-2 text-sm font-medium text-text-primary transition hover:bg-surface-hover active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50"
              >
                {localize('com_ui_learning_workspace_continue_chat')}
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <p className="mt-3 text-xs leading-5 text-text-secondary">
            {localize('com_ui_learning_workspace_disclaimer')}
          </p>
        </div>

        <aside
          className="border-t border-border-light bg-surface-secondary p-5 md:p-6 lg:border-l lg:border-t-0"
          aria-live="polite"
        >
          <div className="text-xs font-semibold uppercase tracking-[0.12em] text-text-secondary">
            {localize('com_ui_learning_review_answer')}
          </div>
          {review ? (
            <>
              <div
                className={cn(
                  'mt-3 flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm font-medium',
                  review.ready
                    ? 'bg-green-50 text-green-900 dark:bg-green-950/30 dark:text-green-100'
                    : 'bg-amber-50 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100',
                )}
              >
                {review.ready ? (
                  <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {localize(
                    review.ready
                      ? 'com_ui_learning_workspace_ready'
                      : 'com_ui_learning_workspace_improve',
                  )}
                </span>
              </div>
              <ul className="mt-4 space-y-3">
                {review.criteria.map(({ criterion, met }) => (
                  <li key={criterion} className="flex items-start justify-between gap-3 text-sm">
                    <span className="text-text-primary">
                      {localize(criterionLabelKeys[criterion])}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 text-xs font-medium',
                        met
                          ? 'text-green-700 dark:text-green-300'
                          : 'text-amber-700 dark:text-amber-300',
                      )}
                    >
                      {localize(
                        met ? 'com_ui_learning_workspace_met' : 'com_ui_learning_workspace_missing',
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className="mt-3 text-sm leading-6 text-text-secondary">
                {localize('com_ui_learning_workspace_rubric_preview')}
              </p>
              <ul className="mt-4 space-y-3">
                {(Object.keys(criterionLabelKeys) as PromptReviewCriterion[]).map((criterion) => (
                  <li key={criterion} className="flex items-start gap-2 text-sm text-text-primary">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-text-secondary" />
                    <span>{localize(criterionLabelKeys[criterion])}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </section>
  );
}

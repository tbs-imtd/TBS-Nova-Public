import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CircleHelp, RotateCcw, XCircle } from 'lucide-react';
import type { LearningKnowledgeCheck } from '~/content/learning';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type KnowledgeCheckScore = {
  correctAnswers: number;
  totalQuestions: number;
};

type KnowledgeCheckResult = KnowledgeCheckScore & {
  selectedChoiceIds: string[];
};

/**
 * Fisher–Yates shuffle. Choices are authored in a fixed order (which put the
 * correct answer in a predictable slot), so every attempt presents them in a
 * fresh random order instead.
 */
export const shuffleChoices = <T,>(choices: readonly T[]): T[] => {
  const shuffled = [...choices];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
};

export default function KnowledgeCheckCard({
  check,
  previousResult,
  onComplete,
}: {
  check: LearningKnowledgeCheck;
  previousResult?: KnowledgeCheckScore;
  onComplete: (result: KnowledgeCheckResult) => void;
}) {
  const localize = useLocalize();
  const [selectedChoiceIds, setSelectedChoiceIds] = useState<Set<string>>(new Set());
  const [shuffledChoices, setShuffledChoices] = useState(() => shuffleChoices(check.choices));
  const [submitted, setSubmitted] = useState(false);
  const isMultipleChoice = check.correctChoiceIds.length > 1;

  useEffect(() => {
    setShuffledChoices(shuffleChoices(check.choices));
  }, [check.choices]);

  useEffect(() => {
    setSelectedChoiceIds(new Set());
    setSubmitted(false);
  }, [check.id]);

  const isCorrect = useMemo(() => {
    if (!submitted || selectedChoiceIds.size !== check.correctChoiceIds.length) {
      return false;
    }
    return check.correctChoiceIds.every((choiceId) => selectedChoiceIds.has(choiceId));
  }, [check.correctChoiceIds, selectedChoiceIds, submitted]);

  const toggleChoice = (choiceId: string) => {
    if (submitted) {
      return;
    }
    if (!isMultipleChoice) {
      setSelectedChoiceIds(new Set([choiceId]));
      return;
    }

    setSelectedChoiceIds((current) => {
      const next = new Set(current);
      if (next.has(choiceId)) {
        next.delete(choiceId);
      } else {
        next.add(choiceId);
      }
      return next;
    });
  };

  const submit = () => {
    if (selectedChoiceIds.size === 0) {
      return;
    }
    const correctAnswers =
      selectedChoiceIds.size === check.correctChoiceIds.length &&
      check.correctChoiceIds.every((choiceId) => selectedChoiceIds.has(choiceId))
        ? 1
        : 0;
    setSubmitted(true);
    onComplete({
      correctAnswers,
      totalQuestions: 1,
      selectedChoiceIds: [...selectedChoiceIds],
    });
  };

  const retry = () => {
    setSelectedChoiceIds(new Set());
    setSubmitted(false);
    setShuffledChoices(shuffleChoices(check.choices));
  };

  return (
    <section className="rounded-2xl border border-border-light bg-surface-secondary p-5">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-primary text-text-primary">
          <CircleHelp className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_learning_knowledge_check')}
            </h3>
            {previousResult ? (
              <span className="text-xs text-text-secondary">
                {previousResult.correctAnswers}/{previousResult.totalQuestions}
              </span>
            ) : null}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-text-primary">{check.prompt}</p>

          {/* relative contains the absolutely-positioned sr-only legend text — without it
              the hidden text resolves against the document and leaves dead scroll space */}
          <fieldset className="relative mt-4 space-y-2">
            <legend>
              <span className="sr-only">{localize('com_ui_learning_select_answer')}</span>
            </legend>
            {shuffledChoices.map((choice) => {
              const selected = selectedChoiceIds.has(choice.id);
              const shouldRevealCorrect = submitted && check.correctChoiceIds.includes(choice.id);
              const shouldRevealIncorrect = submitted && selected && !shouldRevealCorrect;

              return (
                <label
                  key={choice.id}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 text-sm transition-colors',
                    selected
                      ? 'border-border-medium bg-surface-primary text-text-primary'
                      : 'border-border-light text-text-secondary hover:border-border-medium hover:bg-surface-hover',
                    shouldRevealCorrect &&
                      'border-green-600/40 bg-green-50 text-green-900 dark:bg-green-950/20 dark:text-green-100',
                    shouldRevealIncorrect &&
                      'border-red-600/40 bg-red-50 text-red-900 dark:bg-red-950/20 dark:text-red-100',
                    submitted && 'cursor-default',
                  )}
                >
                  <input
                    type={isMultipleChoice ? 'checkbox' : 'radio'}
                    name={check.id}
                    checked={selected}
                    disabled={submitted}
                    onChange={() => toggleChoice(choice.id)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-current"
                  />
                  <span>{choice.label}</span>
                </label>
              );
            })}
          </fieldset>

          {submitted ? (
            <div
              className={cn(
                'mt-4 rounded-xl border px-4 py-3 text-sm',
                isCorrect
                  ? 'border-green-600/30 bg-green-50 text-green-900 dark:bg-green-950/20 dark:text-green-100'
                  : 'border-amber-600/30 bg-amber-50 text-amber-950 dark:bg-amber-950/20 dark:text-amber-100',
              )}
              aria-live="polite"
            >
              <div className="flex items-center gap-2 font-semibold">
                {isCorrect ? (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                )}
                {isCorrect
                  ? localize('com_ui_learning_correct')
                  : localize('com_ui_learning_review_your_answer')}
              </div>
              <p className="mt-1.5 leading-relaxed">{check.explanation}</p>
            </div>
          ) : null}

          <div className="mt-4 flex flex-wrap gap-2">
            {!submitted ? (
              <button
                type="button"
                onClick={submit}
                disabled={selectedChoiceIds.size === 0}
                className="rounded-lg bg-surface-submit px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {localize('com_ui_learning_submit_answer')}
              </button>
            ) : (
              <button
                type="button"
                onClick={retry}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-light bg-surface-primary px-4 py-2 text-xs font-semibold text-text-primary transition hover:bg-surface-hover"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {localize('com_ui_learning_try_again')}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

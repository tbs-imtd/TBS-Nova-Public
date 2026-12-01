import { useId, useMemo, useState } from 'react';
import { Check, ListChecks } from 'lucide-react';

import type { AgentBuilderClarificationQuestionV1 } from 'librechat-data-provider';

import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export type StructuredClarificationAnswer = {
  questionId: string;
  question: string;
  values: string[];
};

type QuestionAnswer = {
  optionIds: string[];
  other: string;
  useOther: boolean;
};

type StructuredChoiceClarificationProps = {
  questions: AgentBuilderClarificationQuestionV1[];
  disabled?: boolean;
  onSubmit: (answers: StructuredClarificationAnswer[]) => void;
};

function createEmptyAnswers(
  questions: AgentBuilderClarificationQuestionV1[],
): Record<string, QuestionAnswer> {
  return questions.reduce<Record<string, QuestionAnswer>>((answers, question) => {
    answers[question.id] = {
      optionIds: [],
      other: '',
      useOther: false,
    };
    return answers;
  }, {});
}

export default function StructuredChoiceClarification({
  questions,
  disabled = false,
  onSubmit,
}: StructuredChoiceClarificationProps) {
  const localize = useLocalize();
  const groupId = useId();
  const [answers, setAnswers] = useState(() => createEmptyAnswers(questions));

  const isComplete = useMemo(
    () =>
      questions.every((question) => {
        const answer = answers[question.id];
        return answer.optionIds.length > 0 || (answer.useOther && answer.other.trim().length > 0);
      }),
    [answers, questions],
  );

  const selectOption = (question: AgentBuilderClarificationQuestionV1, optionId: string) => {
    setAnswers((current) => {
      const answer = current[question.id];
      const isSelected = answer.optionIds.includes(optionId);
      let optionIds = [optionId];
      if (question.selection_type === 'multiple') {
        optionIds = isSelected
          ? answer.optionIds.filter((id) => id !== optionId)
          : [...answer.optionIds, optionId];
      }

      return {
        ...current,
        [question.id]: {
          ...answer,
          optionIds,
          useOther: question.selection_type === 'single' ? false : answer.useOther,
        },
      };
    });
  };

  const selectOther = (question: AgentBuilderClarificationQuestionV1) => {
    setAnswers((current) => {
      const answer = current[question.id];
      return {
        ...current,
        [question.id]: {
          ...answer,
          optionIds: question.selection_type === 'single' ? [] : answer.optionIds,
          useOther: question.selection_type === 'single' ? true : !answer.useOther,
        },
      };
    });
  };

  const updateOther = (question: AgentBuilderClarificationQuestionV1, value: string) => {
    setAnswers((current) => {
      const answer = current[question.id];
      return {
        ...current,
        [question.id]: {
          optionIds: question.selection_type === 'single' ? [] : answer.optionIds,
          other: value,
          useOther: true,
        },
      };
    });
  };

  const submitAnswers = () => {
    if (!isComplete || disabled) {
      return;
    }

    onSubmit(
      questions.map((question) => {
        const answer = answers[question.id];
        const selectedIds = new Set(answer.optionIds);
        const values = question.options.reduce<string[]>((selectedValues, option) => {
          if (selectedIds.has(option.id)) {
            selectedValues.push(option.label);
          }
          return selectedValues;
        }, []);
        if (answer.useOther && answer.other.trim()) {
          values.push(answer.other.trim());
        }
        return {
          questionId: question.id,
          question: question.question,
          values,
        };
      }),
    );
  };

  return (
    <section
      className="bg-surface-secondary/35 mt-2 overflow-hidden rounded-xl border border-border-medium"
      aria-label={localize('com_agents_builder_clarification_title')}
      data-testid="agent-builder-clarification"
    >
      <div className="flex items-center gap-2 border-b border-border-light px-3 py-2.5">
        <ListChecks className="size-4 text-gc-navy dark:text-gc-navy-light" aria-hidden="true" />
        <div>
          <h3 className="text-sm font-semibold text-text-primary">
            {localize('com_agents_builder_clarification_title')}
          </h3>
          <p className="text-xs text-text-secondary">
            {localize('com_agents_builder_clarification_description')}
          </p>
        </div>
      </div>

      <div className="divide-y divide-border-light">
        {questions.map((question, questionIndex) => {
          const answer = answers[question.id];
          const inputType = question.selection_type === 'single' ? 'radio' : 'checkbox';
          const inputName = `${groupId}-${question.id}`;

          return (
            <fieldset key={question.id} className="px-3 py-3">
              <legend className="w-full text-sm font-medium leading-snug text-text-primary">
                <span className="mr-1 text-text-tertiary">{questionIndex + 1}.</span>
                {question.question}
              </legend>
              {question.selection_type === 'multiple' && (
                <p className="mt-1 text-xs text-text-tertiary">
                  {localize('com_agents_builder_clarification_multiple')}
                </p>
              )}
              <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {question.options.map((option) => {
                  const checked = answer.optionIds.includes(option.id);
                  return (
                    <label
                      key={option.id}
                      className={cn(
                        'relative flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 transition-colors',
                        checked
                          ? 'border-gc-navy bg-gc-navy/5 dark:border-gc-navy-light dark:bg-gc-navy-light/10'
                          : 'border-border-light bg-surface-primary hover:border-border-medium hover:bg-surface-hover',
                        disabled && 'cursor-not-allowed opacity-60',
                      )}
                    >
                      <input
                        type={inputType}
                        name={inputName}
                        checked={checked}
                        disabled={disabled}
                        onChange={() => selectOption(question, option.id)}
                        className="peer sr-only"
                      />
                      <span
                        className={cn(
                          'mt-0.5 flex size-4 shrink-0 items-center justify-center border',
                          inputType === 'radio' ? 'rounded-full' : 'rounded',
                          checked
                            ? 'border-gc-navy bg-gc-navy text-white dark:border-gc-navy-light dark:bg-gc-navy-light dark:text-gray-900'
                            : 'border-border-medium bg-surface-primary',
                          'peer-focus-visible:ring-2 peer-focus-visible:ring-ring-primary peer-focus-visible:ring-offset-2',
                        )}
                        aria-hidden="true"
                      >
                        {checked && <Check className="size-3" strokeWidth={3} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-text-primary">
                          {option.label}
                          {option.recommended === true && (
                            <span className="rounded-full bg-gc-navy/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gc-navy dark:bg-gc-navy-light/15 dark:text-gc-navy-light">
                              {localize('com_agents_builder_clarification_recommended')}
                            </span>
                          )}
                        </span>
                        {option.description && (
                          <span className="mt-0.5 block text-xs leading-snug text-text-secondary">
                            {option.description}
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}

                {question.allow_other && (
                  <div
                    className={cn(
                      'flex min-h-11 items-center gap-2.5 rounded-lg border px-3 py-2 transition-colors sm:col-span-2',
                      answer.useOther
                        ? 'border-gc-navy bg-gc-navy/5 dark:border-gc-navy-light dark:bg-gc-navy-light/10'
                        : 'border-border-light bg-surface-primary',
                    )}
                  >
                    <input
                      type={inputType}
                      name={inputName}
                      checked={answer.useOther}
                      disabled={disabled}
                      onChange={() => selectOther(question)}
                      aria-label={localize('com_agents_builder_clarification_other')}
                      className="size-4 shrink-0 accent-gc-navy"
                    />
                    <label htmlFor={`${inputName}-other`} className="sr-only">
                      {localize('com_agents_builder_clarification_other')}
                    </label>
                    <input
                      id={`${inputName}-other`}
                      type="text"
                      value={answer.other}
                      disabled={disabled}
                      onFocus={() => {
                        if (!answer.useOther) {
                          selectOther(question);
                        }
                      }}
                      onChange={(event) => updateOther(question, event.target.value)}
                      placeholder={localize('com_agents_builder_clarification_other')}
                      className="h-7 min-w-0 flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-tertiary"
                    />
                  </div>
                )}
              </div>
            </fieldset>
          );
        })}
      </div>

      <div className="bg-surface-primary/70 flex items-center justify-between gap-3 border-t border-border-light px-3 py-2.5">
        <p className="text-xs text-text-tertiary">
          {localize('com_agents_builder_clarification_edit_hint')}
        </p>
        <button
          type="button"
          onClick={submitAnswers}
          disabled={!isComplete || disabled}
          className="inline-flex h-9 shrink-0 items-center rounded-full bg-gc-navy px-4 text-sm font-medium text-white transition-colors hover:bg-gc-navy/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-gc-navy-light dark:text-gray-900"
        >
          {localize('com_agents_builder_clarification_continue')}
        </button>
      </div>
    </section>
  );
}

export type DeepResearchClarificationQuestion = {
  id: string;
  question: string;
  placeholder?: string;
  defaultAnswer?: string;
};

export type DeepResearchClarificationDraft = {
  originalText: string;
  questions: DeepResearchClarificationQuestion[];
};

export type DeepResearchClarificationAnswer = {
  id: string;
  question: string;
  answer: string;
  defaulted: boolean;
};

export type DeepResearchClarificationPayload = {
  originalQuery: string;
  refinedPrompt: string;
  answers: DeepResearchClarificationAnswer[];
  defaultsApplied: boolean;
};

type BuildPayloadOptions = {
  draft: DeepResearchClarificationDraft;
  answersById: Partial<Record<string, string>>;
  localize: (phraseKey: string, options?: Record<string, string | number>) => string;
  forceDefaults?: boolean;
};

const trimToString = (value?: string): string => (typeof value === 'string' ? value.trim() : '');

export const buildDeepResearchClarificationPayload = ({
  draft,
  answersById,
  localize,
  forceDefaults = false,
}: BuildPayloadOptions): DeepResearchClarificationPayload => {
  let defaultsApplied = false;
  const answers = draft.questions
    .map((question) => {
      const typedAnswer = trimToString(answersById[question.id]);
      const defaultAnswer = trimToString(question.defaultAnswer);
      const shouldUseDefault = forceDefaults && typedAnswer.length === 0;
      const answer = shouldUseDefault ? defaultAnswer : typedAnswer;
      const defaulted = shouldUseDefault && defaultAnswer.length > 0;
      defaultsApplied = defaultsApplied || defaulted;

      return {
        id: question.id,
        question: question.question,
        answer,
        defaulted,
      };
    })
    .filter((answer) => answer.answer.length > 0);

  const lines = [
    localize('com_ui_deep_research_clarification_prompt_instruction'),
    '',
    `${localize('com_ui_deep_research_clarification_prompt_original')} ${draft.originalText}`,
    '',
    localize('com_ui_deep_research_clarification_prompt_answers'),
    ...answers.map((answer) => `- ${answer.question} ${answer.answer}`),
  ];

  return {
    originalQuery: draft.originalText,
    refinedPrompt: lines.join('\n'),
    answers,
    defaultsApplied,
  };
};

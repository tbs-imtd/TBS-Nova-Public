import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import type { TMessage } from 'librechat-data-provider';
import { ErrorMessage, getDisplayThinkingContent, parseThinkingContent } from '../MessageContent';
import { isTokenBalanceError } from '~/components/Messages/Content/errorUtils';
import en from '~/locales/en/translation.json';
import fr from '~/locales/fr/translation.json';

let mockLocale: typeof en = en;
let mockMessages: TMessage[] | undefined;
let mockIsSubmitting = false;
const mockRegenerate = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: keyof typeof en) => mockLocale[key],
}));
jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({ data: undefined }),
}));
jest.mock('~/hooks/Chat', () => ({
  useGetAddedConvo: () => () => null,
}));
jest.mock('~/Providers', () => ({
  useMessageContext: () => ({ messageId: 'test-message', isSubmitting: mockIsSubmitting }),
  useOptionalMessagesOperations: () => ({
    getMessages: () => mockMessages,
    regenerate: mockRegenerate,
  }),
}));

it.each([en, fr])('shows the guardrail explanation in the live chat error wrapper', (locale) => {
  mockLocale = locale;
  render(<ErrorMessage text="guardrail_blocked" />);
  expect(screen.getByRole('alert')).toHaveTextContent(locale.com_error_guardrail_blocked);
  expect(screen.queryByText(locale.com_error_response_failed)).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it.each([
  { language: 'en', locale: en },
  { language: 'fr', locale: fr },
])('localizes structured pre-generation policy rejection in $language', ({ locale }) => {
  mockLocale = locale;
  render(
    <ErrorMessage
      text={JSON.stringify({
        error: 'guardrail_blocked',
        code: 'guardrail_blocked',
        message: { en: en.com_error_guardrail_blocked, fr: fr.com_error_guardrail_blocked },
      })}
    />,
  );
  expect(screen.getByRole('alert')).toHaveTextContent(locale.com_error_guardrail_blocked);
  expect(screen.queryByText(locale.com_error_response_failed)).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(screen.queryByText(locale.com_ui_details)).not.toBeInTheDocument();
});

it.each([en, fr])('announces structured guardrail outages without a retry action', (locale) => {
  mockLocale = locale;
  render(<ErrorMessage text={JSON.stringify({ code: 'guardrail_unavailable' })} />);
  expect(screen.getByRole('alert')).toHaveTextContent(locale.com_error_guardrail_unavailable);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(screen.queryByText(locale.com_ui_details)).not.toBeInTheDocument();
});

it.each([en, fr])('announces guardrail text-limit rejection with its reference', (locale) => {
  mockLocale = locale;
  const errorId = '80528c92-38a0-4f82-a0fa-e8640745ad90';
  render(
    <ErrorMessage
      text={JSON.stringify({
        code: 'guardrail_unavailable',
        guardrail: { errorId, ruleIds: [], evaluationMs: null, reason: 'text_limit' },
      })}
    />,
  );
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent(locale.com_error_guardrail_text_limit);
  expect(alert).toHaveTextContent(errorId);
  expect(alert).not.toHaveTextContent(locale.com_error_guardrail_duration_unavailable);
  expect(alert).not.toHaveTextContent(locale.com_error_guardrail_unavailable);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it.each([en, fr])(
  'keeps the reference and localized policy inside the error box without a duration',
  (locale) => {
    mockLocale = locale;
    const errorId = '80528c92-38a0-4f82-a0fa-e8640745ad90';
    render(
      <ErrorMessage
        text={JSON.stringify({
          code: 'guardrail_harm',
          guardrail: {
            errorId,
            ruleIds: ['self_harm'],
            evaluationMs: 1326,
            rawPrompt: 'private content',
          },
        })}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(locale.com_error_guardrail_reference);
    expect(alert).toHaveTextContent(errorId);
    expect(alert).toHaveTextContent(locale.com_error_guardrail_policy);
    expect(alert).toHaveTextContent(locale.com_error_guardrail_rule_self_harm);
    expect(alert).not.toHaveTextContent(locale.com_error_guardrail_duration);
    expect(alert).not.toHaveTextContent('1326');
    expect(alert).not.toHaveTextContent('private content');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  },
);

describe('guardrail block attributed to a skill', () => {
  const skillId = '65f0c0ffee0000000000abcd';
  const blocked = (guardrail: Record<string, unknown> = {}, code = 'guardrail_blocked') =>
    JSON.stringify({
      code,
      guardrail: {
        errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
        ruleIds: ['jailbreak'],
        evaluationMs: 12,
        stage: 'input',
        skillId,
        blockOrigin: 'custom_skill',
        blockScope: 'last_exchange',
        ...guardrail,
      },
    });
  const response = (metadata?: TMessage['metadata']) =>
    ({
      messageId: 'test-message',
      parentMessageId: 'user-1',
      conversationId: 'conversation-1',
      isCreatedByUser: false,
      error: true,
      text: '',
      metadata,
    }) as TMessage;

  beforeEach(() => {
    mockRegenerate.mockClear();
    mockMessages = undefined;
    mockIsSubmitting = false;
  });

  it.each([
    { language: 'en', locale: en, variant: 'default' },
    { language: 'fr', locale: fr, variant: 'default' },
    { language: 'en', locale: en, variant: 'work-interrupted' },
    { language: 'fr', locale: fr, variant: 'work-interrupted' },
  ] as const)(
    'offers one retry without the skill in $language ($variant)',
    async ({ locale, variant }) => {
      mockLocale = locale;
      const message = response();
      render(<ErrorMessage text={blocked()} message={message} variant={variant} />);

      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(locale.com_error_guardrail_blocked_skill);
      expect(alert).toHaveTextContent(locale.com_error_guardrail_skill_origin);
      // Rephrasing cannot change a skill's content, and the person is not blamed.
      expect(alert).not.toHaveTextContent(locale.com_error_guardrail_blocked);
      expect(alert).not.toHaveTextContent(locale.com_error_guardrail_rule_jailbreak);
      expect(alert).toHaveTextContent(locale.com_error_guardrail_rule_jailbreak_skill);

      const retry = screen.getByRole('button', {
        name: locale.com_ui_guardrail_retry_without_skill,
      });
      expect(retry).toHaveAccessibleDescription(locale.com_error_guardrail_skill_retry_hint);
      retry.focus();
      await userEvent.keyboard('{Enter}');

      expect(mockRegenerate).toHaveBeenCalledTimes(1);
      expect(mockRegenerate).toHaveBeenCalledWith(message, {
        addedConvo: null,
        guardrailRetry: { skillId },
      });
      expect(
        screen.queryByRole('button', { name: locale.com_ui_guardrail_retry_without_skill }),
      ).not.toBeInTheDocument();
    },
  );

  it.each([en, fr])('finds a content-part error response for the retry', async (locale) => {
    mockLocale = locale;
    mockMessages = [response()];
    render(<ErrorMessage text={blocked({ ruleIds: ['violence'] })} />);

    await userEvent.click(
      screen.getByRole('button', { name: locale.com_ui_guardrail_retry_without_skill }),
    );
    expect(mockRegenerate).toHaveBeenCalledWith(mockMessages[0], {
      addedConvo: null,
      guardrailRetry: { skillId },
    });
  });

  it.each([en, fr])('keeps the harm wording and does not offer a second retry', (locale) => {
    mockLocale = locale;
    render(
      <ErrorMessage
        text={blocked({ ruleIds: ['self_harm'] }, 'guardrail_harm')}
        message={response({ guardrailSkillRetry: true })}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(locale.com_error_guardrail_harm);
    expect(alert).toHaveTextContent(locale.com_error_guardrail_skill_origin);
    expect(alert).toHaveTextContent(locale.com_error_guardrail_skill_retry_used);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([en, fr])('hides the retry while a response is being generated', (locale) => {
    mockLocale = locale;
    mockIsSubmitting = true;
    render(<ErrorMessage text={blocked()} message={response()} />);
    expect(screen.getByRole('alert')).toHaveTextContent(locale.com_error_guardrail_skill_origin);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([en, fr])('stays generic when the skill origin is uncertain', (locale) => {
    mockLocale = locale;
    for (const text of [
      blocked({ skillId: undefined }),
      blocked({ skillId: undefined, blockScope: 'earlier_history' }),
      blocked({ blockOrigin: undefined, blockScope: 'last_exchange' }),
      blocked({ ruleIds: [], reason: 'azure_content_filter' }, 'guardrail_unavailable'),
      blocked({ ruleIds: [] }, 'guardrail_evaluation_failed'),
    ]) {
      const { unmount } = render(<ErrorMessage text={text} message={response()} />);
      const alert = screen.getByRole('alert');
      expect(alert).not.toHaveTextContent(locale.com_error_guardrail_skill_origin);
      expect(alert).not.toHaveTextContent(locale.com_error_guardrail_rule_jailbreak_skill);
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      unmount();
    }
  });
});

describe('parseThinkingContent', () => {
  it('extracts a completed thinking block and preserves surrounding content', () => {
    expect(parseThinkingContent('Intro\n:::thinking\nPlan\n:::\nFinal')).toEqual({
      thinkingContent: 'Plan',
      regularContent: 'Intro\n\nFinal',
    });
  });

  it('treats an open thinking block as streaming thinking content', () => {
    expect(parseThinkingContent('Intro\n:::thinking\nPlan in progress')).toEqual({
      thinkingContent: 'Plan in progress',
      regularContent: 'Intro',
    });
  });

  it('returns plain content when no thinking block marker exists', () => {
    expect(parseThinkingContent('Final answer')).toEqual({
      thinkingContent: '',
      regularContent: 'Final answer',
    });
  });
});

describe('getDisplayThinkingContent', () => {
  const text = 'Intro\n:::thinking\nPlan in progress';

  it('parses legacy thinking markers for assistant messages', () => {
    expect(getDisplayThinkingContent({ text, isCreatedByUser: false })).toEqual({
      thinkingContent: 'Plan in progress',
      regularContent: 'Intro',
    });
  });

  it('leaves legacy thinking markers literal for user messages', () => {
    expect(getDisplayThinkingContent({ text, isCreatedByUser: true })).toEqual({
      thinkingContent: '',
      regularContent: text,
    });
  });
});

describe('isTokenBalanceError', () => {
  it('recognizes structured monthly envelope errors', () => {
    expect(
      isTokenBalanceError(
        'Generation failed: {"type":"token_balance","limitScope":"organization"}',
      ),
    ).toBe(true);
  });

  it('leaves unrelated and malformed errors on the generic error path', () => {
    expect(isTokenBalanceError('{"type":"invalid_request"}')).toBe(false);
    expect(isTokenBalanceError('Error connecting to server')).toBe(false);
  });
});

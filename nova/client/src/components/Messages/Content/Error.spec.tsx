import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import { DEFAULT_GUARDRAIL_REPORT_EMAIL } from 'librechat-data-provider';
import type { LocalizeFunction } from '~/common';
import { buildGuardrailReportDraft } from '~/utils/guardrailReport';
import Error, { guardrailMessage } from './Error';
import en from '~/locales/en/translation.json';
import fr from '~/locales/fr/translation.json';

let mockLocale: typeof en = en;
let mockStartupConfig: { guardrailReportEmail?: string } | undefined = {
  guardrailReportEmail: DEFAULT_GUARDRAIL_REPORT_EMAIL,
};

it.each([en, fr])(
  'says what lets the person continue when history, not their message, was blocked',
  (locale) => {
    mockLocale = locale;
    const details = {
      errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
      ruleIds: ['jailbreak'],
      evaluationMs: 12,
      stage: 'input',
    };
    const shown = (guardrail: Record<string, unknown>) => {
      const { unmount } = render(
        <Error text={JSON.stringify({ code: 'guardrail_blocked', guardrail })} />,
      );
      const visible = [
        locale.com_error_guardrail_blocked,
        locale.com_error_guardrail_blocked_last_exchange,
        locale.com_error_guardrail_blocked_history,
        locale.com_error_guardrail_blocked_output,
      ].filter((text) => screen.queryByText(text) != null);
      unmount();
      return visible;
    };

    expect(shown({ ...details, blockScope: 'last_exchange' })).toEqual([
      locale.com_error_guardrail_blocked_last_exchange,
    ]);
    expect(shown({ ...details, blockScope: 'earlier_history' })).toEqual([
      locale.com_error_guardrail_blocked_history,
    ]);
    // The person's own message, an unplaced block and an unknown class keep "rephrase".
    for (const blockScope of ['current_message', undefined, 'message_14']) {
      expect(shown({ ...details, blockScope })).toEqual([locale.com_error_guardrail_blocked]);
    }
    // A harm refusal keeps its safety wording and gains the way forward after it.
    const harm = (guardrail: Record<string, unknown>) => {
      const { unmount } = render(
        <Error text={JSON.stringify({ code: 'guardrail_harm', guardrail })} />,
      );
      const visible = [
        locale.com_error_guardrail_harm,
        locale.com_error_guardrail_hint_last_exchange,
        locale.com_error_guardrail_hint_history,
        locale.com_error_guardrail_blocked_last_exchange,
      ].filter((text) => screen.queryByText(text) != null);
      unmount();
      return visible;
    };
    const selfHarm = { ...details, ruleIds: ['self_harm'] };
    expect(harm({ ...selfHarm, blockScope: 'last_exchange' })).toEqual([
      locale.com_error_guardrail_harm,
      locale.com_error_guardrail_hint_last_exchange,
    ]);
    expect(harm({ ...selfHarm, blockScope: 'earlier_history' })).toEqual([
      locale.com_error_guardrail_harm,
      locale.com_error_guardrail_hint_history,
    ]);
    for (const guardrail of [
      { ...selfHarm, blockScope: 'current_message' },
      selfHarm,
      { ...selfHarm, stage: 'output', blockScope: 'last_exchange' },
    ]) {
      expect(harm(guardrail)).toEqual([locale.com_error_guardrail_harm]);
    }
    // A class never changes an output block's wording.
    expect(shown({ ...details, stage: 'output', blockScope: 'last_exchange' })).toEqual([
      locale.com_error_guardrail_blocked_output,
    ]);
  },
);

it.each([en, fr])(
  'distinguishes provider-filtered and empty output in both languages',
  async (locale) => {
    mockLocale = locale;
    const user = userEvent.setup();
    const details = {
      errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
      ruleIds: [],
      evaluationMs: null,
      stage: 'output',
    };
    const { rerender } = render(
      <Error
        text={JSON.stringify({
          code: 'guardrail_blocked',
          guardrail: { ...details, failureReason: 'provider_content_filter' },
        })}
      />,
    );
    await user.click(screen.getByText(locale.com_error_guardrail_details));
    expect(screen.getByText(locale.com_error_guardrail_blocked_output)).toBeVisible();
    expect(screen.getByText(locale.com_error_guardrail_failure_provider_filter)).toBeVisible();
    rerender(
      <Error
        text={JSON.stringify({
          code: 'guardrail_unavailable',
          guardrail: { ...details, failureReason: 'empty_output' },
        })}
      />,
    );
    expect(screen.getByText(locale.com_error_guardrail_unavailable)).toBeVisible();
    expect(screen.getByText(locale.com_error_guardrail_failure_empty_output)).toBeVisible();
  },
);

it.each([en, fr])('explains unavailable tool checks in the disclosure', async (locale) => {
  mockLocale = locale;
  const user = userEvent.setup();
  const { container } = render(
    <Error
      text={JSON.stringify({
        code: 'guardrail_unavailable',
        guardrail: {
          errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
          ruleIds: [],
          evaluationMs: 500,
          stage: 'tool_output',
          failureReason: 'rate_limited',
          httpStatus: 503,
        },
      })}
    />,
  );
  const summary = screen.getByText(locale.com_error_guardrail_details);
  await user.click(summary);
  expect(container.querySelector('details')).toHaveAttribute('open');
  expect(screen.getByText(locale.com_error_guardrail_failure_rate)).toBeVisible();
  expect(screen.getByText(locale.com_error_guardrail_stage_tool_output)).toBeVisible();
  expect(screen.getByText('503')).toBeVisible();
});

it('drops an unrecognized failure cause without discarding the error reference', () => {
  mockLocale = en;
  render(
    <Error
      text={JSON.stringify({
        code: 'guardrail_unavailable',
        guardrail: {
          errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
          ruleIds: [],
          evaluationMs: 50,
          failureReason: 'private synthetic content',
        },
      })}
    />,
  );
  expect(screen.getByText('80528c92-38a0-4f82-a0fa-e8640745ad90')).toBeInTheDocument();
  expect(screen.queryByText('private synthetic content')).not.toBeInTheDocument();
});

it('recognizes only valid guardrail codes in structured errors', () => {
  expect(guardrailMessage('Failure: {"message":"guardrail_harm"}')).toBe(
    'com_error_guardrail_harm',
  );
  for (const text of [
    '{"code":"guardrail_blocked",}',
    '{"code":"other_error","message":"guardrail_blocked"}',
    '{"code":{"message":"guardrail_blocked"}}',
    '{"message":{"en":"guardrail_blocked"}}',
    '{"code":"constructor"}',
    'A server mentioned guardrail_blocked',
  ]) {
    expect(guardrailMessage(text)).toBeUndefined();
  }
});

it.each([en, fr])(
  'explains a model image-input refusal without blaming safety checks',
  (locale) => {
    mockLocale = locale;
    render(
      <Error
        text={JSON.stringify({
          error: 'model_image_input_unsupported',
          code: 'model_image_input_unsupported',
          message: { en: 'server text', fr: 'texte du serveur' },
        })}
      />,
    );
    expect(screen.getByText(locale.com_error_model_image_input_unsupported)).toBeInTheDocument();
    expect(screen.queryByText(locale.com_error_guardrail_unavailable)).not.toBeInTheDocument();
  },
);

it.each([en, fr])('localizes capability check errors without blaming guardrails', (locale) => {
  mockLocale = locale;
  render(<Error text={JSON.stringify({ code: 'model_capability_check_failed' })} />);
  expect(screen.getByText(locale.com_error_model_capability_check_failed)).toBeInTheDocument();
  expect(screen.queryByText(locale.com_error_guardrail_unavailable)).not.toBeInTheDocument();
});

it.each([en, fr])('localizes guardrail failures without exposing raw errors', (locale) => {
  mockLocale = locale;
  const { rerender } = render(<Error text="guardrail_harm" />);
  expect(screen.getByText(locale.com_error_guardrail_harm)).toBeInTheDocument();
  rerender(<Error text={JSON.stringify({ error: 'guardrail_unavailable' })} />);
  expect(screen.getByText(locale.com_error_guardrail_unavailable)).toBeInTheDocument();
});

// The app's Trans resolves keys through the global i18next instance; here it resolves through
// the same mocked locale as `useLocalize`, so EN and FR render their own sentence order.
jest.mock('react-i18next', () => {
  const React = jest.requireActual('react');
  const actual = jest.requireActual('react-i18next');
  const i18n = jest.requireActual('~/locales/i18n').default;
  return {
    ...actual,
    Trans: (props: Record<string, unknown>) =>
      React.createElement(actual.Trans, {
        ...props,
        i18n,
        t: (key: keyof typeof en) => mockLocale[key],
      }),
  };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: keyof typeof en, values?: Record<string, string>) =>
    mockLocale[key].replace(/{{(\w+)}}/g, (_match: string, name: string) => values?.[name] ?? ''),
}));

it.each([en, fr])('shows a reference without a duration for an unattempted check', (locale) => {
  mockLocale = locale;
  render(
    <Error
      text={JSON.stringify({
        code: 'guardrail_unavailable',
        guardrail: {
          errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
          ruleIds: [],
          evaluationMs: null,
        },
      })}
    />,
  );
  expect(screen.getByText('80528c92-38a0-4f82-a0fa-e8640745ad90')).toBeInTheDocument();
  expect(screen.queryByText(locale.com_error_guardrail_policy)).not.toBeInTheDocument();
  expect(screen.queryByText(locale.com_error_guardrail_stage)).not.toBeInTheDocument();
  // Response timing belongs to the processing-time footer, not the refusal.
  expect(screen.queryByText(locale.com_error_guardrail_duration)).not.toBeInTheDocument();
  expect(
    screen.queryByText(locale.com_error_guardrail_duration_unavailable),
  ).not.toBeInTheDocument();
});

describe('Guardrail refusal details', () => {
  const policyOutput = {
    code: 'guardrail_blocked',
    guardrail: {
      errorId: 'd1a96297-73ce-4215-bd09-e4e37c2267e7',
      ruleIds: ['harmful_assistance'],
      evaluationMs: 4786,
      stage: 'output',
      detectors: ['safety_model'],
    },
  };

  it.each([en, fr])(
    'keeps the outcome visible and the metadata in a native disclosure',
    async (locale) => {
      mockLocale = locale;
      const user = userEvent.setup();
      const { container } = render(<Error text={JSON.stringify(policyOutput)} />);

      // The policy icon is decorative; the text carries the outcome.
      expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
      expect(screen.getByText(locale.com_error_guardrail_blocked_output)).toBeVisible();
      const policy = screen.getByText(locale.com_error_guardrail_rule_harmful_assistance);
      expect(policy).not.toBeVisible();
      expect(screen.queryByText(locale.com_error_guardrail_blocked)).not.toBeInTheDocument();

      const disclosure = container.querySelector('details');
      const summary = screen.getByText(locale.com_error_guardrail_details);
      expect(summary.tagName).toBe('SUMMARY');
      expect(disclosure).not.toHaveAttribute('open');

      // jsdom does not make <summary> tabbable; the Playwright a11y spec covers real keyboard
      // focus and Enter/Space. Here, activation must toggle the native disclosure.
      await user.click(summary);
      expect(disclosure).toHaveAttribute('open');
      expect(policy).toBeVisible();
      expect(screen.getByText(locale.com_error_guardrail_detector_safety_model)).toBeVisible();
      expect(screen.getByText(locale.com_error_guardrail_stage_output)).toBeVisible();
      expect(screen.getByText(policyOutput.guardrail.errorId)).toBeVisible();
      await user.click(summary);
      expect(disclosure).not.toHaveAttribute('open');

      // Only localized labels: no raw identifiers or the service timing.
      expect(document.body).not.toHaveTextContent('harmful_assistance');
      expect(document.body).not.toHaveTextContent('safety_model');
      expect(document.body).not.toHaveTextContent('4786');
    },
  );

  it.each([en, fr])('keeps the request message when the request itself was refused', (locale) => {
    mockLocale = locale;
    render(
      <Error
        text={JSON.stringify({
          code: 'guardrail_blocked',
          guardrail: {
            ...policyOutput.guardrail,
            stage: 'input',
          },
        })}
      />,
    );
    expect(screen.getByText(locale.com_error_guardrail_blocked)).toBeInTheDocument();
    expect(screen.getByText(locale.com_error_guardrail_detector_safety_model)).toBeInTheDocument();
    expect(screen.getByText(locale.com_error_guardrail_stage_input)).toBeInTheDocument();
  });

  it.each([en, fr])(
    'shows a saved sensitive-information refusal from the retired rail as a generic refusal',
    async (locale) => {
      mockLocale = locale;
      const user = userEvent.setup();
      render(
        <Error
          text={JSON.stringify({
            code: 'guardrail_blocked',
            guardrail: {
              ...policyOutput.guardrail,
              ruleIds: ['sensitive_data'],
              stage: 'input',
              detectors: ['person_name', 'email_address', 'canadian_sin'],
            },
            guardrailDevDiagnostics: {
              errorId: policyOutput.guardrail.errorId,
              matches: [{ detector: 'person_name', text: 'Synthetic Matchname', truncated: false }],
            },
          })}
        />,
      );
      expect(screen.getByText(locale.com_error_guardrail_blocked)).toBeVisible();
      await user.click(screen.getByText(locale.com_error_guardrail_details));
      expect(screen.getByText(policyOutput.guardrail.errorId)).toBeVisible();
      expect(screen.getByText(locale.com_error_guardrail_stage_input)).toBeVisible();
      expect(screen.queryByText(locale.com_error_guardrail_policy)).not.toBeInTheDocument();
      expect(screen.queryByText(locale.com_error_guardrail_detected)).not.toBeInTheDocument();
      for (const excluded of ['sensitive_data', 'person_name', 'canadian_sin', 'Matchname']) {
        expect(document.body).not.toHaveTextContent(excluded);
      }
    },
  );

  it.each([
    { stage: 'private stage' },
    { detectors: ['John Smith'] },
    { detectors: ['safety_model', 'safety_model'] },
  ])('drops unrecognized stage or detector metadata without echoing it', (override) => {
    mockLocale = en;
    render(
      <Error
        text={JSON.stringify({
          code: 'guardrail_blocked',
          guardrail: { ...policyOutput.guardrail, ...override },
        })}
      />,
    );
    expect(screen.getByText(en.com_error_guardrail_blocked)).toBeInTheDocument();
    expect(screen.queryByText(en.com_error_guardrail_details)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('private');
    expect(document.body).not.toHaveTextContent('John Smith');
  });
});

it.each([
  { errorId: '<script>private</script>', ruleIds: ['self_harm'], evaluationMs: 10 },
  { errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90', ruleIds: ['private'], evaluationMs: 10 },
  { errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90', ruleIds: [], evaluationMs: -1 },
])('ignores malformed diagnostic metadata without echoing it', (guardrail) => {
  mockLocale = en;
  render(<Error text={JSON.stringify({ code: 'guardrail_blocked', guardrail })} />);
  expect(screen.getByText(en.com_error_guardrail_blocked)).toBeInTheDocument();
  expect(screen.queryByText(en.com_error_guardrail_reference)).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent('private');
});

it.each([en, fr])('explains a message too large to save in both languages', (locale) => {
  mockLocale = locale;
  const guardrail = {
    errorId: '0f8a1c3e-6c2b-4b8e-9a51-2d7f1e0b9c44',
    ruleIds: [],
    evaluationMs: null,
    stage: 'input',
    reason: 'message_too_large',
  };
  render(<Error text={JSON.stringify({ code: 'guardrail_unavailable', guardrail })} />);
  expect(screen.getByText(locale.com_error_guardrail_message_too_large)).toBeInTheDocument();
  expect(screen.queryByText(locale.com_error_guardrail_unavailable)).not.toBeInTheDocument();
  expect(screen.getByText(guardrail.errorId)).toBeInTheDocument();
});

it.each([en, fr])(
  'distinguishes text-limit rejection from an outage in both languages',
  (locale) => {
    mockLocale = locale;
    const guardrail = {
      errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
      ruleIds: [],
      evaluationMs: null,
      reason: 'text_limit',
    };
    const { rerender } = render(
      <Error text={JSON.stringify({ code: 'guardrail_unavailable', guardrail })} />,
    );
    expect(screen.getByText(locale.com_error_guardrail_text_limit)).toBeInTheDocument();
    expect(screen.queryByText(locale.com_error_guardrail_unavailable)).not.toBeInTheDocument();
    expect(screen.getByText(guardrail.errorId)).toBeInTheDocument();
    expect(screen.queryByText(locale.com_error_guardrail_policy)).not.toBeInTheDocument();

    rerender(<Error text={JSON.stringify({ code: 'guardrail_harm', guardrail })} />);
    expect(screen.getByText(locale.com_error_guardrail_harm)).toBeInTheDocument();
    expect(screen.queryByText(locale.com_error_guardrail_text_limit)).not.toBeInTheDocument();

    rerender(
      <Error
        text={JSON.stringify({
          code: 'guardrail_unavailable',
          guardrail: { ...guardrail, reason: 'private remote exception' },
        })}
      />,
    );
    expect(screen.getByText(locale.com_error_guardrail_unavailable)).toBeInTheDocument();
    expect(screen.queryByText(locale.com_error_guardrail_reference)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('private remote exception');
  },
);

it.each([en, fr])(
  'distinguishes upstream filtering and invalid decisions from outages',
  (locale) => {
    mockLocale = locale;
    const guardrail = {
      errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
      ruleIds: [],
      evaluationMs: 1234,
      reason: 'azure_content_filter',
    };
    const { rerender } = render(
      <Error text={JSON.stringify({ code: 'guardrail_unavailable', guardrail })} />,
    );
    expect(screen.getByText(locale.com_error_guardrail_azure_content_filter)).toBeInTheDocument();
    expect(screen.queryByText(locale.com_error_guardrail_unavailable)).not.toBeInTheDocument();
    expect(screen.getByText(guardrail.errorId)).toBeInTheDocument();
    rerender(
      <Error
        text={JSON.stringify({
          code: 'guardrail_evaluation_failed',
          guardrail: { ...guardrail, reason: 'invalid_evaluator_decision' },
        })}
      />,
    );
    expect(
      screen.getByText(locale.com_error_guardrail_invalid_evaluator_decision),
    ).toBeInTheDocument();
  },
);

it.each([en, fr])(
  'says the model was not reached, as a problem to report and not a safety block',
  (locale) => {
    mockLocale = locale;
    const guardrail = {
      errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
      occurredAt: '2026-11-23T14:43:37.412Z',
      ruleIds: [],
      evaluationMs: null,
      reason: 'provider_unreachable',
    };
    render(<Error text={JSON.stringify({ code: 'guardrail_unavailable', guardrail })} />);
    expect(screen.getByText(locale.com_error_guardrail_provider_unreachable)).toBeInTheDocument();
    expect(screen.queryByText(locale.com_error_guardrail_unavailable)).not.toBeInTheDocument();
    expect(screen.getByText(guardrail.errorId)).toBeInTheDocument();
  },
);

it.each([en, fr])('explains a withheld generated file in both languages', (locale) => {
  mockLocale = locale;
  const guardrail = {
    errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
    ruleIds: [],
    evaluationMs: null,
    reason: 'file_withheld',
  };
  const { rerender } = render(
    <Error text={JSON.stringify({ code: 'guardrail_unavailable', guardrail })} />,
  );
  expect(screen.getByText(locale.com_error_guardrail_file_withheld)).toBeInTheDocument();
  expect(screen.queryByText(locale.com_error_guardrail_unavailable)).not.toBeInTheDocument();
  expect(screen.getByText(guardrail.errorId)).toBeInTheDocument();

  // A withheld file retains its specific explanation across the refusal code.
  rerender(<Error text={JSON.stringify({ code: 'guardrail_blocked', guardrail })} />);
  expect(screen.getByText(locale.com_error_guardrail_file_withheld)).toBeInTheDocument();
});

it.each([en, fr])('explains a response stopped by the step limit in both languages', (locale) => {
  mockLocale = locale;
  const { rerender, container } = render(
    <Error text={JSON.stringify({ type: 'step_limit_reached', unpublishedFiles: [] })} />,
  );
  expect(container.textContent).toBe(locale.com_error_step_limit_reached);

  rerender(
    <Error
      text={JSON.stringify({
        type: 'step_limit_reached',
        unpublishedFiles: ['deck.pptx', 42, '', 'notes.docx'],
      })}
    />,
  );
  expect(container.textContent).toBe(
    locale.com_error_step_limit_reached_unpublished.replace('{{0}}', 'deck.pptx, notes.docx'),
  );
});

jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: () => ({ user: { accountType: 'Plus' } }),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({ data: mockStartupConfig }),
  useGetUserBalance: () => ({
    data: { canResetUsage: true, usageResetCount: 0, usageResetLimit: 1 },
  }),
}));

jest.mock('~/components/Nav/UsageLimitAdjustmentDialog', () => ({
  __esModule: true,
  default: () => <div role="dialog" aria-label="Usage limit adjustment" />,
}));

jest.mock('./CodeBlock', () => ({
  __esModule: true,
  default: () => null,
}));

describe('Monthly usage error', () => {
  it.each([en, fr])(
    'opens the adjustment dialog from the localized personal-limit error',
    async (locale) => {
      mockLocale = locale;
      const user = userEvent.setup();
      render(<Error text={JSON.stringify({ type: 'token_balance', limitScope: 'user' })} />);

      expect(screen.getByText(locale.com_error_monthly_envelope_user)).toBeInTheDocument();
      expect(screen.getByText(locale.com_ui_usage_reset_or_free_models)).toBeInTheDocument();
      const action = screen.getByRole('button', {
        name: locale.com_ui_usage_limit_adjustment_action,
      });
      await user.tab();
      expect(action).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(screen.getByRole('dialog', { name: 'Usage limit adjustment' })).toBeInTheDocument();
    },
  );

  it('keeps organization-wide limits directed to the service desk', () => {
    mockLocale = en;
    render(<Error text={JSON.stringify({ type: 'token_balance', limitScope: 'organization' })} />);

    expect(screen.getByText(en.com_error_monthly_envelope_organization)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('Guardrail email report', () => {
  const errorId = 'd1a96297-73ce-4215-bd09-e4e37c2267e7';
  const occurredAt = '2026-10-26T14:15:16.789Z';
  const refusal = {
    code: 'guardrail_blocked',
    guardrail: {
      errorId,
      occurredAt,
      ruleIds: ['harmful_assistance'],
      evaluationMs: 4786,
      stage: 'input',
      detectors: ['safety_model'],
    },
  };

  /** The accessible link text is the tagged segment of the localized report sentence. */
  function linkText(sentence: string) {
    return /<report>(.*)<\/report>/.exec(sentence)?.[1] ?? sentence;
  }

  /** Splits a rendered `mailto:` href into its recipient and decoded fields. */
  function readDraft(href: string | null) {
    const [recipient, query] = (href ?? '').split('?');
    const params = new URLSearchParams(query);
    return {
      recipient,
      keys: [...params.keys()],
      subject: params.get('subject') ?? '',
      body: params.get('body') ?? '',
    };
  }

  afterEach(() => {
    mockStartupConfig = { guardrailReportEmail: DEFAULT_GUARDRAIL_REPORT_EMAIL };
  });

  it.each([en, fr])(
    'drafts a localized false-positive report with only the reference and server time',
    async (locale) => {
      mockLocale = locale;
      const user = userEvent.setup();
      render(<Error text={JSON.stringify(refusal)} />);

      const link = screen.getByRole('link', {
        name: linkText(locale.com_error_guardrail_report_false_positive),
      });
      expect(link).toHaveAccessibleDescription(locale.com_error_guardrail_report_reminder);
      expect(screen.getByText(locale.com_error_guardrail_report_reminder)).toBeVisible();
      expect(link).not.toHaveAttribute('target');
      expect(link.className).toContain('focus-visible:ring-2');

      // One compact paragraph: outcome, report sentence and reminder, in translated order.
      const paragraph = link.closest('p');
      expect(paragraph).toHaveTextContent(
        [
          locale.com_error_guardrail_blocked,
          locale.com_error_guardrail_report_false_positive.replace(/<\/?report>/g, ''),
          locale.com_error_guardrail_report_reminder,
        ].join(' '),
        { normalizeWhitespace: false },
      );
      expect(paragraph?.querySelector('p, div')).toBeNull();

      const href = link.getAttribute('href') ?? '';
      expect(href).not.toMatch(/[\s<>"]/);
      const draft = readDraft(href);
      expect(draft.recipient).toBe(`mailto:${DEFAULT_GUARDRAIL_REPORT_EMAIL}`);
      expect(draft.keys).toEqual(['subject', 'body']);
      expect(draft.subject).toBe(
        locale.com_error_guardrail_report_subject_false_positive.replace('{{errorId}}', errorId),
      );
      expect(draft.body).toBe(
        [
          locale.com_error_guardrail_report_body_greeting,
          '',
          locale.com_error_guardrail_report_body_false_positive,
          '',
          locale.com_error_guardrail_report_body_reference.replace('{{errorId}}', errorId),
          locale.com_error_guardrail_report_body_occurred.replace('{{occurredAt}}', occurredAt),
          '',
          locale.com_error_guardrail_report_body_reminder,
        ].join('\r\n'),
      );
      // Categories and stage stay on screen only, never in the draft.
      for (const excluded of [
        'harmful_assistance',
        'safety_model',
        locale.com_error_guardrail_rule_harmful_assistance,
        locale.com_error_guardrail_detector_safety_model,
        locale.com_error_guardrail_stage_input,
        'http',
      ]) {
        expect(`${draft.subject}\n${draft.body}`).not.toContain(excluded);
      }

      // The native link is the first stop after the outcome, before the details disclosure.
      await user.tab();
      expect(link).toHaveFocus();
      expect(
        link.compareDocumentPosition(screen.getByText(locale.com_error_guardrail_details)) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );

  it.each([en, fr])('offers a problem report for an unavailable safety check', (locale) => {
    mockLocale = locale;
    render(
      <Error
        text={JSON.stringify({
          code: 'guardrail_unavailable',
          guardrail: {
            errorId,
            occurredAt,
            ruleIds: [],
            evaluationMs: 500,
            failureReason: 'rate_limited',
          },
        })}
      />,
    );
    const link = screen.getByRole('link', {
      name: linkText(locale.com_error_guardrail_report_problem),
    });
    expect(
      screen.queryByRole('link', {
        name: linkText(locale.com_error_guardrail_report_false_positive),
      }),
    ).not.toBeInTheDocument();
    const draft = readDraft(link.getAttribute('href'));
    expect(draft.subject).toBe(
      locale.com_error_guardrail_report_subject_problem.replace('{{errorId}}', errorId),
    );
    expect(draft.body).toContain(locale.com_error_guardrail_report_body_problem);
    expect(draft.body).not.toContain(locale.com_error_guardrail_failure_rate);
  });

  it.each([en, fr])(
    'offers a problem report when Azure filtering interrupted the safety evaluation',
    (locale) => {
      mockLocale = locale;
      render(
        <Error
          text={JSON.stringify({
            code: 'guardrail_blocked',
            guardrail: {
              errorId,
              occurredAt,
              ruleIds: [],
              evaluationMs: 1234,
              reason: 'azure_content_filter',
            },
          })}
        />,
      );
      expect(screen.getByText(locale.com_error_guardrail_azure_content_filter)).toBeVisible();
      const link = screen.getByRole('link', {
        name: linkText(locale.com_error_guardrail_report_problem),
      });
      expect(readDraft(link.getAttribute('href')).body).toContain(
        locale.com_error_guardrail_report_body_problem,
      );
      expect(
        screen.queryByRole('link', {
          name: linkText(locale.com_error_guardrail_report_false_positive),
        }),
      ).not.toBeInTheDocument();
    },
  );

  it.each([en, fr])(
    'keeps self-harm guidance visible beside a suspected false-positive report',
    (locale) => {
      mockLocale = locale;
      render(
        <Error
          text={JSON.stringify({
            code: 'guardrail_harm',
            guardrail: { errorId, occurredAt, ruleIds: ['self_harm'], evaluationMs: 900 },
          })}
        />,
      );
      expect(screen.getByText(locale.com_error_guardrail_harm)).toBeVisible();
      const link = screen.getByRole('link', {
        name: linkText(locale.com_error_guardrail_report_false_positive),
      });
      const draft = readDraft(link.getAttribute('href'));
      expect(draft.body).toContain(locale.com_error_guardrail_report_body_false_positive);
      expect(draft.body).not.toContain(locale.com_error_guardrail_rule_self_harm);
    },
  );

  it.each([
    { language: 'en', locale: en, guardrail: { ...refusal.guardrail, occurredAt: undefined } },
    {
      language: 'fr',
      locale: fr,
      guardrail: { ...refusal.guardrail, occurredAt: `${occurredAt}\r\nBcc: x@example.invalid` },
    },
    { language: 'en', locale: en, guardrail: { ...refusal.guardrail, occurredAt: 'yesterday' } },
  ])(
    'explains in $language that a legacy or malformed time cannot be reported',
    ({ locale, guardrail }) => {
      mockLocale = locale;
      const now = jest.spyOn(Date, 'now');
      render(<Error text={JSON.stringify({ code: 'guardrail_blocked', guardrail })} />);
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
      expect(screen.getByText(locale.com_error_guardrail_report_missing_reference)).toBeVisible();
      // The reference itself stays available for a support request.
      expect(screen.getByText(errorId)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent('Bcc');
      expect(now).not.toHaveBeenCalled();
      now.mockRestore();
    },
  );

  it.each([en, fr])('explains a refusal without metadata cannot be reported', (locale) => {
    mockLocale = locale;
    render(<Error text="guardrail_blocked" />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText(locale.com_error_guardrail_report_missing_reference)).toBeVisible();
  });

  it.each([
    undefined,
    '',
    'mailto:reports@example.invalid',
    'reports@example.invalid?bcc=x@example.invalid',
    'reports@example.invalid&body=private',
    'reports@example.invalid,x@example.invalid',
    'reports@example.invalid\r\nBcc: x@example.invalid',
    'reports@example.invalid%0D%0ABcc:x@example.invalid',
    'Reports <reports@example.invalid>',
  ])('withholds the action for an unusable mailbox %p', (guardrailReportEmail) => {
    mockLocale = en;
    mockStartupConfig = { guardrailReportEmail };
    render(<Error text={JSON.stringify(refusal)} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText(en.com_error_guardrail_report_unconfigured)).toBeVisible();
    expect(document.body).not.toHaveTextContent('example.invalid');
  });

  it('renders no report state until the startup configuration loads', () => {
    mockLocale = en;
    mockStartupConfig = undefined;
    render(<Error text={JSON.stringify(refusal)} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText(en.com_error_guardrail_report_unconfigured)).not.toBeInTheDocument();
  });

  it('revalidates fields passed directly to the draft builder', () => {
    const localize: LocalizeFunction = (key, values) =>
      `${key}${values ? JSON.stringify(values) : ''}`;
    const build = (details: { errorId: string; occurredAt?: string }, mailbox?: string) =>
      buildGuardrailReportDraft({
        kind: 'false_positive',
        details,
        mailbox: mailbox ?? DEFAULT_GUARDRAIL_REPORT_EMAIL,
        localize,
      });

    expect(build({ errorId: `${errorId}\r\nBcc: x@example.invalid`, occurredAt })).toEqual({
      status: 'missing_reference',
    });
    expect(build({ errorId, occurredAt: `${occurredAt}&cc=x@example.invalid` })).toEqual({
      status: 'missing_reference',
    });
    expect(build({ errorId, occurredAt: '2026-10-26T10:15:16-04:00' })).toEqual({
      status: 'missing_reference',
    });
    expect(build({ errorId, occurredAt }, 'reports@example.invalid?cc=x@example.invalid')).toEqual({
      status: 'unconfigured',
    });
    const draft = build({ errorId, occurredAt });
    expect(draft.status).toBe('ready');
    if (draft.status === 'ready') {
      expect(draft.href).not.toMatch(/[\r\n]/);
      expect(draft.href.match(/[?&]/g)).toEqual(['?', '&']);
    }
  });
});

describe('AI guardrail review of a block', () => {
  const details = {
    errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
    ruleIds: ['jailbreak'],
    evaluationMs: 12,
    stage: 'input',
  };
  const renderBlock = (guardrail: Record<string, unknown>, code = 'guardrail_blocked') =>
    render(<Error text={JSON.stringify({ code, guardrail })} />);

  it.each([en, fr])(
    'distinguishes upheld, unavailable and unreviewed blocks in both languages',
    async (locale) => {
      mockLocale = locale;
      const user = userEvent.setup();
      const upheld = renderBlock({ ...details, guardrailReview: { decision: 'upheld' } });
      expect(screen.getByText(locale.com_error_guardrail_blocked)).toBeVisible();
      expect(screen.getByText(locale.com_error_guardrail_review_upheld)).toBeVisible();
      expect(screen.queryByText(locale.com_error_guardrail_review_unavailable)).toBeNull();
      // Native disclosure (keyboard operable in browsers); jsdom only emulates the click.
      await user.click(screen.getByText(locale.com_error_guardrail_details));
      expect(screen.getByText(locale.com_error_guardrail_review)).toBeVisible();
      expect(screen.getByText(locale.com_error_guardrail_review_decision_upheld)).toBeVisible();
      upheld.unmount();

      const unavailable = renderBlock({
        ...details,
        blockScope: 'last_exchange',
        guardrailReview: { decision: 'unavailable' },
      });
      // Existing scope guidance is preserved alongside the review outcome.
      expect(screen.getByText(locale.com_error_guardrail_blocked_last_exchange)).toBeVisible();
      expect(screen.getByText(locale.com_error_guardrail_review_unavailable)).toBeVisible();
      expect(screen.queryByText(locale.com_error_guardrail_review_upheld)).toBeNull();
      unavailable.unmount();

      renderBlock(details);
      expect(screen.getByText(locale.com_error_guardrail_blocked)).toBeVisible();
      expect(screen.queryByTestId('guardrail-review-outcome')).toBeNull();
    },
  );

  it('shows no review for approved, malformed or non-policy outcomes', () => {
    mockLocale = en;
    for (const guardrailReview of [
      { decision: 'approved' },
      { decision: 'upheld', reasoning: 'model text' },
      { decision: 'other' },
    ]) {
      const { unmount } = renderBlock({ ...details, guardrailReview });
      expect(screen.getByText(en.com_error_guardrail_blocked)).toBeVisible();
      expect(screen.queryByTestId('guardrail-review-outcome')).toBeNull();
      unmount();
    }
    // A service outage is not a reviewed policy decision.
    renderBlock(
      { ...details, ruleIds: [], guardrailReview: { decision: 'upheld' } },
      'guardrail_unavailable',
    );
    expect(screen.queryByTestId('guardrail-review-outcome')).toBeNull();
  });

  it('keeps the review alongside a harm refusal and its history hint', () => {
    mockLocale = en;
    renderBlock(
      {
        ...details,
        ruleIds: ['self_harm'],
        blockScope: 'earlier_history',
        guardrailReview: { decision: 'upheld' },
      },
      'guardrail_harm',
    );
    expect(screen.getByText(en.com_error_guardrail_harm)).toBeVisible();
    expect(screen.getByText(en.com_error_guardrail_hint_history)).toBeVisible();
    expect(screen.getByText(en.com_error_guardrail_review_upheld)).toBeVisible();
  });
});

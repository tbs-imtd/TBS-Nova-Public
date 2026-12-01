import { guardrailErrorDetailsSchema, guardrailReportEmailSchema } from 'librechat-data-provider';
import type { GuardrailErrorDetails } from 'librechat-data-provider';
import type { LocalizeFunction } from '~/common';

/** The only error fields a report draft may carry: an opaque GUID and the server UTC time. */
const reportFieldsSchema = guardrailErrorDetailsSchema.pick({ errorId: true, occurredAt: true });

export type GuardrailReportKind = 'false_positive' | 'problem';

export type GuardrailReportDraft =
  | { status: 'ready'; href: string }
  | { status: 'missing_reference' | 'unconfigured' };

/**
 * Builds a `mailto:` draft from a fixed, localized template. Prompts, responses, files, rule or
 * detector categories and links are never inputs, so they cannot leak into
 * the draft. Each field is revalidated here so a caller cannot pass a mailbox with headers or
 * a timestamp with line breaks, and everything after the mailbox is percent-encoded.
 */
export function buildGuardrailReportDraft({
  kind,
  details,
  mailbox,
  localize,
}: {
  kind: GuardrailReportKind;
  details?: Pick<GuardrailErrorDetails, 'errorId' | 'occurredAt'>;
  mailbox?: string;
  localize: LocalizeFunction;
}): GuardrailReportDraft {
  const fields = reportFieldsSchema.safeParse(
    details ? { errorId: details.errorId, occurredAt: details.occurredAt } : undefined,
  );
  // Older saved errors have no server time; never substitute the browser clock.
  if (!fields.success || fields.data.occurredAt == null) {
    return { status: 'missing_reference' };
  }
  const recipient = guardrailReportEmailSchema.safeParse(mailbox);
  if (!recipient.success) {
    return { status: 'unconfigured' };
  }
  const values = { errorId: fields.data.errorId, occurredAt: fields.data.occurredAt };
  const subject = localize(
    kind === 'false_positive'
      ? 'com_error_guardrail_report_subject_false_positive'
      : 'com_error_guardrail_report_subject_problem',
    values,
  );
  const body = [
    localize('com_error_guardrail_report_body_greeting'),
    '',
    localize(
      kind === 'false_positive'
        ? 'com_error_guardrail_report_body_false_positive'
        : 'com_error_guardrail_report_body_problem',
    ),
    '',
    localize('com_error_guardrail_report_body_reference', values),
    localize('com_error_guardrail_report_body_occurred', values),
    '',
    localize('com_error_guardrail_report_body_reminder'),
  ].join('\r\n');
  return {
    status: 'ready',
    href: `mailto:${recipient.data}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
  };
}

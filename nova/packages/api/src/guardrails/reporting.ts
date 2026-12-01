import {
  guardrailReportEmailSchema,
  DEFAULT_GUARDRAIL_REPORT_EMAIL,
} from 'librechat-data-provider';

/** Invalid explicit configuration disables reporting instead of choosing another recipient. */
export function getGuardrailReportEmail(
  configured = process.env.GUARDRAIL_REPORT_EMAIL,
): string | undefined {
  const email = guardrailReportEmailSchema.safeParse(configured ?? DEFAULT_GUARDRAIL_REPORT_EMAIL);
  return email.success ? email.data : undefined;
}

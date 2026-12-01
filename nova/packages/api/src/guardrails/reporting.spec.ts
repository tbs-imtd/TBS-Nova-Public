import { DEFAULT_GUARDRAIL_REPORT_EMAIL } from 'librechat-data-provider';
import { getGuardrailReportEmail } from './reporting';

describe('guardrail report destination', () => {
  it('uses the approved mailbox only when no destination is configured', () => {
    const configured = process.env.GUARDRAIL_REPORT_EMAIL;
    delete process.env.GUARDRAIL_REPORT_EMAIL;
    try {
      expect(getGuardrailReportEmail()).toBe(DEFAULT_GUARDRAIL_REPORT_EMAIL);
    } finally {
      if (configured !== undefined) {
        process.env.GUARDRAIL_REPORT_EMAIL = configured;
      }
    }
  });

  it('uses a valid explicitly configured mailbox', () => {
    expect(getGuardrailReportEmail('support@example.test')).toBe('support@example.test');
  });

  it.each([
    '',
    ' ',
    'mailto:support@example.test',
    'support@example.test?bcc=other@example.test',
    'support@example.test\r\nBcc: other@example.test',
    'support@example.test;other@example.test',
  ])('disables reports for invalid explicit configuration %j', (configured) => {
    expect(getGuardrailReportEmail(configured)).toBeUndefined();
  });
});

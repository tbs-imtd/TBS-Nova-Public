import type {
  FinOpsPolicySettings,
  FinOpsPolicyValidationIssue,
  FinOpsPolicyValidationResult,
} from 'librechat-data-provider';

export const validateFinOpsPolicySettings = (
  settings: FinOpsPolicySettings,
): FinOpsPolicyValidationResult => {
  const issues: FinOpsPolicyValidationIssue[] = [];

  if (settings.alerts.recipientEmails.length === 0) {
    issues.push({
      code: 'alert_recipients_missing',
      path: ['settings', 'alerts', 'recipientEmails'],
      messageKey: 'com_ui_admin_finops_policy_warning_no_recipients',
      severity: 'warning',
    });
  }

  return {
    valid: !issues.some((issue) => issue.severity === 'error'),
    issues,
  };
};

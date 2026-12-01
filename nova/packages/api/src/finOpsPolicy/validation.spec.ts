import type { FinOpsPolicySettings } from 'librechat-data-provider';
import { validateFinOpsPolicySettings } from './validation';

const settings: FinOpsPolicySettings = {
  currency: 'CAD',
  enforcementMode: 'soft_request_boundary',
  organizationMonthlyBudgetCAD: 25_000,
  tiers: {
    plus: { monthlyBudgetCAD: 25 },
    pro: { monthlyBudgetCAD: 100 },
  },
  userOverrides: [],
  alerts: {
    thresholdsPercent: [75, 90, 100],
    forecastOverrunEnabled: true,
    recipientEmails: ['finops@example.com'],
  },
};

describe('validateFinOpsPolicySettings', () => {
  it('accepts a configured envelope policy', () => {
    expect(validateFinOpsPolicySettings(settings)).toEqual({ valid: true, issues: [] });
  });

  it('warns without blocking when alert recipients are empty', () => {
    const result = validateFinOpsPolicySettings({
      ...settings,
      alerts: { ...settings.alerts, recipientEmails: [] },
    });

    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([
      expect.objectContaining({ code: 'alert_recipients_missing', severity: 'warning' }),
    ]);
  });
});

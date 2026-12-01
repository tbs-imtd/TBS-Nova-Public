import {
  FINOPS_POLICY_SCHEMA_VERSION,
  MAX_FINOPS_LIMIT_PRESSURE_ATTENTION,
  finOpsLimitPressureRequestSchema,
  finOpsLimitPressureResponseSchema,
  finOpsLimitPressureRosterRequestSchema,
  finOpsLimitPressureRosterResponseSchema,
  finOpsPolicyDraftSaveRequestSchema,
  finOpsPolicySettingsSchema,
} from './finops-policy';

const settings = {
  currency: 'CAD' as const,
  enforcementMode: 'soft_request_boundary' as const,
  organizationMonthlyBudgetCAD: 25_000,
  tiers: {
    plus: { monthlyBudgetCAD: 25 },
    pro: { monthlyBudgetCAD: 100 },
  },
  userOverrides: [
    {
      userId: 'user-1',
      email: 'user@example.com',
      monthlyBudgetCAD: 150,
    },
  ],
  alerts: {
    thresholdsPercent: [75, 90, 100],
    forecastOverrunEnabled: true,
    recipientEmails: ['finops@example.com'],
  },
};

describe('FinOps policy contracts', () => {
  it('accepts CAD soft-boundary envelope settings', () => {
    expect(finOpsPolicySettingsSchema.safeParse(settings).success).toBe(true);
    expect(FINOPS_POLICY_SCHEMA_VERSION).toBe(1);
  });

  it('rejects duplicate user overrides and alert recipients', () => {
    const result = finOpsPolicySettingsSchema.safeParse({
      ...settings,
      userOverrides: [...settings.userOverrides, settings.userOverrides[0]],
      alerts: {
        ...settings.alerts,
        recipientEmails: ['finops@example.com', 'FINOPS@example.com'],
      },
    });

    expect(result.success).toBe(false);
  });

  it('requires optimistic concurrency fields together', () => {
    const base = { changeSummary: 'Set initial envelopes', settings };
    expect(finOpsPolicyDraftSaveRequestSchema.safeParse(base).success).toBe(true);
    expect(
      finOpsPolicyDraftSaveRequestSchema.safeParse({ ...base, expectedVersion: 1 }).success,
    ).toBe(false);
  });

  it('validates the bounded limit pressure contract and rejects query inputs', () => {
    expect(finOpsLimitPressureRequestSchema.safeParse({}).success).toBe(true);
    expect(finOpsLimitPressureRequestSchema.safeParse({ limit: '5000' }).success).toBe(false);

    const response = {
      month: '2026-08',
      policy: {
        source: 'published' as const,
        version: 3,
        enforcementMode: 'soft_request_boundary' as const,
      },
      organization: {
        usageCredits: 950,
        budgetCredits: 1000,
        utilizationPercent: 95,
        unlimited: false,
      },
      bands: {
        under80: 2,
        from80To89: 1,
        from90To99: 1,
        atOrOver100: 0,
        unlimited: 1,
      },
      attention: Array.from({ length: MAX_FINOPS_LIMIT_PRESSURE_ATTENTION }, (_, index) => ({
        userId: `user-${index}`,
        name: `User ${index}`,
        email: `user-${index}@example.gc.ca`,
        accountType: 'Plus' as const,
        envelopeScope: 'plus' as const,
        usageCredits: 95,
        budgetCredits: 100,
        utilizationPercent: 95,
        status: 'near_limit' as const,
      })),
      generatedAt: '2026-08-18T16:00:00.000Z',
    };

    expect(finOpsLimitPressureResponseSchema.safeParse(response).success).toBe(true);
    expect(
      finOpsLimitPressureResponseSchema.safeParse({
        ...response,
        attention: [...response.attention, response.attention[0]],
      }).success,
    ).toBe(false);
  });

  it('validates bounded roster filters, cursors, and nullable unlimited envelopes', () => {
    const request = finOpsLimitPressureRosterRequestSchema.parse({
      search: 'nova',
      status: 'unlimited',
      accountType: 'Plus',
      limit: '25',
    });
    expect(request).toEqual({
      search: 'nova',
      status: 'unlimited',
      accountType: 'Plus',
      limit: 25,
    });
    expect(finOpsLimitPressureRosterRequestSchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(finOpsLimitPressureRosterRequestSchema.safeParse({ cursor: 'not valid' }).success).toBe(
      false,
    );

    expect(
      finOpsLimitPressureRosterResponseSchema.safeParse({
        month: '2026-08',
        policy: {
          source: 'published',
          version: 3,
          enforcementMode: 'soft_request_boundary',
        },
        organization: {
          usageCredits: 950,
          budgetCredits: null,
          utilizationPercent: null,
          unlimited: true,
        },
        bands: {
          under80: 0,
          from80To89: 0,
          from90To99: 0,
          atOrOver100: 0,
          unlimited: 1,
        },
        tiers: [
          {
            accountType: 'Plus',
            users: 1,
            usageCredits: 950,
            finiteBudgetCredits: 0,
            unlimitedUsers: 1,
            nearLimitUsers: 0,
            breachedUsers: 0,
          },
        ],
        users: [
          {
            userId: 'user-1',
            name: 'Nova Administrator',
            email: 'admin@example.gc.ca',
            accountType: 'Plus',
            envelopeScope: 'plus',
            usageCredits: 950,
            budgetCredits: null,
            remainingCredits: null,
            utilizationPercent: null,
            status: 'unlimited',
          },
        ],
        pageInfo: { nextCursor: null, hasNextPage: false, total: 1 },
        generatedAt: '2026-08-18T16:00:00.000Z',
      }).success,
    ).toBe(true);
  });
});

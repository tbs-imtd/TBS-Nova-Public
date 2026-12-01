import {
  MAX_FINOPS_LIMIT_PRESSURE_ATTENTION,
  finOpsLimitPressureRequestSchema,
  finOpsLimitPressureResponseSchema,
} from './finops-policy';

describe('FinOps limit pressure contracts', () => {
  it('accepts the bounded response and rejects query inputs', () => {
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
});

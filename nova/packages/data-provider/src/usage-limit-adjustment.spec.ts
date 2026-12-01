import {
  USAGE_LIMIT_JUSTIFICATION_MAX_LENGTH,
  usageLimitAdjustmentDetailResponseSchema,
  usageLimitAdjustmentConfigSchema,
  usageLimitAdjustmentConfigUpdateSchema,
  usageLimitAdjustmentListQuerySchema,
  usageLimitAdjustmentListResponseSchema,
  usageLimitAdjustmentRequestSchema,
} from './usage-limit-adjustment';

describe('usageLimitAdjustmentRequestSchema', () => {
  it('accepts either or both actions and trims the justification', () => {
    expect(
      usageLimitAdjustmentRequestSchema.parse({
        resetUsage: true,
        upgradeToPro: false,
        justification: '  Need more capacity.  ',
      }),
    ).toEqual({
      resetUsage: true,
      upgradeToPro: false,
      justification: 'Need more capacity.',
    });
    expect(
      usageLimitAdjustmentRequestSchema.safeParse({
        resetUsage: true,
        upgradeToPro: true,
        justification: 'Need both.',
      }).success,
    ).toBe(true);
  });

  it('rejects an empty action selection or invalid justification', () => {
    expect(
      usageLimitAdjustmentRequestSchema.safeParse({
        resetUsage: false,
        upgradeToPro: false,
        justification: 'Need more capacity.',
      }).success,
    ).toBe(false);
    expect(
      usageLimitAdjustmentRequestSchema.safeParse({
        resetUsage: true,
        upgradeToPro: false,
        justification: '   ',
      }).success,
    ).toBe(false);
    expect(
      usageLimitAdjustmentRequestSchema.safeParse({
        resetUsage: true,
        upgradeToPro: false,
        justification: 'x'.repeat(USAGE_LIMIT_JUSTIFICATION_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
  });
});

describe('usage limit adjustment admin contracts', () => {
  const summary = {
    id: '66d0d8747dff861c321bf123',
    user: {
      id: '66d0d8747dff861c321bf456',
      name: 'Example User',
      email: 'user@example.gc.ca',
    },
    resetUsage: true,
    upgradeToPro: false,
    outcome: 'applied',
    createdAt: '2026-08-28T12:00:00.000Z',
    appliedAt: '2026-08-28T12:00:01.000Z',
  };

  it('coerces bounded list query parameters', () => {
    expect(usageLimitAdjustmentListQuerySchema.parse({ limit: '50', outcome: 'applied' })).toEqual({
      limit: 50,
      outcome: 'applied',
    });
    expect(usageLimitAdjustmentListQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(usageLimitAdjustmentListQuerySchema.safeParse({ cursor: 'not-an-id' }).success).toBe(
      false,
    );
  });

  it('validates the monthly reset configuration', () => {
    expect(
      usageLimitAdjustmentConfigUpdateSchema.safeParse({ maxUsageResetsPerMonth: 3 }).success,
    ).toBe(true);
    expect(
      usageLimitAdjustmentConfigUpdateSchema.safeParse({ maxUsageResetsPerMonth: 0 }).success,
    ).toBe(false);
    expect(
      usageLimitAdjustmentConfigSchema.safeParse({
        maxUsageResetsPerMonth: 3,
        updatedAt: null,
        updatedBy: null,
      }).success,
    ).toBe(true);
  });

  it('validates list and detail responses', () => {
    expect(
      usageLimitAdjustmentListResponseSchema.safeParse({
        requests: [summary],
        nextCursor: null,
      }).success,
    ).toBe(true);
    expect(
      usageLimitAdjustmentDetailResponseSchema.safeParse({
        request: {
          ...summary,
          justification: 'Need additional capacity for an urgent briefing.',
          previousAccountType: 'Plus',
          newAccountType: 'Plus',
          previousUsage: 100,
          newUsage: 0,
          previousQuota: 500,
          newQuota: 500,
          failureCode: null,
          updatedAt: '2026-08-28T12:00:01.000Z',
        },
      }).success,
    ).toBe(true);
  });
});

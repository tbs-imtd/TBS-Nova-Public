import { z } from 'zod';
import { modelPolicyAuthorSchema, modelPolicyScopeSchema } from './model-policy';

export const FINOPS_POLICY_SCHEMA_VERSION = 1 as const;
export const MAX_FINOPS_POLICY_HISTORY_ENTRIES = 100;
export const MAX_FINOPS_USER_OVERRIDES = 1000;
export const MAX_FINOPS_ALERT_THRESHOLDS = 10;
export const MAX_FINOPS_ALERT_RECIPIENTS = 50;
export const MAX_FINOPS_LIMIT_PRESSURE_ATTENTION = 20;

const timestampSchema = z.string().datetime({ offset: true });
const monthlyCadSchema = z.number().finite().nonnegative().max(1_000_000_000).nullable();

export const finOpsTierKeySchema = z.enum(['plus', 'pro']);

export const finOpsTierEnvelopeSchema = z.object({ monthlyBudgetCAD: monthlyCadSchema }).strict();

export const finOpsUserEnvelopeOverrideSchema = z
  .object({
    userId: z.string().trim().min(1).max(200),
    email: z.string().trim().email().max(320).optional(),
    displayName: z.string().trim().min(1).max(160).optional(),
    monthlyBudgetCAD: z.number().finite().nonnegative().max(1_000_000_000),
  })
  .strict();

export const finOpsAlertPolicySchema = z
  .object({
    thresholdsPercent: z
      .array(z.number().int().min(1).max(100))
      .min(1)
      .max(MAX_FINOPS_ALERT_THRESHOLDS),
    forecastOverrunEnabled: z.boolean(),
    recipientEmails: z.array(z.string().trim().email().max(320)).max(MAX_FINOPS_ALERT_RECIPIENTS),
  })
  .strict()
  .superRefine((value, context) => {
    const uniqueThresholds = new Set(value.thresholdsPercent);
    if (uniqueThresholds.size !== value.thresholdsPercent.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Alert thresholds must be unique',
        path: ['thresholdsPercent'],
      });
    }

    const uniqueRecipients = new Set(value.recipientEmails.map((email) => email.toLowerCase()));
    if (uniqueRecipients.size !== value.recipientEmails.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Alert recipients must be unique',
        path: ['recipientEmails'],
      });
    }
  });

export const finOpsPolicySettingsSchema = z
  .object({
    currency: z.literal('CAD'),
    enforcementMode: z.literal('soft_request_boundary'),
    organizationMonthlyBudgetCAD: monthlyCadSchema,
    tiers: z
      .object({
        plus: finOpsTierEnvelopeSchema,
        pro: finOpsTierEnvelopeSchema,
      })
      .strict(),
    userOverrides: z.array(finOpsUserEnvelopeOverrideSchema).max(MAX_FINOPS_USER_OVERRIDES),
    alerts: finOpsAlertPolicySchema,
  })
  .strict()
  .superRefine((value, context) => {
    const userIds = new Set<string>();
    for (let index = 0; index < value.userOverrides.length; index++) {
      const userId = value.userOverrides[index].userId;
      if (userIds.has(userId)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Only one envelope override is allowed per user',
          path: ['userOverrides', index, 'userId'],
        });
      }
      userIds.add(userId);
    }
  });

const commonPolicyFields = {
  schemaVersion: z.literal(FINOPS_POLICY_SCHEMA_VERSION),
  scope: modelPolicyScopeSchema,
  version: z.number().int().positive(),
  changeSummary: z.string().trim().min(1).max(500),
  settings: finOpsPolicySettingsSchema,
  createdBy: modelPolicyAuthorSchema,
  createdAt: timestampSchema,
  updatedBy: modelPolicyAuthorSchema,
  updatedAt: timestampSchema,
};

export const finOpsPolicyDraftSchema = z
  .object({
    ...commonPolicyFields,
    status: z.literal('draft'),
  })
  .strict();

const publishedPolicyFields = {
  ...commonPolicyFields,
  publishedBy: modelPolicyAuthorSchema,
  publishedAt: timestampSchema,
};

export const finOpsPolicyPublishedSchema = z
  .object({
    ...publishedPolicyFields,
    status: z.literal('published'),
  })
  .strict();

export const finOpsPolicySupersededSchema = z
  .object({
    ...publishedPolicyFields,
    status: z.literal('superseded'),
    supersededAt: timestampSchema,
    supersededByVersion: z.number().int().positive(),
  })
  .strict();

export const finOpsPolicySchema = z.discriminatedUnion('status', [
  finOpsPolicyDraftSchema,
  finOpsPolicyPublishedSchema,
  finOpsPolicySupersededSchema,
]);

export const finOpsPolicyValidationIssueSchema = z
  .object({
    code: z.enum([
      'invalid_settings',
      'organization_below_tier_projection',
      'alert_recipients_missing',
    ]),
    path: z.array(z.union([z.string(), z.number()])).max(12),
    messageKey: z.string().trim().min(1).max(160),
    severity: z.enum(['error', 'warning']),
  })
  .strict();

export const finOpsPolicyValidationResultSchema = z
  .object({
    valid: z.boolean(),
    issues: z.array(finOpsPolicyValidationIssueSchema).max(100),
  })
  .strict();

export const finOpsPolicyValidationRequestSchema = z
  .object({ settings: finOpsPolicySettingsSchema })
  .strict();

export const finOpsPolicyValidationResponseSchema = z
  .object({ validation: finOpsPolicyValidationResultSchema })
  .strict();

export const finOpsPolicyDraftSaveRequestSchema = z
  .object({
    changeSummary: z.string().trim().min(1).max(500),
    settings: finOpsPolicySettingsSchema,
    expectedVersion: z.number().int().positive().optional(),
    expectedUpdatedAt: timestampSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.expectedVersion == null) === (value.expectedUpdatedAt == null)) {
      return;
    }
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'expectedVersion and expectedUpdatedAt must be provided together',
      path: ['expectedVersion'],
    });
  });

export const finOpsPolicyPublishRequestSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    expectedUpdatedAt: timestampSchema,
  })
  .strict();

export const finOpsPolicyDiscardDraftRequestSchema = finOpsPolicyPublishRequestSchema;

export const finOpsPolicyDiscardDraftResponseSchema = z
  .object({ discardedVersion: z.number().int().positive() })
  .strict();

export const finOpsPolicyRollbackRequestSchema = z
  .object({
    targetVersion: z.number().int().positive(),
    expectedPublishedVersion: z.number().int().positive(),
    changeSummary: z.string().trim().min(1).max(500),
  })
  .strict();

export const finOpsPolicyStateResponseSchema = z
  .object({
    draft: finOpsPolicyDraftSchema.nullable(),
    published: finOpsPolicyPublishedSchema.nullable(),
  })
  .strict();

export const finOpsPolicyDraftResponseSchema = z
  .object({ policy: finOpsPolicyDraftSchema })
  .strict();

export const finOpsPolicyPublishResponseSchema = z
  .object({ policy: finOpsPolicyPublishedSchema })
  .strict();

export const finOpsPolicyHistoryEntrySchema = z.discriminatedUnion('status', [
  finOpsPolicyPublishedSchema,
  finOpsPolicySupersededSchema,
]);

export const finOpsPolicyHistoryResponseSchema = z
  .object({
    policies: z.array(finOpsPolicyHistoryEntrySchema).max(MAX_FINOPS_POLICY_HISTORY_ENTRIES),
  })
  .strict();

export const finOpsLimitPressureRequestSchema = z.object({}).strict();

export const MAX_FINOPS_LIMIT_PRESSURE_ROSTER_PAGE_SIZE = 100;

export const finOpsLimitPressureRosterStatusSchema = z.enum([
  'under80',
  'from80To89',
  'from90To99',
  'breached',
  'unlimited',
]);

export const finOpsLimitPressureRosterRequestSchema = z
  .object({
    search: z.string().trim().max(200).optional(),
    status: finOpsLimitPressureRosterStatusSchema.optional(),
    accountType: z.enum(['Plus', 'Pro', 'Trial', 'Preview', 'custom']).optional(),
    envelopeScope: z.enum(['legacy', 'plus', 'pro', 'user_override']).optional(),
    cursor: z
      .string()
      .trim()
      .min(1)
      .max(1000)
      .regex(/^[A-Za-z0-9_-]+$/)
      .optional(),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(MAX_FINOPS_LIMIT_PRESSURE_ROSTER_PAGE_SIZE)
      .default(25),
  })
  .strict();

export const finOpsLimitPressurePolicySchema = z.discriminatedUnion('source', [
  z
    .object({
      source: z.literal('published'),
      version: z.number().int().positive(),
      enforcementMode: z.literal('soft_request_boundary'),
    })
    .strict(),
  z
    .object({
      source: z.literal('legacy'),
      version: z.null(),
      enforcementMode: z.literal('legacy_estimated_ceiling'),
    })
    .strict(),
]);

export const finOpsLimitPressureOrganizationSchema = z
  .object({
    usageCredits: z.number().finite().nonnegative(),
    budgetCredits: z.number().finite().nonnegative().nullable(),
    utilizationPercent: z.number().finite().nonnegative().nullable(),
    unlimited: z.boolean(),
  })
  .strict();

export const finOpsLimitPressureBandsSchema = z
  .object({
    under80: z.number().int().nonnegative(),
    from80To89: z.number().int().nonnegative(),
    from90To99: z.number().int().nonnegative(),
    atOrOver100: z.number().int().nonnegative(),
    unlimited: z.number().int().nonnegative(),
  })
  .strict();

export const finOpsLimitPressureAttentionEntrySchema = z
  .object({
    userId: z.string().trim().min(1).max(200),
    name: z.string().trim().min(1).max(320),
    email: z.string().trim().min(1).max(320),
    accountType: z.enum(['Plus', 'Pro', 'Trial', 'Preview', 'custom']),
    envelopeScope: z.enum(['legacy', 'plus', 'pro', 'user_override']),
    usageCredits: z.number().finite().nonnegative(),
    budgetCredits: z.number().finite().nonnegative(),
    utilizationPercent: z.number().finite().nonnegative(),
    status: z.enum(['breached', 'near_limit']),
  })
  .strict();

export const finOpsLimitPressureResponseSchema = z
  .object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    policy: finOpsLimitPressurePolicySchema,
    organization: finOpsLimitPressureOrganizationSchema,
    bands: finOpsLimitPressureBandsSchema,
    attention: z
      .array(finOpsLimitPressureAttentionEntrySchema)
      .max(MAX_FINOPS_LIMIT_PRESSURE_ATTENTION),
    generatedAt: timestampSchema,
  })
  .strict();

export const finOpsLimitPressureRosterUserSchema = z
  .object({
    userId: z.string().trim().min(1).max(200),
    name: z.string().trim().min(1).max(320),
    email: z.string().trim().min(1).max(320),
    accountType: z.enum(['Plus', 'Pro', 'Trial', 'Preview', 'custom']),
    envelopeScope: z.enum(['legacy', 'plus', 'pro', 'user_override']),
    usageCredits: z.number().finite().nonnegative(),
    budgetCredits: z.number().finite().nonnegative().nullable(),
    remainingCredits: z.number().finite().nonnegative().nullable(),
    utilizationPercent: z.number().finite().nonnegative().nullable(),
    status: z.enum(['healthy', 'near_limit', 'breached', 'unlimited']),
  })
  .strict();

export const finOpsLimitPressureTierSummarySchema = z
  .object({
    accountType: z.enum(['Plus', 'Pro', 'Trial', 'Preview', 'custom']),
    users: z.number().int().nonnegative(),
    usageCredits: z.number().finite().nonnegative(),
    finiteBudgetCredits: z.number().finite().nonnegative(),
    unlimitedUsers: z.number().int().nonnegative(),
    nearLimitUsers: z.number().int().nonnegative(),
    breachedUsers: z.number().int().nonnegative(),
  })
  .strict();

export const finOpsLimitPressureRosterResponseSchema = z
  .object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    policy: finOpsLimitPressurePolicySchema,
    organization: finOpsLimitPressureOrganizationSchema,
    bands: finOpsLimitPressureBandsSchema,
    tiers: z.array(finOpsLimitPressureTierSummarySchema).max(5),
    users: z
      .array(finOpsLimitPressureRosterUserSchema)
      .max(MAX_FINOPS_LIMIT_PRESSURE_ROSTER_PAGE_SIZE),
    pageInfo: z
      .object({
        nextCursor: z.string().trim().min(1).max(1000).nullable(),
        hasNextPage: z.boolean(),
        total: z.number().int().nonnegative(),
      })
      .strict(),
    generatedAt: timestampSchema,
  })
  .strict();

export const adminUsageLimitUserSchema = finOpsLimitPressureRosterUserSchema
  .extend({
    projectedUsageCredits: z.number().finite().nonnegative(),
    projectedUtilizationPercent: z.number().finite().nonnegative().nullable(),
    lastActiveAt: timestampSchema.nullable(),
  })
  .strict();

export const adminUsageLimitTrendPointSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dailyUsageCredits: z.number().finite().nonnegative(),
    cumulativeUsageCredits: z.number().finite().nonnegative(),
    safePaceCredits: z.number().finite().nonnegative().nullable(),
  })
  .strict();

export const adminUsageLimitForecastSchema = z
  .object({
    projectedUsageCredits: z.number().finite().nonnegative(),
    projectedUtilizationPercent: z.number().finite().nonnegative().nullable(),
    businessDaysElapsed: z.number().finite().nonnegative(),
    businessDaysRemaining: z.number().finite().nonnegative(),
    businessDaysInMonth: z.number().int().positive(),
    resetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    paceStatus: z.enum(['on_track', 'watch', 'at_risk', 'unlimited']),
  })
  .strict();

export const adminUsageLimitsResponseSchema = finOpsLimitPressureRosterResponseSchema
  .extend({
    users: z.array(adminUsageLimitUserSchema).max(MAX_FINOPS_LIMIT_PRESSURE_ROSTER_PAGE_SIZE),
    forecast: adminUsageLimitForecastSchema,
    trend: z.array(adminUsageLimitTrendPointSchema).max(31),
  })
  .strict();

export const finOpsPolicyRollbackResponseSchema = finOpsPolicyPublishResponseSchema;

export type FinOpsTierKey = z.infer<typeof finOpsTierKeySchema>;
export type FinOpsTierEnvelope = z.infer<typeof finOpsTierEnvelopeSchema>;
export type FinOpsUserEnvelopeOverride = z.infer<typeof finOpsUserEnvelopeOverrideSchema>;
export type FinOpsAlertPolicy = z.infer<typeof finOpsAlertPolicySchema>;
export type FinOpsPolicySettings = z.infer<typeof finOpsPolicySettingsSchema>;
export type FinOpsPolicyDraft = z.infer<typeof finOpsPolicyDraftSchema>;
export type FinOpsPolicyPublished = z.infer<typeof finOpsPolicyPublishedSchema>;
export type FinOpsPolicySuperseded = z.infer<typeof finOpsPolicySupersededSchema>;
export type FinOpsPolicy = z.infer<typeof finOpsPolicySchema>;
export type FinOpsPolicyValidationIssue = z.infer<typeof finOpsPolicyValidationIssueSchema>;
export type FinOpsPolicyValidationResult = z.infer<typeof finOpsPolicyValidationResultSchema>;
export type FinOpsPolicyValidationRequest = z.infer<typeof finOpsPolicyValidationRequestSchema>;
export type FinOpsPolicyValidationResponse = z.infer<typeof finOpsPolicyValidationResponseSchema>;
export type FinOpsPolicyDraftSaveRequest = z.infer<typeof finOpsPolicyDraftSaveRequestSchema>;
export type FinOpsPolicyPublishRequest = z.infer<typeof finOpsPolicyPublishRequestSchema>;
export type FinOpsPolicyDiscardDraftRequest = z.infer<typeof finOpsPolicyDiscardDraftRequestSchema>;
export type FinOpsPolicyDiscardDraftResponse = z.infer<
  typeof finOpsPolicyDiscardDraftResponseSchema
>;
export type FinOpsPolicyRollbackRequest = z.infer<typeof finOpsPolicyRollbackRequestSchema>;
export type FinOpsPolicyStateResponse = z.infer<typeof finOpsPolicyStateResponseSchema>;
export type FinOpsPolicyDraftResponse = z.infer<typeof finOpsPolicyDraftResponseSchema>;
export type FinOpsPolicyPublishResponse = z.infer<typeof finOpsPolicyPublishResponseSchema>;
export type FinOpsPolicyHistoryEntry = z.infer<typeof finOpsPolicyHistoryEntrySchema>;
export type FinOpsPolicyHistoryResponse = z.infer<typeof finOpsPolicyHistoryResponseSchema>;
export type FinOpsPolicyRollbackResponse = z.infer<typeof finOpsPolicyRollbackResponseSchema>;
export type FinOpsLimitPressureRequest = z.infer<typeof finOpsLimitPressureRequestSchema>;
export type FinOpsLimitPressureRosterStatus = z.infer<typeof finOpsLimitPressureRosterStatusSchema>;
export type FinOpsLimitPressureRosterRequest = z.infer<
  typeof finOpsLimitPressureRosterRequestSchema
>;
export type FinOpsLimitPressurePolicy = z.infer<typeof finOpsLimitPressurePolicySchema>;
export type FinOpsLimitPressureOrganization = z.infer<typeof finOpsLimitPressureOrganizationSchema>;
export type FinOpsLimitPressureBands = z.infer<typeof finOpsLimitPressureBandsSchema>;
export type FinOpsLimitPressureAttentionEntry = z.infer<
  typeof finOpsLimitPressureAttentionEntrySchema
>;
export type FinOpsLimitPressureResponse = z.infer<typeof finOpsLimitPressureResponseSchema>;
export type FinOpsLimitPressureRosterUser = z.infer<typeof finOpsLimitPressureRosterUserSchema>;
export type FinOpsLimitPressureTierSummary = z.infer<typeof finOpsLimitPressureTierSummarySchema>;
export type FinOpsLimitPressureRosterResponse = z.infer<
  typeof finOpsLimitPressureRosterResponseSchema
>;
export type TAdminUsageLimitsParams = FinOpsLimitPressureRosterRequest;
export type TAdminUsageLimitUser = z.infer<typeof adminUsageLimitUserSchema>;
export type TAdminUsageLimitTrendPoint = z.infer<typeof adminUsageLimitTrendPointSchema>;
export type TAdminUsageLimitForecast = z.infer<typeof adminUsageLimitForecastSchema>;
export type TAdminUsageLimitsResponse = z.infer<typeof adminUsageLimitsResponseSchema>;

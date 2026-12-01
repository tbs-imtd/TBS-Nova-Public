import { z } from 'zod';
import type { TBalanceResponse } from './shared-types';

export const USAGE_LIMIT_JUSTIFICATION_MAX_LENGTH = 2000;
export const USAGE_LIMIT_ADJUSTMENT_PAGE_SIZE = 25;
export const USAGE_LIMIT_ADJUSTMENT_MAX_PAGE_SIZE = 100;
export const DEFAULT_MAX_USAGE_RESETS_PER_MONTH = 1;
export const MAX_USAGE_RESETS_PER_MONTH = 100;

export const usageLimitAdjustmentOutcomeSchema = z.enum(['processing', 'applied', 'failed']);
export const usageLimitAdjustmentActionSchema = z.enum(['reset_usage', 'upgrade_to_pro']);
export const usageLimitAdjustmentIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

export const usageLimitAdjustmentRequestSchema = z
  .object({
    resetUsage: z.boolean(),
    upgradeToPro: z.boolean(),
    justification: z.string().trim().min(1).max(USAGE_LIMIT_JUSTIFICATION_MAX_LENGTH),
  })
  .refine(({ resetUsage, upgradeToPro }) => resetUsage || upgradeToPro, {
    message: 'At least one limit adjustment must be selected',
    path: ['resetUsage'],
  });

export type TUsageLimitAdjustmentRequest = z.infer<typeof usageLimitAdjustmentRequestSchema>;

export type TUsageLimitAdjustmentResponse = {
  accountType: string;
  balance: TBalanceResponse;
};

export const usageLimitAdjustmentConfigUpdateSchema = z.object({
  maxUsageResetsPerMonth: z.number().int().min(1).max(MAX_USAGE_RESETS_PER_MONTH),
});

export const usageLimitAdjustmentConfigSchema = usageLimitAdjustmentConfigUpdateSchema.extend({
  updatedAt: z.string().datetime().nullable(),
  updatedBy: z.string().nullable(),
});

export type TUsageLimitAdjustmentConfigUpdate = z.infer<
  typeof usageLimitAdjustmentConfigUpdateSchema
>;
export type TUsageLimitAdjustmentConfig = z.infer<typeof usageLimitAdjustmentConfigSchema>;

export const usageLimitAdjustmentListQuerySchema = z.object({
  cursor: usageLimitAdjustmentIdSchema.optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(USAGE_LIMIT_ADJUSTMENT_MAX_PAGE_SIZE)
    .default(USAGE_LIMIT_ADJUSTMENT_PAGE_SIZE),
  outcome: usageLimitAdjustmentOutcomeSchema.optional(),
  action: usageLimitAdjustmentActionSchema.optional(),
});

const usageLimitAdjustmentUserSchema = z.object({
  id: z.string().min(1),
  name: z.string().nullable(),
  email: z.string().nullable(),
});

export const usageLimitAdjustmentSummarySchema = z.object({
  id: usageLimitAdjustmentIdSchema,
  user: usageLimitAdjustmentUserSchema,
  resetUsage: z.boolean(),
  upgradeToPro: z.boolean(),
  outcome: usageLimitAdjustmentOutcomeSchema,
  createdAt: z.string().datetime(),
  appliedAt: z.string().datetime().nullable(),
});

export const usageLimitAdjustmentDetailSchema = usageLimitAdjustmentSummarySchema.extend({
  justification: z.string(),
  previousAccountType: z.string(),
  newAccountType: z.string().nullable(),
  previousUsage: z.number().nonnegative(),
  newUsage: z.number().nonnegative().nullable(),
  previousQuota: z.number().nonnegative().nullable(),
  newQuota: z.number().nonnegative().nullable(),
  failureCode: z.string().nullable(),
  updatedAt: z.string().datetime(),
});

export const usageLimitAdjustmentListResponseSchema = z.object({
  requests: z.array(usageLimitAdjustmentSummarySchema),
  nextCursor: usageLimitAdjustmentIdSchema.nullable(),
});

export const usageLimitAdjustmentDetailResponseSchema = z.object({
  request: usageLimitAdjustmentDetailSchema,
});

export type TUsageLimitAdjustmentOutcome = z.infer<typeof usageLimitAdjustmentOutcomeSchema>;
export type TUsageLimitAdjustmentAction = z.infer<typeof usageLimitAdjustmentActionSchema>;
export type TUsageLimitAdjustmentListQuery = z.infer<typeof usageLimitAdjustmentListQuerySchema>;
export type TUsageLimitAdjustmentSummary = z.infer<typeof usageLimitAdjustmentSummarySchema>;
export type TUsageLimitAdjustmentDetail = z.infer<typeof usageLimitAdjustmentDetailSchema>;
export type TUsageLimitAdjustmentListResponse = z.infer<
  typeof usageLimitAdjustmentListResponseSchema
>;
export type TUsageLimitAdjustmentDetailResponse = z.infer<
  typeof usageLimitAdjustmentDetailResponseSchema
>;

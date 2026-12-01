import { z } from 'zod';

export const MODEL_POLICY_SCHEMA_VERSION = 1 as const;
export const MODEL_CATALOGUE_SCHEMA_VERSION = 1 as const;
export const MAX_MODEL_CATALOGUE_ENTRIES = 256;
export const MAX_MODEL_POLICY_VALIDATION_ISSUES = 1024;
export const MAX_MODEL_POLICY_HISTORY_ENTRIES = 100;

export const MODEL_ASSIGNMENT_KEYS = [
  'chat_default',
  'work_default',
  'title_generation',
  'memory_agent',
  'protected_b_default_agent',
  'protected_b_source_analysis',
  'protected_b_knowledge_base',
  'deep_research',
  'agent_translation',
  'agent_builder_describe',
  'agent_builder_runtime',
] as const;

/**
 * Assignment keys Nova may not publish yet. They stay optional in the published and fallback
 * shapes so Admin keeps parsing responses from a Nova build that predates them.
 */
export const TRANSITIONAL_MODEL_ASSIGNMENT_KEYS = [
  'agent_builder_describe',
  'agent_builder_runtime',
] as const;

export const PROTECTED_B_MODEL_ASSIGNMENT_KEYS = [
  'title_generation',
  'memory_agent',
  'protected_b_default_agent',
  'protected_b_source_analysis',
  'protected_b_knowledge_base',
] as const;

export const modelAssignmentKeySchema = z.enum(MODEL_ASSIGNMENT_KEYS);
export const modelClassificationSchema = z.enum(['unclassified', 'protected_b']);
export const modelPolicyScopeSchema = z
  .object({
    kind: z.literal('global'),
    key: z.literal('global'),
  })
  .strict();
export const modelReasoningEffortSchema = z.enum([
  'auto',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
]);
export const modelVerbositySchema = z.enum(['auto', 'low', 'medium', 'high']);

const identifierSchema = z.string().trim().min(1).max(200);
const catalogueVersionSchema = z.string().regex(/^[a-f0-9]{64}$/);
const timestampSchema = z.string().datetime({ offset: true });

export const modelCapabilitiesSchema = z
  .object({
    classifications: z.array(modelClassificationSchema).min(1).max(2),
    reasoningEfforts: z.array(modelReasoningEffortSchema).max(7).default([]),
    verbosityLevels: z.array(modelVerbositySchema).max(4).default([]),
    supportsTools: z.boolean().default(false),
    supportsVision: z.boolean().default(false),
    supportsCodeInterpreter: z.boolean().default(false),
    supportsWebSearch: z.boolean().default(false),
    supportsDeepResearch: z.boolean().default(false),
  })
  .strict();

export const deploymentModelCatalogueEntrySchema = z
  .object({
    id: identifierSchema,
    label: z.string().trim().min(1).max(120),
    labelFr: z.string().trim().min(1).max(120).optional(),
    provider: identifierSchema,
    endpoint: identifierSchema,
    model: identifierSchema,
    availability: z.enum(['available', 'unavailable', 'misconfigured']),
    availabilityReasonCode: z.string().trim().min(1).max(100).optional(),
    capabilities: modelCapabilitiesSchema,
  })
  .strict();

export const deploymentModelDefinitionSchema = deploymentModelCatalogueEntrySchema
  .omit({ availability: true, availabilityReasonCode: true })
  .strict();

export const modelAssignmentPresetSchema = z
  .object({
    reasoningEffort: modelReasoningEffortSchema.default('auto'),
    verbosity: modelVerbositySchema.default('auto'),
    allowUserReasoningOverride: z.boolean().default(false),
    onUnavailable: z.enum(['use_catalogue_fallback', 'fail_closed']).default('fail_closed'),
  })
  .strict();

export const modelAssignmentSchema = z
  .object({
    modelId: identifierSchema,
    preset: modelAssignmentPresetSchema,
  })
  .strict();

type TransitionalModelAssignmentKey = (typeof TRANSITIONAL_MODEL_ASSIGNMENT_KEYS)[number];

const transitionalAssignmentKeys = new Set<string>(TRANSITIONAL_MODEL_ASSIGNMENT_KEYS);

const assignmentShape = Object.fromEntries(
  MODEL_ASSIGNMENT_KEYS.map((key) => [
    key,
    transitionalAssignmentKeys.has(key) ? modelAssignmentSchema.optional() : modelAssignmentSchema,
  ]),
) as {
  [K in (typeof MODEL_ASSIGNMENT_KEYS)[number]]: K extends TransitionalModelAssignmentKey
    ? z.ZodOptional<typeof modelAssignmentSchema>
    : typeof modelAssignmentSchema;
};

export const modelPolicyAssignmentsSchema = z.object(assignmentShape).strict();
export const modelPolicyDraftAssignmentsSchema = modelPolicyAssignmentsSchema.partial();

export const deploymentModelPolicyConfigSchema = z
  .object({
    models: z.array(deploymentModelDefinitionSchema).min(1).max(MAX_MODEL_CATALOGUE_ENTRIES),
    fallbackAssignments: modelPolicyAssignmentsSchema,
  })
  .strict();

export const modelCadPricingSchema = z
  .object({
    inputCadPerMillion: z.number().finite().nonnegative(),
    outputCadPerMillion: z.number().finite().nonnegative(),
    cachedInputCadPerMillion: z.number().finite().nonnegative().optional(),
    /** Cache-write rate; when omitted, cache writes bill at `inputCadPerMillion`. */
    cacheWriteCadPerMillion: z.number().finite().nonnegative().optional(),
  })
  .strict();

export const modelBillingPolicyEntrySchema = z
  .object({
    modelId: identifierSchema,
    ptuBacked: z.boolean(),
    pricing: modelCadPricingSchema,
  })
  .strict();

export const modelPolicyAuthorSchema = z
  .object({
    id: identifierSchema,
    displayName: z.string().trim().min(1).max(160).optional(),
  })
  .strict();

const commonPolicyFields = {
  schemaVersion: z.literal(MODEL_POLICY_SCHEMA_VERSION),
  scope: modelPolicyScopeSchema,
  version: z.number().int().positive(),
  catalogueVersion: catalogueVersionSchema,
  changeSummary: z.string().trim().min(1).max(500),
  createdBy: modelPolicyAuthorSchema,
  createdAt: timestampSchema,
  updatedBy: modelPolicyAuthorSchema,
  updatedAt: timestampSchema,
};

export const modelPolicyDraftSchema = z
  .object({
    ...commonPolicyFields,
    status: z.literal('draft'),
    assignments: modelPolicyDraftAssignmentsSchema,
    billing: z.array(modelBillingPolicyEntrySchema).max(MAX_MODEL_CATALOGUE_ENTRIES),
  })
  .strict();

const publishedPolicyFields = {
  ...commonPolicyFields,
  assignments: modelPolicyAssignmentsSchema,
  billing: z.array(modelBillingPolicyEntrySchema).max(MAX_MODEL_CATALOGUE_ENTRIES),
  publishedBy: modelPolicyAuthorSchema,
  publishedAt: timestampSchema,
};

export const modelPolicyPublishedSchema = z
  .object({
    ...publishedPolicyFields,
    status: z.literal('published'),
  })
  .strict();

export const modelPolicySupersededSchema = z
  .object({
    ...publishedPolicyFields,
    status: z.literal('superseded'),
    supersededAt: timestampSchema,
    supersededByVersion: z.number().int().positive(),
  })
  .strict();

export const modelPolicySchema = z.discriminatedUnion('status', [
  modelPolicyDraftSchema,
  modelPolicyPublishedSchema,
  modelPolicySupersededSchema,
]);

export const deploymentModelCatalogueSchema = z
  .object({
    schemaVersion: z.literal(MODEL_CATALOGUE_SCHEMA_VERSION),
    catalogueVersion: catalogueVersionSchema,
    generatedAt: timestampSchema,
    models: z.array(deploymentModelCatalogueEntrySchema).min(1).max(MAX_MODEL_CATALOGUE_ENTRIES),
    fallbackAssignments: modelPolicyAssignmentsSchema,
  })
  .strict();

export const modelPolicyValidationIssueCodeSchema = z.enum([
  'catalogue_version_mismatch',
  'duplicate_catalogue_model',
  'duplicate_billing_model',
  'multiple_ptu_models',
  'unknown_model',
  'model_unavailable',
  'missing_assignment',
  'missing_model_pricing',
  'unsupported_reasoning_effort',
  'unsupported_verbosity',
  'protected_b_model_required',
  'deep_research_model_required',
  'policy_not_published',
  'invalid_catalogue_fallback',
]);

export const modelPolicyValidationIssueSchema = z
  .object({
    code: modelPolicyValidationIssueCodeSchema,
    path: z.array(z.union([z.string(), z.number()])).max(12),
    messageKey: z.string().trim().min(1).max(160),
    modelId: identifierSchema.optional(),
    assignmentKey: modelAssignmentKeySchema.optional(),
  })
  .strict();

export const modelPolicyValidationResultSchema = z
  .object({
    valid: z.boolean(),
    issues: z.array(modelPolicyValidationIssueSchema).max(MAX_MODEL_POLICY_VALIDATION_ISSUES),
  })
  .strict();

export const modelPolicyValidationRequestSchema = z
  .object({
    catalogueVersion: catalogueVersionSchema,
    assignments: modelPolicyDraftAssignmentsSchema,
    billing: z.array(modelBillingPolicyEntrySchema).max(MAX_MODEL_CATALOGUE_ENTRIES),
  })
  .strict();

export const deploymentModelCatalogueStatusSchema = z
  .object({
    state: z.enum(['ready', 'degraded']),
    availableModels: z.number().int().nonnegative().max(MAX_MODEL_CATALOGUE_ENTRIES),
    unavailableModels: z.number().int().nonnegative().max(MAX_MODEL_CATALOGUE_ENTRIES),
    misconfiguredModels: z.number().int().nonnegative().max(MAX_MODEL_CATALOGUE_ENTRIES),
  })
  .strict();

export const deploymentModelCatalogueResponseSchema = z
  .object({
    catalogue: deploymentModelCatalogueSchema,
    deploymentStatus: deploymentModelCatalogueStatusSchema,
  })
  .strict();

export const modelPolicyValidationResponseSchema = z
  .object({ validation: modelPolicyValidationResultSchema })
  .strict();

export const modelPolicyDraftSaveRequestSchema = z
  .object({
    catalogueVersion: catalogueVersionSchema,
    changeSummary: z.string().trim().min(1).max(500),
    assignments: modelPolicyDraftAssignmentsSchema,
    billing: z.array(modelBillingPolicyEntrySchema).max(MAX_MODEL_CATALOGUE_ENTRIES),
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

export const modelPolicyPublishRequestSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    expectedUpdatedAt: timestampSchema,
  })
  .strict();

export const modelPolicyDiscardDraftRequestSchema = modelPolicyPublishRequestSchema;

export const modelPolicyDiscardDraftResponseSchema = z
  .object({ discardedVersion: z.number().int().positive() })
  .strict();

export const modelPolicyRollbackRequestSchema = z
  .object({
    targetVersion: z.number().int().positive(),
    expectedPublishedVersion: z.number().int().positive(),
    changeSummary: z.string().trim().min(1).max(500),
  })
  .strict();

export const modelPolicyStateResponseSchema = z
  .object({
    draft: modelPolicyDraftSchema.nullable(),
    published: modelPolicyPublishedSchema.nullable(),
  })
  .strict();

export const modelPolicyDraftResponseSchema = z.object({ policy: modelPolicyDraftSchema }).strict();
export const modelPolicyPublishResponseSchema = z
  .object({ policy: modelPolicyPublishedSchema })
  .strict();
export const modelPolicyHistoryEntrySchema = z.discriminatedUnion('status', [
  modelPolicyPublishedSchema,
  modelPolicySupersededSchema,
]);
export const modelPolicyHistoryResponseSchema = z
  .object({
    policies: z.array(modelPolicyHistoryEntrySchema).max(MAX_MODEL_POLICY_HISTORY_ENTRIES),
  })
  .strict();
export const modelPolicyRollbackResponseSchema = modelPolicyPublishResponseSchema;

export type ModelAssignmentKey = z.infer<typeof modelAssignmentKeySchema>;
export type ModelClassification = z.infer<typeof modelClassificationSchema>;
export type ModelPolicyScope = z.infer<typeof modelPolicyScopeSchema>;
export type ModelReasoningEffort = z.infer<typeof modelReasoningEffortSchema>;
export type ModelVerbosity = z.infer<typeof modelVerbositySchema>;
export type ModelCapabilities = z.infer<typeof modelCapabilitiesSchema>;
export type DeploymentModelCatalogueEntry = z.infer<typeof deploymentModelCatalogueEntrySchema>;
export type DeploymentModelDefinition = z.infer<typeof deploymentModelDefinitionSchema>;
export type DeploymentModelCatalogue = z.infer<typeof deploymentModelCatalogueSchema>;
export type DeploymentModelPolicyConfig = z.infer<typeof deploymentModelPolicyConfigSchema>;
export type ModelAssignmentPreset = z.infer<typeof modelAssignmentPresetSchema>;
export type ModelAssignment = z.infer<typeof modelAssignmentSchema>;
export type ModelPolicyAssignments = z.infer<typeof modelPolicyAssignmentsSchema>;
export type ModelPolicyDraftAssignments = z.infer<typeof modelPolicyDraftAssignmentsSchema>;
export type ModelCadPricing = z.infer<typeof modelCadPricingSchema>;
export type ModelBillingPolicyEntry = z.infer<typeof modelBillingPolicyEntrySchema>;
export type ModelPolicyAuthor = z.infer<typeof modelPolicyAuthorSchema>;
export type ModelPolicyDraft = z.infer<typeof modelPolicyDraftSchema>;
export type ModelPolicyPublished = z.infer<typeof modelPolicyPublishedSchema>;
export type ModelPolicySuperseded = z.infer<typeof modelPolicySupersededSchema>;
export type ModelPolicy = z.infer<typeof modelPolicySchema>;
export type ModelPolicyValidationIssueCode = z.infer<typeof modelPolicyValidationIssueCodeSchema>;
export type ModelPolicyValidationIssue = z.infer<typeof modelPolicyValidationIssueSchema>;
export type ModelPolicyValidationResult = z.infer<typeof modelPolicyValidationResultSchema>;
export type ModelPolicyValidationRequest = z.infer<typeof modelPolicyValidationRequestSchema>;
export type DeploymentModelCatalogueStatus = z.infer<typeof deploymentModelCatalogueStatusSchema>;
export type DeploymentModelCatalogueResponse = z.infer<
  typeof deploymentModelCatalogueResponseSchema
>;
export type ModelPolicyValidationResponse = z.infer<typeof modelPolicyValidationResponseSchema>;
export type ModelPolicyDraftSaveRequest = z.infer<typeof modelPolicyDraftSaveRequestSchema>;
export type ModelPolicyPublishRequest = z.infer<typeof modelPolicyPublishRequestSchema>;
export type ModelPolicyDiscardDraftRequest = z.infer<typeof modelPolicyDiscardDraftRequestSchema>;
export type ModelPolicyDiscardDraftResponse = z.infer<typeof modelPolicyDiscardDraftResponseSchema>;
export type ModelPolicyRollbackRequest = z.infer<typeof modelPolicyRollbackRequestSchema>;
export type ModelPolicyStateResponse = z.infer<typeof modelPolicyStateResponseSchema>;
export type ModelPolicyDraftResponse = z.infer<typeof modelPolicyDraftResponseSchema>;
export type ModelPolicyPublishResponse = z.infer<typeof modelPolicyPublishResponseSchema>;
export type ModelPolicyHistoryEntry = z.infer<typeof modelPolicyHistoryEntrySchema>;
export type ModelPolicyHistoryResponse = z.infer<typeof modelPolicyHistoryResponseSchema>;
export type ModelPolicyRollbackResponse = z.infer<typeof modelPolicyRollbackResponseSchema>;

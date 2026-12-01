import { z } from 'zod';
import {
  ErrorTypes,
  AGENT_DESCRIPTION_MAX_LENGTH,
  AGENT_DRAFT_V1_MAX_RECURSION_LIMIT,
  MAX_SUBAGENTS,
  ViolationTypes,
  eReasoningEffortSchema,
  eDataClassificationSchema,
} from 'librechat-data-provider';
import type { Agent, TModelsConfig } from 'librechat-data-provider';
import type { Request, Response } from 'express';

/**
 * Permissive Request alias used by {@link validateAgentModel}. Accepts either
 * the default Express `Request` or the project-specific `ServerRequest`
 * (see `~/types/http`), whose `params` type is widened to `unknown`.
 */
type LooseRequest = Request<unknown, unknown, unknown>;

/** Avatar schema shared between create and update */
export const agentAvatarSchema = z.object({
  filepath: z.string(),
  source: z.string(),
});

/** Base resource schema for tool resources */
export const agentBaseResourceSchema = z.object({
  file_ids: z.array(z.string()).optional(),
  files: z.array(z.unknown()).optional(), // Files are populated at runtime, not from user input
});

/** File resource schema extends base with vector_store_ids */
export const agentFileResourceSchema = agentBaseResourceSchema.extend({
  vector_store_ids: z.array(z.string()).optional(),
});

/** Tool resources schema matching AgentToolResources interface */
export const agentToolResourcesSchema = z
  .object({
    image_edit: agentBaseResourceSchema.optional(),
    execute_code: agentBaseResourceSchema.optional(),
    file_search: agentFileResourceSchema.optional(),
    context: agentBaseResourceSchema.optional(),
    /** @deprecated Use context instead */
    ocr: agentBaseResourceSchema.optional(),
  })
  .optional();

/** Support contact schema for agent */
export const agentSupportContactSchema = z
  .object({
    name: z.string().optional(),
    email: z.union([z.literal(''), z.string().email()]).optional(),
  })
  .optional();

export const agentGovernanceStatusSchema = z.enum([
  'draft',
  'in_review',
  'published',
  'archived',
  'disabled',
  'deleted',
]);

export const agentVisibilitySchema = z.enum(['private', 'shared_only', 'marketplace']);
export const agentVisualModeSchema = z.enum(['category', 'icon', 'image']);

/** Graph edge schema for agent handoffs */
export const graphEdgeSchema = z.object({
  from: z.union([z.string(), z.array(z.string())]),
  to: z.union([z.string(), z.array(z.string())]),
  description: z
    .string()
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  edgeType: z.enum(['handoff', 'direct']).optional(),
  prompt: z
    .union([z.string(), z.function()])
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  excludeResults: z.boolean().optional(),
  promptKey: z
    .string()
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
});

/** Per-tool options schema (defer_loading, allowed_callers) */
export const toolOptionsSchema = z.object({
  defer_loading: z.boolean().optional(),
  allowed_callers: z.array(z.enum(['direct', 'code_execution'])).optional(),
});

/** Agent tool options - map of tool_id to tool options */
export const agentToolOptionsSchema = z.record(z.string(), toolOptionsSchema).optional();

/**
 * Subagent spawning configuration for an agent. `agent_ids` is capped at
 * `Constants.MAX_SUBAGENTS` so a crafted API request cannot trigger hundreds
 * of `processAgent` calls (DB lookup + permission check + tool loading).
 * The UI enforces the same cap, so legitimate payloads never hit the bound.
 */
export const agentSubagentsSchema = z
  .object({
    enabled: z.boolean().optional(),
    allowSelf: z.boolean().optional(),
    agent_ids: z.array(z.string()).max(MAX_SUBAGENTS).optional(),
  })
  .optional();

const AGENT_METADATA_NAME_MAX_LENGTH = 256;

export const agentMetadataTranslationFieldSchema = z.enum([
  'name_en',
  'description_en',
  'name_fr',
  'description_fr',
]);

const agentMetadataTranslationRequestNameSchema = z
  .string()
  .trim()
  .max(AGENT_METADATA_NAME_MAX_LENGTH);
const agentMetadataTranslationRequestDescriptionSchema = z
  .string()
  .trim()
  .max(AGENT_DESCRIPTION_MAX_LENGTH);
const agentMetadataTranslationOutputNameSchema = agentMetadataTranslationRequestNameSchema.min(1);
const agentMetadataTranslationOutputDescriptionSchema =
  agentMetadataTranslationRequestDescriptionSchema.min(1);

/** Strict request payload accepted by the agent metadata translation endpoint. */
export const agentMetadataTranslationSchema = z
  .object({
    direction: z.enum(['en_to_fr', 'fr_to_en']),
    dataClassification: eDataClassificationSchema,
    name_en: agentMetadataTranslationRequestNameSchema.optional(),
    description_en: agentMetadataTranslationRequestDescriptionSchema.optional(),
    name_fr: agentMetadataTranslationRequestNameSchema.optional(),
    description_fr: agentMetadataTranslationRequestDescriptionSchema.optional(),
  })
  .strict();

/** Strict JSON object accepted from the configured translation model. */
export const agentMetadataTranslationFieldsSchema = z
  .object({
    name_en: agentMetadataTranslationOutputNameSchema.optional(),
    description_en: agentMetadataTranslationOutputDescriptionSchema.optional(),
    name_fr: agentMetadataTranslationOutputNameSchema.optional(),
    description_fr: agentMetadataTranslationOutputDescriptionSchema.optional(),
  })
  .strict();

/** API response contract returned after translation model output is normalized. */
export const agentMetadataTranslationResponseSchema = agentMetadataTranslationFieldsSchema
  .extend({
    translatedFields: z.array(agentMetadataTranslationFieldSchema).min(1).max(2),
    skippedFields: z.array(agentMetadataTranslationFieldSchema).max(2),
  })
  .strict()
  .superRefine((value, context) => {
    const translatedFields = new Set(value.translatedFields);
    const skippedFields = new Set(value.skippedFields);

    if (translatedFields.size !== value.translatedFields.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'translatedFields cannot contain duplicates',
        path: ['translatedFields'],
      });
    }

    if (skippedFields.size !== value.skippedFields.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'skippedFields cannot contain duplicates',
        path: ['skippedFields'],
      });
    }

    for (const field of agentMetadataTranslationFieldSchema.options) {
      const hasTranslation = value[field] != null;
      const isTranslated = translatedFields.has(field);

      if (hasTranslation !== isTranslated) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'translatedFields must exactly match the returned translation fields',
          path: ['translatedFields'],
        });
        break;
      }
    }

    if (value.skippedFields.some((field) => translatedFields.has(field))) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'A field cannot be both translated and skipped',
        path: ['skippedFields'],
      });
    }
  });

/** Base agent schema with all common fields */
export const agentBaseSchema = z.object({
  name: z.string().nullable().optional(),
  name_en: z.string().nullable().optional(),
  name_fr: z.string().nullable().optional(),
  description: z.string().max(AGENT_DESCRIPTION_MAX_LENGTH).nullable().optional(),
  description_en: z.string().max(AGENT_DESCRIPTION_MAX_LENGTH).nullable().optional(),
  description_fr: z.string().max(AGENT_DESCRIPTION_MAX_LENGTH).nullable().optional(),
  instructions: z.string().nullable().optional(),
  avatar: agentAvatarSchema.nullable().optional(),
  visualMode: agentVisualModeSchema.optional(),
  iconKey: z.string().nullable().optional(),
  dataClassification: eDataClassificationSchema.optional(),
  reasoning_effort: eReasoningEffortSchema.nullable().optional(),
  allow_reasoning_effort_override: z.boolean().optional(),
  model_parameters: z.record(z.string(), z.unknown()).optional(),
  tools: z.array(z.string()).optional(),
  skills: z.array(z.string()).optional(),
  skills_enabled: z.boolean().optional(),
  /** @deprecated Use edges instead */
  agent_ids: z.array(z.string()).optional(),
  edges: z.array(graphEdgeSchema).optional(),
  end_after_tools: z.boolean().optional(),
  hide_sequential_outputs: z.boolean().optional(),
  artifacts: z.string().optional(),
  recursion_limit: z.number().int().min(1).max(AGENT_DRAFT_V1_MAX_RECURSION_LIMIT).optional(),
  conversation_starters: z.array(z.string()).optional(),
  conversation_starters_fr: z.array(z.string()).optional(),
  tool_resources: agentToolResourcesSchema,
  tool_options: agentToolOptionsSchema,
  subagents: agentSubagentsSchema,
  support_contact: agentSupportContactSchema,
  category: z.string().optional(),
});

/** Create schema extends base with required fields for creation */
export const agentCreateSchema = agentBaseSchema.extend({
  provider: z.string(),
  model: z.string().nullable(),
  tools: z.array(z.string()).optional().default([]),
});

/** Update schema extends base with all fields optional and additional update-only fields */
export const agentUpdateSchema = agentBaseSchema.extend({
  avatar: z.union([agentAvatarSchema, z.null()]).optional(),
  provider: z.string().optional(),
  model: z.string().nullable().optional(),
});

export interface ValidateAgentModelParams {
  req: LooseRequest;
  res: Response;
  agent: Agent;
  modelsConfig: TModelsConfig;
  logViolation: (
    req: LooseRequest,
    res: Response,
    type: string,
    errorMessage: Record<string, unknown>,
    score?: number | string,
  ) => Promise<void>;
}

interface ValidateAgentModelResult {
  isValid: boolean;
  error?: {
    message: string;
  };
}

/**
 * Validates an agent's model against the available models configuration.
 * This is a non-middleware version of validateModel that can be used
 * in service initialization flows.
 *
 * @param params - Validation parameters
 * @returns Object indicating whether the model is valid and any error details
 */
export async function validateAgentModel(
  params: ValidateAgentModelParams,
): Promise<ValidateAgentModelResult> {
  const { req, res, agent, modelsConfig, logViolation } = params;
  const { model, provider: endpoint } = agent;

  if (!model) {
    return {
      isValid: false,
      error: {
        message: `{ "type": "${ErrorTypes.MISSING_MODEL}", "info": "${endpoint}" }`,
      },
    };
  }

  if (!modelsConfig) {
    return {
      isValid: false,
      error: {
        message: `{ "type": "${ErrorTypes.MODELS_NOT_LOADED}" }`,
      },
    };
  }

  const availableModels = modelsConfig[endpoint];
  if (!availableModels) {
    return {
      isValid: false,
      error: {
        message: `{ "type": "${ErrorTypes.ENDPOINT_MODELS_NOT_LOADED}", "info": "${endpoint}" }`,
      },
    };
  }

  const validModel = !!availableModels.find((availableModel) => availableModel === model);

  if (validModel) {
    return { isValid: true };
  }

  const { ILLEGAL_MODEL_REQ_SCORE: score = 1 } = process.env ?? {};
  const type = ViolationTypes.ILLEGAL_MODEL_REQUEST;
  const errorMessage = {
    type,
    model,
    endpoint,
  };

  await logViolation(req, res, type, errorMessage, score);

  return {
    isValid: false,
    error: {
      message: `{ "type": "${ViolationTypes.ILLEGAL_MODEL_REQUEST}", "info": "${endpoint}|${model}" }`,
    },
  };
}

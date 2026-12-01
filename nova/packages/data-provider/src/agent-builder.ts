import { z } from 'zod';
import type { Agent, AgentModelParameters } from './types/assistants';
import { AGENT_DESCRIPTION_MAX_LENGTH, MAX_SUBAGENTS } from './config';
import { DataClassification, eDataClassificationSchema, eReasoningEffortSchema } from './schemas';

export const AGENT_DRAFT_V1_VERSION = 'agent-draft/v1' as const;
export const AGENT_DRAFT_BUNDLE_V1_VERSION = 'agent-draft-bundle/v1' as const;
export const AGENT_BUILDER_CLARIFICATION_TOOL = 'request_agent_builder_clarification' as const;
export const AGENT_BUILDER_PLAN_TOOL = 'propose_agent_plan' as const;
export const AGENT_SELF_REFERENCE = 'self_placeholder' as const;
export const AGENT_DRAFT_V1_MAX_RECURSION_LIMIT = 500;
export const AGENT_BUILDER_MAX_TOOL_REFS = 200;
export const AGENT_BUILDER_MAX_MCP_TOOL_REFS = 200;
export const AGENT_BUILDER_MAX_SKILL_REFS = 100;
export const AGENT_BUILDER_MAX_SUBAGENT_REFS = 100;
export const AGENT_BUILDER_MAX_RESOLUTION_ENTRIES = 10_000;
export const AGENT_BUILDER_CATALOG_REFERENCE_MAX_LENGTH = 220;
export const AGENT_BUILDER_CAPABILITY_MANIFEST_V1_VERSION =
  'agent-builder-capabilities/v1' as const;
export const AGENT_BUILDER_ICON_KEYS = Object.freeze([
  'bot',
  'users',
  'flask-conical',
  'wallet',
  'settings-2',
  'landmark',
  'message-square',
  'bar-chart-3',
  'shopping-cart',
  'scale',
  'file-text',
  'shield-check',
  'search-check',
  'book-open',
  'zap',
] as const);

const trimmedString = (max: number) => z.string().trim().min(1).max(max);
const optionalTrimmedString = (max: number) => z.string().trim().max(max).optional();

type AgentMaxTokenParameters = Partial<
  Pick<AgentModelParameters, 'max_output_tokens' | 'maxOutputTokens' | 'max_tokens'>
>;

export function getAgentMaxOutputTokens(
  modelParameters?: AgentMaxTokenParameters | null,
): number | null {
  if (typeof modelParameters?.max_output_tokens === 'number') {
    return modelParameters.max_output_tokens;
  }
  if (typeof modelParameters?.maxOutputTokens === 'number') {
    return modelParameters.maxOutputTokens;
  }
  return typeof modelParameters?.max_tokens === 'number' ? modelParameters.max_tokens : null;
}

export function normalizeAgentMaxOutputTokens<T extends AgentMaxTokenParameters>(
  modelParameters: T,
): T & Required<AgentMaxTokenParameters> {
  const maxOutputTokens = getAgentMaxOutputTokens(modelParameters);
  return {
    ...modelParameters,
    max_output_tokens: maxOutputTokens,
    maxOutputTokens,
    max_tokens: maxOutputTokens,
  };
}

const agentBuilderMaxOutputTokensSchema = z.number().int().min(1).max(1_000_000).nullable();

export const agentDraftToolOptionsV1Schema = z
  .object({
    defer_loading: z.boolean().optional(),
    allowed_callers: z
      .array(z.enum(['direct', 'code_execution']))
      .max(2)
      .optional(),
  })
  .strict();

export const agentBuilderCatalogReferenceV1Schema = z
  .object({
    ref: trimmedString(AGENT_BUILDER_CATALOG_REFERENCE_MAX_LENGTH),
    label: optionalTrimmedString(200),
    rationale: optionalTrimmedString(500),
  })
  .strict();

export const agentBuilderMCPToolReferenceV1Schema = z
  .object({
    server_ref: trimmedString(AGENT_BUILDER_CATALOG_REFERENCE_MAX_LENGTH),
    tool_ref: trimmedString(AGENT_BUILDER_CATALOG_REFERENCE_MAX_LENGTH),
    label: optionalTrimmedString(200),
    rationale: optionalTrimmedString(500),
    options: agentDraftToolOptionsV1Schema.optional(),
  })
  .strict();

export const agentDraftRelationshipEndpointV1Schema = z
  .object({
    kind: z.enum(['draft', 'existing_agent']),
    ref: trimmedString(AGENT_BUILDER_CATALOG_REFERENCE_MAX_LENGTH),
  })
  .strict();

export const agentDraftRelationshipV1Schema = z
  .object({
    from: z
      .object({
        kind: z.literal('draft'),
        ref: trimmedString(200),
      })
      .strict(),
    to: agentDraftRelationshipEndpointV1Schema,
    edge_type: z.enum(['handoff', 'direct', 'subagent', 'chain']),
    description: optionalTrimmedString(1_000),
    prompt: optionalTrimmedString(8_000),
    prompt_key: optionalTrimmedString(200),
    exclude_results: z.boolean().optional(),
    order: z.number().int().min(0).max(100).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.from.kind === value.to.kind && value.from.ref === value.to.ref) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Relationships cannot connect an endpoint to itself',
        path: ['to'],
      });
    }
    const hasEdgeMetadata =
      value.description != null ||
      value.prompt != null ||
      value.prompt_key != null ||
      value.exclude_results != null;
    if ((value.edge_type === 'subagent' || value.edge_type === 'chain') && hasEdgeMetadata) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${value.edge_type} relationships cannot include handoff prompt metadata`,
      });
    }
    if (value.edge_type === 'chain' && value.order == null) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Chain relationships require an explicit order',
        path: ['order'],
      });
    }
    if (value.edge_type !== 'chain' && value.order != null) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Only chain relationships can include order',
        path: ['order'],
      });
    }
  });

const agentDraftSkillsV1Schema = z
  .object({
    mode: z.enum(['disabled', 'all_accessible', 'selected', 'enabled']),
    refs: z.array(agentBuilderCatalogReferenceV1Schema).max(100),
  })
  .strict()
  .transform((value) => {
    if (value.mode !== 'enabled') {
      return value;
    }

    const mode = value.refs.length > 0 ? 'selected' : 'disabled';
    return {
      ...value,
      mode,
    };
  })
  .superRefine((value, context) => {
    if (value.mode === 'selected' && value.refs.length === 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Selected skill mode requires at least one skill reference',
        path: ['refs'],
      });
    }
    if (value.mode !== 'selected' && value.refs.length > 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Skill references are only valid when mode is selected',
        path: ['refs'],
      });
    }
  });

const agentDraftSubagentsV1Schema = z
  .object({
    enabled: z.boolean(),
    allow_self: z.boolean(),
    refs: z.array(agentBuilderCatalogReferenceV1Schema).max(MAX_SUBAGENTS),
  })
  .strict()
  .superRefine((value, context) => {
    if (!value.enabled && (value.allow_self || value.refs.length > 0)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Disabled subagents cannot allow self delegation or include references',
      });
    }
  });

export const agentDraftV1Schema = z
  .object({
    schema_version: z.literal(AGENT_DRAFT_V1_VERSION),
    draft_key: trimmedString(100).regex(/^[a-z0-9][a-z0-9_-]*$/),
    direct: z
      .object({
        identity: z
          .object({
            name_en: trimmedString(256),
            name_fr: trimmedString(256),
            description_en: trimmedString(AGENT_DESCRIPTION_MAX_LENGTH),
            description_fr: trimmedString(AGENT_DESCRIPTION_MAX_LENGTH),
          })
          .strict(),
        instructions: trimmedString(100_000),
        conversation_starters: z.array(trimmedString(64)).max(4),
        conversation_starters_fr: z.array(trimmedString(64)).max(4).default([]),
        data_classification: eDataClassificationSchema,
        capabilities: z
          .object({
            execute_code: z.boolean(),
            web_search: z.boolean(),
            file_search: z.boolean(),
            artifacts: z.enum(['disabled', 'default', 'shadcnui', 'custom']),
            end_after_tools: z.boolean(),
            hide_sequential_outputs: z.boolean(),
          })
          .strict(),
        visual_identity: z
          .object({
            mode: z.enum(['category', 'icon']),
            icon_ref: trimmedString(200).nullable(),
          })
          .strict()
          .superRefine((value, context) => {
            if (value.mode === 'icon' && value.icon_ref == null) {
              context.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'Icon visual mode requires a catalog icon reference',
                path: ['icon_ref'],
              });
            }
            if (value.mode === 'category' && value.icon_ref != null) {
              context.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'Category visual mode cannot include an icon reference',
                path: ['icon_ref'],
              });
            }
          }),
        reasoning: z
          .object({
            effort: eReasoningEffortSchema.nullable(),
            allow_user_override: z.boolean(),
          })
          .strict(),
        model_parameters: z
          .object({
            max_output_tokens: agentBuilderMaxOutputTokensSchema,
          })
          .strict(),
        recursion_limit: z.number().int().min(1).max(AGENT_DRAFT_V1_MAX_RECURSION_LIMIT).nullable(),
        support_contact: z
          .object({
            name: trimmedString(200),
            email: z.string().trim().email().max(320),
          })
          .strict()
          .nullable(),
      })
      .strict(),
    catalog: z
      .object({
        category: agentBuilderCatalogReferenceV1Schema.nullable(),
        tool_refs: z
          .array(
            agentBuilderCatalogReferenceV1Schema
              .extend({
                kind: z.literal('builtin'),
              })
              .strict(),
          )
          .max(100),
        mcp_tool_refs: z.array(agentBuilderMCPToolReferenceV1Schema).max(100),
        skills: agentDraftSkillsV1Schema,
        subagents: agentDraftSubagentsV1Schema,
      })
      .strict(),
    transactional: z
      .object({
        relationship_intent: z.enum(['none', 'bundle']),
      })
      .strict(),
    post_create: z
      .object({
        knowledge_sources_requested: z.boolean(),
        file_uploads_requested: z.boolean(),
        avatar_upload_requested: z.boolean(),
        avatar_notes: optionalTrimmedString(1_000),
        visibility_intent: z
          .enum(['private', 'team', 'organization', 'shared_team'])
          .transform((value) => (value === 'shared_team' ? 'team' : value))
          .nullable(),
        publication_requested: z.boolean(),
        action_setup_requests: z
          .array(
            z
              .object({
                name: trimmedString(200),
                setup_notes: trimmedString(1_000),
              })
              .strict(),
          )
          .max(20),
        notes: z.array(trimmedString(1_000)).max(20),
      })
      .strict()
      .superRefine((value, context) => {
        if (value.avatar_upload_requested || value.avatar_notes == null) {
          return;
        }
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Avatar notes require avatar_upload_requested',
          path: ['avatar_notes'],
        });
      }),
  })
  .strict();

export const agentDraftBundleV1Schema = z
  .object({
    schema_version: z.literal(AGENT_DRAFT_BUNDLE_V1_VERSION),
    data_classification: eDataClassificationSchema,
    root_draft_key: trimmedString(100),
    drafts: z.array(agentDraftV1Schema).min(1).max(25),
    relationships: z.array(agentDraftRelationshipV1Schema).max(100),
  })
  .strict()
  .superRefine((value, context) => {
    const draftKeys = new Set<string>();
    const toolRefs = new Set<string>();
    const mcpToolRefs = new Set<string>();
    const skillRefs = new Set<string>();
    const subagentRefs = new Set<string>();
    const subagentTargetsBySource = new Map<string, Set<string>>();
    for (let index = 0; index < value.drafts.length; index += 1) {
      const draft = value.drafts[index];
      const draftKey = draft.draft_key;
      if (draftKeys.has(draftKey)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate draft key: ${draftKey}`,
          path: ['drafts', index, 'draft_key'],
        });
      }
      draftKeys.add(draftKey);
      if (draft.direct.data_classification !== value.data_classification) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Every draft must use the bundle data classification',
          path: ['drafts', index, 'direct', 'data_classification'],
        });
      }
      for (const reference of draft.catalog.tool_refs) {
        toolRefs.add(reference.ref);
      }
      for (const reference of draft.catalog.mcp_tool_refs) {
        mcpToolRefs.add(`${reference.server_ref}|${reference.tool_ref}`);
      }
      for (const reference of draft.catalog.skills.refs) {
        skillRefs.add(reference.ref);
      }
      const directSubagentTargets = new Set(
        draft.catalog.subagents.refs.map((reference) => `existing_agent:${reference.ref}`),
      );
      subagentTargetsBySource.set(draftKey, directSubagentTargets);
      directSubagentTargets.forEach((reference) => subagentRefs.add(reference));
    }

    if (!draftKeys.has(value.root_draft_key)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Root draft key must reference a draft in the bundle',
        path: ['root_draft_key'],
      });
    }

    const relatedDraftKeys = new Set<string>();
    const chainOrdersBySource = new Map<string, Set<number>>();
    const relationshipIdentities = new Set<string>();
    for (let index = 0; index < value.relationships.length; index += 1) {
      const relationship = value.relationships[index];
      const relationshipIdentity = JSON.stringify([
        relationship.from.kind,
        relationship.from.ref,
        relationship.to.kind,
        relationship.to.ref,
        relationship.edge_type,
      ]);
      if (relationshipIdentities.has(relationshipIdentity)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Duplicate relationship source, target, and edge type',
          path: ['relationships', index],
        });
      }
      relationshipIdentities.add(relationshipIdentity);
      for (const endpoint of ['from', 'to'] as const) {
        const valueEndpoint = relationship[endpoint];
        if (valueEndpoint.kind === 'draft' && !draftKeys.has(valueEndpoint.ref)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Unknown draft relationship reference: ${valueEndpoint.ref}`,
            path: ['relationships', index, endpoint, 'ref'],
          });
        } else if (valueEndpoint.kind === 'draft') {
          relatedDraftKeys.add(valueEndpoint.ref);
        }
      }
      if (
        relationship.edge_type === 'chain' &&
        relationship.from.kind === 'draft' &&
        relationship.order != null
      ) {
        const orders = chainOrdersBySource.get(relationship.from.ref) ?? new Set<number>();
        if (orders.has(relationship.order)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Chain relationship order must be unique for each source draft',
            path: ['relationships', index, 'order'],
          });
        }
        orders.add(relationship.order);
        chainOrdersBySource.set(relationship.from.ref, orders);
      }
      if (relationship.edge_type === 'subagent') {
        const targetKey = `${relationship.to.kind}:${relationship.to.ref}`;
        const targets = subagentTargetsBySource.get(relationship.from.ref) ?? new Set<string>();
        targets.add(targetKey);
        subagentTargetsBySource.set(relationship.from.ref, targets);
        if (relationship.to.kind === 'existing_agent') {
          subagentRefs.add(targetKey);
        }
      }
    }

    for (let index = 0; index < value.drafts.length; index += 1) {
      const draft = value.drafts[index];
      const expectedIntent = relatedDraftKeys.has(draft.draft_key) ? 'bundle' : 'none';
      if (draft.transactional.relationship_intent !== expectedIntent) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Relationship intent must be ${expectedIntent} for this draft`,
          path: ['drafts', index, 'transactional', 'relationship_intent'],
        });
      }
      const subagentTargetCount = subagentTargetsBySource.get(draft.draft_key)?.size ?? 0;
      if (subagentTargetCount > MAX_SUBAGENTS) {
        context.addIssue({
          code: z.ZodIssueCode.too_big,
          maximum: MAX_SUBAGENTS,
          inclusive: true,
          origin: 'array',
          message: `An agent can reference at most ${MAX_SUBAGENTS} subagents`,
          path: ['drafts', index, 'catalog', 'subagents', 'refs'],
        });
      }
    }

    const uniqueReferenceLimits = [
      {
        refs: toolRefs,
        maximum: AGENT_BUILDER_MAX_TOOL_REFS,
        path: ['drafts'],
        label: 'tool',
      },
      {
        refs: mcpToolRefs,
        maximum: AGENT_BUILDER_MAX_MCP_TOOL_REFS,
        path: ['drafts'],
        label: 'MCP tool',
      },
      {
        refs: skillRefs,
        maximum: AGENT_BUILDER_MAX_SKILL_REFS,
        path: ['drafts'],
        label: 'skill',
      },
      {
        refs: subagentRefs,
        maximum: AGENT_BUILDER_MAX_SUBAGENT_REFS,
        path: ['drafts'],
        label: 'existing subagent',
      },
    ] as const;
    for (const { refs, maximum, path, label } of uniqueReferenceLimits) {
      if (refs.size <= maximum) {
        continue;
      }
      context.addIssue({
        code: z.ZodIssueCode.too_big,
        maximum,
        inclusive: true,
        origin: 'array',
        message: `A bundle can reference at most ${maximum} unique ${label} resources`,
        path: [...path],
      });
    }
  });

export const agentBuilderPlanToolInputV1Schema = z
  .object({
    bundle: agentDraftBundleV1Schema,
  })
  .strict();

export const agentBuilderClarificationOptionV1Schema = z
  .object({
    id: trimmedString(100).regex(/^[a-z0-9][a-z0-9_-]*$/),
    label: trimmedString(200),
    description: optionalTrimmedString(500),
    recommended: z.boolean().optional(),
  })
  .strict();

export const agentBuilderClarificationQuestionV1Schema = z
  .object({
    id: trimmedString(100).regex(/^[a-z0-9][a-z0-9_-]*$/),
    question: trimmedString(500),
    selection_type: z.enum(['single', 'multiple']),
    options: z.array(agentBuilderClarificationOptionV1Schema).min(2).max(4),
    allow_other: z.boolean(),
  })
  .strict()
  .superRefine((value, context) => {
    const optionIds = new Set<string>();
    let recommendedCount = 0;
    for (let index = 0; index < value.options.length; index += 1) {
      const option = value.options[index];
      if (optionIds.has(option.id)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Clarification option IDs must be unique within a question',
          path: ['options', index, 'id'],
        });
      }
      optionIds.add(option.id);
      if (option.recommended === true) {
        recommendedCount += 1;
      }
    }
    if (recommendedCount > 1) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'A clarification question can recommend at most one option',
        path: ['options'],
      });
    }
  });

export const agentBuilderClarificationToolInputV1Schema = z
  .object({
    questions: z.array(agentBuilderClarificationQuestionV1Schema).min(1).max(2),
  })
  .strict()
  .superRefine((value, context) => {
    const questionIds = new Set<string>();
    for (let index = 0; index < value.questions.length; index += 1) {
      const question = value.questions[index];
      if (questionIds.has(question.id)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Clarification question IDs must be unique',
          path: ['questions', index, 'id'],
        });
      }
      questionIds.add(question.id);
    }
  });

const manifestItemV1Schema = z
  .object({
    ref: trimmedString(200),
    label: trimmedString(200),
    description: optionalTrimmedString(1_000),
  })
  .strict();

const manifestCatalogStatusV1Schema = z
  .object({
    available_count: z.number().int().nonnegative(),
    included_count: z.number().int().nonnegative(),
    truncated: z.boolean(),
    count_is_exact: z.boolean(),
  })
  .strict();

export const agentBuilderCatalogSearchKindV1Schema = z.enum([
  'category',
  'icon',
  'tool',
  'mcp_tool',
  'skill',
  'subagent',
]);

export const agentBuilderCatalogSearchItemV1Schema = manifestItemV1Schema
  .extend({
    kind: z.enum(['builtin', 'action']).optional(),
    server_ref: optionalTrimmedString(200),
    tool_ref: optionalTrimmedString(200),
    required_capabilities: z
      .array(z.enum(['execute_code']))
      .max(10)
      .optional(),
    data_classification: eDataClassificationSchema.optional(),
  })
  .strict();

export const agentBuilderCatalogSearchResultV1Schema = z
  .object({
    data_classification: eDataClassificationSchema,
    kind: agentBuilderCatalogSearchKindV1Schema,
    query: trimmedString(200),
    items: z.array(agentBuilderCatalogSearchItemV1Schema).max(20),
    truncated: z.boolean(),
  })
  .strict();

export const agentBuilderCapabilityManifestV1Schema = z
  .object({
    schema_version: z.literal(AGENT_BUILDER_CAPABILITY_MANIFEST_V1_VERSION),
    data_classification: eDataClassificationSchema,
    runtime_defaults: z
      .object({
        provider: trimmedString(200),
        model: trimmedString(500),
      })
      .strict(),
    builder_models: z
      .array(
        z
          .object({
            provider: trimmedString(200),
            models: z.array(trimmedString(500)).min(1).max(200),
          })
          .strict(),
      )
      .min(1)
      .max(50),
    capabilities: z
      .object({
        execute_code: z.boolean(),
        web_search: z.boolean(),
        file_search: z.boolean(),
        artifact_modes: z
          .array(z.enum(['disabled', 'default', 'shadcnui', 'custom']))
          .min(1)
          .max(4),
        end_after_tools: z.boolean(),
        hide_sequential_outputs: z.boolean(),
        tools: z.boolean(),
        actions: z.boolean(),
        deferred_tools: z.boolean(),
        programmatic_tools: z.boolean(),
        skills: z.boolean(),
        subagents: z.boolean(),
        chain: z.boolean(),
        routed_relationships: z.boolean(),
      })
      .strict(),
    categories: z.array(manifestItemV1Schema).max(100),
    icons: z.array(manifestItemV1Schema).max(100),
    tools: z
      .array(
        manifestItemV1Schema
          .extend({
            kind: z.enum(['builtin', 'action']),
          })
          .strict(),
      )
      .max(200),
    mcp_tools: z
      .array(
        manifestItemV1Schema
          .extend({
            server_ref: trimmedString(200),
            tool_ref: trimmedString(200),
          })
          .strict(),
      )
      .max(200),
    skills: z
      .array(
        manifestItemV1Schema
          .extend({
            required_capabilities: z.array(z.enum(['execute_code'])).max(10),
          })
          .strict(),
      )
      .max(100),
    subagents: z
      .array(
        manifestItemV1Schema
          .extend({
            data_classification: eDataClassificationSchema,
          })
          .strict(),
      )
      .max(100),
    catalog_status: z
      .object({
        categories: manifestCatalogStatusV1Schema,
        icons: manifestCatalogStatusV1Schema,
        tools: manifestCatalogStatusV1Schema,
        mcp_tools: manifestCatalogStatusV1Schema,
        skills: manifestCatalogStatusV1Schema,
        subagents: manifestCatalogStatusV1Schema,
      })
      .strict(),
    constraints: z
      .object({
        graph_creation_supported: z.boolean(),
        post_create_resources_supported: z.boolean(),
        max_recursion_limit: z.number().int().min(1).max(AGENT_DRAFT_V1_MAX_RECURSION_LIMIT),
        notes: z.array(trimmedString(1_000)).max(20),
      })
      .strict(),
  })
  .strict();

export const agentBuilderReferenceResolutionV1Schema = z
  .object({
    kind: z.enum(['category', 'icon', 'tool', 'mcp_tool', 'skill', 'subagent']),
    ref: trimmedString(400),
    status: z.enum([
      'resolved',
      'unresolved',
      'unauthorized',
      'classification_blocked',
      'capability_blocked',
      'requires_catalog_search',
    ]),
    resolved_ref: optionalTrimmedString(400),
    label: optionalTrimmedString(200),
    reason: optionalTrimmedString(1_000),
    path: optionalTrimmedString(500),
  })
  .strict();

const agentBuilderResolutionIssueV1Schema = z
  .object({
    code: trimmedString(200),
    severity: z.enum(['error', 'warning']),
    path: trimmedString(500),
    message: trimmedString(1_000),
    requires_user_action: z.boolean(),
  })
  .strict();

const resolvedAgentDraftPayloadV1Schema = z
  .object({
    draft_key: trimmedString(100),
    name_en: trimmedString(256),
    name_fr: trimmedString(256),
    description_en: trimmedString(AGENT_DESCRIPTION_MAX_LENGTH),
    description_fr: trimmedString(AGENT_DESCRIPTION_MAX_LENGTH),
    instructions: trimmedString(100_000),
    conversation_starters: z.array(trimmedString(64)).max(4),
    conversation_starters_fr: z.array(trimmedString(64)).max(4).default([]),
    dataClassification: eDataClassificationSchema,
    category: trimmedString(200),
    provider: trimmedString(200),
    model: trimmedString(500),
    execute_code: z.boolean(),
    web_search: z.boolean(),
    file_search: z.boolean(),
    artifacts: z.enum(['', 'default', 'shadcnui', 'custom']),
    end_after_tools: z.boolean(),
    hide_sequential_outputs: z.boolean(),
    visualMode: z.enum(['category', 'icon']),
    iconKey: z.string().trim().max(200),
    reasoning_effort: eReasoningEffortSchema.nullable(),
    allow_reasoning_effort_override: z.boolean(),
    model_parameters: z
      .object({
        max_output_tokens: agentBuilderMaxOutputTokensSchema,
        maxOutputTokens: agentBuilderMaxOutputTokensSchema.optional(),
        max_tokens: agentBuilderMaxOutputTokensSchema,
      })
      .strict()
      .superRefine((value, context) => {
        const camelAliasMatches =
          value.maxOutputTokens === undefined || value.max_output_tokens === value.maxOutputTokens;
        if (camelAliasMatches && value.max_output_tokens === value.max_tokens) {
          return;
        }
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Compatible max-token fields must match',
          path: ['maxOutputTokens'],
        });
      }),
    recursion_limit: z.number().int().min(1).max(AGENT_DRAFT_V1_MAX_RECURSION_LIMIT).nullable(),
    support_contact: z
      .object({
        name: trimmedString(200),
        email: z.string().trim().email().max(320),
      })
      .strict()
      .nullable(),
    tools: z.array(trimmedString(500)).max(200),
    tool_options: z.record(trimmedString(500), agentDraftToolOptionsV1Schema),
    skills_enabled: z.boolean(),
    skills: z.array(trimmedString(500)).max(100).nullable(),
    subagents: z
      .object({
        enabled: z.boolean(),
        allowSelf: z.boolean(),
        agent_ids: z.array(trimmedString(500)).max(MAX_SUBAGENTS),
      })
      .strict(),
  })
  .strict();

const resolvedAgentDraftRelationshipV1Schema = z
  .object({
    from_draft_key: trimmedString(100),
    to_kind: z.enum(['draft', 'existing_agent']),
    to_ref: trimmedString(500),
    edge_type: z.enum(['handoff', 'direct', 'subagent', 'chain']),
    description: optionalTrimmedString(1_000),
    prompt: optionalTrimmedString(8_000),
    promptKey: optionalTrimmedString(200),
    excludeResults: z.boolean().optional(),
    order: z.number().int().min(0).max(100).optional(),
  })
  .strict();

export const agentBuilderDraftResolutionResultV1Schema = z
  .object({
    status: z.enum(['resolved', 'blocked']),
    bundle: agentDraftBundleV1Schema,
    resolutions: z
      .array(agentBuilderReferenceResolutionV1Schema)
      .max(AGENT_BUILDER_MAX_RESOLUTION_ENTRIES),
    issues: z.array(agentBuilderResolutionIssueV1Schema).max(AGENT_BUILDER_MAX_RESOLUTION_ENTRIES),
    resolved: z
      .object({
        data_classification: eDataClassificationSchema,
        root_draft_key: trimmedString(100),
        runtime_defaults: z
          .object({
            provider: trimmedString(200),
            model: trimmedString(500),
          })
          .strict(),
        drafts: z.array(resolvedAgentDraftPayloadV1Schema).min(1).max(25),
        relationships: z.array(resolvedAgentDraftRelationshipV1Schema).max(100),
      })
      .strict()
      .nullable(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.status === 'resolved' && value.resolved == null) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Resolved status requires a canonical payload',
        path: ['resolved'],
      });
    }
    if (value.status === 'blocked' && value.resolved != null) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Blocked status cannot include a canonical payload',
        path: ['resolved'],
      });
    }
  });

export const AGENT_DRAFT_V1_EXAMPLE = Object.freeze({
  schema_version: AGENT_DRAFT_V1_VERSION,
  draft_key: 'primary',
  direct: {
    identity: {
      name_en: 'Policy Research Assistant',
      name_fr: 'Assistant de recherche sur les politiques',
      description_en: 'Helps policy teams research and summarize authoritative evidence.',
      description_fr:
        'Aide les equipes de politiques a rechercher et resumer des donnees probantes.',
    },
    instructions: 'Provide cautious, bilingual-aware assistance and cite authoritative sources.',
    conversation_starters: [],
    conversation_starters_fr: [],
    data_classification: DataClassification.unclassified,
    capabilities: {
      execute_code: false,
      web_search: true,
      file_search: false,
      artifacts: 'disabled',
      end_after_tools: false,
      hide_sequential_outputs: false,
    },
    visual_identity: {
      mode: 'category',
      icon_ref: null,
    },
    reasoning: {
      effort: null,
      allow_user_override: true,
    },
    model_parameters: {
      max_output_tokens: null,
    },
    recursion_limit: null,
    support_contact: null,
  },
  catalog: {
    category: null,
    tool_refs: [],
    mcp_tool_refs: [],
    skills: { mode: 'disabled', refs: [] },
    subagents: { enabled: false, allow_self: false, refs: [] },
  },
  transactional: {
    relationship_intent: 'none',
  },
  post_create: {
    knowledge_sources_requested: false,
    file_uploads_requested: false,
    avatar_upload_requested: false,
    visibility_intent: 'private',
    publication_requested: false,
    action_setup_requests: [],
    notes: [],
  },
} satisfies AgentDraftV1);

export type AgentBuilderCatalogReferenceV1 = z.infer<typeof agentBuilderCatalogReferenceV1Schema>;
export type AgentBuilderMCPToolReferenceV1 = z.infer<typeof agentBuilderMCPToolReferenceV1Schema>;
export type AgentDraftRelationshipV1 = z.infer<typeof agentDraftRelationshipV1Schema>;
export type AgentDraftV1 = z.infer<typeof agentDraftV1Schema>;
export type AgentDraftBundleV1 = z.infer<typeof agentDraftBundleV1Schema>;
export type AgentBuilderPlanToolInputV1 = z.infer<typeof agentBuilderPlanToolInputV1Schema>;
export type AgentBuilderClarificationOptionV1 = z.infer<
  typeof agentBuilderClarificationOptionV1Schema
>;
export type AgentBuilderClarificationQuestionV1 = z.infer<
  typeof agentBuilderClarificationQuestionV1Schema
>;
export type AgentBuilderClarificationToolInputV1 = z.infer<
  typeof agentBuilderClarificationToolInputV1Schema
>;
export type AgentBuilderCapabilityManifestV1 = z.infer<
  typeof agentBuilderCapabilityManifestV1Schema
>;
export type AgentBuilderCatalogSearchKindV1 = z.infer<typeof agentBuilderCatalogSearchKindV1Schema>;
export type AgentBuilderCatalogSearchItemV1 = z.infer<typeof agentBuilderCatalogSearchItemV1Schema>;
export type AgentBuilderCatalogSearchResultV1 = z.infer<
  typeof agentBuilderCatalogSearchResultV1Schema
>;
export type AgentBuilderReferenceResolutionV1 = z.infer<
  typeof agentBuilderReferenceResolutionV1Schema
>;
export type AgentBuilderDraftResolutionResultV1 = z.infer<
  typeof agentBuilderDraftResolutionResultV1Schema
>;
export class AgentBuilderClusterResolutionError extends Error {
  constructor(public readonly resolution: AgentBuilderDraftResolutionResultV1) {
    super('Agent team creation requires a refreshed draft resolution');
    this.name = 'AgentBuilderClusterResolutionError';
  }
}
export function getAgentBuilderClusterResolutionError(
  error: unknown,
): AgentBuilderDraftResolutionResultV1 | null {
  if (typeof error !== 'object' || error == null) {
    return null;
  }
  const candidate = error as {
    name?: string;
    resolution?: unknown;
  };
  if (
    candidate.name !== 'AgentBuilderClusterResolutionError' &&
    !(error instanceof AgentBuilderClusterResolutionError)
  ) {
    return null;
  }
  const parsedResolution = agentBuilderDraftResolutionResultV1Schema.safeParse(
    candidate.resolution,
  );
  return parsedResolution.success ? parsedResolution.data : null;
}
export type AgentBuilderManifestParams = {
  dataClassification: DataClassification;
};
export type AgentBuilderCatalogSearchParams = {
  dataClassification: DataClassification;
  kind: AgentBuilderCatalogSearchKindV1;
  q: string;
  limit?: number;
};
export type AgentBuilderResolveRequest = {
  bundle: AgentDraftBundleV1;
};
export type AgentBuilderPostCreateTaskV1 = AgentDraftV1['post_create'] & {
  draft_key: string;
  agent_id: string;
};
export type AgentBuilderClusterCreateResponse = {
  rootAgent: Agent;
  agents: Agent[];
  draftIdByKey: Record<string, string>;
  postCreateTasks: AgentBuilderPostCreateTaskV1[];
};

import {
  MODEL_CATALOGUE_SCHEMA_VERSION,
  MODEL_POLICY_SCHEMA_VERSION,
  deploymentModelCatalogueSchema,
  deploymentModelCatalogueResponseSchema,
  modelCadPricingSchema,
  modelPolicyDraftSaveRequestSchema,
  modelPolicyDraftSchema,
  modelPolicyHistoryResponseSchema,
  modelPolicyPublishRequestSchema,
  modelPolicyPublishedSchema,
  modelPolicyRollbackRequestSchema,
  modelPolicyStateResponseSchema,
} from './model-policy';
import catalogueResponseFixture from './__fixtures__/model-policy-catalogue.response.json';

const catalogueVersion = 'a'.repeat(64);
const timestamp = '2026-08-07T12:00:00.000Z';
const author = { id: 'admin-1', displayName: 'Nova Admin' };
const preset = {
  reasoningEffort: 'low' as const,
  verbosity: 'medium' as const,
  allowUserReasoningOverride: true,
  onUnavailable: 'fail_closed' as const,
};
const assignment = { modelId: 'azure-openai:gpt-5.6-terra', preset };
const assignments = {
  chat_default: assignment,
  work_default: assignment,
  title_generation: assignment,
  memory_agent: assignment,
  protected_b_default_agent: assignment,
  protected_b_source_analysis: assignment,
  protected_b_knowledge_base: assignment,
  deep_research: assignment,
  agent_translation: assignment,
  agent_builder_describe: assignment,
  agent_builder_runtime: assignment,
};

const establishedAssignments = (({
  agent_builder_describe: _builder,
  agent_builder_runtime: _runtime,
  ...rest
}) => rest)(assignments);

describe('deploymentModelCatalogueSchema', () => {
  it('accepts the cross-repository HTTP response fixture', () => {
    expect(deploymentModelCatalogueResponseSchema.safeParse(catalogueResponseFixture).success).toBe(
      true,
    );
  });

  it('accepts a bounded sanitized catalogue', () => {
    const result = deploymentModelCatalogueSchema.safeParse({
      schemaVersion: MODEL_CATALOGUE_SCHEMA_VERSION,
      catalogueVersion,
      generatedAt: timestamp,
      models: [
        {
          id: assignment.modelId,
          label: 'GPT-5.6 Terra',
          provider: 'azure',
          endpoint: 'azureOpenAI',
          model: 'gpt-5.6-terra',
          availability: 'available',
          capabilities: {
            classifications: ['unclassified', 'protected_b'],
            reasoningEfforts: ['low', 'medium', 'high'],
            verbosityLevels: ['low', 'medium', 'high'],
            supportsTools: true,
            supportsVision: true,
            supportsCodeInterpreter: true,
            supportsWebSearch: true,
            supportsDeepResearch: true,
          },
        },
      ],
      fallbackAssignments: assignments,
    });

    expect(result.success).toBe(true);
  });

  it('accepts existing catalogues without transitional Agent Builder assignments', () => {
    const result = deploymentModelCatalogueSchema.safeParse({
      schemaVersion: MODEL_CATALOGUE_SCHEMA_VERSION,
      catalogueVersion,
      generatedAt: timestamp,
      models: [catalogueResponseFixture.catalogue.models[0]],
      fallbackAssignments: establishedAssignments,
    });

    expect(result.success).toBe(true);
  });

  it('rejects unresolved secrets and deployment credentials', () => {
    const result = deploymentModelCatalogueSchema.safeParse({
      schemaVersion: MODEL_CATALOGUE_SCHEMA_VERSION,
      catalogueVersion,
      generatedAt: timestamp,
      models: [
        {
          id: assignment.modelId,
          label: 'GPT-5.6 Terra',
          provider: 'azure',
          endpoint: 'azureOpenAI',
          model: 'gpt-5.6-terra',
          availability: 'available',
          apiKey: '${AZURE_OPENAI_API_KEY}',
          capabilities: { classifications: ['unclassified'] },
        },
      ],
      fallbackAssignments: assignments,
    });

    expect(result.success).toBe(false);
  });

  it('rejects an empty deployment catalogue', () => {
    const result = deploymentModelCatalogueSchema.safeParse({
      schemaVersion: MODEL_CATALOGUE_SCHEMA_VERSION,
      catalogueVersion,
      generatedAt: timestamp,
      models: [],
      fallbackAssignments: assignments,
    });

    expect(result.success).toBe(false);
  });
});

describe('model policy schemas', () => {
  const commonPolicy = {
    schemaVersion: MODEL_POLICY_SCHEMA_VERSION,
    scope: { kind: 'global' as const, key: 'global' as const },
    version: 1,
    catalogueVersion,
    changeSummary: 'Initial GPT-5.6 policy',
    createdBy: author,
    createdAt: timestamp,
    updatedBy: author,
    updatedAt: timestamp,
    billing: [
      {
        modelId: assignment.modelId,
        ptuBacked: false,
        pricing: {
          inputCadPerMillion: 2.5,
          outputCadPerMillion: 10,
          cachedInputCadPerMillion: 0.25,
        },
      },
    ],
  };

  it('allows incomplete assignments while a policy is a draft', () => {
    const result = modelPolicyDraftSchema.safeParse({
      ...commonPolicy,
      status: 'draft',
      assignments: { chat_default: assignment },
    });

    expect(result.success).toBe(true);
  });

  it('requires every registered assignment before publication', () => {
    const result = modelPolicyPublishedSchema.safeParse({
      ...commonPolicy,
      status: 'published',
      assignments: { chat_default: assignment },
      publishedBy: author,
      publishedAt: timestamp,
    });

    expect(result.success).toBe(false);
  });

  it('accepts direct CAD pricing and immutable publication metadata', () => {
    const result = modelPolicyPublishedSchema.safeParse({
      ...commonPolicy,
      status: 'published',
      assignments,
      publishedBy: author,
      publishedAt: timestamp,
    });

    expect(result.success).toBe(true);
  });

  it('requires optimistic concurrency fields together when updating a draft', () => {
    const draft = {
      catalogueVersion,
      changeSummary: 'Update policy',
      assignments,
      billing: commonPolicy.billing,
    };

    expect(modelPolicyDraftSaveRequestSchema.safeParse(draft).success).toBe(true);
    expect(
      modelPolicyDraftSaveRequestSchema.safeParse({ ...draft, expectedVersion: 1 }).success,
    ).toBe(false);
    expect(
      modelPolicyDraftSaveRequestSchema.safeParse({
        ...draft,
        expectedVersion: 1,
        expectedUpdatedAt: timestamp,
      }).success,
    ).toBe(true);
  });

  it('accepts bounded lifecycle request and response contracts', () => {
    const published = {
      ...commonPolicy,
      status: 'published' as const,
      assignments,
      publishedBy: author,
      publishedAt: timestamp,
    };

    expect(
      modelPolicyPublishRequestSchema.safeParse({
        expectedVersion: 1,
        expectedUpdatedAt: timestamp,
      }).success,
    ).toBe(true);
    expect(
      modelPolicyRollbackRequestSchema.safeParse({
        targetVersion: 1,
        expectedPublishedVersion: 2,
        changeSummary: 'Restore the previous policy',
      }).success,
    ).toBe(true);
    expect(modelPolicyStateResponseSchema.safeParse({ draft: null, published }).success).toBe(true);
    expect(modelPolicyHistoryResponseSchema.safeParse({ policies: [published] }).success).toBe(
      true,
    );
  });
});

describe('modelCadPricingSchema cache-write rate', () => {
  const basePricing = { inputCadPerMillion: 6.94, outputCadPerMillion: 55.52 };

  it('accepts a cache-write rate distinct from the input rate', () => {
    const result = modelCadPricingSchema.safeParse({
      ...basePricing,
      cachedInputCadPerMillion: 0.69,
      cacheWriteCadPerMillion: 8.67,
    });

    expect(result.success).toBe(true);
    expect(result.success && result.data.cacheWriteCadPerMillion).toBe(8.67);
  });

  it('leaves the cache-write rate undefined when omitted, so callers fall back to input', () => {
    const result = modelCadPricingSchema.safeParse(basePricing);

    expect(result.success).toBe(true);
    expect(result.success && result.data.cacheWriteCadPerMillion).toBeUndefined();
  });

  it('rejects a negative cache-write rate and unknown pricing keys', () => {
    expect(
      modelCadPricingSchema.safeParse({ ...basePricing, cacheWriteCadPerMillion: -1 }).success,
    ).toBe(false);
    expect(
      modelCadPricingSchema.safeParse({ ...basePricing, cacheWriteCadPerMillions: 8.67 }).success,
    ).toBe(false);
  });
});

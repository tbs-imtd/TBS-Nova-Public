import {
  MODEL_CATALOGUE_SCHEMA_VERSION,
  MODEL_ASSIGNMENT_KEYS,
  MODEL_POLICY_SCHEMA_VERSION,
  PROTECTED_B_MODEL_ASSIGNMENT_KEYS,
} from 'librechat-data-provider';
import type {
  DeploymentModelCatalogue,
  ModelAssignment,
  ModelPolicyPublished,
} from 'librechat-data-provider';
import {
  InvalidModelCatalogueError,
  resolveEffectiveModelAssignment,
  resolveEffectiveModelPolicy,
  validateModelPolicyDraft,
  validatePublishedModelPolicy,
} from './resolve';

const catalogueVersion = 'a'.repeat(64);
const timestamp = '2026-08-07T12:00:00.000Z';
const author = { id: 'admin-1', displayName: 'Nova Admin' };
const terraAssignment: ModelAssignment = {
  modelId: 'azure-openai:gpt-5.6-terra',
  preset: {
    reasoningEffort: 'medium',
    verbosity: 'medium',
    allowUserReasoningOverride: true,
    onUnavailable: 'fail_closed',
  },
};
const ptuAssignment: ModelAssignment = {
  modelId: 'azure-openai:gpt-5.1-ptu',
  preset: {
    reasoningEffort: 'low',
    verbosity: 'low',
    allowUserReasoningOverride: false,
    onUnavailable: 'fail_closed',
  },
};
const createAssignments = () => ({
  chat_default: terraAssignment,
  work_default: terraAssignment,
  title_generation: ptuAssignment,
  memory_agent: ptuAssignment,
  protected_b_default_agent: ptuAssignment,
  protected_b_source_analysis: ptuAssignment,
  protected_b_knowledge_base: ptuAssignment,
  deep_research: terraAssignment,
  agent_translation: terraAssignment,
  agent_builder_describe: terraAssignment,
  agent_builder_runtime: terraAssignment,
});

const createCatalogue = (): DeploymentModelCatalogue => ({
  schemaVersion: MODEL_CATALOGUE_SCHEMA_VERSION,
  catalogueVersion,
  generatedAt: timestamp,
  models: [
    {
      id: terraAssignment.modelId,
      label: 'GPT-5.6 Terra',
      provider: 'azure',
      endpoint: 'azureOpenAI',
      model: 'gpt-5.6-terra',
      availability: 'available',
      capabilities: {
        classifications: ['unclassified'],
        reasoningEfforts: ['low', 'medium', 'high'],
        verbosityLevels: ['low', 'medium', 'high'],
        supportsTools: true,
        supportsVision: true,
        supportsCodeInterpreter: true,
        supportsWebSearch: true,
        supportsDeepResearch: true,
      },
    },
    {
      id: ptuAssignment.modelId,
      label: 'GPT-5.1 PTU',
      provider: 'azure',
      endpoint: 'azureOpenAI',
      model: 'gpt-5.1',
      availability: 'available',
      capabilities: {
        classifications: ['protected_b'],
        reasoningEfforts: ['low', 'medium', 'high'],
        verbosityLevels: ['low', 'medium', 'high'],
        supportsTools: true,
        supportsVision: true,
        supportsCodeInterpreter: true,
        supportsWebSearch: false,
        supportsDeepResearch: false,
      },
    },
  ],
  fallbackAssignments: createAssignments(),
});

const createPolicy = (): ModelPolicyPublished => ({
  schemaVersion: MODEL_POLICY_SCHEMA_VERSION,
  scope: { kind: 'global', key: 'global' },
  version: 3,
  catalogueVersion,
  status: 'published',
  changeSummary: 'Use GPT-5.6 Terra with GPT-5.1 PTU for protected workloads',
  createdBy: author,
  createdAt: timestamp,
  updatedBy: author,
  updatedAt: timestamp,
  publishedBy: author,
  publishedAt: timestamp,
  assignments: createAssignments(),
  billing: [
    {
      modelId: terraAssignment.modelId,
      ptuBacked: false,
      pricing: {
        inputCadPerMillion: 2.5,
        outputCadPerMillion: 10,
        cachedInputCadPerMillion: 0.25,
      },
    },
    {
      modelId: ptuAssignment.modelId,
      ptuBacked: true,
      pricing: {
        inputCadPerMillion: 0,
        outputCadPerMillion: 0,
        cachedInputCadPerMillion: 0,
      },
    },
  ],
});

describe('resolveEffectiveModelPolicy', () => {
  it('rejects more than one PTU-backed model', () => {
    const policy = createPolicy();
    policy.billing[0].ptuBacked = true;

    expect(validatePublishedModelPolicy(createCatalogue(), policy)).toMatchObject({
      valid: false,
      issues: [
        expect.objectContaining({
          code: 'multiple_ptu_models',
          path: ['billing', 1, 'ptuBacked'],
        }),
      ],
    });
  });

  it('rejects a Deep Research assignment without model support', () => {
    const policy = createPolicy();
    policy.assignments.deep_research = ptuAssignment;

    expect(validatePublishedModelPolicy(createCatalogue(), policy)).toMatchObject({
      valid: false,
      issues: [
        expect.objectContaining({
          code: 'deep_research_model_required',
          assignmentKey: 'deep_research',
        }),
      ],
    });
  });

  it('reports every missing assignment while validating an incomplete draft', () => {
    const result = validateModelPolicyDraft(createCatalogue(), {
      catalogueVersion,
      assignments: { chat_default: terraAssignment },
      billing: [],
    });

    expect(result.valid).toBe(false);
    expect(result.issues.filter((issue) => issue.code === 'missing_assignment')).toHaveLength(10);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'missing_model_pricing',
          modelId: terraAssignment.modelId,
        }),
      ]),
    );
  });

  it('preserves catalogue fallbacks when no policy has been published', () => {
    const result = resolveEffectiveModelPolicy({ catalogue: createCatalogue() });

    expect(result.source).toBe('catalogue_fallback');
    expect(result.assignments).toEqual(createAssignments());
    expect(result.policyVersion).toBeNull();
    expect(result.billing).toEqual([]);
  });

  it('resolves a valid published policy and forces PTU user credits to zero', () => {
    const result = resolveEffectiveModelPolicy({
      catalogue: createCatalogue(),
      policy: createPolicy(),
    });

    expect(result.source).toBe('published');
    expect(result.policyVersion).toBe(3);
    expect(result.billing).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          modelId: ptuAssignment.modelId,
          userCreditMode: 'zero',
          userCreditMultiplier: 0,
        }),
        expect.objectContaining({
          modelId: terraAssignment.modelId,
          userCreditMode: 'cad_cost',
          userCreditMultiplier: 1,
        }),
      ]),
    );
  });

  it('requires direct pricing for every available catalogue model, even when unassigned', () => {
    const catalogue = createCatalogue();
    catalogue.models.push({
      ...catalogue.models[0],
      id: 'azure-openai:gpt-5.6-luna',
      label: 'GPT-5.6 Luna',
      model: 'gpt-5.6-luna',
    });

    const result = validatePublishedModelPolicy(catalogue, createPolicy());

    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: 'missing_model_pricing',
        modelId: 'azure-openai:gpt-5.6-luna',
      }),
    );
  });

  it('resolves a purpose to its approved deployment entry and preset', () => {
    const catalogue = createCatalogue();
    const effectivePolicy = resolveEffectiveModelPolicy({ catalogue, policy: createPolicy() });

    expect(
      resolveEffectiveModelAssignment({
        catalogue,
        effectivePolicy,
        assignmentKey: 'title_generation',
      }),
    ).toEqual({
      assignmentKey: 'title_generation',
      assignment: ptuAssignment,
      model: catalogue.models[1],
      source: 'published',
      policyVersion: 3,
    });
  });

  it('retains approved assignments and prices when the catalogue version changes', () => {
    const policy = { ...createPolicy(), catalogueVersion: 'b'.repeat(64) };
    const result = resolveEffectiveModelPolicy({ catalogue: createCatalogue(), policy });

    expect(result.source).toBe('published');
    expect(result.assignments).toEqual(policy.assignments);
    expect(result.billing).toHaveLength(2);
    expect(result.validation.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'catalogue_version_mismatch' })]),
    );
  });

  it('rejects unsupported reasoning levels', () => {
    const policy = createPolicy();
    policy.assignments.chat_default = {
      ...terraAssignment,
      preset: { ...terraAssignment.preset, reasoningEffort: 'xhigh' },
    };

    const result = validatePublishedModelPolicy(createCatalogue(), policy);

    expect(result.valid).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'unsupported_reasoning_effort',
          assignmentKey: 'chat_default',
        }),
      ]),
    );
  });

  it('accepts disabled reasoning even when the model does not advertise it', () => {
    const policy = createPolicy();
    policy.assignments.chat_default = {
      ...terraAssignment,
      preset: { ...terraAssignment.preset, reasoningEffort: 'none' },
    };

    const result = validatePublishedModelPolicy(createCatalogue(), policy);

    expect(result.issues).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'unsupported_reasoning_effort',
          assignmentKey: 'chat_default',
        }),
      ]),
    );
  });

  it.each(MODEL_ASSIGNMENT_KEYS)('rejects a dangling %s assignment', (assignmentKey) => {
    const policy = createPolicy();
    const assignments: Record<string, ModelAssignment> = policy.assignments;
    assignments[assignmentKey] = {
      ...(policy.assignments[assignmentKey] ?? terraAssignment),
      modelId: 'azure-openai:not-approved',
    };

    const result = validatePublishedModelPolicy(createCatalogue(), policy);

    expect(result.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'unknown_model', assignmentKey })]),
    );
  });

  it('rejects an unclassified-only model for every assignment that can process Protected B', () => {
    const policy = createPolicy();
    for (const assignmentKey of PROTECTED_B_MODEL_ASSIGNMENT_KEYS) {
      policy.assignments[assignmentKey] = terraAssignment;
    }

    const result = validatePublishedModelPolicy(createCatalogue(), policy);

    expect(
      result.issues.filter((issue) => issue.code === 'protected_b_model_required'),
    ).toHaveLength(PROTECTED_B_MODEL_ASSIGNMENT_KEYS.length);
  });

  it('fails closed when a catalogue fallback weakens Protected B constraints', () => {
    const catalogue = createCatalogue();
    catalogue.fallbackAssignments.protected_b_default_agent = terraAssignment;
    const assignmentKey = 'protected_b_default_agent';

    const effectivePolicy = resolveEffectiveModelPolicy({ catalogue });
    expect(() =>
      resolveEffectiveModelAssignment({ catalogue, effectivePolicy, assignmentKey: assignmentKey }),
    ).toThrow(InvalidModelCatalogueError);
  });

  it.each(['title_generation', 'memory_agent'] as const)(
    'fails closed when the %s fallback cannot process Protected B',
    (assignmentKey) => {
      const catalogue = createCatalogue();
      catalogue.fallbackAssignments[assignmentKey] = terraAssignment;

      const effectivePolicy = resolveEffectiveModelPolicy({ catalogue });
      expect(() =>
        resolveEffectiveModelAssignment({
          catalogue,
          effectivePolicy,
          assignmentKey: assignmentKey,
        }),
      ).toThrow(InvalidModelCatalogueError);
    },
  );
});

describe('partial runtime model policy', () => {
  it.each(['removed', 'unavailable', 'unpriced', 'duplicate_price'])(
    'keeps healthy assignments usable when another model is %s',
    (failure) => {
      const catalogue = createCatalogue();
      const policy = createPolicy();
      if (failure === 'removed') catalogue.models.pop();
      if (failure === 'unavailable') catalogue.models[1].availability = 'unavailable';
      if (failure === 'unpriced') policy.billing.pop();
      if (failure === 'duplicate_price') policy.billing.push({ ...policy.billing[1] });
      const effectivePolicy = resolveEffectiveModelPolicy({ catalogue, policy });
      expect(effectivePolicy.source).toBe('published');
      expect(
        resolveEffectiveModelAssignment({
          catalogue,
          effectivePolicy,
          assignmentKey: 'chat_default',
        }).model.id,
      ).toBe(terraAssignment.modelId);
      expect(() =>
        resolveEffectiveModelAssignment({
          catalogue,
          effectivePolicy,
          assignmentKey: 'title_generation',
        }),
      ).toThrow(InvalidModelCatalogueError);
      expect(effectivePolicy.billing.map((entry) => entry.modelId)).toEqual([
        terraAssignment.modelId,
      ]);
    },
  );

  it('isolates an incompatible preset without weakening Protected B checks', () => {
    const catalogue = createCatalogue();
    const policy = createPolicy();
    policy.assignments.chat_default = {
      ...terraAssignment,
      preset: { ...terraAssignment.preset, reasoningEffort: 'xhigh' },
    };
    policy.assignments.protected_b_default_agent = terraAssignment;
    const effectivePolicy = resolveEffectiveModelPolicy({ catalogue, policy });
    for (const assignmentKey of ['chat_default', 'protected_b_default_agent'] as const) {
      expect(() =>
        resolveEffectiveModelAssignment({ catalogue, effectivePolicy, assignmentKey }),
      ).toThrow(InvalidModelCatalogueError);
    }
    expect(
      resolveEffectiveModelAssignment({ catalogue, effectivePolicy, assignmentKey: 'work_default' })
        .model.id,
    ).toBe(terraAssignment.modelId);
  });
});

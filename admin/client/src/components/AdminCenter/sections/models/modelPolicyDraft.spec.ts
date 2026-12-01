import { MODEL_ASSIGNMENT_KEYS } from 'librechat-data-provider';
import type {
  DeploymentModelCatalogue,
  ModelAssignment,
  ModelPolicyAssignments,
  ModelPolicyStateResponse,
} from 'librechat-data-provider';
import {
  buildBillingPayload,
  createDraftSaveRequest,
  createEditableModelPolicyDraft,
  createModelCostPreview,
  createValidationRequest,
  updatePricing,
} from './modelPolicyDraft';

const catalogueVersion = 'a'.repeat(64);
const assignment: ModelAssignment = {
  modelId: 'gpt-5.6-terra',
  preset: {
    reasoningEffort: 'medium',
    verbosity: 'auto',
    allowUserReasoningOverride: true,
    onUnavailable: 'fail_closed',
  },
};
const assignments = Object.fromEntries(
  MODEL_ASSIGNMENT_KEYS.map((key) => [key, assignment]),
) as ModelPolicyAssignments;
const catalogue: DeploymentModelCatalogue = {
  schemaVersion: 1,
  catalogueVersion,
  generatedAt: '2026-08-07T16:00:00.000Z',
  models: [
    {
      id: 'gpt-5.6-terra',
      label: 'GPT-5.6 Terra',
      provider: 'azureOpenAI',
      endpoint: 'unclassified',
      model: 'gpt-5.6-terra',
      availability: 'available',
      capabilities: {
        classifications: ['unclassified'],
        reasoningEfforts: ['auto', 'medium'],
        verbosityLevels: ['auto'],
        supportsTools: true,
        supportsVision: true,
        supportsCodeInterpreter: true,
        supportsWebSearch: true,
        supportsDeepResearch: false,
      },
    },
  ],
  fallbackAssignments: assignments,
};
const emptyState: ModelPolicyStateResponse = { draft: null, published: null };

describe('model policy draft helpers', () => {
  it('starts from catalogue fallbacks without inventing prices', () => {
    const draft = createEditableModelPolicyDraft(catalogue, emptyState);

    expect(draft.assignments).toEqual(assignments);
    expect(draft.catalogueVersion).toBe(catalogueVersion);
    expect(draft.pricingByModelId['gpt-5.6-terra']).toEqual({
      inputCadPerMillion: '',
      outputCadPerMillion: '',
      cachedInputCadPerMillion: '',
      cacheWriteCadPerMillion: '',
      ptuBacked: false,
    });
    expect(createValidationRequest(draft).payload.billing).toEqual([]);
  });

  it('rejects partial and invalid pricing instead of converting it to zero', () => {
    const draft = createEditableModelPolicyDraft(catalogue, emptyState);
    const partial = updatePricing(draft, 'gpt-5.6-terra', {
      inputCadPerMillion: '2.50',
      outputCadPerMillion: '',
    });

    expect(buildBillingPayload(partial.pricingByModelId)).toEqual({
      billing: [],
      incompleteModelIds: ['gpt-5.6-terra'],
    });
  });

  it('serializes direct CAD prices and PTU status exactly', () => {
    const draft = createEditableModelPolicyDraft(catalogue, emptyState);
    const complete = updatePricing(draft, 'gpt-5.6-terra', {
      inputCadPerMillion: '2.50',
      outputCadPerMillion: '15',
      cachedInputCadPerMillion: '0.25',
      ptuBacked: true,
    });

    expect(buildBillingPayload(complete.pricingByModelId)).toEqual({
      billing: [
        {
          modelId: 'gpt-5.6-terra',
          ptuBacked: true,
          pricing: {
            inputCadPerMillion: 2.5,
            outputCadPerMillion: 15,
            cachedInputCadPerMillion: 0.25,
          },
        },
      ],
      incompleteModelIds: [],
    });
  });

  it('includes optimistic concurrency fields only for a server draft', () => {
    const initial = createEditableModelPolicyDraft(catalogue, emptyState);
    const initialRequest = createDraftSaveRequest({
      ...initial,
      changeSummary: 'Initial policy',
    });
    expect(initialRequest.payload).not.toHaveProperty('expectedVersion');
    expect(initialRequest.payload).not.toHaveProperty('expectedUpdatedAt');

    const existingRequest = createDraftSaveRequest({
      ...initial,
      changeSummary: 'Update policy',
      expectedVersion: 2,
      expectedUpdatedAt: '2026-08-07T16:15:00.000Z',
    });
    expect(existingRequest.payload).toMatchObject({
      expectedVersion: 2,
      expectedUpdatedAt: '2026-08-07T16:15:00.000Z',
    });
  });

  it('keeps only the most recently selected PTU model active', () => {
    const secondModel = 'gpt-5.1';
    const draft = {
      ...createEditableModelPolicyDraft(catalogue, emptyState),
      pricingByModelId: {
        'gpt-5.6-terra': {
          inputCadPerMillion: '2.50',
          outputCadPerMillion: '15',
          cachedInputCadPerMillion: '',
          cacheWriteCadPerMillion: '',
          ptuBacked: true,
        },
        [secondModel]: {
          inputCadPerMillion: '1.50',
          outputCadPerMillion: '12',
          cachedInputCadPerMillion: '',
          cacheWriteCadPerMillion: '',
          ptuBacked: false,
        },
      },
    };

    const updated = updatePricing(draft, secondModel, { ptuBacked: true });

    expect(updated.pricingByModelId['gpt-5.6-terra'].ptuBacked).toBe(false);
    expect(updated.pricingByModelId[secondModel].ptuBacked).toBe(true);
  });

  it('previews the direct CAD and credit cost for representative non-PTU usage', () => {
    expect(
      createModelCostPreview({
        inputCadPerMillion: '2.50',
        outputCadPerMillion: '15',
        cachedInputCadPerMillion: '0.25',
        cacheWriteCadPerMillion: '',
        ptuBacked: false,
      }),
    ).toEqual({ estimatedCadCost: 0.4, userCredits: 400_000 });
  });

  it('previews zero user credits for the same rates while the model is PTU-backed', () => {
    expect(
      createModelCostPreview({
        inputCadPerMillion: '2.50',
        outputCadPerMillion: '15',
        cachedInputCadPerMillion: '0.25',
        cacheWriteCadPerMillion: '',
        ptuBacked: true,
      }),
    ).toEqual({ estimatedCadCost: 0, userCredits: 0 });
  });
  it('serializes a distinct cache-write rate alongside the other CAD rates', () => {
    const draft = createEditableModelPolicyDraft(catalogue, emptyState);
    const complete = updatePricing(draft, 'gpt-5.6-terra', {
      inputCadPerMillion: '6.94',
      outputCadPerMillion: '55.52',
      cachedInputCadPerMillion: '0.69',
      cacheWriteCadPerMillion: '8.67',
    });

    expect(buildBillingPayload(complete.pricingByModelId).billing).toEqual([
      {
        modelId: 'gpt-5.6-terra',
        ptuBacked: false,
        pricing: {
          inputCadPerMillion: 6.94,
          outputCadPerMillion: 55.52,
          cachedInputCadPerMillion: 0.69,
          cacheWriteCadPerMillion: 8.67,
        },
      },
    ]);
  });

  it('omits a blank cache-write rate so the server falls back to the input rate', () => {
    const draft = createEditableModelPolicyDraft(catalogue, emptyState);
    const complete = updatePricing(draft, 'gpt-5.6-terra', {
      inputCadPerMillion: '2.78',
      outputCadPerMillion: '22.21',
      cacheWriteCadPerMillion: '',
    });

    const [entry] = buildBillingPayload(complete.pricingByModelId).billing;
    expect(entry.pricing).not.toHaveProperty('cacheWriteCadPerMillion');
  });

  it('rejects an unparseable cache-write rate instead of dropping it', () => {
    const draft = createEditableModelPolicyDraft(catalogue, emptyState);
    const invalid = updatePricing(draft, 'gpt-5.6-terra', {
      inputCadPerMillion: '2.78',
      outputCadPerMillion: '22.21',
      cacheWriteCadPerMillion: 'free',
    });

    expect(buildBillingPayload(invalid.pricingByModelId)).toEqual({
      billing: [],
      incompleteModelIds: ['gpt-5.6-terra'],
    });
  });

  it('round-trips a published cache-write rate back into the editable draft', () => {
    const published = createEditableModelPolicyDraft(catalogue, {
      draft: null,
      published: {
        billing: [
          {
            modelId: 'gpt-5.6-terra',
            ptuBacked: false,
            pricing: {
              inputCadPerMillion: 2.78,
              outputCadPerMillion: 22.21,
              cacheWriteCadPerMillion: 3.47,
            },
          },
        ],
      },
    } as unknown as ModelPolicyStateResponse);

    expect(published.pricingByModelId['gpt-5.6-terra']).toMatchObject({
      cachedInputCadPerMillion: '',
      cacheWriteCadPerMillion: '3.47',
    });
  });
});

import type {
  DeploymentModelCatalogue,
  ModelAssignmentKey,
  ModelBillingPolicyEntry,
  ModelPolicyDraftAssignments,
  ModelPolicyDraftSaveRequest,
  ModelPolicyStateResponse,
  ModelPolicyValidationRequest,
} from 'librechat-data-provider';

export interface ModelPricingDraft {
  inputCadPerMillion: string;
  outputCadPerMillion: string;
  cachedInputCadPerMillion: string;
  cacheWriteCadPerMillion: string;
  ptuBacked: boolean;
}

export interface EditableModelPolicyDraft {
  catalogueVersion: string;
  changeSummary: string;
  assignments: ModelPolicyDraftAssignments;
  pricingByModelId: Record<string, ModelPricingDraft>;
  expectedVersion?: number;
  expectedUpdatedAt?: string;
}

export interface PolicyPayloadResult {
  billing: ModelBillingPolicyEntry[];
  incompleteModelIds: string[];
}

export interface ModelCostPreview {
  estimatedCadCost: number;
  userCredits: number;
}

const PREVIEW_INPUT_TOKENS = 100_000;
const PREVIEW_OUTPUT_TOKENS = 10_000;
const TOKENS_PER_MILLION = 1_000_000;
const CREDITS_PER_CAD = 1_000_000;

const emptyPricing = (): ModelPricingDraft => ({
  inputCadPerMillion: '',
  outputCadPerMillion: '',
  cachedInputCadPerMillion: '',
  cacheWriteCadPerMillion: '',
  ptuBacked: false,
});

const toPricingDraft = (entry: ModelBillingPolicyEntry): ModelPricingDraft => ({
  inputCadPerMillion: String(entry.pricing.inputCadPerMillion),
  outputCadPerMillion: String(entry.pricing.outputCadPerMillion),
  cachedInputCadPerMillion:
    entry.pricing.cachedInputCadPerMillion == null
      ? ''
      : String(entry.pricing.cachedInputCadPerMillion),
  cacheWriteCadPerMillion:
    entry.pricing.cacheWriteCadPerMillion == null
      ? ''
      : String(entry.pricing.cacheWriteCadPerMillion),
  ptuBacked: entry.ptuBacked,
});

export const createEditableModelPolicyDraft = (
  catalogue: DeploymentModelCatalogue,
  state: ModelPolicyStateResponse,
): EditableModelPolicyDraft => {
  const sourcePolicy = state.draft ?? state.published;
  const pricingByModelId = catalogue.models.reduce<Record<string, ModelPricingDraft>>(
    (result, model) => {
      result[model.id] = emptyPricing();
      return result;
    },
    {},
  );

  for (const entry of sourcePolicy?.billing ?? []) {
    pricingByModelId[entry.modelId] = toPricingDraft(entry);
  }

  return {
    catalogueVersion: sourcePolicy?.catalogueVersion ?? catalogue.catalogueVersion,
    changeSummary: state.draft?.changeSummary ?? '',
    assignments: {
      ...catalogue.fallbackAssignments,
      ...state.published?.assignments,
      ...state.draft?.assignments,
    },
    pricingByModelId,
    ...(state.draft
      ? { expectedVersion: state.draft.version, expectedUpdatedAt: state.draft.updatedAt }
      : {}),
  };
};

const parseRate = (value: string) => {
  if (value.trim() === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

export const createModelCostPreview = (pricing: ModelPricingDraft): ModelCostPreview | null => {
  const inputCadPerMillion = parseRate(pricing.inputCadPerMillion);
  const outputCadPerMillion = parseRate(pricing.outputCadPerMillion);
  if (inputCadPerMillion == null || outputCadPerMillion == null) {
    return null;
  }

  if (pricing.ptuBacked) {
    return { estimatedCadCost: 0, userCredits: 0 };
  }

  const estimatedCadCost =
    (inputCadPerMillion * PREVIEW_INPUT_TOKENS + outputCadPerMillion * PREVIEW_OUTPUT_TOKENS) /
    TOKENS_PER_MILLION;
  return { estimatedCadCost, userCredits: estimatedCadCost * CREDITS_PER_CAD };
};

export const buildBillingPayload = (
  pricingByModelId: Record<string, ModelPricingDraft>,
): PolicyPayloadResult => {
  const billing: ModelBillingPolicyEntry[] = [];
  const incompleteModelIds: string[] = [];

  for (const [modelId, draft] of Object.entries(pricingByModelId)) {
    const hasValues =
      draft.ptuBacked ||
      draft.inputCadPerMillion.trim() !== '' ||
      draft.outputCadPerMillion.trim() !== '' ||
      draft.cachedInputCadPerMillion.trim() !== '' ||
      draft.cacheWriteCadPerMillion.trim() !== '';
    if (!hasValues) {
      continue;
    }

    const inputCadPerMillion = parseRate(draft.inputCadPerMillion);
    const outputCadPerMillion = parseRate(draft.outputCadPerMillion);
    const cachedInputCadPerMillion = parseRate(draft.cachedInputCadPerMillion);
    const cacheWriteCadPerMillion = parseRate(draft.cacheWriteCadPerMillion);
    if (
      inputCadPerMillion == null ||
      outputCadPerMillion == null ||
      (draft.cachedInputCadPerMillion.trim() !== '' && cachedInputCadPerMillion == null) ||
      (draft.cacheWriteCadPerMillion.trim() !== '' && cacheWriteCadPerMillion == null)
    ) {
      incompleteModelIds.push(modelId);
      continue;
    }

    billing.push({
      modelId,
      ptuBacked: draft.ptuBacked,
      pricing: {
        inputCadPerMillion,
        outputCadPerMillion,
        ...(cachedInputCadPerMillion == null ? {} : { cachedInputCadPerMillion }),
        ...(cacheWriteCadPerMillion == null ? {} : { cacheWriteCadPerMillion }),
      },
    });
  }

  return { billing, incompleteModelIds };
};

export const createValidationRequest = (
  draft: EditableModelPolicyDraft,
): { payload: ModelPolicyValidationRequest; incompleteModelIds: string[] } => {
  const { billing, incompleteModelIds } = buildBillingPayload(draft.pricingByModelId);
  return {
    payload: { catalogueVersion: draft.catalogueVersion, assignments: draft.assignments, billing },
    incompleteModelIds,
  };
};

export const createDraftSaveRequest = (
  draft: EditableModelPolicyDraft,
): { payload: ModelPolicyDraftSaveRequest; incompleteModelIds: string[] } => {
  const { payload, incompleteModelIds } = createValidationRequest(draft);
  return {
    payload: {
      ...payload,
      changeSummary: draft.changeSummary.trim(),
      ...(draft.expectedVersion == null || draft.expectedUpdatedAt == null
        ? {}
        : {
            expectedVersion: draft.expectedVersion,
            expectedUpdatedAt: draft.expectedUpdatedAt,
          }),
    },
    incompleteModelIds,
  };
};

export const updateAssignment = (
  draft: EditableModelPolicyDraft,
  assignmentKey: ModelAssignmentKey,
  update: NonNullable<ModelPolicyDraftAssignments[ModelAssignmentKey]>,
): EditableModelPolicyDraft => ({
  ...draft,
  assignments: { ...draft.assignments, [assignmentKey]: update },
});

export const updatePricing = (
  draft: EditableModelPolicyDraft,
  modelId: string,
  update: Partial<ModelPricingDraft>,
): EditableModelPolicyDraft => {
  const pricingByModelId =
    update.ptuBacked === true
      ? Object.fromEntries(
          Object.entries(draft.pricingByModelId).map(([id, pricing]) => [
            id,
            id === modelId ? pricing : { ...pricing, ptuBacked: false },
          ]),
        )
      : draft.pricingByModelId;

  return {
    ...draft,
    pricingByModelId: {
      ...pricingByModelId,
      [modelId]: { ...(pricingByModelId[modelId] ?? emptyPricing()), ...update },
    },
  };
};

import { MODEL_ASSIGNMENT_KEYS, PROTECTED_B_MODEL_ASSIGNMENT_KEYS } from 'librechat-data-provider';
import type {
  DeploymentModelCatalogue,
  DeploymentModelCatalogueEntry,
  ModelAssignment,
  ModelAssignmentKey,
  ModelBillingPolicyEntry,
  ModelPolicy,
  ModelPolicyValidationRequest,
  ModelPolicyAssignments,
  ModelPolicyPublished,
  ModelPolicyValidationIssue,
  ModelPolicyValidationResult,
} from 'librechat-data-provider';

const protectedBAssignments = new Set<ModelAssignmentKey>(PROTECTED_B_MODEL_ASSIGNMENT_KEYS);

export type ResolvedModelBillingPolicyEntry = ModelBillingPolicyEntry & {
  userCreditMode: 'zero' | 'cad_cost';
  userCreditMultiplier: 0 | 1;
};

export interface EffectiveModelPolicy {
  source: 'published' | 'catalogue_fallback';
  catalogueVersion: string;
  policyVersion: number | null;
  assignments: ModelPolicyAssignments;
  billing: ResolvedModelBillingPolicyEntry[];
  validation: ModelPolicyValidationResult;
}

export interface EffectiveModelAssignment {
  assignmentKey: ModelAssignmentKey;
  assignment: ModelAssignment;
  model: DeploymentModelCatalogueEntry;
  source: EffectiveModelPolicy['source'];
  policyVersion: number | null;
}

export class InvalidModelCatalogueError extends Error {
  constructor(readonly issues: ModelPolicyValidationIssue[]) {
    super('The deployment model catalogue has invalid fallback assignments');
    this.name = 'InvalidModelCatalogueError';
  }
}

const createIssue = (
  code: ModelPolicyValidationIssue['code'],
  path: Array<string | number>,
  details: Pick<ModelPolicyValidationIssue, 'modelId' | 'assignmentKey'> = {},
): ModelPolicyValidationIssue => ({
  code,
  path,
  messageKey: `model_policy.validation.${code}`,
  ...details,
});

const indexCatalogueModels = (catalogue: DeploymentModelCatalogue) => {
  const modelsById = new Map<string, DeploymentModelCatalogueEntry>();
  const issues: ModelPolicyValidationIssue[] = [];

  for (let index = 0; index < catalogue.models.length; index++) {
    const model = catalogue.models[index];
    if (modelsById.has(model.id)) {
      issues.push(
        createIssue('duplicate_catalogue_model', ['models', index, 'id'], { modelId: model.id }),
      );
      continue;
    }
    modelsById.set(model.id, model);
  }

  return { modelsById, issues };
};

const validateAssignment = ({
  assignment,
  assignmentKey,
  modelsById,
  pathPrefix,
}: {
  assignment: ModelAssignment;
  assignmentKey: ModelAssignmentKey;
  modelsById: Map<string, DeploymentModelCatalogueEntry>;
  pathPrefix: string;
}): ModelPolicyValidationIssue[] => {
  const model = modelsById.get(assignment.modelId);
  if (!model) {
    return [
      createIssue('unknown_model', [pathPrefix, assignmentKey, 'modelId'], {
        assignmentKey,
        modelId: assignment.modelId,
      }),
    ];
  }

  const issues: ModelPolicyValidationIssue[] = [];
  if (model.availability !== 'available') {
    issues.push(
      createIssue('model_unavailable', [pathPrefix, assignmentKey, 'modelId'], {
        assignmentKey,
        modelId: model.id,
      }),
    );
  }

  const { reasoningEffort, verbosity } = assignment.preset;
  if (
    reasoningEffort !== 'auto' &&
    reasoningEffort !== 'none' &&
    !model.capabilities.reasoningEfforts.includes(reasoningEffort)
  ) {
    issues.push(
      createIssue(
        'unsupported_reasoning_effort',
        [pathPrefix, assignmentKey, 'preset', 'reasoningEffort'],
        {
          assignmentKey,
          modelId: model.id,
        },
      ),
    );
  }

  if (verbosity !== 'auto' && !model.capabilities.verbosityLevels.includes(verbosity)) {
    issues.push(
      createIssue('unsupported_verbosity', [pathPrefix, assignmentKey, 'preset', 'verbosity'], {
        assignmentKey,
        modelId: model.id,
      }),
    );
  }

  if (
    protectedBAssignments.has(assignmentKey) &&
    !model.capabilities.classifications.includes('protected_b')
  ) {
    issues.push(
      createIssue('protected_b_model_required', [pathPrefix, assignmentKey, 'modelId'], {
        assignmentKey,
        modelId: model.id,
      }),
    );
  }

  if (assignmentKey === 'deep_research' && !model.capabilities.supportsDeepResearch) {
    issues.push(
      createIssue('deep_research_model_required', [pathPrefix, assignmentKey, 'modelId'], {
        assignmentKey,
        modelId: model.id,
      }),
    );
  }

  return issues;
};

const validateAssignments = ({
  assignments,
  modelsById,
  pathPrefix,
}: {
  assignments: ModelPolicyAssignments;
  modelsById: Map<string, DeploymentModelCatalogueEntry>;
  pathPrefix: string;
}) => {
  const issues: ModelPolicyValidationIssue[] = [];

  for (const assignmentKey of MODEL_ASSIGNMENT_KEYS) {
    const assignment = assignments[assignmentKey];
    if (!assignment) {
      continue;
    }
    issues.push(...validateAssignment({ assignment, assignmentKey, modelsById, pathPrefix }));
  }

  return issues;
};

const validateBilling = ({
  billing,
  modelsById,
}: {
  billing: ModelBillingPolicyEntry[];
  modelsById: Map<string, DeploymentModelCatalogueEntry>;
}): ModelPolicyValidationIssue[] => {
  const billingModelIds = new Set<string>();
  const issues: ModelPolicyValidationIssue[] = [];
  let hasPtuModel = false;

  for (let index = 0; index < billing.length; index++) {
    const entry = billing[index];
    if (billingModelIds.has(entry.modelId)) {
      issues.push(
        createIssue('duplicate_billing_model', ['billing', index, 'modelId'], {
          modelId: entry.modelId,
        }),
      );
      continue;
    }
    billingModelIds.add(entry.modelId);

    if (entry.ptuBacked) {
      if (hasPtuModel) {
        issues.push(
          createIssue('multiple_ptu_models', ['billing', index, 'ptuBacked'], {
            modelId: entry.modelId,
          }),
        );
      }
      hasPtuModel = true;
    }

    if (!modelsById.has(entry.modelId)) {
      issues.push(
        createIssue('unknown_model', ['billing', index, 'modelId'], { modelId: entry.modelId }),
      );
    }
  }

  for (const [modelId, model] of modelsById) {
    if (model.availability !== 'available') {
      continue;
    }
    if (!billingModelIds.has(modelId)) {
      issues.push(createIssue('missing_model_pricing', ['billing'], { modelId }));
    }
  }

  return issues;
};

export const validatePublishedModelPolicy = (
  catalogue: DeploymentModelCatalogue,
  policy: ModelPolicyPublished,
): ModelPolicyValidationResult => {
  const { modelsById, issues } = indexCatalogueModels(catalogue);
  if (policy.catalogueVersion !== catalogue.catalogueVersion) {
    issues.push(createIssue('catalogue_version_mismatch', ['catalogueVersion']));
  }

  const assignmentIssues = validateAssignments({
    assignments: policy.assignments,
    modelsById,
    pathPrefix: 'assignments',
  });
  issues.push(...assignmentIssues);
  issues.push(
    ...validateBilling({
      billing: policy.billing,
      modelsById,
    }),
  );

  return { valid: issues.length === 0, issues };
};

export const validateModelPolicyDraft = (
  catalogue: DeploymentModelCatalogue,
  draft: ModelPolicyValidationRequest,
): ModelPolicyValidationResult => {
  const { modelsById, issues } = indexCatalogueModels(catalogue);
  if (draft.catalogueVersion !== catalogue.catalogueVersion) {
    issues.push(createIssue('catalogue_version_mismatch', ['catalogueVersion']));
  }

  for (const assignmentKey of MODEL_ASSIGNMENT_KEYS) {
    const assignment = draft.assignments[assignmentKey];
    if (!assignment) {
      issues.push(
        createIssue('missing_assignment', ['assignments', assignmentKey], { assignmentKey }),
      );
      continue;
    }

    issues.push(
      ...validateAssignment({
        assignment,
        assignmentKey,
        modelsById,
        pathPrefix: 'assignments',
      }),
    );
  }

  issues.push(...validateBilling({ billing: draft.billing, modelsById }));
  return { valid: issues.length === 0, issues };
};

const validateCatalogueFallbacks = (
  catalogue: DeploymentModelCatalogue,
): ModelPolicyValidationIssue[] => {
  const { modelsById, issues } = indexCatalogueModels(catalogue);
  const assignmentIssues = validateAssignments({
    assignments: catalogue.fallbackAssignments,
    modelsById,
    pathPrefix: 'fallbackAssignments',
  });

  return [
    ...issues,
    ...assignmentIssues.map((issue) => ({
      ...issue,
      code: 'invalid_catalogue_fallback' as const,
      messageKey: 'model_policy.validation.invalid_catalogue_fallback',
    })),
  ];
};

const resolveBillingEntry = (entry: ModelBillingPolicyEntry): ResolvedModelBillingPolicyEntry => ({
  ...entry,
  userCreditMode: entry.ptuBacked ? 'zero' : 'cad_cost',
  userCreditMultiplier: entry.ptuBacked ? 0 : 1,
});

const resolveCatalogueFallback = (
  catalogue: DeploymentModelCatalogue,
  validation: ModelPolicyValidationResult,
): EffectiveModelPolicy => {
  const fallbackIssues = validateCatalogueFallbacks(catalogue);

  return {
    source: 'catalogue_fallback',
    catalogueVersion: catalogue.catalogueVersion,
    policyVersion: null,
    assignments: catalogue.fallbackAssignments,
    billing: [],
    validation: {
      valid: validation.valid && fallbackIssues.length === 0,
      issues: [...validation.issues, ...fallbackIssues],
    },
  };
};

export const resolveEffectiveModelPolicy = ({
  catalogue,
  policy,
}: {
  catalogue: DeploymentModelCatalogue;
  policy?: ModelPolicy | null;
}): EffectiveModelPolicy => {
  if (!policy) {
    return resolveCatalogueFallback(catalogue, { valid: true, issues: [] });
  }

  if (policy.status !== 'published') {
    const validation = {
      valid: false,
      issues: [createIssue('policy_not_published', ['status'])],
    };
    return resolveCatalogueFallback(catalogue, validation);
  }

  const validation = validatePublishedModelPolicy(catalogue, policy);
  // Catalogue drift must not discard unrelated approved assignments or pricing.
  // Publishing remains strict; runtime rejects only entries implicated by validation.
  const invalidBillingModels = new Set(
    validation.issues
      .filter((issue) => issue.path[0] === 'billing' || issue.code === 'duplicate_catalogue_model')
      .map((issue) => issue.modelId),
  );
  if (validation.issues.some((issue) => issue.code === 'multiple_ptu_models')) {
    for (const entry of policy.billing) {
      if (entry.ptuBacked) {
        invalidBillingModels.add(entry.modelId);
      }
    }
  }

  return {
    source: 'published',
    catalogueVersion: catalogue.catalogueVersion,
    policyVersion: policy.version,
    assignments: policy.assignments,
    billing: policy.billing
      .filter(
        (entry) =>
          !invalidBillingModels.has(entry.modelId) &&
          catalogue.models.some(
            (model) => model.id === entry.modelId && model.availability === 'available',
          ),
      )
      .map(resolveBillingEntry),
    validation,
  };
};

export const resolveEffectiveModelAssignment = ({
  catalogue,
  effectivePolicy,
  assignmentKey,
}: {
  catalogue: DeploymentModelCatalogue;
  effectivePolicy: EffectiveModelPolicy;
  assignmentKey: ModelAssignmentKey;
}): EffectiveModelAssignment => {
  const assignment = effectivePolicy.assignments[assignmentKey];
  if (!assignment) {
    throw new InvalidModelCatalogueError([
      createIssue('invalid_catalogue_fallback', ['assignments', assignmentKey], {
        assignmentKey,
      }),
    ]);
  }
  const model = catalogue.models.find((entry) => entry.id === assignment.modelId);
  const assignmentIssues = validateAssignment({
    assignment,
    assignmentKey,
    modelsById: indexCatalogueModels(catalogue).modelsById,
    pathPrefix: 'assignments',
  });
  if (
    !model ||
    assignmentIssues.length > 0 ||
    catalogue.models.filter((entry) => entry.id === assignment.modelId).length !== 1 ||
    (effectivePolicy.source === 'published' &&
      !effectivePolicy.billing.some((entry) => entry.modelId === assignment.modelId))
  ) {
    throw new InvalidModelCatalogueError([
      createIssue('invalid_catalogue_fallback', ['assignments', assignmentKey, 'modelId'], {
        assignmentKey,
        modelId: assignment.modelId,
      }),
    ]);
  }

  return {
    assignmentKey,
    assignment,
    model,
    source: effectivePolicy.source,
    policyVersion: effectivePolicy.policyVersion,
  };
};

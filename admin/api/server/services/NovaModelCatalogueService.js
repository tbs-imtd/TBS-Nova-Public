const axios = require('axios');
const { z } = require('zod');
const {
  EModelEndpoint,
  deploymentModelCatalogueResponseSchema,
  novaGuardrailReviewerOptionsResponseSchema,
} = require('librechat-data-provider');
const { buildNovaProxyHeaders } = require('~/server/utils/novaProxyAuth');
const { getNovaApiBaseUrl } = require('~/server/utils/novaApiBaseUrl');

class NovaModelCatalogueError extends Error {
  constructor(status = 502) {
    super('Nova model catalogue is unavailable');
    this.status = status;
  }
}

class NovaModelClassificationError extends Error {
  constructor() {
    super('Model is not supported for this classification');
  }
}

/** Reads Nova's deployment model catalogue, validated against the shared contract. */
const getNovaModelCatalogue = async (req) => {
  let response;
  try {
    response = await axios.request({
      method: 'GET',
      url: getNovaApiBaseUrl() + '/api/admin/model-policy/catalogue',
      headers: buildNovaProxyHeaders(req),
      timeout: 10000,
      validateStatus: () => true,
    });
  } catch {
    throw new NovaModelCatalogueError();
  }
  if (response.status < 200 || response.status >= 300) {
    throw new NovaModelCatalogueError(response.status);
  }
  const parsed = deploymentModelCatalogueResponseSchema.safeParse(response.data);
  if (!parsed.success) {
    throw new NovaModelCatalogueError();
  }
  return parsed.data.catalogue;
};

/**
 * Reads, per classification, the guardrail reviewer models Nova's runtime accepts now. Nova owns
 * this decision (`GuardrailReviewerService`), so the Admin Center lists and accepts exactly these
 * ids instead of re-deriving eligibility. Any failure, including a Nova version without the
 * endpoint, throws `NovaModelCatalogueError`: eligibility is unknown and only None can be saved.
 */
const getNovaGuardrailReviewerOptions = async (req) => {
  let response;
  try {
    response = await axios.request({
      method: 'GET',
      url: getNovaApiBaseUrl() + '/api/admin/model-policy/guardrail-reviewer-options',
      headers: buildNovaProxyHeaders(req),
      timeout: 10000,
      validateStatus: () => true,
    });
  } catch {
    throw new NovaModelCatalogueError();
  }
  if (response.status < 200 || response.status >= 300) {
    throw new NovaModelCatalogueError(response.status);
  }
  const parsed = novaGuardrailReviewerOptionsResponseSchema.safeParse(response.data);
  if (!parsed.success) {
    throw new NovaModelCatalogueError();
  }
  return parsed.data.options;
};

/** Read deployment configuration, independently of published policy and classification grants. */
const getConfiguredNovaModels = async (
  req,
  { policies, existingPolicies, availableOnly = false } = {},
) => {
  const catalogue = await getNovaModelCatalogue(req);

  if (policies) {
    for (const classification of ['unclassified', 'protected_b']) {
      for (const [endpoint, models] of Object.entries(
        policies[classification]?.allowedModels ?? {},
      )) {
        if (!Array.isArray(models)) {
          throw new NovaModelClassificationError();
        }
        for (const model of models) {
          const entries = catalogue.models.filter(
            (entry) => entry.endpoint === endpoint && entry.model === model,
          );
          const allowed =
            entries.length > 0
              ? entries.every((entry) =>
                  entry.capabilities.classifications.includes(classification),
                )
              : existingPolicies?.[classification]?.allowedModels?.[endpoint]?.includes(model);
          if (!allowed) {
            throw new NovaModelClassificationError();
          }
        }
      }
    }
  }

  const modelsByEndpoint = new Map();
  for (const { endpoint, model, availability } of catalogue.models) {
    if (availableOnly && availability !== 'available') continue;
    if (
      endpoint === EModelEndpoint.agents ||
      endpoint === EModelEndpoint.assistants ||
      endpoint === EModelEndpoint.azureAssistants
    ) {
      continue;
    }
    const models = modelsByEndpoint.get(endpoint) ?? new Set();
    models.add(model);
    modelsByEndpoint.set(endpoint, models);
  }
  return Object.fromEntries(
    [...modelsByEndpoint]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([endpoint, models]) => [endpoint, [...models].sort()]),
  );
};

const novaEndpointsSchema = z.record(
  z
    .object({ allowedProviders: z.array(z.string()).optional() })
    .passthrough()
    .nullable(),
);

const getNovaEndpointsConfig = async (req) => {
  let response;
  try {
    response = await axios.request({
      method: 'GET',
      url: getNovaApiBaseUrl() + '/api/endpoints',
      headers: buildNovaProxyHeaders(req),
      timeout: 10000,
      validateStatus: () => true,
    });
  } catch {
    throw new NovaModelCatalogueError();
  }
  if (response.status < 200 || response.status >= 300) {
    throw new NovaModelCatalogueError(response.status);
  }
  const parsed = novaEndpointsSchema.safeParse(response.data);
  if (!parsed.success) throw new NovaModelCatalogueError();
  return parsed.data;
};

module.exports = {
  NovaModelCatalogueError,
  NovaModelClassificationError,
  getConfiguredNovaModels,
  getNovaEndpointsConfig,
  getNovaGuardrailReviewerOptions,
};

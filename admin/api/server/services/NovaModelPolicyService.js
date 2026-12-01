const axios = require('axios');
const { logger, scopedCacheKey } = require('@librechat/data-schemas');
const {
  CacheKeys,
  deploymentModelCatalogueResponseSchema,
  modelPolicyStateResponseSchema,
} = require('librechat-data-provider');
const { getLogStores } = require('~/cache');
const { buildNovaProxyHeaders } = require('~/server/utils/novaProxyAuth');
const { getNovaApiBaseUrl } = require('~/server/utils/novaApiBaseUrl');

const NOVA_MODEL_POLICY_PATH = '/api/admin/model-policy';
const NOVA_MODEL_POLICY_TIMEOUT_MS = 10000;
const PUBLISHED_POLICY_CACHE_KEY = 'nova:published-model-policy';
const PUBLISHED_POLICY_TTL_MS = 30 * 1000;
const UNRESOLVED_POLICY_TTL_MS = 10 * 1000;

const UNRESOLVED_POLICY = Object.freeze({ resolved: false, assignments: {}, modelsById: {} });

const getConfigStore = () => getLogStores(CacheKeys.CONFIG_STORE);

/**
 * Express exposes `req.get`, but internal callers may pass a plain object. Without a request we
 * cannot authenticate to Nova, so the caller receives an unresolved policy rather than an error.
 */
const getProxyHeaders = (req) => (typeof req?.get === 'function' ? buildNovaProxyHeaders(req) : {});

const requestNovaModelPolicy = async ({ req, path, responseSchema }) => {
  const response = await axios.request({
    method: 'GET',
    url: `${getNovaApiBaseUrl()}${NOVA_MODEL_POLICY_PATH}${path}`,
    headers: getProxyHeaders(req),
    timeout: NOVA_MODEL_POLICY_TIMEOUT_MS,
    validateStatus: () => true,
  });

  if (response.status < 200 || response.status >= 300) {
    logger.debug('[NovaModelPolicyService] Nova rejected the model policy request', {
      path,
      status: response.status,
    });
    return null;
  }

  const parsed = responseSchema.safeParse(response.data);
  if (!parsed.success) {
    logger.error('[NovaModelPolicyService] Nova returned an invalid model policy contract', {
      path,
    });
    return null;
  }

  return parsed.data;
};

const fetchPublishedModelPolicy = async (req) => {
  const [state, catalogue] = await Promise.all([
    requestNovaModelPolicy({
      req,
      path: '/state',
      responseSchema: modelPolicyStateResponseSchema,
    }),
    requestNovaModelPolicy({
      req,
      path: '/catalogue',
      responseSchema: deploymentModelCatalogueResponseSchema,
    }),
  ]);

  if (state?.published == null || catalogue == null) {
    return UNRESOLVED_POLICY;
  }

  const modelsById = {};
  for (const entry of catalogue.catalogue.models) {
    modelsById[entry.id] = { provider: entry.endpoint, model: entry.model };
  }

  return { resolved: true, assignments: state.published.assignments, modelsById };
};

/**
 * Loads the published Nova policy and its catalogue, cached briefly because every authenticated
 * startup-config request resolves agent builder models from it.
 */
const getPublishedModelPolicy = async ({ req }) => {
  const configStore = getConfigStore();
  const cacheKey = scopedCacheKey(PUBLISHED_POLICY_CACHE_KEY);
  const cached = await configStore.get(cacheKey);
  if (cached != null) {
    return cached;
  }

  let policy = UNRESOLVED_POLICY;
  try {
    policy = await fetchPublishedModelPolicy(req);
  } catch (error) {
    logger.error('[NovaModelPolicyService] Nova model policy service is unavailable', {
      message: error instanceof Error ? error.message : 'Unknown request failure',
    });
  }

  await configStore.set(
    cacheKey,
    policy,
    policy.resolved ? PUBLISHED_POLICY_TTL_MS : UNRESOLVED_POLICY_TTL_MS,
  );
  return policy;
};

/**
 * Maps an assignment key to a runtime provider/model pair through the catalogue entry. The
 * catalogue is authoritative for the endpoint and model, so the composite id is never split.
 */
const resolveAssignmentModel = (policy, assignmentKey) => {
  const assignment = policy?.assignments?.[assignmentKey];
  const modelId = assignment?.modelId;
  if (modelId == null) {
    return { provider: '', model: '' };
  }

  return policy.modelsById?.[modelId] ?? { provider: '', model: '' };
};

const resolveAssignmentConfig = (policy, assignmentKey) => ({
  ...resolveAssignmentModel(policy, assignmentKey),
  preset: policy?.assignments?.[assignmentKey]?.preset,
});

const invalidatePublishedModelPolicyCache = async () => {
  await getConfigStore().delete(scopedCacheKey(PUBLISHED_POLICY_CACHE_KEY));
};

module.exports = {
  PUBLISHED_POLICY_CACHE_KEY,
  PUBLISHED_POLICY_TTL_MS,
  UNRESOLVED_POLICY_TTL_MS,
  getPublishedModelPolicy,
  invalidatePublishedModelPolicyCache,
  resolveAssignmentConfig,
  resolveAssignmentModel,
};

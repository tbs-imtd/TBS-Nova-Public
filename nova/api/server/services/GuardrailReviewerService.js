const path = require('path');
const { HumanMessage, SystemMessage } = require('@langchain/core/messages');
const { createSafeUser, getProviderConfig, resolveHeaders } = require('@librechat/api');
const { Providers } = require('@librechat/agents');
const { EModelEndpoint } = require('librechat-data-provider');
const { getEffectiveModelPolicyContext } = require('~/server/services/ModelPolicyService');
const {
  getClassificationPolicy,
  isAllowedClassificationModel,
  getClassificationPoliciesConfig,
} = require('~/server/services/ProtectedBService');
const { getAppConfig } = require('~/server/services/Config/app');

const agentsMainModulePath = require.resolve('@librechat/agents');
const { getChatModelClass } = require(
  path.join(path.dirname(agentsMainModulePath), 'llm/providers.cjs'),
);

/** Endpoints that are not one-shot chat models (as in the Admin Center); never a reviewer. */
const NON_CHAT_ENDPOINTS = new Set([
  EModelEndpoint.agents,
  EModelEndpoint.assistants,
  EModelEndpoint.azureAssistants,
]);

/**
 * The reviewer runs on server-managed credentials only. A user-provided key or URL is refused,
 * so a user can never route flagged evidence (including Protected B) to their own endpoint.
 */
const refuseUserCredentials = async () => {
  throw new GuardrailReviewerUnavailableError('user_credentials_refused');
};

/** A configured reviewer that cannot be used: the hit's block stands (`unavailable`). */
class GuardrailReviewerUnavailableError extends Error {
  constructor(code) {
    super(code);
    this.name = 'GuardrailReviewerUnavailableError';
    this.code = code;
  }
}

/**
 * The stored catalogue entry id for `classification`, or `null` when none is configured.
 * `ProtectedBConfig.guardrailReviewerModels` = `{ unclassified, protected_b }`, each a
 * `DeploymentModelCatalogueEntry.id` or null. Anything but a non-empty string is "none".
 */
function storedReviewerModelId(config, classification) {
  const stored = config?.guardrailReviewerModels;
  const value =
    stored != null && typeof stored === 'object' && !Array.isArray(stored)
      ? stored[classification]
      : undefined;
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/**
 * The catalogue entry `modelId` resolves to when it may review `classification` content:
 * deployed and available (and priced under a published policy, like every chat model), tagged
 * for the classification in the deployment catalogue, and allowed by the classification's
 * Admin Center policy (which must be enabled). Throws otherwise.
 */
async function authorizedReviewerEntry({
  appConfig,
  config,
  classification,
  modelId,
  policyContext,
}) {
  if (!appConfig?.config?.modelPolicy) {
    // Stable catalogue identifiers exist only with the deployment model policy.
    throw new GuardrailReviewerUnavailableError('catalogue_unavailable');
  }
  // `policyContext` lets a caller checking several entries (an eligibility listing) reuse one
  // server-resolved `{ catalogue, effectivePolicy }` snapshot; a hit always resolves its own.
  const { catalogue, effectivePolicy } =
    policyContext ?? (await getEffectiveModelPolicyContext({ appConfig }));
  const matches = catalogue.models.filter((model) => model.id === modelId);
  // Exactly one entry: an ambiguous identifier never selects a model.
  const entry = matches.length === 1 ? matches[0] : undefined;
  if (!entry || NON_CHAT_ENDPOINTS.has(entry.endpoint)) {
    throw new GuardrailReviewerUnavailableError('model_unavailable');
  }
  if (entry.availability !== 'available') {
    throw new GuardrailReviewerUnavailableError('model_unavailable');
  }
  const priced =
    effectivePolicy.source === 'published'
      ? effectivePolicy.billing.some((billing) => billing.modelId === entry.id)
      : entry.model !== 'gpt-6-astra';
  if (!priced) {
    throw new GuardrailReviewerUnavailableError('model_unavailable');
  }
  if (!entry.capabilities.classifications.includes(classification)) {
    throw new GuardrailReviewerUnavailableError('classification_not_allowed');
  }
  const policy = getClassificationPolicy(config, classification);
  if (!isAllowedClassificationModel(policy, entry.endpoint, entry.model, classification)) {
    throw new GuardrailReviewerUnavailableError('classification_not_allowed');
  }
  return entry;
}

/** Text of a chat model response; any non-text part makes the answer invalid (`''`). */
function responseText(content) {
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return '';
  }
  let text = '';
  for (const part of content) {
    if (typeof part === 'string') {
      text += part;
    } else if (part?.type === 'text' && typeof part.text === 'string') {
      text += part.text;
    } else if (part?.type !== 'reasoning' && part?.type !== 'thinking') {
      return '';
    }
  }
  return text;
}

/**
 * Builds the one-shot, non-streaming, tool-free client for `entry` through Nova's existing
 * provider routing (`getProviderConfig`), with the server's credentials for the deployment.
 * Mirrors the Agent Builder translation call; user-provided keys are never involved because
 * the request carries only the acting user's internal id.
 */
async function reviewerClient({ appConfig, entry, user, tenantId, classification }) {
  const provider = entry.endpoint;
  // The authenticated user and tenant, the request's resolved configuration and the hit's
  // server-resolved classification, as for that user's own chat with this model.
  const req = {
    user,
    ...(tenantId ? { tenantId } : {}),
    body: { dataClassification: classification },
    config: appConfig,
  };
  const providerConfig = getProviderConfig({ provider, appConfig });
  const options = await providerConfig.getOptions({
    req,
    endpoint: provider,
    model_parameters: { model: entry.model },
    db: { getUserKey: refuseUserCredentials, getUserKeyValues: refuseUserCredentials },
  });
  let resolvedProvider = options.provider ?? providerConfig.overrideProvider ?? provider;
  if (provider === EModelEndpoint.azureOpenAI) {
    resolvedProvider =
      options.llmConfig?.azureOpenAIApiInstanceName == null ? Providers.OPENAI : Providers.AZURE;
  }
  const clientOptions = {
    ...(options.llmConfig ?? {}),
    model: entry.model,
    streaming: false,
    streamUsage: false,
    // One attempt: never retried after a provider content filter, error or timeout.
    maxRetries: 0,
    callbacks: [],
  };
  delete clientOptions.tools;
  if (options.configOptions) {
    clientOptions.configuration = options.configOptions;
  }
  if (clientOptions.configuration?.defaultHeaders != null) {
    clientOptions.configuration.defaultHeaders = resolveHeaders({
      headers: clientOptions.configuration.defaultHeaders,
      user: createSafeUser(req.user),
      body: req.body,
    });
  }
  const ChatModelClass = getChatModelClass(resolvedProvider);
  if (ChatModelClass == null) {
    throw new GuardrailReviewerUnavailableError('model_unavailable');
  }
  return new ChatModelClass(clientOptions);
}

/**
 * `GuardrailReviewerConfig.resolve`: the classification's reviewer, read fresh once per
 * guardrail context (operation), or `null` when none is configured. Configuration that cannot
 * be read, or a configured model that is not authorized, throws (`unavailable`).
 */
/**
 * The authenticated identity of the request a hit belongs to: its user (which must be the
 * guardrail context's actor), its own tenant (absent on single-tenant deployments; never the
 * guardrail service's fallback tenant) and its resolved configuration. Throws when the
 * request cannot establish that scope.
 */
async function reviewerRequestScope(request, actorId) {
  const user = request?.user;
  const userId = user?.id ?? user?._id?.toString();
  if (!user || typeof actorId !== 'string' || !actorId || String(userId) !== actorId) {
    throw new GuardrailReviewerUnavailableError('request_scope_unavailable');
  }
  const tenantId = request.tenantId ?? user.tenantId;
  if (tenantId != null && (typeof tenantId !== 'string' || tenantId === '')) {
    throw new GuardrailReviewerUnavailableError('request_scope_unavailable');
  }
  const appConfig =
    request.config ?? (await getAppConfig({ role: user.role, userId: actorId, tenantId }));
  return { user, tenantId: tenantId ?? undefined, appConfig };
}

async function resolveGuardrailReviewer({ classification, actorId, request }) {
  const config = await getClassificationPoliciesConfig();
  const modelId = storedReviewerModelId(config, classification);
  if (modelId == null) {
    return null;
  }
  const { user, tenantId, appConfig } = await reviewerRequestScope(request, actorId);
  const entry = await authorizedReviewerEntry({ appConfig, config, classification, modelId });
  return {
    ...(tenantId ? { tenantId } : {}),
    modelId: entry.id,
    supportsImages: entry.capabilities.supportsVision === true,
    async invoke({ system, user: prompt, images, signal }) {
      try {
        const model = await reviewerClient({ appConfig, entry, user, tenantId, classification });
        const human =
          images.length > 0
            ? new HumanMessage({
                content: [
                  { type: 'text', text: prompt },
                  ...images.map((url) => ({ type: 'image_url', image_url: { url } })),
                ],
              })
            : new HumanMessage(prompt);
        // No callbacks or tags: nothing here hands the evidence or answer to tracing handlers.
        const response = await model.invoke([new SystemMessage(system), human], {
          signal,
          callbacks: [],
        });
        return responseText(response?.content);
      } catch (error) {
        // Provider errors, content filters and transport failures are never surfaced or
        // logged here: they can carry provider text. The caller records `unavailable`.
        throw error instanceof GuardrailReviewerUnavailableError
          ? error
          : new GuardrailReviewerUnavailableError('invocation_failed');
      }
    },
  };
}

/**
 * `GuardrailReviewerConfig.audit`: one immutable `guardrail_reviews` record, inserted once and
 * awaited, so a failed write throws and an approval is never released without its record.
 */
function createGuardrailReviewAudit(GuardrailReview) {
  return async (record) => {
    await GuardrailReview.updateOne(
      { tenantId: record.tenantId, eventId: record.eventId },
      { $setOnInsert: record },
      { upsert: true, runValidators: true, maxTimeMS: 2000, timeoutMS: 2000 },
    ).exec();
  };
}

module.exports = {
  GuardrailReviewerUnavailableError,
  refuseUserCredentials,
  reviewerClient,
  authorizedReviewerEntry,
  createGuardrailReviewAudit,
  resolveGuardrailReviewer,
  storedReviewerModelId,
  responseText,
};

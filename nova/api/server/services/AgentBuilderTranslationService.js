const path = require('path');
const { HumanMessage, SystemMessage } = require('@langchain/core/messages');
const {
  createSafeUser,
  getProviderConfig,
  resolveHeaders,
  GuardrailError,
  guardrailContextSchema,
  withGuardrailContext,
  withGuardrailScreeningOff,
  withGuardrailReviewerRequest,
  guardrailsDeploymentEnabled,
  evaluateGuardrailValue,
  newGuardrailCorrelationId,
  agentMetadataTranslationFieldsSchema,
  agentMetadataTranslationResponseSchema,
} = require('@librechat/api');
const { Providers } = require('@librechat/agents');
const { EModelEndpoint } = require('librechat-data-provider');
const {
  getEffectiveModelAssignment,
  getModelAssignmentParameters,
} = require('~/server/services/ModelPolicyService');
const {
  getResolvedAgentBuilderTranslationDefaults,
} = require('~/server/services/AgentBuilderConfigService');
const {
  getGuardrailJailbreakPolicy,
  getGuardrailScreeningEnabled,
  readGuardrailThresholdsConfig,
  getGuardrailContentSafetyThresholds,
} = require('~/server/services/GuardrailThresholdsService');
const {
  getClassificationPoliciesConfig,
  getClassificationPolicy,
} = require('~/server/services/ProtectedBService');
const { getAppConfig } = require('~/server/services/Config/app');
const db = require('~/models');

const agentsMainModulePath = require.resolve('@librechat/agents');
const chatModelProvidersModulePath = path.join(
  path.dirname(agentsMainModulePath),
  'llm/providers.cjs',
);
const { getChatModelClass } = require(chatModelProvidersModulePath);

const DEFAULT_TRANSLATION_TIMEOUT_MS = 45000;

const TRANSLATION_FIELD_MAP = Object.freeze({
  en_to_fr: [
    {
      sourceField: 'name_en',
      targetField: 'name_fr',
    },
    {
      sourceField: 'description_en',
      targetField: 'description_fr',
    },
  ],
  fr_to_en: [
    {
      sourceField: 'name_fr',
      targetField: 'name_en',
    },
    {
      sourceField: 'description_fr',
      targetField: 'description_en',
    },
  ],
});

const createHttpError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const normalizeString = (value) => (typeof value === 'string' ? value.trim() : '');

const getTranslationTimeoutMs = () => {
  const value = Number.parseInt(process.env.AGENT_BUILDER_TRANSLATION_TIMEOUT_MS ?? '', 10);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_TRANSLATION_TIMEOUT_MS;
};

const isReasoningModel = (model) =>
  typeof model === 'string' && /\b(o[13](?:-|$)|gpt-5(?:\.\d+)?(?:-|$))/i.test(model);

const getRequestedTranslations = (payload) => {
  const direction = payload?.direction === 'fr_to_en' ? 'fr_to_en' : 'en_to_fr';
  const fields = TRANSLATION_FIELD_MAP[direction];
  const translatedFields = [];
  const skippedFields = [];
  const sourceValues = {};

  for (const field of fields) {
    const sourceValue = normalizeString(payload?.[field.sourceField]);
    const targetValue = normalizeString(payload?.[field.targetField]);

    if (targetValue) {
      skippedFields.push(field.targetField);
      continue;
    }

    if (!sourceValue) {
      continue;
    }

    translatedFields.push(field.targetField);
    sourceValues[field.sourceField] = sourceValue;
  }

  return {
    direction,
    sourceValues,
    translatedFields,
    skippedFields,
  };
};

const getResponseText = (content) => {
  if (typeof content === 'string') {
    return content.trim();
  }

  if (!Array.isArray(content)) {
    return '';
  }

  return content
    .flatMap((part) => {
      if (typeof part === 'string') {
        return [part];
      }
      if (part == null || typeof part !== 'object') {
        return [];
      }
      if (typeof part.text === 'string') {
        return [part.text];
      }
      if (
        part.text != null &&
        typeof part.text === 'object' &&
        typeof part.text.value === 'string'
      ) {
        return [part.text.value];
      }
      return [];
    })
    .join('')
    .trim();
};

const normalizeJsonResponseText = (text) => {
  const trimmed = text.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fencedMatch ? fencedMatch[1].trim() : trimmed;
};

const parseTranslationResponse = ({ text, requestedFields }) => {
  if (!text) {
    throw createHttpError('Translation model returned an empty response.', 502);
  }

  const normalizedText = normalizeJsonResponseText(text);
  let parsed;
  try {
    parsed = JSON.parse(normalizedText);
  } catch (_error) {
    throw createHttpError('Translation model returned malformed JSON.', 502);
  }

  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw createHttpError('Translation model returned an invalid JSON payload.', 502);
  }

  const parsedResult = agentMetadataTranslationFieldsSchema.safeParse(parsed);
  if (!parsedResult.success) {
    throw createHttpError('Translation model returned invalid translated fields.', 502);
  }

  const requestedFieldSet = new Set(requestedFields);
  if (Object.keys(parsedResult.data).some((field) => !requestedFieldSet.has(field))) {
    throw createHttpError('Translation model returned unrequested translated fields.', 502);
  }

  const response = {};
  for (const field of requestedFields) {
    const value = parsedResult.data[field];
    if (value != null) {
      response[field] = value;
    }
  }

  if (Object.keys(response).length === 0) {
    throw createHttpError('Translation model did not return any translated fields.', 502);
  }

  return response;
};

const createTranslationSystemPrompt = ({ direction, requestedFields }) => {
  const requestedFieldList = requestedFields.map((field) => `- ${field}`).join('\n');
  const sourceLanguage = direction === 'fr_to_en' ? 'French' : 'English';
  const targetLanguage =
    direction === 'fr_to_en'
      ? 'professional Canadian government English'
      : 'professional Canadian government French';

  return `You translate ${sourceLanguage} agent metadata into ${targetLanguage} for Treasury Board Secretariat users.

Rules:
- Preserve the original meaning, tone, and level of formality.
- Use clear, natural wording suitable for Government of Canada internal products.
- Do not add explanations, notes, or extra fields.
- Return valid JSON only.
- Include only the requested target keys listed below.

Requested target keys:
${requestedFieldList}`;
};

const createTranslationUserPrompt = ({ sourceValues }) => JSON.stringify(sourceValues, null, 2);

const resolveTranslationClient = async ({
  req,
  provider,
  model,
  modelParameters,
  body,
  appConfig,
}) => {
  const reqWithConfig =
    req != null && req.config === appConfig ? req : { ...req, config: appConfig };
  const reqWithBody = reqWithConfig.body === body ? reqWithConfig : { ...reqWithConfig, body };
  const resolvedModelParameters =
    modelParameters ?? (isReasoningModel(model) ? { model, reasoning_effort: 'low' } : { model });
  const providerConfig = getProviderConfig({
    provider,
    appConfig,
  });
  const options = await providerConfig.getOptions({
    req: reqWithBody,
    endpoint: provider,
    model_parameters: resolvedModelParameters,
    db: {
      getUserKey: db.getUserKey,
      getUserKeyValues: db.getUserKeyValues,
    },
  });

  let resolvedProvider = options.provider ?? providerConfig.overrideProvider ?? provider;
  if (
    provider === EModelEndpoint.azureOpenAI &&
    options.llmConfig?.azureOpenAIApiInstanceName == null
  ) {
    resolvedProvider = Providers.OPENAI;
  } else if (
    provider === EModelEndpoint.azureOpenAI &&
    options.llmConfig?.azureOpenAIApiInstanceName != null &&
    resolvedProvider !== Providers.AZURE
  ) {
    resolvedProvider = Providers.AZURE;
  }

  const clientOptions = {
    ...(options.llmConfig ?? {}),
    model,
    streaming: false,
    streamUsage: false,
  };

  if (options.configOptions) {
    clientOptions.configuration = options.configOptions;
  }

  if (clientOptions?.configuration?.defaultHeaders != null) {
    clientOptions.configuration.defaultHeaders = resolveHeaders({
      headers: clientOptions.configuration.defaultHeaders,
      user: createSafeUser(req?.user),
      body,
    });
  }

  return {
    provider: resolvedProvider,
    clientOptions,
  };
};

const invokeTranslationModel = async ({ provider, clientOptions, prompt, userPrompt }) => {
  await evaluateGuardrailValue({ system: prompt, user: userPrompt }, 'input');
  const abortController = new AbortController();
  const ChatModelClass = getChatModelClass(provider);
  const model = new ChatModelClass(clientOptions ?? {});
  const timeoutMs = getTranslationTimeoutMs();

  if (model == null) {
    throw createHttpError('Unable to initialize the translation model.', 500);
  }

  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      abortController.abort();
      reject(createHttpError(`Translation model timed out after ${timeoutMs}ms.`, 504));
    }, timeoutMs);
  });

  try {
    const response = await Promise.race([
      model.invoke([new SystemMessage(prompt), new HumanMessage(userPrompt)], {
        signal: abortController.signal,
      }),
      timeoutPromise,
    ]);
    await evaluateGuardrailValue(response.content, 'output', abortController.signal);
    return response;
  } finally {
    clearTimeout(timeoutId);
  }
};

const translateAgentMetadataInContext = async ({ req, body }) => {
  const requestedTranslations = getRequestedTranslations(body);

  if (requestedTranslations.translatedFields.length === 0) {
    throw createHttpError(
      requestedTranslations.direction === 'fr_to_en'
        ? 'Provide at least one French field with a blank English field to translate.'
        : 'Provide at least one English field with a blank French field to translate.',
      400,
    );
  }

  const appConfig =
    req?.config ??
    (await getAppConfig({
      role: req?.user?.role,
      userId: req?.user?.id,
      tenantId: req?.user?.tenantId,
    }));
  let translationProvider;
  let translationModel;
  let modelParameters;
  if (appConfig.config?.modelPolicy) {
    const translationAssignment = await getEffectiveModelAssignment({
      req,
      appConfig,
      assignmentKey: 'agent_translation',
    });
    const classification = body.dataClassification ?? 'unclassified';
    if (!translationAssignment.model.capabilities.classifications.includes(classification)) {
      throw createHttpError(
        `The configured translation model is not approved for ${classification} content.`,
        409,
      );
    }
    translationProvider = translationAssignment.model.endpoint;
    translationModel = translationAssignment.model.model;
    modelParameters = getModelAssignmentParameters(translationAssignment);
  } else {
    const builderDefaults = await getResolvedAgentBuilderTranslationDefaults({
      req,
      classification: body.dataClassification,
    });
    translationProvider = builderDefaults.translationProvider;
    translationModel = builderDefaults.translationModel;
  }
  if (!translationProvider || !translationModel) {
    throw createHttpError('No translation model is configured for Agent Builder.', 409);
  }

  const translationClient = await resolveTranslationClient({
    req,
    provider: translationProvider,
    model: translationModel,
    modelParameters,
    body,
    appConfig,
  });

  const responseMessage = await invokeTranslationModel({
    provider: translationClient.provider,
    clientOptions: translationClient.clientOptions,
    prompt: createTranslationSystemPrompt({
      direction: requestedTranslations.direction,
      requestedFields: requestedTranslations.translatedFields,
    }),
    userPrompt: createTranslationUserPrompt({
      sourceValues: requestedTranslations.sourceValues,
    }),
  });

  const parsedResponse = parseTranslationResponse({
    text: getResponseText(responseMessage?.content),
    requestedFields: requestedTranslations.translatedFields,
  });

  const result = {
    ...parsedResponse,
    translatedFields: Object.keys(parsedResponse),
    skippedFields: requestedTranslations.skippedFields,
  };

  const validatedResult = agentMetadataTranslationResponseSchema.safeParse(result);
  if (!validatedResult.success) {
    throw createHttpError('Translation model returned an invalid translation result.', 502);
  }

  return validatedResult.data;
};

const translateAgentMetadata = async ({ req, body }) => {
  if (!guardrailsDeploymentEnabled()) {
    return translateAgentMetadataInContext({ req, body });
  }
  // Builder drafts have no persisted conversation. Bind both model boundaries to this
  // authenticated request and its validated draft classification, never a chat's scope. The
  // draft's classification is honoured only while the Admin Center offers it, as chat does: a
  // client may not pick the Protected B screening switch for a classification it cannot use.
  const classification =
    body.dataClassification === 'protected_b' &&
    getClassificationPolicy(await getClassificationPoliciesConfig(), 'protected_b').enabled
      ? 'protected_b'
      : 'unclassified';
  // One read, so every Admin Center setting comes from the same saved version.
  const policyConfig = await readGuardrailThresholdsConfig();
  if (!(await getGuardrailScreeningEnabled(classification, policyConfig))) {
    // Screening is off for the draft's classification: both model boundaries pass unscreened.
    return withGuardrailScreeningOff(classification, () =>
      translateAgentMetadataInContext({ req, body }),
    );
  }
  const context = guardrailContextSchema.safeParse({
    actor_id: req.user.id ?? req.user._id?.toString(),
    tenant_id: req.tenantId ?? req.user.tenantId ?? process.env.GUARDRAILS_TENANT_ID,
    conversation_id: newGuardrailCorrelationId(),
    correlation_id: newGuardrailCorrelationId(),
    classification,
    content_safety_thresholds: await getGuardrailContentSafetyThresholds(
      classification,
      policyConfig,
    ),
    jailbreak_policy: await getGuardrailJailbreakPolicy(classification, policyConfig),
    language: req.user.language === 'fr' ? 'fr' : 'en',
    source_ip: req.ip ?? '',
    forwarded_ip: req.ips?.[0] ?? '',
  });
  if (!context.success) {
    throw new GuardrailError();
  }
  return withGuardrailReviewerRequest(req, () =>
    withGuardrailContext(context.data, () => translateAgentMetadataInContext({ req, body })),
  );
};

module.exports = {
  translateAgentMetadata,
  parseTranslationResponse,
  getRequestedTranslations,
};

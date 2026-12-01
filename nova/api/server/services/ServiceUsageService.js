const { randomUUID } = require('crypto');
const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');

const RAG_USAGE_HEADER = 'x-nova-service-usage';
const METERING_SCHEMA_VERSION = 1;
const MAX_HEADER_CHARS = 6000;
const MAX_AGENTIC_MODEL_CALLS = 16;
const RAG_BILLING_LEASE_MS = 5 * 60 * 1000;
const SAFE_IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SAFE_MODEL_IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const ALLOWED_RAG_OPERATIONS = new Set([
  'agentic_rag_query',
  'query_single_file',
  'query_multiple_files',
  'upload_embed',
  'upload_embed_local',
  'upload_embed_upload',
]);
const ALLOWED_CODE_INTERPRETER_OPERATIONS = new Set(['execute_code', 'read_file', 'write_file']);
const RAG_USAGE_UNITS = new Map([
  ['requests', 'request'],
  ['uploadBytes', 'byte'],
  ['preparedChunks', 'chunk'],
  ['embeddingBatches', 'batch'],
  ['modelCallsCompleted', 'call'],
  ['vectorSearches', 'search'],
  ['results', 'result'],
]);
const CODE_INTERPRETER_USAGE_UNITS = new Map([
  ['requests', 'request'],
  ['inputFiles', 'file'],
  ['outputFiles', 'file'],
]);
const RAG_OUTCOMES = new Set(['success', 'error']);
const CODE_INTERPRETER_OUTCOMES = new Set(['success', 'error', 'timeout']);

const getSafeIdentifier = (value) =>
  typeof value === 'string' && SAFE_IDENTIFIER.test(value) ? value : undefined;

const getBoundedString = (value, maxLength = 128) => {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed && trimmed.length <= maxLength ? trimmed : undefined;
};

const getNonnegativeNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : undefined;
};

const getNonnegativeInteger = (value) => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
};

const parseAgenticModelCalls = (event) => {
  if (event.operation !== 'agentic_rag_query') {
    return [];
  }
  const completedCount = getNonnegativeInteger(event.usage?.modelCallsCompleted);
  if (completedCount === 0 && event.modelCalls == null) {
    return [];
  }
  if (
    !Array.isArray(event.modelCalls) ||
    event.modelCalls.length > MAX_AGENTIC_MODEL_CALLS ||
    event.modelCalls.length !== completedCount
  ) {
    throw new Error('RAG metering header contains invalid agentic model calls');
  }

  return event.modelCalls.map((call, index) => {
    const inputTokens = getNonnegativeInteger(call?.inputTokens);
    const outputTokens = getNonnegativeInteger(call?.outputTokens);
    const totalTokens = getNonnegativeInteger(call?.totalTokens);
    const cacheReadTokens = getNonnegativeInteger(call?.cacheReadTokens) ?? 0;
    const cacheWriteTokens = getNonnegativeInteger(call?.cacheWriteTokens) ?? 0;
    const reasoningTokens = getNonnegativeInteger(call?.reasoningTokens) ?? 0;
    const model =
      typeof call?.model === 'string' && SAFE_MODEL_IDENTIFIER.test(call.model)
        ? call.model
        : undefined;
    if (
      !getSafeIdentifier(call?.callId) ||
      call?.seq !== index ||
      call?.provider !== 'azureOpenAI' ||
      model == null ||
      inputTokens == null ||
      outputTokens == null ||
      totalTokens == null ||
      totalTokens < inputTokens + outputTokens ||
      cacheReadTokens + cacheWriteTokens > inputTokens ||
      reasoningTokens > outputTokens
    ) {
      throw new Error('RAG metering header contains an invalid completed model call');
    }

    return {
      callId: call.callId,
      seq: index,
      model,
      provider: 'azureOpenAI',
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: totalTokens,
      ...(cacheReadTokens > 0 || cacheWriteTokens > 0
        ? {
            input_token_details: {
              cache_read: cacheReadTokens,
              cache_creation: cacheWriteTokens,
            },
          }
        : {}),
      ...(reasoningTokens > 0 ? { output_token_details: { reasoning: reasoningTokens } } : {}),
    };
  });
};

const resolveClassification = (req) => {
  const values = [
    req?.body?.dataClassification,
    req?.body?.classification,
    req?.body?.classificationMode,
  ];
  return values.includes('protected_b') ? 'protected_b' : 'unclassified';
};

const resolveInteractionMode = (req) => {
  const directMode = req?.body?.interactionMode;
  if (directMode === 'chat' || directMode === 'work') {
    return directMode;
  }

  const spec = typeof req?.body?.spec === 'string' ? req.body.spec.toLowerCase() : '';
  if (spec.includes('work') || spec.includes('sol')) {
    return 'work';
  }
  if (spec.includes('chat') || spec.includes('terra')) {
    return 'chat';
  }
  return 'unknown';
};

const createRagMeteringRequest = (req, operation) => {
  if (!ALLOWED_RAG_OPERATIONS.has(operation)) {
    throw new Error(`Unsupported RAG metering operation: ${operation}`);
  }
  const eventId = randomUUID();
  const requestId = getSafeIdentifier(req?.id) ?? getSafeIdentifier(req?.requestId) ?? randomUUID();
  return {
    eventId,
    requestId,
    operation,
    startedAt: Date.now(),
    headers: {
      'X-Nova-Metering-Schema': String(METERING_SCHEMA_VERSION),
      'X-Nova-Metering-Event-Id': eventId,
      'X-Nova-Request-Id': requestId,
    },
  };
};

const createCodeInterpreterMeteringRequest = (req, operation) => {
  if (!ALLOWED_CODE_INTERPRETER_OPERATIONS.has(operation)) {
    throw new Error(`Unsupported Code Interpreter metering operation: ${operation}`);
  }
  const eventId = randomUUID();
  const requestId = getSafeIdentifier(req?.id) ?? getSafeIdentifier(req?.requestId) ?? randomUUID();
  return {
    eventId,
    requestId,
    operation,
    startedAt: Date.now(),
    headers: {
      'X-Nova-Metering-Schema': String(METERING_SCHEMA_VERSION),
      'X-Nova-Metering-Event-Id': eventId,
      'X-Nova-Metering-Operation': operation,
      'X-Nova-Request-Id': requestId,
    },
  };
};

const parseServiceUsageHeader = ({
  headerValue,
  expectedEventId,
  expectedOperation,
  service,
  allowedOperations,
  usageUnits,
  allowedOutcomes,
  sourceComponent,
  includeAgenticModelCalls = false,
}) => {
  if (typeof headerValue !== 'string' || headerValue.length === 0) {
    return null;
  }
  if (headerValue.length > MAX_HEADER_CHARS) {
    throw new Error(`${service} metering header exceeds the allowed size`);
  }

  const event = JSON.parse(headerValue);
  if (
    event?.schemaVersion !== METERING_SCHEMA_VERSION ||
    event?.service !== service ||
    event?.eventId !== expectedEventId ||
    !getSafeIdentifier(event.eventId) ||
    !allowedOperations.has(event.operation) ||
    (expectedOperation != null && event.operation !== expectedOperation) ||
    event.coverage !== 'measured' ||
    !allowedOutcomes.has(event.outcome)
  ) {
    throw new Error(`${service} metering header failed contract validation`);
  }

  const occurredAt = new Date(event.occurredAt);
  if (Number.isNaN(occurredAt.getTime())) {
    throw new Error(`${service} metering header contains an invalid timestamp`);
  }

  const usage = [];
  for (const [metric, unit] of usageUnits) {
    const value = getNonnegativeNumber(event.usage?.[metric]);
    if (value != null) {
      usage.push({ metric, unit, value });
    }
  }
  if (usage.length === 0) {
    throw new Error(`${service} metering header contains no recognized usage facts`);
  }

  return {
    schemaVersion: METERING_SCHEMA_VERSION,
    eventId: event.eventId,
    occurredAt,
    service,
    operation: event.operation,
    requestId: getSafeIdentifier(event.requestId),
    serviceRequestId: getSafeIdentifier(event.serviceRequestId),
    durationMs: getNonnegativeNumber(event.durationMs),
    outcome: event.outcome,
    coverage: 'measured',
    usage,
    ...(includeAgenticModelCalls ? { modelCalls: parseAgenticModelCalls(event) } : {}),
    source: {
      component: sourceComponent,
      adapterVersion: METERING_SCHEMA_VERSION,
      serviceVersion: getBoundedString(event.source?.serviceVersion),
    },
  };
};

const parseRagUsageHeader = ({ headerValue, expectedEventId, expectedOperation }) => {
  const parsed = parseServiceUsageHeader({
    headerValue,
    expectedEventId,
    expectedOperation,
    service: 'rag',
    allowedOperations: ALLOWED_RAG_OPERATIONS,
    usageUnits: RAG_USAGE_UNITS,
    allowedOutcomes: RAG_OUTCOMES,
    sourceComponent: 'standard_upload_rag',
    includeAgenticModelCalls: true,
  });
  if (parsed?.operation === 'agentic_rag_query') {
    parsed.source.component = 'agentic_rag';
  }
  return parsed;
};

const parseCodeInterpreterUsageHeader = ({ headerValue, expectedEventId, expectedOperation }) =>
  parseServiceUsageHeader({
    headerValue,
    expectedEventId,
    expectedOperation,
    service: 'code_interpreter',
    allowedOperations: ALLOWED_CODE_INTERPRETER_OPERATIONS,
    usageUnits: CODE_INTERPRETER_USAGE_UNITS,
    allowedOutcomes: CODE_INTERPRETER_OUTCOMES,
    sourceComponent: 'codeapi_gateway',
  });

const getUsageHeader = (response) => {
  if (typeof response?.headers?.get === 'function') {
    return response.headers.get(RAG_USAGE_HEADER);
  }
  return response?.headers?.[RAG_USAGE_HEADER];
};

const persistServiceUsage = async ({ req, event, meteringRequest, serviceLabel }) => {
  const userId = req?.user?.id;
  if (!mongoose.isValidObjectId(userId)) {
    throw new Error(`${serviceLabel} metering request does not have a valid user`);
  }

  const record = {
    ...event,
    user: userId,
    requestId: event.requestId ?? meteringRequest.requestId,
    conversationId: getBoundedString(req?.body?.conversationId),
    messageId: getBoundedString(req?.body?.messageId),
    runId: getBoundedString(req?._resumableStreamId ?? req?.body?.runId),
    classification: resolveClassification(req),
    interactionMode: resolveInteractionMode(req),
    costCad: 0,
    creditValue: 0,
    billableToUser: false,
  };
  const { ServiceUsageEvent } = require('~/db/models');

  const result = await ServiceUsageEvent.updateOne(
    { eventId: record.eventId },
    { $setOnInsert: record },
    { upsert: true, setDefaultsOnInsert: true },
  );
  return {
    record: await ServiceUsageEvent.findOne({ eventId: record.eventId }).lean(),
    isNew: result.upsertedCount === 1,
  };
};

const recordRagServiceUsage = async ({ req, response, meteringRequest, strict = false }) => {
  try {
    const headerValue = getUsageHeader(response);
    const parsedEvent = parseRagUsageHeader({
      headerValue,
      expectedEventId: meteringRequest.eventId,
      expectedOperation: meteringRequest.operation,
    });
    if (strict && parsedEvent == null) {
      throw new Error('RAG metering header is required for billable agentic usage');
    }
    const event = parsedEvent ?? {
      schemaVersion: METERING_SCHEMA_VERSION,
      eventId: meteringRequest.eventId,
      occurredAt: new Date(meteringRequest.startedAt),
      service: 'rag',
      operation: meteringRequest.operation,
      requestId: meteringRequest.requestId,
      durationMs: Math.max(0, Date.now() - meteringRequest.startedAt),
      outcome: response?.status >= 400 ? 'error' : 'success',
      coverage: 'unavailable',
      usage: [{ metric: 'requests', unit: 'request', value: 1 }],
      source: {
        component: 'nova_rag_client',
        adapterVersion: METERING_SCHEMA_VERSION,
      },
    };

    const { modelCalls = [], ...persistedEvent } = event;
    if (strict && event.operation === 'agentic_rag_query') {
      persistedEvent.billingStatus = 'pending';
      persistedEvent.billingUpdatedAt = new Date();
    }
    const persisted = await persistServiceUsage({
      req,
      event: persistedEvent,
      meteringRequest,
      serviceLabel: 'RAG',
    });
    return { ...persisted, modelCalls };
  } catch (error) {
    logger.warn('[service-metering] Failed to persist RAG usage fact', {
      eventId: meteringRequest?.eventId,
      message: error?.message,
    });
    if (strict) {
      throw error;
    }
    return null;
  }
};

const finalizeRagServiceUsageBilling = async ({ eventId, status }) => {
  if (!getSafeIdentifier(eventId) || !['recorded', 'failed'].includes(status)) {
    throw new Error('Invalid RAG billing finalization');
  }
  const { ServiceUsageEvent } = require('~/db/models');
  const event = await ServiceUsageEvent.findOneAndUpdate(
    {
      eventId,
      service: 'rag',
      operation: 'agentic_rag_query',
      ...(status === 'failed' ? { billingStatus: { $ne: 'recorded' } } : {}),
    },
    {
      $set: {
        billingStatus: status,
        billingUpdatedAt: new Date(),
      },
    },
    { new: true },
  ).lean();
  if (!event && status === 'recorded') {
    throw new Error('RAG billing event was not found for finalization');
  }
  return event;
};

const claimRagServiceUsageBilling = async (eventId) => {
  if (!getSafeIdentifier(eventId)) {
    throw new Error('Invalid RAG billing event identifier');
  }
  const { ServiceUsageEvent } = require('~/db/models');
  return await ServiceUsageEvent.findOneAndUpdate(
    {
      eventId,
      service: 'rag',
      operation: 'agentic_rag_query',
      $or: [
        { billingStatus: { $in: ['pending', 'failed'] } },
        {
          billingStatus: 'processing',
          billingUpdatedAt: { $lt: new Date(Date.now() - RAG_BILLING_LEASE_MS) },
        },
      ],
    },
    {
      $set: {
        billingStatus: 'processing',
        billingUpdatedAt: new Date(),
      },
    },
    { new: true },
  ).lean();
};

const resolveCodeInterpreterFallbackOutcome = (response, result) => {
  const statusText = `${result?.status ?? ''} ${result?.message ?? ''}`;
  if (
    response?.status === 408 ||
    response?.status === 504 ||
    result?.code === 124 ||
    /timed?\s*out|timeout/i.test(statusText)
  ) {
    return 'timeout';
  }
  if (response?.status >= 400 || (result?.code != null && result.code !== 0)) {
    return 'error';
  }
  return 'success';
};

const recordCodeInterpreterServiceUsage = async ({ req, response, result, meteringRequest }) => {
  try {
    const parsedEvent = parseCodeInterpreterUsageHeader({
      headerValue: getUsageHeader(response),
      expectedEventId: meteringRequest.eventId,
      expectedOperation: meteringRequest.operation,
    });
    const event = parsedEvent ?? {
      schemaVersion: METERING_SCHEMA_VERSION,
      eventId: meteringRequest.eventId,
      occurredAt: new Date(meteringRequest.startedAt),
      service: 'code_interpreter',
      operation: meteringRequest.operation,
      requestId: meteringRequest.requestId,
      durationMs: Math.max(0, Date.now() - meteringRequest.startedAt),
      outcome: resolveCodeInterpreterFallbackOutcome(response, result),
      coverage: 'unavailable',
      usage: [{ metric: 'requests', unit: 'request', value: 1 }],
      source: {
        component: 'nova_codeapi_client',
        adapterVersion: METERING_SCHEMA_VERSION,
      },
    };

    return await persistServiceUsage({
      req,
      event,
      meteringRequest,
      serviceLabel: 'Code Interpreter',
    });
  } catch (error) {
    logger.warn('[service-metering] Failed to persist Code Interpreter usage fact', {
      eventId: meteringRequest?.eventId,
      message: error?.message,
    });
    return null;
  }
};

module.exports = {
  createCodeInterpreterMeteringRequest,
  createRagMeteringRequest,
  claimRagServiceUsageBilling,
  finalizeRagServiceUsageBilling,
  parseCodeInterpreterUsageHeader,
  parseRagUsageHeader,
  recordCodeInterpreterServiceUsage,
  recordRagServiceUsage,
};

const express = require('express');
const crypto = require('crypto');
const { logger } = require('@librechat/data-schemas');
const {
  countTokens,
  isEnabled,
  getBalanceConfig,
  getTransactionsConfig,
  recordCollectedUsage,
  aggregateBillableUsage,
  normalizeOpenAIResponsesUsage,
  GenerationJobManager,
  getGuardrailError,
  measureProcessingSpan,
  startProcessingTiming,
} = require('@librechat/api');
const {
  Constants,
  ContentTypes,
  EModelEndpoint,
  Tools,
  ViolationTypes,
} = require('librechat-data-provider');
const {
  saveConvo,
  saveMessage,
  getConvo,
  spendTokens,
  spendStructuredTokens,
} = require('~/models');
const { buildUsageCost } = require('~/app/clients/BaseClient');
const { checkBalance } = require('~/models/balanceMethods');
const {
  requireJwtAuth,
  checkBan,
  uaParser,
  configMiddleware,
  messageIpLimiter,
  messageUserLimiter,
} = require('~/server/middleware');
const {
  saveResearchRun,
  reserveResearchRun,
  appendResearchRunEvent,
  getResearchRun,
  getResearchRunForResponseMessage,
  getLatestResearchRunForConversation,
} = require('~/server/services/ResearchRunStore');
const { getEffectiveDeepResearchEnv } = require('~/server/services/AICapabilitiesService');
const { resolveModelBillingPolicy } = require('~/server/services/ModelBillingService');
const { getProtectedBConfig } = require('~/server/services/ProtectedBService');
const { trackAuditEvent } = require('~/server/services/AuditService');
const {
  screenResearchOutput,
  screenResearchSources,
  screenResearchRequest,
  screenResearchProviderInput,
  withResearchGuardrails,
  withResearchReadSignal,
  storedResearchClassification,
  researchGuardrailErrorText,
  sendResearchGuardrailRejection,
} = require('~/server/services/ResearchGuardrails');
const {
  STAGE_LABELS,
  buildRunStep,
  getWorkerConfig,
  createMessageStep,
  callResearchWorker,
  callAzureDeepResearch,
  callAzureDeepResearchClarification,
  prepareAzureDeepResearch,
  prepareAzureDeepResearchClarification,
  isDeepResearchEnabled,
  isProtectedBResearchEnabled,
  isAzureDeepResearchProvider,
  resolveResearchKind,
  isProtectedBSourceAnalysisKind,
  buildWorkerRequest,
  buildResearchMarkdown,
  filterRelevantSearchSources,
  fetchNovaSearxngSourcesForQueries,
  splitSourcesByDomainPolicy,
  enrichWebSourcesWithContent,
  enrichSelectedSourceContent,
  summarizeActivitySources,
  summarizeActivityEvidence,
  buildDeepResearchSearchQueries,
  getSearchSourceRelevanceThreshold,
  resolveConversationId,
  resolveResearchMode,
  resolveReportDepth,
  resolveSourceProfile,
  resolveIncludeWeb,
  resolveSearchProvider,
  assertWorkerConfig,
  assertAllowedClassification,
  assertProtectedBSourceAnalysisRequest,
  assertSelectedSourceScope,
  resolveProtectedBSourceAnalysisSources,
  formatDeepResearchErrorMessage,
  serializeDeepResearchError,
} = require('~/server/services/ResearchService');

const router = express.Router();
const runs = new Map();
const DEFAULT_MAX_ACTIVE_RESEARCH_RUNS_PER_USER = 1;
const DEFAULT_MAX_ACTIVE_RESEARCH_RUNS_PER_ORG = 5;
const DEFAULT_DEEP_RESEARCH_TIMEOUT_MS = 900000;
const { LIMIT_MESSAGE_IP, LIMIT_MESSAGE_USER } = process.env ?? {};
const messageLimiters = [
  ...(isEnabled(LIMIT_MESSAGE_IP) ? [messageIpLimiter] : []),
  ...(isEnabled(LIMIT_MESSAGE_USER) ? [messageUserLimiter] : []),
];

function toHttpError(res, error) {
  if (res.headersSent) {
    return res;
  }
  if (sendResearchGuardrailRejection(res, error)) {
    return res;
  }
  const status = error?.statusCode || error?.status || 500;
  return res.status(status).json({
    error: formatDeepResearchErrorMessage(error),
  });
}

function getTenantId(user) {
  const tenantId = user?.tenantId ?? user?.organizationId ?? user?.orgId;
  return tenantId == null ? undefined : String(tenantId);
}

async function checkResearchQuota({ req, res, body, preparedCall, context }) {
  const balance = getBalanceConfig(req.config);
  if (balance?.enabled !== true) {
    return;
  }

  const requestInput = preparedCall?.request?.input;
  if (typeof requestInput !== 'string' || requestInput.trim() === '') {
    return;
  }

  try {
    await checkBalance({
      req,
      res,
      txData: {
        user: req.user.id,
        tokenType: 'prompt',
        amount: await countTokens(requestInput),
        endpoint: body.endpoint || EModelEndpoint.azureOpenAI,
        provider: preparedCall.billing.provider,
        model: preparedCall.billing.model,
        context,
        assignmentRole: preparedCall.assignmentKey,
      },
    });
  } catch (error) {
    if (error?.message?.includes(ViolationTypes.TOKEN_BALANCE)) {
      error.statusCode = 429;
    }
    throw error;
  }
}

async function processResearchUsage({
  req,
  body,
  response,
  billing,
  assignmentKey,
  conversationId,
  messageId,
  context,
  runId,
}) {
  if (response?.status !== 'completed') {
    return { status: 'not_billable' };
  }

  const endpoint = body.endpoint || EModelEndpoint.azureOpenAI;
  const usage = normalizeOpenAIResponsesUsage(response?.usage, {
    ...billing,
    endpoint,
  });
  if (!usage) {
    logger.warn('[DeepResearch] Azure response did not contain valid token usage', {
      responseId: response?.id,
      conversationId,
      messageId,
      context,
    });
    return { status: 'missing' };
  }

  const billable = aggregateBillableUsage([usage]);
  const cacheWrite = Number(usage.input_token_details?.cache_creation ?? 0);
  const summary = {
    input: billable.input_tokens,
    output: billable.output_tokens,
    cacheWrite,
    cacheRead: billable.cached_input_tokens,
  };
  const event = {
    ...usage,
    ...(runId ? { runId } : {}),
    seq: 0,
  };

  let billingPolicy = req.modelBillingPolicy;
  if (!billingPolicy) {
    try {
      billingPolicy = await resolveModelBillingPolicy({
        req,
        endpoint,
        provider: billing.provider,
        model: billing.model,
        context,
        assignmentRole: assignmentKey,
      });
    } catch (error) {
      logger.error('[DeepResearch] Failed to resolve usage billing policy', error);
      return { status: 'recording_failed', usage, summary, event };
    }
  }

  let status = 'recorded';
  try {
    await recordCollectedUsage(
      { spendTokens, spendStructuredTokens },
      {
        user: req.user.id,
        tenantId: getTenantId(req.user),
        conversationId,
        collectedUsage: [usage],
        context,
        messageId,
        balance: getBalanceConfig(req.config),
        transactions: getTransactionsConfig(req.config),
        endpoint,
        provider: billing.provider,
        agent_id: body.agent_id,
        model: billing.model,
        awaitWrites: true,
        ...(billingPolicy ? { billingPolicy } : {}),
      },
    );
  } catch (error) {
    status = 'recording_failed';
    logger.error('[DeepResearch] Failed to record Azure token usage', error);
  }

  let usageCost;
  if (req.config?.interfaceConfig?.contextCost === true) {
    try {
      const calculatedUsageCost = await buildUsageCost({
        req,
        promptTokens: billable.input_tokens,
        cachedInputTokens: billable.cached_input_tokens,
        completionTokens: billable.output_tokens,
        model: billing.model,
        endpoint,
        provider: billing.provider,
        billingPolicy,
        context,
        assignmentRole: assignmentKey,
      });
      if (Number.isFinite(calculatedUsageCost?.totalCost)) {
        usageCost = calculatedUsageCost;
      }
    } catch (error) {
      logger.error('[DeepResearch] Failed to calculate display usage cost', error);
    }
  }

  if (usageCost != null) {
    summary.cost = usageCost.totalCost;
    event.cost = usageCost.totalCost;
  }
  return { status, usage, summary, event, usageCost };
}

async function getPersistedResearchRun(req, runId) {
  return (
    (await getResearchRun(runId)) ||
    (await getResearchRunForResponseMessage({
      userId: req.user.id,
      responseMessageId: runId,
    })) ||
    (await getLatestResearchRunForConversation({
      userId: req.user.id,
      conversationId: runId,
    }))
  );
}

function appendMessageIds(messages = [], nextMessageIds = []) {
  return [...new Set([...messages, ...nextMessageIds].filter(Boolean))];
}

function getOptionalString(...values) {
  return values.find((value) => typeof value === 'string' && value.trim() !== '') || undefined;
}

function getResearchIdentityFields(body = {}, existing = {}) {
  const existingIdentity = existing ?? {};
  const agentId = getOptionalString(body.agent_id, existingIdentity.agent_id);
  const assistantId = getOptionalString(body.assistant_id, existingIdentity.assistant_id);
  return {
    ...(agentId ? { agent_id: agentId } : {}),
    ...(assistantId ? { assistant_id: assistantId } : {}),
  };
}

function getReportDepthForMode(mode) {
  if (mode === 'lite') {
    return 'brief';
  }
  if (mode === 'default') {
    return 'standard';
  }
  return 'deep';
}

function getOrgIdentifier(user) {
  return (
    user?.organizationId?.toString?.() ||
    user?.orgId?.toString?.() ||
    user?.tenantId?.toString?.() ||
    user?.workspaceId?.toString?.() ||
    user?.workspace_id?.toString?.() ||
    null
  );
}

function getPositiveEnvNumber(env, key, fallback) {
  const value = Number(env?.[key]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function getDeepResearchTimeoutMs(env) {
  return getPositiveEnvNumber(
    env,
    'DEEP_RESEARCH_REQUEST_TIMEOUT_MS',
    DEFAULT_DEEP_RESEARCH_TIMEOUT_MS,
  );
}

function getMaxActiveRunsPerUser(env) {
  return getPositiveEnvNumber(
    env,
    'DEEP_RESEARCH_MAX_ACTIVE_RUNS_PER_USER',
    DEFAULT_MAX_ACTIVE_RESEARCH_RUNS_PER_USER,
  );
}

function getMaxActiveRunsPerOrg(env) {
  return getPositiveEnvNumber(
    env,
    'DEEP_RESEARCH_MAX_ACTIVE_RUNS_PER_ORG',
    DEFAULT_MAX_ACTIVE_RESEARCH_RUNS_PER_ORG,
  );
}

function getSourceDomain(source) {
  if (typeof source?.sourceDomain === 'string') {
    return source.sourceDomain;
  }
  if (typeof source?.metadata?.sourceDomain === 'string') {
    return source.metadata.sourceDomain;
  }
  if (typeof source?.url !== 'string') {
    return null;
  }
  try {
    return new URL(source.url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function getSourceDomains(sources = []) {
  return [
    ...new Set(
      sources
        .map(getSourceDomain)
        .filter((domain) => typeof domain === 'string' && domain.trim() !== ''),
    ),
  ].slice(0, 25);
}

function getResearchClassification(workerPayload, body = {}) {
  return workerPayload?.classification === 'protected_b' ||
    body?.dataClassification === 'protected_b' ||
    body?.classificationMode === 'protected_b'
    ? 'protected_b'
    : 'unclassified';
}

function getResearchKind(workerPayload, body = {}) {
  return workerPayload?.research_kind || resolveResearchKind(body);
}

function isSourceAnalysisRun(workerPayload, body = {}) {
  return isProtectedBSourceAnalysisKind(getResearchKind(workerPayload, body));
}

function getResearchSender(workerPayload, body = {}) {
  return isSourceAnalysisRun(workerPayload, body) ? 'Source Analysis' : 'Deep Research';
}

function getResearchModelFallback(workerPayload, body = {}) {
  return isSourceAnalysisRun(workerPayload, body) ? 'source_analysis' : 'deep_research';
}

function buildResearchAuditMetadata({
  req,
  body = {},
  workerPayload,
  result,
  status,
  startedAt,
  completedAt,
  requestMessageId,
  responseMessageId,
  error,
}) {
  const sources = Array.isArray(result?.sources) ? result.sources : [];
  const usageAccounting = result?.usageAccounting;
  const completedTime = completedAt ?? Date.now();
  const researchKind = getResearchKind(workerPayload, body);
  const classification = getResearchClassification(workerPayload, body);
  return {
    deepResearch: true,
    sourceAnalysis: isProtectedBSourceAnalysisKind(researchKind),
    researchKind,
    conversationId: workerPayload?.conversation_id ?? body.conversationId,
    userMessageId: requestMessageId ?? body.messageId,
    responseMessageId,
    endpoint: body.endpoint,
    model: body.model || body.agent_id || getResearchModelFallback(workerPayload, body),
    agentId: body.agent_id,
    assistantId: body.assistant_id,
    classification,
    dataClassification: classification,
    organizationId: getOrgIdentifier(req.user),
    status,
    provider: workerPayload?.search_provider,
    mode: workerPayload?.mode,
    reportDepth: workerPayload?.report_depth,
    sourceProfile: workerPayload?.source_profile,
    includeWeb: workerPayload?.include_web,
    sourceDomains: isProtectedBSourceAnalysisKind(researchKind) ? [] : getSourceDomains(sources),
    sourceIds: sources.map((source) => source.id || source.file_id || source.knowledge_base_id),
    sourceTypes: [...new Set(sources.map((source) => source.type).filter(Boolean))],
    sourceCount: sources.length,
    evidenceCount: Array.isArray(result?.evidence) ? result.evidence.length : 0,
    durationMs: typeof startedAt === 'number' ? Math.max(0, completedTime - startedAt) : undefined,
    usageStatus: usageAccounting?.status,
    inputTokens: usageAccounting?.summary?.input,
    outputTokens: usageAccounting?.summary?.output,
    totalTokens:
      usageAccounting?.usage?.total_tokens ??
      (usageAccounting?.summary
        ? usageAccounting.summary.input +
          usageAccounting.summary.output +
          usageAccounting.summary.cacheRead +
          usageAccounting.summary.cacheWrite
        : undefined),
    cacheWriteTokens: usageAccounting?.summary?.cacheWrite,
    cachedInputTokens: usageAccounting?.summary?.cacheRead,
    reasoningTokens: usageAccounting?.usage?.output_token_details?.reasoning,
    usageCost: usageAccounting?.summary?.cost,
    errorCode: error?.code,
    guardrailErrorId: getGuardrailError(error)?.guardrail.errorId,
    activeRuns: error?.metadata?.activeRuns,
    maxActiveRuns: error?.metadata?.maxActiveRuns,
    activeOrgRuns: error?.metadata?.activeOrgRuns,
    maxActiveOrgRuns: error?.metadata?.maxActiveOrgRuns,
    reason: error?.message,
  };
}

async function trackDeepResearchAudit(req, { outcome, metadata }) {
  await trackAuditEvent(req, {
    eventName: outcome === 'success' ? 'audit.chat.completed' : 'audit.chat.rejected',
    category: 'chat',
    outcome,
    markHandled: outcome !== 'success',
    metadata,
  });
}

function createConversation({
  body,
  conversationId,
  requestMessageId,
  responseMessageId,
  existingConversation,
}) {
  const researchKind = resolveResearchKind(body);
  const classification = isProtectedBSourceAnalysisKind(researchKind)
    ? 'protected_b'
    : 'unclassified';
  return {
    ...(existingConversation ?? {}),
    conversationId,
    endpoint: body.endpoint || existingConversation?.endpoint,
    endpointType: body.endpointType || existingConversation?.endpointType,
    model: body.model || existingConversation?.model,
    ...getResearchIdentityFields(body, existingConversation),
    title:
      existingConversation?.title ||
      body.text?.slice(0, 80) ||
      (isProtectedBSourceAnalysisKind(researchKind) ? 'Source Analysis' : 'Deep Research'),
    messages: appendMessageIds(existingConversation?.messages, [
      requestMessageId,
      responseMessageId,
    ]),
    classification,
    dataClassification: classification,
  };
}

function createRequestMessage({ body, conversationId, requestMessageId, parentMessageId }) {
  const researchKind = resolveResearchKind(body);
  const classification = isProtectedBSourceAnalysisKind(researchKind)
    ? 'protected_b'
    : 'unclassified';
  // Processing timing is server-measured and belongs to responses only.
  const { processingTiming: _processingTiming, ...requestBody } = body;
  return {
    ...requestBody,
    text: body.text || '',
    sender: 'User',
    conversationId,
    messageId: requestMessageId,
    parentMessageId,
    isCreatedByUser: true,
    metadata: {
      ...(body.metadata ?? {}),
      classification,
      dataClassification: classification,
      deepResearch: true,
      researchKind,
    },
  };
}

function createResponseMessage({
  body,
  markdown,
  result,
  conversationId,
  requestMessageId,
  responseMessageId,
}) {
  const researchKind = resolveResearchKind(body);
  const classification = isProtectedBSourceAnalysisKind(researchKind)
    ? 'protected_b'
    : 'unclassified';
  const attachments = buildSourceAttachments({
    result,
    conversationId,
    responseMessageId,
  });

  const toolContent = buildToolCallContent({
    result,
    conversationId,
  });

  return {
    sender: isProtectedBSourceAnalysisKind(researchKind) ? 'Source Analysis' : 'Deep Research',
    text: markdown,
    endpoint: body.endpoint,
    model:
      body.model ||
      body.agent_id ||
      (isProtectedBSourceAnalysisKind(researchKind) ? 'source_analysis' : 'deep_research'),
    ...getResearchIdentityFields(body),
    conversationId,
    messageId: responseMessageId,
    parentMessageId: requestMessageId,
    isCreatedByUser: false,
    ...(Number.isFinite(result?.responseTokenCount)
      ? { tokenCount: result.responseTokenCount }
      : {}),
    unfinished: false,
    error: false,
    content: [
      ...toolContent,
      {
        type: ContentTypes.TEXT,
        text: markdown,
      },
    ],
    attachments,
    metadata: {
      classification,
      dataClassification: classification,
      researchKind,
      ...(result?.usageAccounting?.summary ? { usage: result.usageAccounting.summary } : {}),
      ...(result?.usageAccounting?.usageCost
        ? { usageCost: result.usageAccounting.usageCost }
        : {}),
      deepResearch: {
        researchKind,
        sourceAnalysis: isProtectedBSourceAnalysisKind(researchKind),
        sources: result?.sources ?? [],
        evidence: result?.evidence ?? [],
        steps: result?.steps ?? [],
        metrics: result?.metrics ?? {},
      },
    },
  };
}

function createErrorResponseMessage({
  body,
  error,
  steps = [],
  conversationId,
  requestMessageId,
  responseMessageId,
  usageAccounting,
  tokenCount,
}) {
  const researchKind = resolveResearchKind(body);
  const classification = isProtectedBSourceAnalysisKind(researchKind)
    ? 'protected_b'
    : 'unclassified';
  const guardrailErrorText = researchGuardrailErrorText(error);
  const errorMessage = guardrailErrorText ?? formatDeepResearchErrorMessage(error);
  const toolContent = buildToolCallContent({
    result: { steps },
    conversationId,
  });

  return {
    sender: isProtectedBSourceAnalysisKind(researchKind) ? 'Source Analysis' : 'Deep Research',
    text: errorMessage,
    endpoint: body.endpoint,
    model:
      body.model ||
      body.agent_id ||
      (isProtectedBSourceAnalysisKind(researchKind) ? 'source_analysis' : 'deep_research'),
    ...getResearchIdentityFields(body),
    conversationId,
    messageId: responseMessageId,
    parentMessageId: requestMessageId,
    isCreatedByUser: false,
    ...(Number.isFinite(tokenCount) ? { tokenCount } : {}),
    unfinished: false,
    error: true,
    content: [
      ...toolContent,
      // A guardrail refusal is rendered from its content-free record, localized like chat.
      guardrailErrorText
        ? { type: ContentTypes.ERROR, [ContentTypes.ERROR]: guardrailErrorText }
        : { type: ContentTypes.TEXT, text: errorMessage },
    ],
    metadata: {
      classification,
      dataClassification: classification,
      researchKind,
      ...(usageAccounting?.summary ? { usage: usageAccounting.summary } : {}),
      ...(usageAccounting?.usageCost ? { usageCost: usageAccounting.usageCost } : {}),
      deepResearch: {
        researchKind,
        sourceAnalysis: isProtectedBSourceAnalysisKind(researchKind),
        steps,
        error: errorMessage,
      },
    },
  };
}

function resolveRunSearchProvider({ isSourceAnalysis, researchEnv }) {
  return resolveSearchProvider(isSourceAnalysis ? 'azure_deep_research' : undefined, researchEnv);
}

function buildToolCallContent({ result, conversationId }) {
  const steps = Array.isArray(result?.steps) ? result.steps : [];
  return steps.map((step, index) => ({
    type: ContentTypes.TOOL_CALL,
    [ContentTypes.TOOL_CALL]: {
      id: `${conversationId}:deep_research:${step.id || index}`,
      name: `deep_research_${step.id || index}`,
      type: 'tool_call',
      progress: 2,
      args: JSON.stringify({
        stage: step.id || `stage_${index + 1}`,
        label: step.label || 'Deep Research step',
      }),
      output: JSON.stringify({
        status: step.status || 'completed',
        detail: step.detail || '',
        ...(step.output ? { data: step.output } : {}),
      }),
    },
  }));
}

function parseJsonObject(value) {
  if (!value || typeof value !== 'string') {
    return {};
  }

  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function getStepIdFromToolCall(toolCall, fallback = '') {
  const args = parseJsonObject(toolCall?.args);
  if (typeof args.stage === 'string' && args.stage.trim()) {
    return args.stage;
  }
  if (typeof toolCall?.name === 'string') {
    return toolCall.name.replace(/^deep_research_/, '');
  }
  return fallback;
}

function buildPartialStepTimelineFromEvents(events = [], { status, errorMessage } = {}) {
  const stepByEventId = new Map();
  const eventIds = [];

  for (const event of events) {
    if (event?.event === 'on_run_step') {
      const runStep = event.data;
      const toolCall = runStep?.stepDetails?.tool_calls?.[0];
      if (!toolCall?.name?.startsWith?.('deep_research_')) {
        continue;
      }

      const output = parseJsonObject(toolCall.output);
      const id = runStep.id;
      if (!stepByEventId.has(id)) {
        eventIds.push(id);
      }
      stepByEventId.set(id, {
        id: getStepIdFromToolCall(toolCall, id),
        label:
          parseJsonObject(toolCall.args).label || STAGE_LABELS[getStepIdFromToolCall(toolCall, id)],
        status: output.status || runStep.status || 'in_progress',
        detail: output.detail,
        output,
      });
      continue;
    }

    if (event?.event === 'on_run_step_completed') {
      const result = event.data?.result;
      const toolCall = result?.tool_call;
      if (!toolCall?.name?.startsWith?.('deep_research_')) {
        continue;
      }

      const output = parseJsonObject(toolCall.output);
      const id = result.id;
      const current = stepByEventId.get(id) ?? {
        id: getStepIdFromToolCall(toolCall, id),
        label:
          parseJsonObject(toolCall.args).label || STAGE_LABELS[getStepIdFromToolCall(toolCall, id)],
      };
      if (!stepByEventId.has(id)) {
        eventIds.push(id);
      }
      stepByEventId.set(id, {
        ...current,
        status: output.status || 'completed',
        detail: output.detail || current.detail,
        output,
      });
    }
  }

  const steps = eventIds.map((id) => stepByEventId.get(id)).filter(Boolean);
  if (status === 'failed' && steps.length > 0) {
    const failedIndex = steps.findLastIndex((step) => step.status !== 'completed');
    const index = failedIndex >= 0 ? failedIndex : steps.length - 1;
    const failedStep = steps[index];
    steps[index] = {
      ...failedStep,
      status: 'failed',
      detail: errorMessage,
      output: {
        ...(failedStep.output ?? {}),
        status: 'failed',
        detail: errorMessage,
      },
    };
  }

  return steps;
}

function buildCompletedStep(id, label, detail, output) {
  return {
    id,
    label,
    status: 'completed',
    detail,
    ...(output ? { output } : {}),
  };
}

function buildCompletedStepTimeline({
  query,
  originalQuery,
  clarification,
  result,
  startedAt,
  researchMode,
  reportDepth,
  sourceProfile,
  searchSummary,
  selectedFileKbSources,
  selectedFileKbContentSources,
  selectedSourceSummary,
  evidenceSummary,
  includeWeb,
  researchKind,
}) {
  const sourceCount = Array.isArray(result?.sources) ? result.sources.length : 0;
  const evidenceCount = Array.isArray(result?.evidence) ? result.evidence.length : 0;
  const elapsedMs = result?.metrics?.elapsed_ms ?? Date.now() - startedAt;
  const isSourceAnalysis = isProtectedBSourceAnalysisKind(researchKind);
  const sourceAnalysisOutput = isSourceAnalysis
    ? {
        researchKind,
        sourceAnalysis: true,
        selectedFileKbSources,
        selectedFileKbContentSources,
        selectedSources: selectedFileKbSources,
        sources: selectedSourceSummary,
      }
    : {};
  let sourceGatheringDetail = 'Web search was disabled for this run.';
  if (isSourceAnalysis) {
    sourceGatheringDetail =
      'Only selected Protected B files and knowledge bases were read; public web search and external URLs were not used.';
  } else if (includeWeb) {
    sourceGatheringDetail = `${searchSummary.provider} kept ${searchSummary.results} of ${searchSummary.candidateResults} candidate sources after relevance filtering; fetched ${searchSummary.excerpts} page excerpts.`;
  }

  return [
    buildCompletedStep(
      'prepare',
      isSourceAnalysis ? 'Source Analysis prepared' : 'Research prepared',
      isSourceAnalysis
        ? `${selectedFileKbSources} selected Protected B source(s) verified; ${selectedFileKbContentSources} had resolved content; web search disabled.`
        : `Mode: ${researchMode}; report depth: ${reportDepth}; source profile: ${sourceProfile}; web search: ${includeWeb ? 'enabled' : 'disabled'}; search provider: ${searchSummary.provider}; selected file/KB sources: ${selectedFileKbSources}`,
      {
        query: originalQuery || query,
        ...(originalQuery && originalQuery !== query ? { refinedQuery: query } : {}),
        ...(clarification ? { clarification } : {}),
        researchKind,
        researchMode,
        reportDepth,
        sourceProfile,
        includeWeb,
        searchProvider: searchSummary.provider,
        plannedSearchQueries: searchSummary.plannedQueries,
        selectedFileKbSources,
        selectedFileKbContentSources,
        selectedSources: selectedFileKbSources,
        sources: selectedSourceSummary,
        ...sourceAnalysisOutput,
      },
    ),
    buildCompletedStep(
      'source_gathering',
      isSourceAnalysis ? 'Selected sources read' : 'Sources searched and read',
      sourceGatheringDetail,
      {
        provider: searchSummary.provider,
        plannedQueries: searchSummary.plannedQueries,
        executedQueries: searchSummary.executedQueries,
        fetchedSources: searchSummary.fetchedSources,
        filteredSources: searchSummary.filteredSources,
        resultCount: searchSummary.results,
        candidateResultCount: searchSummary.candidateResults,
        filteredResultCount: searchSummary.filteredResults,
        relevanceThreshold: searchSummary.relevanceThreshold,
        excerptCount: searchSummary.excerpts,
        ...sourceAnalysisOutput,
      },
    ),
    buildCompletedStep(
      'evidence_synthesis',
      isSourceAnalysis ? 'Source evidence mapped' : 'Evidence synthesized',
      isSourceAnalysis
        ? `${evidenceCount} source reference(s) mapped across ${sourceCount} selected source(s).`
        : `${evidenceCount} evidence items across ${sourceCount} sources.`,
      {
        evidenceCount,
        sourceCount,
        evidence: evidenceSummary,
        ...sourceAnalysisOutput,
      },
    ),
    buildCompletedStep(
      'final_report',
      isSourceAnalysis ? 'Source-grounded report generated' : 'Final report generated',
      `Elapsed time: ${elapsedMs}ms.`,
      {
        elapsedMs,
        sourceCount,
        evidenceCount,
        ...sourceAnalysisOutput,
      },
    ),
  ];
}

function buildSourceAttachments({ result, conversationId, responseMessageId }) {
  const sources = Array.isArray(result?.sources) ? result.sources : [];
  const organic = sources
    .filter((source) => source.type === 'web' || source.url)
    .map((source, index) => ({
      title: source.title || source.url || `Source ${index + 1}`,
      link: source.url,
      snippet: source.snippet || source.quote || '',
      sourceBadge: source.sourceBadge || source.source_badge || source.metadata?.sourceBadge,
      sourceDomain: source.sourceDomain || source.source_domain || source.metadata?.sourceDomain,
      sourceProvider: source.metadata?.provider,
      sourceProfile: source.metadata?.sourceProfile,
    }));

  if (organic.length === 0) {
    return [];
  }

  return [
    {
      messageId: responseMessageId,
      conversationId,
      toolCallId: `${responseMessageId}:sources`,
      name: `deep_research_sources_${responseMessageId}`,
      type: Tools.web_search,
      [Tools.web_search]: {
        turn: 0,
        organic,
        topStories: [],
        images: [],
        videos: [],
      },
    },
  ];
}

async function emitStage({
  streamId,
  runId,
  stage,
  index,
  status = 'in_progress',
  detail,
  recordEvent,
}) {
  const runStep = buildRunStep({ runId, stage, index, status, detail });
  if (status === 'completed') {
    const toolCall = runStep.stepDetails.tool_calls[0];
    const chunk = {
      event: 'on_run_step_completed',
      data: {
        result: {
          id: runStep.id,
          index,
          tool_call: {
            ...toolCall,
            progress: 1,
          },
        },
      },
    };
    await GenerationJobManager.emitChunk(streamId, chunk);
    await recordEvent?.(chunk);
    return;
  }

  const chunk = {
    event: 'on_run_step',
    data: runStep,
  };
  await GenerationJobManager.emitChunk(streamId, chunk);
  await recordEvent?.(chunk);
}

async function emitFinalReport(streamId, runId, markdown, messageStepIndex) {
  const messageStep = createMessageStep(runId, messageStepIndex);
  await GenerationJobManager.emitChunk(streamId, { event: 'on_run_step', data: messageStep });
  await GenerationJobManager.emitChunk(streamId, {
    event: 'on_message_delta',
    data: {
      id: messageStep.id,
      delta: {
        content: [{ type: 'text', text: markdown }],
      },
    },
  });
}

async function executeResearchRun({
  req,
  body,
  streamId,
  job,
  workerPayload,
  workerConfig,
  researchEnv,
  appConfig,
  preparedCall,
  conversation,
  requestMessage,
  responseMessageId,
  researchRunId,
}) {
  const runId = researchRunId || streamId;
  const stageKeys = Object.keys(STAGE_LABELS);
  const startedAt = Date.now();
  const selectedFileKbSources = workerPayload.sources.filter(
    (source) => source.type !== 'web',
  ).length;
  const selectedFileKbContentSources = workerPayload.sources.filter(
    (source) => source.type !== 'web' && source.content,
  ).length;
  const selectedSourceSummary = summarizeActivitySources(
    workerPayload.sources.filter((source) => source.type !== 'web'),
  );
  const isSourceAnalysis = isProtectedBSourceAnalysisKind(workerPayload.research_kind);
  const isAzureProvider = isAzureDeepResearchProvider(workerPayload.search_provider);
  let usageAccounting = { status: isAzureProvider ? 'pending' : 'not_applicable' };
  const handleTerminalResponse = async ({ response, billing, assignmentKey }) => {
    try {
      usageAccounting = await processResearchUsage({
        req,
        body,
        response,
        billing,
        assignmentKey,
        conversationId: streamId,
        messageId: responseMessageId,
        context: 'deep_research',
        runId: responseMessageId,
      });
    } catch (error) {
      usageAccounting = { status: 'recording_failed' };
      logger.error('[DeepResearch] Terminal usage processing failed', error);
      return;
    }

    if (usageAccounting.event) {
      try {
        await GenerationJobManager.emitChunk(streamId, {
          event: 'on_token_usage',
          data: usageAccounting.event,
        });
      } catch (error) {
        logger.error('[DeepResearch] Failed to emit token usage event', error);
      }
    }
  };
  const sourceAnalysisStageOutput = isSourceAnalysis
    ? {
        researchKind: workerPayload.research_kind,
        sourceAnalysis: true,
        selectedFileKbSources,
        selectedFileOrKbSources: selectedFileKbSources,
        selectedFileKbContentSources,
        contentResolvedSources: selectedFileKbContentSources,
        selectedSources: selectedFileKbSources,
        sources: selectedSourceSummary,
      }
    : {};
  const plannedSearchQueries = workerPayload.include_web
    ? buildDeepResearchSearchQueries(
        workerPayload.query,
        workerPayload.report_depth,
        researchEnv,
        workerPayload.source_profile,
      )
    : [];
  let searchSummary = {
    provider: workerPayload.include_web ? workerPayload.search_provider : 'web_disabled',
    sourceProfile: workerPayload.source_profile,
    results: 0,
    excerpts: 0,
    plannedQueries: plannedSearchQueries,
    executedQueries: [],
    fetchedSources: [],
    candidateResults: 0,
    filteredResults: 0,
    relevanceThreshold: getSearchSourceRelevanceThreshold(researchEnv),
  };

  runs.set(streamId, {
    id: runId,
    userId: req.user.id,
    status: 'running',
    conversationId: streamId,
    startedAt,
    steps: [],
  });
  const runningMetadata = buildResearchAuditMetadata({
    req,
    body,
    workerPayload,
    status: 'running',
    startedAt,
    requestMessageId: requestMessage.messageId,
    responseMessageId,
  });

  const recordedEvents = [];
  const recordEvent = async (event) => {
    const persistedEvent = {
      ...event,
      createdAt: new Date(),
    };
    recordedEvents.push(persistedEvent);
    try {
      await appendResearchRunEvent(runId, persistedEvent);
    } catch (error) {
      logger.warn('[DeepResearch] Failed to persist run event', error);
    }
  };
  const emitResearchStage = (stage, index, status, detail) =>
    emitStage({
      streamId,
      runId: responseMessageId,
      stage,
      index,
      status,
      detail,
      recordEvent,
    });

  try {
    if (!Number.isFinite(requestMessage.tokenCount)) {
      requestMessage.tokenCount = await countTokens(requestMessage.text);
    }
    await saveResearchRun({
      id: runId,
      userId: req.user.id,
      status: 'running',
      conversationId: streamId,
      startedAt,
      requestMessageId: requestMessage.messageId,
      responseMessageId,
      metadata: runningMetadata,
    });
    await saveMessage(req, requestMessage, {
      context: 'api/server/routes/research.js - request message',
    });
    await saveConvo(req, conversation, {
      context: 'api/server/routes/research.js - initial conversation',
    });

    await GenerationJobManager.emitChunk(streamId, {
      created: true,
      message: requestMessage,
      conversation,
      conversationId: streamId,
      streamId,
    });

    const emitSourceGatheringCompleted = (extraOutput = {}) =>
      emitResearchStage('source_gathering', 1, 'completed', {
        output: {
          status: 'completed',
          ...searchSummary,
          ...sourceAnalysisStageOutput,
          ...extraOutput,
        },
      });

    await emitResearchStage('prepare', 0);
    await emitResearchStage('prepare', 0, 'completed', {
      output: {
        status: 'completed',
        query: workerPayload.original_query || workerPayload.query,
        ...(workerPayload.original_query && workerPayload.original_query !== workerPayload.query
          ? { refinedQuery: workerPayload.query }
          : {}),
        ...(workerPayload.clarification ? { clarification: workerPayload.clarification } : {}),
        researchMode: workerPayload.mode,
        reportDepth: workerPayload.report_depth,
        sourceProfile: workerPayload.source_profile,
        searchProvider: workerPayload.search_provider,
        includeWeb: workerPayload.include_web,
        selectedFileOrKbSources: selectedFileKbSources,
        contentResolvedSources: selectedFileKbContentSources,
        sources: selectedSourceSummary,
        plannedSearchQueries,
        researchKind: workerPayload.research_kind,
        sourceAnalysis: isSourceAnalysis,
      },
    });
    await emitResearchStage('source_gathering', 1);

    if (workerPayload.include_web === false) {
      searchSummary = {
        ...searchSummary,
        provider: 'web_disabled',
        results: 0,
        excerpts: 0,
        plannedQueries: [],
        executedQueries: [],
        fetchedSources: [],
      };
      await emitSourceGatheringCompleted();
    } else if (workerPayload.search_provider === 'nova_searxng') {
      const searchResult = await measureProcessingSpan(
        { category: 'retrieval', label: 'web_search' },
        () =>
          fetchNovaSearxngSourcesForQueries(
            plannedSearchQueries,
            researchEnv,
            workerPayload.source_profile,
          ),
      ).catch((error) => {
        logger.warn('[DeepResearch] Nova SearXNG prefetch failed', error);
        return { sources: [], executedQueries: [] };
      });
      const { acceptedSources: candidateWebSources, rejectedSources: policyFilteredWebSources } =
        splitSourcesByDomainPolicy(searchResult.sources, workerPayload.source_policy);
      const webSources = filterRelevantSearchSources(
        candidateWebSources,
        workerPayload.query,
        researchEnv,
      );
      const keptWebSourceIds = new Set(webSources.map((source) => source.id));
      const relevanceFilteredWebSources = candidateWebSources.filter(
        (source) => !keptWebSourceIds.has(source.id),
      );
      const filteredWebSources = [...policyFilteredWebSources, ...relevanceFilteredWebSources];
      const enrichedWebSources = await enrichWebSourcesWithContent(webSources);
      // Fetched pages are untrusted: screened before any of their text is streamed or sent.
      await screenResearchSources(enrichedWebSources, job.abortController.signal);
      searchSummary = {
        provider: 'nova_searxng',
        sourceProfile: workerPayload.source_profile,
        results: webSources.length,
        excerpts: enrichedWebSources.filter((source) => source.content).length,
        candidateResults: searchResult.sources.length,
        policyFilteredResults: policyFilteredWebSources.length,
        filteredResults: filteredWebSources.length,
        relevanceThreshold: getSearchSourceRelevanceThreshold(researchEnv),
        plannedQueries: plannedSearchQueries,
        executedQueries: searchResult.executedQueries,
        fetchedSources: summarizeActivitySources(enrichedWebSources),
        filteredSources: summarizeActivitySources(filteredWebSources, 5),
      };
      // Activity also exposes rejected-source labels and search-engine query metadata.
      await screenResearchOutput(searchSummary, job.abortController.signal);
      workerPayload.sources = [...enrichedWebSources, ...workerPayload.sources];
      await emitSourceGatheringCompleted({
        sources: enrichedWebSources.map((source) => ({
          title: source.title,
          url: source.url,
          hasContent: Boolean(source.content),
          sourceBadge: source.metadata?.sourceBadge,
          sourceDomain: source.metadata?.sourceDomain,
          relevanceScore: source.metadata?.relevanceScore,
          relevanceDecision: source.metadata?.relevanceDecision,
        })),
      });
    } else if (!isAzureProvider) {
      searchSummary = {
        ...searchSummary,
        executedQueries: plannedSearchQueries.map((query) => ({
          provider: workerPayload.search_provider,
          query,
          delegated: true,
        })),
      };
      await emitSourceGatheringCompleted({
        webSearch: workerPayload.web_search,
        executedBy: 'research_worker',
      });
    }

    // Everything released from the result: the report as built for the user, its citations,
    // evidence and provider activity (including provider-generated search queries).
    const screenResult = (value) =>
      screenResearchOutput(
        {
          report: buildResearchMarkdown(value),
          sources: value?.sources,
          evidence: value?.evidence,
          metrics: value?.metrics,
        },
        job.abortController.signal,
      );
    let result;
    // The research model or worker performs its own searches and model calls, which Nova cannot
    // itemize; it is measured as one call and the breakdown is disclosed as partial.
    req.processingTiming?.markUninstrumented();
    if (isAzureProvider) {
      result = await measureProcessingSpan({ category: 'model', label: 'deep_research' }, () =>
        callAzureDeepResearch({
          req,
          appConfig,
          researchEnv,
          payload: workerPayload,
          signal: job.abortController.signal,
          preparedCall,
          onTerminalResponse: handleTerminalResponse,
        }),
      );
      await screenResult(result);
      const azureToolCalls = result?.metrics?.azure?.toolCalls ?? [];
      const azureExecutedQueries = azureToolCalls
        .filter((call) => call.type === 'web_search_call')
        .map((call) => ({
          provider: workerPayload.search_provider,
          query: call.query,
          status: call.status,
          actionType: call.actionType,
          sourceCount: call.sourceCount,
        }));
      searchSummary = {
        ...searchSummary,
        results: Array.isArray(result?.sources) ? result.sources.length : 0,
        excerpts: Array.isArray(result?.sources)
          ? result.sources.filter((source) => source.snippet || source.content).length
          : 0,
        candidateResults: Array.isArray(result?.sources) ? result.sources.length : 0,
        filteredResults: 0,
        executedQueries:
          azureExecutedQueries.length > 0 ? azureExecutedQueries : searchSummary.executedQueries,
        fetchedSources: summarizeActivitySources(result?.sources ?? []),
        filteredSources: [],
      };
      await emitSourceGatheringCompleted({
        webSearch: workerPayload.web_search,
        executedBy: 'azure_responses_api',
      });
      await emitResearchStage('evidence_synthesis', 2);
    } else {
      await emitResearchStage('evidence_synthesis', 2);
      await screenResearchProviderInput(workerPayload, job.abortController.signal);
      result = await measureProcessingSpan({ category: 'tool', label: 'deep_research' }, () =>
        callResearchWorker({
          workerConfig,
          payload: workerPayload,
          signal: job.abortController.signal,
        }),
      );
      await screenResult(result);
    }
    const resultWithSteps = {
      ...result,
      usageAccounting,
      steps: buildCompletedStepTimeline({
        query: workerPayload.query,
        originalQuery: workerPayload.original_query,
        clarification: workerPayload.clarification,
        result,
        startedAt,
        researchMode: workerPayload.mode,
        reportDepth: workerPayload.report_depth,
        sourceProfile: workerPayload.source_profile,
        searchSummary,
        selectedFileKbSources,
        selectedFileKbContentSources,
        selectedSourceSummary,
        evidenceSummary: summarizeActivityEvidence(result?.evidence ?? [], result?.sources ?? []),
        includeWeb: workerPayload.include_web,
        researchKind: workerPayload.research_kind,
      }),
    };

    await emitResearchStage('evidence_synthesis', 2, 'completed', {
      output: {
        status: 'completed',
        evidenceItems: Array.isArray(result?.evidence) ? result.evidence.length : 0,
        sourceCount: Array.isArray(result?.sources) ? result.sources.length : 0,
        researchKind: workerPayload.research_kind,
        sourceAnalysis: isSourceAnalysis,
      },
    });

    await emitResearchStage('final_report', 3);
    const markdown = buildResearchMarkdown(resultWithSteps);
    const persistedResult = {
      ...resultWithSteps,
      responseTokenCount: usageAccounting.summary?.output ?? (await countTokens(markdown)),
    };
    await emitFinalReport(streamId, responseMessageId, markdown, stageKeys.length);

    const responseMessage = createResponseMessage({
      body,
      result: persistedResult,
      markdown,
      conversationId: streamId,
      requestMessageId: requestMessage.messageId,
      responseMessageId,
    });
    // Stop the processing clock immediately before the final save; the saved snapshot is the
    // one delivered in the final event.
    const processingTiming = req.processingTiming?.finalize({ status: 'completed' });
    if (processingTiming) {
      responseMessage.processingTiming = processingTiming;
    }
    const savedResponse = await saveMessage(req, responseMessage, {
      context: 'api/server/routes/research.js - response message',
    });
    const savedConversation = await saveConvo(req, conversation, {
      context: 'api/server/routes/research.js - final conversation',
    });
    const completedAt = Date.now();
    const completedMetadata = buildResearchAuditMetadata({
      req,
      body,
      workerPayload,
      result: persistedResult,
      status: 'completed',
      startedAt,
      completedAt,
      requestMessageId: requestMessage.messageId,
      responseMessageId,
    });

    const completedRun = {
      id: runId,
      userId: req.user.id,
      status: 'completed',
      conversationId: streamId,
      startedAt,
      completedAt,
      requestMessageId: requestMessage.messageId,
      responseMessageId,
      metadata: completedMetadata,
      result: {
        markdown,
        sources: persistedResult?.sources ?? [],
        evidence: persistedResult?.evidence ?? [],
        steps: persistedResult?.steps ?? [],
        metrics: persistedResult?.metrics ?? {},
      },
    };
    runs.set(streamId, completedRun);
    await saveResearchRun(completedRun);
    await emitResearchStage('final_report', 3, 'completed', {
      output: {
        status: 'completed',
        elapsedMs: persistedResult.metrics?.elapsed_ms ?? Date.now() - startedAt,
        sourceCount: Array.isArray(result?.sources) ? result.sources.length : 0,
        evidenceCount: Array.isArray(result?.evidence) ? result.evidence.length : 0,
        researchKind: workerPayload.research_kind,
        sourceAnalysis: isSourceAnalysis,
      },
    });
    await trackDeepResearchAudit(req, { outcome: 'success', metadata: completedMetadata });

    await GenerationJobManager.emitDone(streamId, {
      final: true,
      conversation: savedConversation || conversation,
      title: savedConversation?.title || conversation.title,
      requestMessage,
      responseMessage: savedResponse || responseMessage,
    });
    await GenerationJobManager.completeJob(streamId);
  } catch (error) {
    if (job.abortController.signal.aborted) {
      const completedAt = Date.now();
      const cancelledMetadata = buildResearchAuditMetadata({
        req,
        body,
        workerPayload,
        status: 'cancelled',
        startedAt,
        completedAt,
        requestMessageId: requestMessage.messageId,
        responseMessageId,
        error: { message: 'Deep Research was cancelled.' },
        result: { usageAccounting },
      });
      runs.set(streamId, {
        id: runId,
        userId: req.user.id,
        status: 'cancelled',
        conversationId: streamId,
        startedAt,
        completedAt,
        metadata: cancelledMetadata,
      });
      await saveResearchRun({
        id: runId,
        userId: req.user.id,
        status: 'cancelled',
        conversationId: streamId,
        startedAt,
        completedAt,
        requestMessageId: requestMessage.messageId,
        responseMessageId,
        metadata: cancelledMetadata,
      });
      await trackDeepResearchAudit(req, { outcome: 'rejected', metadata: cancelledMetadata });
      await GenerationJobManager.abortJob(streamId);
      return;
    }

    logger.error('[DeepResearch] Run failed', serializeDeepResearchError(error));
    const errorMessage = researchGuardrailErrorText(error) ?? formatDeepResearchErrorMessage(error);
    const completedAt = Date.now();
    const partialSteps = buildPartialStepTimelineFromEvents(recordedEvents, {
      status: 'failed',
      errorMessage,
    });
    const failedMetadata = buildResearchAuditMetadata({
      req,
      body,
      workerPayload,
      status: 'failed',
      startedAt,
      completedAt,
      requestMessageId: requestMessage.messageId,
      responseMessageId,
      error,
      result: { usageAccounting },
    });
    const errorResponseMessage = createErrorResponseMessage({
      body,
      error,
      steps: partialSteps,
      conversationId: streamId,
      requestMessageId: requestMessage.messageId,
      responseMessageId,
      usageAccounting,
      tokenCount: await countTokens(errorMessage),
    });
    const failedTiming = req.processingTiming?.finalize({ status: 'failed' });
    if (failedTiming) {
      errorResponseMessage.processingTiming = failedTiming;
    }
    try {
      await saveMessage(req, errorResponseMessage, {
        context: 'api/server/routes/research.js - error response message',
      });
      await saveConvo(
        req,
        {
          ...conversation,
          messages: appendMessageIds(conversation.messages, [
            requestMessage.messageId,
            responseMessageId,
          ]),
        },
        {
          context: 'api/server/routes/research.js - failed conversation',
        },
      );
    } catch (saveError) {
      logger.warn('[DeepResearch] Failed to persist error response message', saveError);
    }

    runs.set(streamId, {
      id: runId,
      userId: req.user.id,
      status: 'failed',
      conversationId: streamId,
      startedAt,
      completedAt,
      error: errorMessage,
      metadata: failedMetadata,
    });
    await saveResearchRun({
      id: runId,
      userId: req.user.id,
      status: 'failed',
      conversationId: streamId,
      startedAt,
      completedAt,
      requestMessageId: requestMessage.messageId,
      responseMessageId,
      error: errorMessage,
      metadata: failedMetadata,
    });
    await trackDeepResearchAudit(req, { outcome: 'failure', metadata: failedMetadata });
    await GenerationJobManager.emitError(streamId, errorMessage);
    await GenerationJobManager.completeJob(streamId, errorMessage);
  }
}

router.use(requireJwtAuth);
router.use(checkBan);
router.use(uaParser);
router.use(configMiddleware);

router.post('/clarify', ...messageLimiters, async (req, res) => {
  try {
    const researchEnv = await getEffectiveDeepResearchEnv(req.config);
    const body = req.body ?? {};
    const researchKind = resolveResearchKind(body);

    if (isProtectedBSourceAnalysisKind(researchKind)) {
      return res
        .status(403)
        .json({ error: 'Source Analysis does not use clarification preflight.' });
    }

    if (!isDeepResearchEnabled(researchEnv)) {
      return res.status(403).json({ error: 'Deep Research is disabled.' });
    }

    const existingConversation =
      body.conversationId && body.conversationId !== Constants.NEW_CONVO
        ? await getConvo(req.user.id, body.conversationId)
        : null;
    assertAllowedClassification(body, existingConversation);

    // Clarification is Deep Research only, which the check above restricts to Unclassified.
    const result = await withResearchGuardrails(
      {
        req,
        conversationId: existingConversation?.conversationId ?? crypto.randomUUID(),
        classification: 'unclassified',
      },
      async () => {
        await screenResearchRequest(body);
        const preparedCall = await prepareAzureDeepResearchClarification({
          req,
          appConfig: req.config,
          researchEnv,
          body,
        });
        await screenResearchProviderInput(preparedCall.request);
        await checkResearchQuota({
          req,
          res,
          body,
          preparedCall,
          context: 'deep_research_clarification',
        });

        const clarification = await callAzureDeepResearchClarification({
          req,
          appConfig: req.config,
          researchEnv,
          body,
          preparedCall,
          onTerminalResponse: async ({ response, billing, assignmentKey }) => {
            try {
              await processResearchUsage({
                req,
                body,
                response,
                billing,
                assignmentKey,
                context: 'deep_research_clarification',
              });
            } catch (error) {
              logger.error('[DeepResearch] Clarification usage processing failed', error);
            }
          },
        });
        await screenResearchOutput(clarification);
        return clarification;
      },
    );

    return res.json(result);
  } catch (error) {
    return toHttpError(res, error);
  }
});

// Processing time starts after authentication and rate limiting. A cancelled run persists no
// response, so its collector is discarded; completed and failed responses carry the snapshot.
router.post('/runs', ...messageLimiters, startProcessingTiming, async (req, res) => {
  let reservedRun = null;
  try {
    const researchEnv = await getEffectiveDeepResearchEnv(req.config);
    const body = req.body ?? {};
    const researchKind = resolveResearchKind(body);
    const isSourceAnalysis = isProtectedBSourceAnalysisKind(researchKind);

    if (!isSourceAnalysis && !isDeepResearchEnabled(researchEnv)) {
      return res.status(403).json({ error: 'Deep Research is disabled.' });
    }
    if (isSourceAnalysis && !isProtectedBResearchEnabled(researchEnv)) {
      return res.status(403).json({ error: 'Source Analysis is disabled.' });
    }
    if (isSourceAnalysis) {
      const protectedBConfig = await getProtectedBConfig();
      if (protectedBConfig?.enabled !== true) {
        return res.status(403).json({ error: 'Protected B is disabled.' });
      }
    }

    const conversationId = resolveConversationId(body.conversationId);
    const existingConversation =
      body.conversationId && body.conversationId !== Constants.NEW_CONVO
        ? await getConvo(req.user.id, body.conversationId)
        : null;
    assertAllowedClassification(body, existingConversation);

    // The research kind, checked above against the request and any persisted conversation,
    // establishes the classification; the background run below inherits this context.
    await withResearchGuardrails(
      {
        req,
        conversationId,
        classification: isSourceAnalysis ? 'protected_b' : 'unclassified',
      },
      async () => {
        await screenResearchRequest(body);
        const runBody = isSourceAnalysis
          ? {
              ...body,
              dataClassification: 'protected_b',
              classificationMode: 'protected_b',
              deepResearch: {
                ...(body.deepResearch ?? {}),
                researchKind,
                includeWeb: false,
                searchProvider: 'azure_deep_research',
              },
            }
          : body;
        const searchProvider = resolveRunSearchProvider({ isSourceAnalysis, researchEnv });
        const workerConfig = isAzureDeepResearchProvider(searchProvider)
          ? null
          : getWorkerConfig(researchEnv);
        if (!isAzureDeepResearchProvider(searchProvider)) {
          assertWorkerConfig(workerConfig);
        }
        const researchMode = resolveResearchMode(runBody.deepResearch?.mode, researchEnv);
        const reportDepth = resolveReportDepth(
          runBody.deepResearch?.reportDepth ?? getReportDepthForMode(researchMode),
          researchEnv,
        );
        const sourceProfile = resolveSourceProfile(
          runBody.deepResearch?.sourceProfile,
          researchEnv,
        );
        const includeWeb = isSourceAnalysis
          ? false
          : resolveIncludeWeb(runBody.deepResearch?.includeWeb);
        const requestMessageId = body.messageId || crypto.randomUUID();
        const responseMessageId = body.responseMessageId || `${requestMessageId}_`;
        const researchRunId = body.researchRunId || responseMessageId || crypto.randomUUID();
        const parentMessageId = body.parentMessageId || Constants.NO_PARENT;
        const conversation = createConversation({
          body: runBody,
          conversationId,
          requestMessageId,
          responseMessageId,
          existingConversation,
        });
        const requestMessage = createRequestMessage({
          body: runBody,
          conversationId,
          requestMessageId,
          parentMessageId,
        });
        const workerPayload = buildWorkerRequest({
          body: runBody,
          userId: req.user.id,
          conversationId,
          messageId: requestMessageId,
          searchProvider,
          researchMode,
          reportDepth,
          sourceProfile,
          includeWeb,
          env: researchEnv,
        });
        if (isSourceAnalysis) {
          assertProtectedBSourceAnalysisRequest({ body, workerPayload });
          workerPayload.sources = await resolveProtectedBSourceAnalysisSources({
            sources: workerPayload.sources,
            userId: req.user.id,
          });
        }
        const selectedSources = workerPayload.sources;
        const enrichSources = () =>
          enrichSelectedSourceContent({
            req,
            sources: selectedSources,
            query: workerPayload.query,
            modelKey: runBody.model || runBody.agent_id || '',
            sourceRestriction: isSourceAnalysis ? 'protected_b_only' : 'unclassified_only',
            billingContext: {
              context: 'deep_research_kb_prefetch',
              conversationId,
              messageId: responseMessageId,
            },
          });
        workerPayload.sources =
          selectedSources?.length > 0
            ? await measureProcessingSpan({ category: 'retrieval' }, enrichSources)
            : await enrichSources();
        if (isSourceAnalysis) {
          assertProtectedBSourceAnalysisRequest({ body, workerPayload });
        }
        assertSelectedSourceScope({
          includeWeb: workerPayload.include_web,
          sources: workerPayload.sources,
        });
        // Selected file and KB text, including KB answers, before it reaches a provider.
        await screenResearchSources(workerPayload.sources);

        const preparedCall = isAzureDeepResearchProvider(searchProvider)
          ? await prepareAzureDeepResearch({
              req,
              appConfig: req.config,
              researchEnv,
              payload: workerPayload,
            })
          : null;
        if (preparedCall) {
          await screenResearchProviderInput(preparedCall.request);
          await checkResearchQuota({
            req,
            res,
            body: runBody,
            preparedCall,
            context: 'deep_research',
          });
        }

        const queuedAt = Date.now();
        const queuedMetadata = buildResearchAuditMetadata({
          req,
          body: runBody,
          workerPayload,
          status: 'queued',
          startedAt: queuedAt,
          requestMessageId,
          responseMessageId,
        });
        reservedRun = await reserveResearchRun({
          run: {
            id: researchRunId,
            userId: req.user.id,
            status: 'queued',
            conversationId,
            startedAt: queuedAt,
            requestMessageId,
            responseMessageId,
            metadata: queuedMetadata,
          },
          organizationId: getOrgIdentifier(req.user),
          maxActiveRuns: getMaxActiveRunsPerUser(researchEnv),
          maxActiveOrgRuns: getMaxActiveRunsPerOrg(researchEnv),
          expireBefore: new Date(Date.now() - getDeepResearchTimeoutMs(researchEnv)),
        });
        runs.set(conversationId, {
          id: researchRunId,
          userId: req.user.id,
          status: 'queued',
          conversationId,
          startedAt: queuedAt,
          steps: [],
          metadata: queuedMetadata,
        });

        const job = await GenerationJobManager.createJob(
          conversationId,
          req.user.id,
          conversationId,
        );
        await GenerationJobManager.updateMetadata(conversationId, {
          sender: getResearchSender(workerPayload, runBody),
          requestMessageId,
          responseMessageId,
          conversationId,
          userMessage: requestMessage,
          model: runBody.model,
          endpoint: runBody.endpoint,
          ...getResearchIdentityFields(runBody),
        });

        res.json({
          streamId: conversationId,
          conversationId,
          runId: researchRunId,
          status: 'queued',
        });

        executeResearchRun({
          req,
          body: runBody,
          job,
          conversation,
          requestMessage,
          responseMessageId,
          researchRunId,
          streamId: conversationId,
          workerConfig,
          workerPayload,
          researchEnv,
          appConfig: req.config,
          preparedCall,
        });
      },
    );
  } catch (error) {
    await trackDeepResearchAudit(req, {
      outcome: 'rejected',
      metadata: buildResearchAuditMetadata({
        req,
        body: req.body ?? {},
        status: 'rejected',
        completedAt: Date.now(),
        error,
      }),
    });
    if (reservedRun?.id) {
      const failedAt = new Date();
      await saveResearchRun({
        id: reservedRun.id,
        userId: reservedRun.userId,
        status: 'failed',
        conversationId: reservedRun.conversationId,
        startedAt: reservedRun.startedAt,
        completedAt: failedAt,
        requestMessageId: reservedRun.requestMessageId,
        responseMessageId: reservedRun.responseMessageId,
        metadata: reservedRun.metadata,
        error: error?.message || 'Deep Research failed before the run could start.',
      }).catch((saveError) => {
        logger.warn('[DeepResearch] Failed to release reserved run after startup error', saveError);
      });
      runs.set(reservedRun.id, {
        ...reservedRun,
        status: 'failed',
        completedAt: failedAt,
        error: error?.message || 'Deep Research failed before the run could start.',
      });
    }
    return toHttpError(res, error);
  }
});

router.get('/runs/:id', async (req, res) => {
  try {
    const run = (await getPersistedResearchRun(req, req.params.id)) || runs.get(req.params.id);
    if (!run) {
      return res.status(404).json({ error: 'Deep Research run not found.' });
    }
    if (String(run.userId) !== String(req.user.id)) {
      return res.status(403).json({ error: 'Deep Research run not found.' });
    }

    await withResearchReadSignal(req, (signal) =>
      withResearchGuardrails(
        {
          req,
          conversationId: String(run.conversationId || run.id),
          classification: storedResearchClassification(run),
        },
        () => screenResearchOutput(run, signal),
      ),
    );
    return res.json(run);
  } catch (error) {
    return toHttpError(res, error);
  }
});

router.get('/runs/:id/export/:format', async (req, res) => {
  try {
    const run = (await getPersistedResearchRun(req, req.params.id)) || runs.get(req.params.id);
    if (!run) {
      return res.status(404).json({ error: 'Deep Research run not found.' });
    }
    if (String(run.userId) !== String(req.user.id)) {
      return res.status(403).json({ error: 'Deep Research run not found.' });
    }

    const { buildResearchExport } = require('~/server/services/ResearchExportService');
    // Persisted reports, including those saved before screening or while it was disabled, are
    // screened again under the run's persisted classification before every release.
    const exported = await withResearchReadSignal(req, (signal) =>
      withResearchGuardrails(
        {
          req,
          conversationId: String(run.conversationId || run.id),
          classification: storedResearchClassification(run),
        },
        () =>
          buildResearchExport({
            run,
            format: req.params.format,
            beforeRelease: (markdown) => screenResearchOutput({ report: markdown }, signal),
          }),
      ),
    );
    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(exported.buffer);
  } catch (error) {
    return toHttpError(res, error);
  }
});

router.post('/runs/:id/cancel', ...messageLimiters, async (req, res) => {
  try {
    const previous = (await getPersistedResearchRun(req, req.params.id)) || runs.get(req.params.id);
    if (!previous) {
      return res.status(404).json({ error: 'Deep Research run not found.' });
    }
    if (String(previous.userId) !== String(req.user.id)) {
      return res.status(403).json({ error: 'Deep Research run not found.' });
    }

    const streamId = previous.conversationId || req.params.id;
    const abortResult = await GenerationJobManager.abortJob(streamId);
    if (!abortResult.success) {
      if (previous.status !== 'running' && previous.status !== 'queued') {
        return res.status(409).json({ error: `Deep Research run is already ${previous.status}.` });
      }

      const completedAt = Date.now();
      const cancelledMetadata = {
        ...(previous.metadata ?? {}),
        status: 'cancelled',
        durationMs:
          previous.startedAt != null
            ? Math.max(0, completedAt - new Date(previous.startedAt).getTime())
            : undefined,
        reason: 'Deep Research was cancelled after its live worker process was unavailable.',
      };
      const cancelledRun = {
        ...previous,
        status: 'cancelled',
        completedAt,
        error: 'Deep Research was cancelled after its live worker process was unavailable.',
        metadata: cancelledMetadata,
      };
      runs.set(streamId, cancelledRun);
      await saveResearchRun(cancelledRun);
      await trackDeepResearchAudit(req, { outcome: 'rejected', metadata: cancelledMetadata });

      return res.status(202).json({ status: 'cancelled', recovered: true });
    }

    const completedAt = Date.now();
    const cancelledMetadata = {
      ...(previous.metadata ?? {}),
      status: 'cancelled',
      durationMs:
        previous.startedAt != null
          ? Math.max(0, completedAt - new Date(previous.startedAt).getTime())
          : undefined,
      reason: 'Deep Research was cancelled.',
    };
    const cancelledRun = {
      ...previous,
      status: 'cancelled',
      completedAt,
      metadata: cancelledMetadata,
    };
    runs.set(streamId, cancelledRun);
    await saveResearchRun(cancelledRun);
    await trackDeepResearchAudit(req, { outcome: 'rejected', metadata: cancelledMetadata });

    return res.status(202).json({ status: 'cancelled' });
  } catch (error) {
    return toHttpError(res, error);
  }
});

module.exports = router;
module.exports._private = {
  buildResearchAuditMetadata,
  checkResearchQuota,
  createConversation,
  createErrorResponseMessage,
  createResponseMessage,
  executeResearchRun,
  processResearchUsage,
  resolveRunSearchProvider,
};

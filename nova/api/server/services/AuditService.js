const crypto = require('crypto');
const { logger } = require('@librechat/data-schemas');
const { emitSecurityEvent } = require('@librechat/api');
const { trace, SpanStatusCode } = require('@opentelemetry/api');
const { logs, SeverityNumber } = require('@opentelemetry/api-logs');

const tracer = trace.getTracer('nova.audit');

const REDACTED = '[redacted]';
const TRUNCATED = '[truncated]';
const MAX_STRING_LENGTH = 256;
const MAX_ARRAY_LENGTH = 25;
const MAX_DEPTH = 3;
const MCP_CLASSIFICATION_AUDIT_EVENT = 'nova:mcp-classification-decision';
const MCP_CLASSIFICATION_AUDIT_LISTENER = Symbol.for('tbs-nova.mcp-classification-audit-listener');

const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|cookie|authorization|backup|totp|prompt|content|text|body|filename|filepath|path|oauth|api[_-]?key|credential|raw_spec|spec|instructions?)/i;
const SENSITIVE_KEY_ALLOWLIST = new Set(['fileName']);
const CHAT_ROUTE_PATTERN = /^\/api\/(?:agents|assistants)\/chat(?:\/|$)/;

function getRoute(req) {
  return req?.originalUrl?.split('?')[0] ?? req?.baseUrl ?? req?.path ?? 'unknown';
}

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function isSafeScalar(value) {
  return (
    value == null ||
    typeof value === 'boolean' ||
    typeof value === 'number' ||
    typeof value === 'string'
  );
}

function ensureCorrelationId(req) {
  if (req?.auditCorrelationId) {
    return req.auditCorrelationId;
  }

  const headerValue =
    req?.headers?.['x-correlation-id'] ??
    req?.headers?.['x-request-id'] ??
    req?.headers?.traceparent ??
    null;

  req.auditCorrelationId =
    (typeof headerValue === 'string' && headerValue.trim() !== '' ? headerValue : null) ??
    crypto.randomUUID();

  return req.auditCorrelationId;
}

function sanitizeString(value) {
  if (value.length <= MAX_STRING_LENGTH) {
    return value;
  }

  return `${value.slice(0, MAX_STRING_LENGTH)}${TRUNCATED}`;
}

function sanitizeAuditValue(value, key = '', depth = 0) {
  if (!SENSITIVE_KEY_ALLOWLIST.has(key) && SENSITIVE_KEY_PATTERN.test(key)) {
    return REDACTED;
  }

  if (value == null || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === 'string') {
    return sanitizeString(value);
  }

  if (Array.isArray(value)) {
    if (depth >= MAX_DEPTH) {
      return value.length;
    }

    return value
      .slice(0, MAX_ARRAY_LENGTH)
      .map((entry) => sanitizeAuditValue(entry, key, depth + 1));
  }

  if (!isPlainObject(value)) {
    return String(value);
  }

  if (depth >= MAX_DEPTH) {
    return Object.keys(value);
  }

  const sanitized = {};
  for (const [childKey, childValue] of Object.entries(value)) {
    sanitized[childKey] = sanitizeAuditValue(childValue, childKey, depth + 1);
  }
  return sanitized;
}

function sanitizeMetadata(metadata = {}) {
  if (!isPlainObject(metadata)) {
    return {};
  }

  const sanitized = {};
  for (const [key, value] of Object.entries(metadata)) {
    sanitized[key] = sanitizeAuditValue(value, key, 0);
  }
  return sanitized;
}

function buildActor(req, overrides = {}) {
  return {
    actorId: overrides.actorId ?? req?.user?.id ?? req?.user?._id?.toString?.() ?? 'anonymous',
    actorRole: overrides.actorRole ?? req?.user?.role ?? 'anonymous',
    authProvider: overrides.authProvider ?? req?.user?.provider ?? null,
  };
}

function setSpanAttributes(span, attributes, prefix = 'audit') {
  for (const [key, value] of Object.entries(attributes)) {
    const attributeKey = `${prefix}.${key}`;
    if (value == null) {
      continue;
    }

    if (Array.isArray(value)) {
      span.setAttribute(attributeKey, JSON.stringify(value));
      continue;
    }

    if (isPlainObject(value)) {
      setSpanAttributes(span, value, attributeKey);
      continue;
    }

    if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') {
      span.setAttribute(attributeKey, value);
    }
  }
}

function flattenAuditDimensionValue(value) {
  if (value == null || typeof value === 'boolean' || typeof value === 'number') {
    return value;
  }

  if (typeof value === 'string') {
    return value;
  }

  return JSON.stringify(value);
}

function flattenAuditMetadata(metadata, prefix = 'auditMetadata', target = {}) {
  for (const [key, value] of Object.entries(metadata)) {
    const flattenedKey = `${prefix}.${key}`;

    if (value == null || typeof value === 'boolean' || typeof value === 'number') {
      target[flattenedKey] = value;
      continue;
    }

    if (typeof value === 'string') {
      target[flattenedKey] = value;
      continue;
    }

    if (Array.isArray(value)) {
      target[flattenedKey] = JSON.stringify(value);
      continue;
    }

    if (isPlainObject(value)) {
      flattenAuditMetadata(value, flattenedKey, target);
      continue;
    }

    target[flattenedKey] = flattenAuditDimensionValue(value);
  }

  return target;
}

function buildAuditLogPayload(event) {
  return {
    audit: true,
    auditEventName: event.eventName,
    auditCategory: event.category,
    auditOutcome: event.outcome,
    auditGroup: `${event.category}.${event.outcome}`,
    auditActorId: event.actorId,
    auditActorRole: event.actorRole,
    authProvider: event.authProvider,
    auditRoute: event.route,
    auditTimestamp: event.timestamp,
    auditCorrelationId: event.correlationId,
    ...flattenAuditMetadata(event.metadata),
    eventName: event.eventName,
    category: event.category,
    outcome: event.outcome,
    actorId: event.actorId,
    actorRole: event.actorRole,
    route: event.route,
    timestamp: event.timestamp,
    correlationId: event.correlationId,
    metadata: event.metadata,
  };
}

function buildAuditCustomEventAttributes(event) {
  const { metadata: _metadata, ...attributes } = buildAuditLogPayload(event);
  return {
    'microsoft.custom_event.name': event.eventName,
    ...attributes,
  };
}

function getAuditSeverityNumber(event) {
  if (event.metadata?.securitySeverity === 'high') {
    return SeverityNumber.ERROR;
  }

  if (event.outcome === 'failure') {
    return SeverityNumber.ERROR;
  }

  if (event.outcome === 'rejected') {
    return SeverityNumber.WARN;
  }

  return SeverityNumber.INFO;
}

function emitAuditCustomEvent(event) {
  try {
    logs.getLogger('nova.audit').emit({
      body: event.eventName,
      severityNumber: getAuditSeverityNumber(event),
      attributes: buildAuditCustomEventAttributes(event),
    });
  } catch (error) {
    logger.warn('[AuditService] Failed to emit audit custom event', {
      eventName: event.eventName,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

function markAuditHandled(req) {
  if (req) {
    req.auditBusinessEventHandled = true;
  }
}

async function trackAuditEvent(req, payload) {
  const timestamp = new Date().toISOString();
  const route = payload.route ?? getRoute(req);
  const correlationId = payload.correlationId ?? ensureCorrelationId(req);
  const actor = buildActor(req, payload);
  const metadata = sanitizeMetadata(payload.metadata);

  const event = {
    eventName: payload.eventName,
    category: payload.category,
    outcome: payload.outcome,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    authProvider: actor.authProvider,
    route,
    timestamp,
    correlationId,
    metadata,
  };

  logger.info(payload.eventName, buildAuditLogPayload(event));

  tracer.startActiveSpan(payload.eventName, (span) => {
    try {
      setSpanAttributes(span, event);
      emitAuditCustomEvent(event);
      span.setStatus({
        code:
          payload.outcome === 'failure' || payload.outcome === 'rejected'
            ? SpanStatusCode.ERROR
            : SpanStatusCode.OK,
      });
    } finally {
      span.end();
    }
  });

  if (payload.markHandled === true) {
    markAuditHandled(req);
  }

  // Database mutation events are emitted at confirmed persistence boundaries, not from bodies.
  const mutationEvents = new Set([
    'audit.admin.changed',
    'audit.agent.changed',
    'audit.agent.action_changed',
    'audit.agent.soft_deleted',
    'audit.agent.cluster_created',
    'audit.user.favorites_updated',
    'audit.user.plugins_updated',
    'audit.user.terms_accepted',
    'audit.user.api_key_created',
    'audit.user.api_key_deleted',
    'audit.auth.two_factor_enabled',
    'audit.auth.two_factor_confirmed',
    'audit.auth.two_factor_disabled',
    'audit.auth.backup_codes_regenerated',
  ]);
  if (!mutationEvents.has(event.eventName)) {
    await emitSecurityEvent(
      {
        eventName:
          event.eventName === 'audit.chat.rejected' && metadata.reason === 'validation_denied'
            ? 'audit.validation.failed'
            : event.eventName,
        outcome: event.outcome,
        timestamp,
        resourceId: metadata.fileId ?? metadata.agentId ?? metadata.conversationId,
        // Only application-controlled codes are eligible; raw error strings never enter this sink.
        reasonCode: payload.securityReasonCode,
      },
      req,
    );
  }
  return event;
}

function summarizeUsage(collectedUsage = [], fallbackUsage) {
  const breakdown = new Map();
  let inputTokens = 0;
  let outputTokens = 0;

  const usageEntries = Array.isArray(collectedUsage) && collectedUsage.length ? collectedUsage : [];

  for (const usage of usageEntries) {
    if (!usage) {
      continue;
    }

    const input = Number(usage.input_tokens ?? usage.prompt_tokens ?? usage.inputTokens ?? 0);
    const output = Number(
      usage.output_tokens ?? usage.completion_tokens ?? usage.outputTokens ?? 0,
    );
    const model = usage.model ?? 'unknown';

    inputTokens += Number.isFinite(input) ? input : 0;
    outputTokens += Number.isFinite(output) ? output : 0;

    const existing = breakdown.get(model) ?? { model, inputTokens: 0, outputTokens: 0 };
    existing.inputTokens += Number.isFinite(input) ? input : 0;
    existing.outputTokens += Number.isFinite(output) ? output : 0;
    breakdown.set(model, existing);
  }

  if (usageEntries.length === 0 && fallbackUsage) {
    inputTokens = Number(
      fallbackUsage.input_tokens ?? fallbackUsage.prompt_tokens ?? fallbackUsage.inputTokens ?? 0,
    );
    outputTokens = Number(
      fallbackUsage.output_tokens ??
        fallbackUsage.completion_tokens ??
        fallbackUsage.outputTokens ??
        0,
    );
  }

  return {
    inputTokens: Number.isFinite(inputTokens) ? inputTokens : 0,
    outputTokens: Number.isFinite(outputTokens) ? outputTokens : 0,
    modelBreakdown: Array.from(breakdown.values()),
  };
}

function summarizeFiles(files = []) {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      filesAttached: false,
      fileCount: 0,
      totalFileBytes: 0,
      fileTypes: [],
      fileClassifications: [],
    };
  }

  const fileTypes = new Set();
  const fileClassifications = new Set();
  let totalFileBytes = 0;

  for (const file of files) {
    const bytes = Number(file?.bytes ?? 0);
    totalFileBytes += Number.isFinite(bytes) ? bytes : 0;

    if (typeof file?.type === 'string' && file.type !== '') {
      fileTypes.add(file.type);
    }

    const classification =
      file?.metadata?.detectedClassification ??
      file?.metadata?.chatClassification ??
      file?.detectedClassification ??
      file?.chatClassification;
    if (typeof classification === 'string' && classification !== '') {
      fileClassifications.add(classification);
    }
  }

  return {
    filesAttached: true,
    fileCount: files.length,
    totalFileBytes,
    fileTypes: Array.from(fileTypes),
    fileClassifications: Array.from(fileClassifications),
  };
}

function buildSafeChangedMetadata(input = {}) {
  if (!isPlainObject(input)) {
    return {
      changedFields: [],
      changedValues: {},
    };
  }

  const changedFields = [];
  const changedValues = {};

  for (const [key, value] of Object.entries(input)) {
    changedFields.push(key);
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      continue;
    }

    if (isSafeScalar(value)) {
      changedValues[key] = sanitizeAuditValue(value, key);
      continue;
    }

    if (Array.isArray(value) && value.every(isSafeScalar) && value.length <= MAX_ARRAY_LENGTH) {
      changedValues[key] = sanitizeAuditValue(value, key);
    }
  }

  return {
    changedFields,
    changedValues,
  };
}

function isChatRoute(req) {
  return CHAT_ROUTE_PATTERN.test(getRoute(req));
}

function trackChatCompleted(req, details) {
  const usageSummary = summarizeUsage(details.collectedUsage, details.usage);
  const fileSummary = summarizeFiles(details.files);

  return trackAuditEvent(req, {
    eventName: 'audit.chat.completed',
    category: 'chat',
    outcome: 'success',
    metadata: {
      conversationId: details.conversationId,
      userMessageId: details.userMessageId,
      responseMessageId: details.responseMessageId,
      endpoint: details.endpoint,
      model: details.model,
      agentId: details.agentId,
      assistantId: details.assistantId,
      classification: details.classification,
      inputTokens: usageSummary.inputTokens,
      outputTokens: usageSummary.outputTokens,
      modelBreakdown: usageSummary.modelBreakdown,
      ...fileSummary,
    },
  });
}

function trackChatRejected(req, details = {}) {
  return trackAuditEvent(req, {
    eventName: 'audit.chat.rejected',
    category: 'chat',
    outcome: 'rejected',
    markHandled: true,
    metadata: {
      reason: details.reason,
      errorCode: details.errorCode,
      httpStatus: details.httpStatus,
      conversationId: details.conversationId ?? req?.body?.conversationId,
      userMessageId: details.userMessageId ?? req?.body?.messageId,
      endpoint: details.endpoint ?? req?.body?.endpoint,
      agentId: details.agentId ?? req?.body?.agent_id,
      assistantId: details.assistantId ?? req?.body?.assistant_id,
      classification: details.classification ?? req?.body?.dataClassification,
    },
  });
}

function trackMCPClassificationDecision(details = {}) {
  if (
    !isPlainObject(details) ||
    typeof details.correlationId !== 'string' ||
    typeof details.novaUserId !== 'string' ||
    typeof details.toolName !== 'string' ||
    !['succeeded', 'rejected', 'failed'].includes(details.outcome)
  ) {
    return null;
  }

  return trackAuditEvent(
    {
      auditCorrelationId: details.correlationId,
      user: { id: details.novaUserId },
      body: {
        conversationId: details.conversationId,
        dataClassification: details.classification,
      },
    },
    {
      eventName: 'audit.mcp.classification.decision',
      category: 'mcp',
      outcome: details.outcome === 'failed' ? 'failure' : details.outcome,
      route: 'internal://mcp/tools/call',
      metadata: {
        tenantId: details.tenantId,
        entraObjectId: details.entraObjectId,
        conversationId: details.conversationId,
        classification: details.classification,
        serverName: details.serverName,
        toolName: details.toolName,
      },
    },
  );
}

if (globalThis[MCP_CLASSIFICATION_AUDIT_LISTENER] !== true) {
  process.on(MCP_CLASSIFICATION_AUDIT_EVENT, trackMCPClassificationDecision);
  globalThis[MCP_CLASSIFICATION_AUDIT_LISTENER] = true;
}

function trackFileEvent(req, details) {
  return trackAuditEvent(req, {
    eventName: details.eventName,
    category: 'file',
    outcome: details.outcome,
    metadata: {
      fileId: details.fileId,
      bytes: details.bytes,
      type: details.type,
      source: details.source,
      detectedClassification: details.detectedClassification,
      chatClassification: details.chatClassification,
      classificationSourceKey: details.classificationSourceKey,
      classificationRawValue: details.classificationRawValue,
      classificationPolicyId: details.classificationPolicyId,
      classificationAccess: details.classificationAccess,
      msipLabelGuid: details.msipLabelGuid,
      msipLabelName: details.msipLabelName,
      msipLabelEnabled: details.msipLabelEnabled,
      unrecognizedLabel: details.unrecognizedLabel,
      contextSurface: details.contextSurface,
      errorCode: details.errorCode,
      agentId: details.agentId,
      assistantId: details.assistantId,
    },
  });
}

function getUserIdentifier(req) {
  return (
    req?.user?.email ??
    req?.user?.username ??
    req?.user?.name ??
    req?.user?.id ??
    req?.user?._id?.toString?.() ??
    'anonymous'
  );
}

function trackMSIPUploadBlocked(req, details) {
  return trackAuditEvent(req, {
    eventName: 'audit.security.msip_upload_blocked',
    category: 'security',
    outcome: 'rejected',
    metadata: {
      securitySeverity: 'high',
      userIdentifier: getUserIdentifier(req),
      fileName: details.fileName,
      fileId: details.fileId,
      bytes: details.bytes,
      type: details.type,
      source: details.source,
      conversationId: details.conversationId ?? req?.body?.conversationId,
      sessionId: req?.sessionID ?? req?.session?.id,
      tenantId:
        req?.user?.tenantId ??
        req?.user?.tenant_id ??
        req?.user?.workspaceId ??
        req?.user?.workspace_id,
      workspaceId: req?.user?.workspaceId ?? req?.user?.workspace_id,
      correlationId: ensureCorrelationId(req),
      detectedClassification: details.detectedClassification,
      chatClassification: details.chatClassification,
      classificationSourceKey: details.classificationSourceKey,
      classificationRawValue: details.classificationRawValue,
      classificationPolicyId: details.classificationPolicyId,
      classificationAccess: details.classificationAccess,
      msipLabelGuid: details.msipLabelGuid,
      msipLabelName: details.msipLabelName,
      msipLabelEnabled: details.msipLabelEnabled,
      unrecognizedLabel: details.unrecognizedLabel,
      contextSurface: details.contextSurface,
      errorCode: details.errorCode,
      rejectionReason: details.rejectionReason,
      agentId: details.agentId,
      assistantId: details.assistantId,
    },
  });
}

function trackErrorEvent(req, error, overrides = {}) {
  if (req?.auditBusinessEventHandled) {
    return null;
  }

  return trackAuditEvent(req, {
    eventName: 'audit.error',
    category: 'error',
    outcome: 'failure',
    metadata: {
      errorName: overrides.errorName ?? error?.name ?? 'Error',
      messageCode:
        overrides.messageCode ??
        error?.code ??
        error?.type ??
        (typeof error?.message === 'string' ? sanitizeString(error.message) : undefined),
      httpStatus:
        overrides.httpStatus ??
        error?.statusCode ??
        error?.status ??
        req?.res?.statusCode ??
        undefined,
      conversationId: overrides.conversationId ?? req?.body?.conversationId,
      messageId: overrides.messageId ?? req?.body?.messageId,
      assistantId: overrides.assistantId ?? req?.body?.assistant_id,
      agentId: overrides.agentId ?? req?.body?.agent_id,
    },
  });
}

function createResponseAuditMiddleware({ eventName, category, metadataBuilder, shouldTrack }) {
  return (req, res, next) => {
    res.once('finish', async () => {
      if (typeof shouldTrack === 'function' && !shouldTrack(req, res)) {
        return;
      }

      if (res.statusCode >= 400) {
        return;
      }

      await trackAuditEvent(req, {
        eventName: typeof eventName === 'function' ? eventName(req, res) : eventName,
        category: typeof category === 'function' ? category(req, res) : category,
        outcome: 'success',
        metadata: metadataBuilder?.(req, res) ?? {},
      });
    });

    next();
  };
}

module.exports = {
  REDACTED,
  TRUNCATED,
  getRoute,
  isChatRoute,
  markAuditHandled,
  trackAuditEvent,
  trackChatCompleted,
  trackChatRejected,
  trackMCPClassificationDecision,
  trackFileEvent,
  trackMSIPUploadBlocked,
  trackErrorEvent,
  sanitizeMetadata,
  flattenAuditMetadata,
  summarizeUsage,
  summarizeFiles,
  buildSafeChangedMetadata,
  createResponseAuditMiddleware,
};

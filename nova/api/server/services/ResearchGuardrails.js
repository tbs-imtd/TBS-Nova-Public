const crypto = require('crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const { logger } = require('@librechat/data-schemas');
const {
  GuardrailError,
  guardrailsEnabled,
  guardrailSettings,
  guardrailsDeploymentEnabled,
  guardrailContextSchema,
  getGuardrailError,
  withGuardrailContext,
  withGuardrailReviewerRequest,
  evaluateGuardrailValue,
  newGuardrailCorrelationId,
  assertGuardrailMessageSize,
} = require('@librechat/api');
const {
  getGuardrailJailbreakPolicy,
  getGuardrailScreeningEnabled,
  readGuardrailThresholdsConfig,
  getGuardrailContentSafetyThresholds,
} = require('~/server/services/GuardrailThresholdsService');
const { rejectGuardrailRequest } = require('~/server/middleware/guardrails');

/**
 * Nova guardrail boundaries of Deep Research and Protected B Source Analysis.
 *
 * Research does not pass through the chat middleware or the guarded model transport, so each
 * boundary Nova controls is screened here: the user's request (input), every selected file,
 * Knowledge Base answer and Nova-fetched web page (retrieval) before it is streamed or sent to a
 * provider, and the provider's report, citations and evidence (output) before they are streamed,
 * saved or exported. A provider's own web search, and the external research worker's internal
 * searches and model calls, are opaque to Nova: they are screened only through Nova's request
 * and the result they return, the same boundary as native Web Search in chat.
 */

function unavailable(stage, reason) {
  return new GuardrailError('guardrail_unavailable', {
    errorId: crypto.randomUUID(),
    ruleIds: [],
    evaluationMs: null,
    stage,
    ...(reason ? { reason } : { failureReason: 'invalid_context' }),
  });
}

/**
 * The research scope of the current call: resolves, once, the complete guardrail context of
 * one `withResearchGuardrails` call, or `null` when the Admin Center turned screening off for
 * the call's classification. Every screen below runs in that context, or is skipped.
 *
 * @type {AsyncLocalStorage<() => Promise<import('@librechat/api').GuardrailContext | null>>}
 */
const researchScope = new AsyncLocalStorage();

/**
 * Runs `callback`, including any background work it starts, in a guardrail context built only
 * from the authenticated user and server-established values. `classification` must come from
 * the research kind or persisted run, never from a client field. Every field but the Content
 * Safety thresholds is validated before `callback` runs.
 *
 * The thresholds are looked up lazily, at the first screen of this call that has content to
 * inspect, and then reused by every later screen of the call (including its background work),
 * so a call that screens nothing (a status poll with nothing to release) reads no setting.
 * `thresholdsConfig` is an already-read Content Safety setting (`readGuardrailThresholdsConfig()`)
 * when the caller establishes several contexts for one response; otherwise the setting is read
 * at that first screen. A failed read fails that screen closed.
 *
 * The Admin Center per-classification screening switch is read from the same settings version
 * at that first screen and then applies to every screen of the call (a per-call snapshot): when
 * it is off for `classification`, the call's screens inspect nothing. The classification is
 * validated first, so research without a saved classification is still refused, never
 * released unscreened.
 */
async function withResearchGuardrails(
  { req, conversationId, classification, thresholdsConfig },
  callback,
) {
  // Deployment-wide: this call decides its own classification's switch, whatever the caller's.
  if (!guardrailsDeploymentEnabled()) {
    return callback();
  }
  guardrailSettings();
  if (
    typeof conversationId !== 'string' ||
    !conversationId ||
    conversationId.length > 128 ||
    !['unclassified', 'protected_b'].includes(classification)
  ) {
    throw unavailable();
  }
  const actorId = req.user?.id ?? req.user?._id?.toString();
  const tenantId = req.tenantId ?? req.user?.tenantId ?? process.env.GUARDRAILS_TENANT_ID;
  if (!actorId || !tenantId) {
    throw unavailable();
  }
  const fields = {
    actor_id: String(actorId),
    tenant_id: String(tenantId),
    conversation_id: conversationId,
    correlation_id: newGuardrailCorrelationId(),
    classification,
    language: req.user?.language === 'fr' ? 'fr' : 'en',
    source_ip: req.ip ?? '',
    forwarded_ip: req.ips?.[0] ?? '',
  };
  if (!guardrailContextSchema.safeParse({ ...fields, content_safety_thresholds: null }).success) {
    throw unavailable();
  }
  /** @type {Promise<import('@librechat/api').GuardrailContext | null> | undefined} */
  let context;
  const resolveContext = () =>
    // One read, so every Admin Center setting comes from the same saved version.
    (context ??= (
      thresholdsConfig ? Promise.resolve(thresholdsConfig) : readGuardrailThresholdsConfig()
    )
      .then(async (config) => {
        if (!(await getGuardrailScreeningEnabled(classification, config))) {
          logger.info(
            `guardrails.screening.skipped reason=admin_disabled classification=${classification} entry=research`,
          );
          return null;
        }
        return Promise.all([
          getGuardrailContentSafetyThresholds(classification, config),
          getGuardrailJailbreakPolicy(classification, config),
        ]);
      })
      .then((settings) => {
        if (settings == null) {
          return null;
        }
        const [thresholds, jailbreakPolicy] = settings;
        const parsed = guardrailContextSchema.safeParse({
          ...fields,
          content_safety_thresholds: thresholds,
          jailbreak_policy: jailbreakPolicy,
        });
        if (!parsed.success) {
          throw unavailable();
        }
        return parsed.data;
      }));
  // Every screen of the call shares this request's review state, bound and identity.
  return withGuardrailReviewerRequest(req, () => researchScope.run(resolveContext, callback));
}

/**
 * Whether research screens run: inside a research scope the scope's own switch decides (at its
 * first screen, `evaluateInResearchScope`); elsewhere the caller's guardrail scope does.
 */
function researchScreensEnabled() {
  return researchScope.getStore() ? guardrailsDeploymentEnabled() : guardrailsEnabled();
}

/** Whether `value` holds anything a guardrail evaluation would inspect. */
function hasScreenableContent(value) {
  try {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return typeof text === 'string' && text.trim() !== '';
  } catch {
    // Unserializable: let the evaluation refuse it in scope.
    return true;
  }
}

/**
 * Evaluates `value` in the current research scope, resolving that scope's context (and so its
 * thresholds and screening switch) only when there is content to inspect; nothing is inspected
 * when the switch is off for the scope's classification. Outside a research scope the caller's
 * own guardrail scope applies, or the evaluation fails closed without one.
 */
async function evaluateInResearchScope(value, stage, signal) {
  const resolveContext = researchScope.getStore();
  if (!resolveContext || !hasScreenableContent(value)) {
    return evaluateGuardrailValue(value, stage, signal);
  }
  const context = await resolveContext();
  if (context == null) {
    return;
  }
  return withGuardrailContext(context, () => evaluateGuardrailValue(value, stage, signal));
}

/** Read checks stop when their HTTP response closes; generation jobs use their own signals. */
async function withResearchReadSignal(req, callback) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  req.res?.once('close', abort);
  if (req.res?.destroyed) {
    abort();
  }
  try {
    return await callback(controller.signal);
  } finally {
    req.res?.removeListener('close', abort);
  }
}

/**
 * Every user-authored field, including structured research clarification answers. Research
 * has no incremental input preparation, so input beyond one evaluation is refused, not split.
 */
async function screenResearchRequest(body) {
  if (!researchScreensEnabled()) {
    return;
  }
  assertGuardrailMessageSize(body);
  await evaluateInResearchScope(body ?? {}, 'input');
}

/** Inspect the complete composed provider/worker request, including operator instructions. */
async function screenResearchProviderInput(value, signal) {
  await evaluateInResearchScope(value, 'input', signal);
}

/**
 * Selected files, Knowledge Base answers and Nova-fetched web pages, one fresh decision each,
 * before any of their text is streamed as activity or sent to a provider.
 */
async function screenResearchSources(sources, signal) {
  if (!researchScreensEnabled() || !Array.isArray(sources)) {
    return;
  }
  for (const source of sources) {
    // Providers also receive source metadata; arbitrary keys cannot hide untrusted text.
    await evaluateInResearchScope(source, 'retrieval', signal);
  }
}

/** Whole released result: report text, citations and evidence. */
async function screenResearchOutput(value, signal) {
  if (!researchScreensEnabled()) {
    return;
  }
  await evaluateInResearchScope(value, 'output', signal);
}

/** Persisted Protected B markers take precedence over any lower or missing marker. */
function storedResearchClassification(record) {
  const metadata = record.metadata ?? {};
  if (
    record.dataClassification === 'protected_b' ||
    record.classification === 'protected_b' ||
    metadata.classification === 'protected_b' ||
    metadata.dataClassification === 'protected_b' ||
    metadata.sourceAnalysis === true ||
    metadata.deepResearch?.sourceAnalysis === true
  ) {
    return 'protected_b';
  }
  if (
    record.dataClassification === 'unclassified' ||
    record.classification === 'unclassified' ||
    metadata.classification === 'unclassified' ||
    metadata.dataClassification === 'unclassified'
  ) {
    return 'unclassified';
  }
  // No saved classification is not proof of Unclassified content. The context builder
  // refuses it while guardrails are enabled; disabled deployments keep their behavior.
  return undefined;
}

/**
 * Historical research content may predate screening; never release it solely because it is saved.
 * The Content Safety setting is read once per response, at the first research message, so every
 * message of the response is screened under one consistent set of thresholds per
 * classification, and history without research reads nothing.
 */
async function screenStoredResearchMessages(req, messages) {
  if (!guardrailsDeploymentEnabled()) {
    return;
  }
  return withResearchReadSignal(req, async (signal) => {
    let thresholdsConfig;
    for (const message of messages ?? []) {
      if (message.isCreatedByUser || !message.metadata?.deepResearch) {
        continue;
      }
      thresholdsConfig ??= await readGuardrailThresholdsConfig();
      await withResearchGuardrails(
        {
          req,
          conversationId: message.conversationId,
          classification: storedResearchClassification(message),
          thresholdsConfig,
        },
        () =>
          screenResearchOutput(
            {
              text: message.text,
              content: message.content,
              metadata: message.metadata,
              attachments: message.attachments,
            },
            signal,
          ),
      );
    }
  });
}

/** The persisted text of a research failure: a content-free guardrail record when refused. */
function researchGuardrailErrorText(error) {
  const failure = getGuardrailError(error);
  return failure ? JSON.stringify(failure.toJSON()) : undefined;
}

/** Sends the chat middleware's bilingual, content-free rejection; false if not a guardrail error. */
function sendResearchGuardrailRejection(res, error) {
  if (!getGuardrailError(error) || res.headersSent) {
    return false;
  }
  rejectGuardrailRequest(res, error);
  return true;
}

module.exports = {
  withResearchGuardrails,
  withResearchReadSignal,
  screenResearchRequest,
  screenResearchProviderInput,
  screenResearchSources,
  screenResearchOutput,
  storedResearchClassification,
  screenStoredResearchMessages,
  researchGuardrailErrorText,
  sendResearchGuardrailRejection,
};

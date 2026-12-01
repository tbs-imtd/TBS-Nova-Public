const express = require('express');
const { ErrorTypes } = require('librechat-data-provider');
const {
  isEnabled,
  GenerationJobManager,
  filterPersistableAbortContent,
} = require('@librechat/api');
const { createSseStreamTelemetry } = require('@librechat/api/telemetry');
const { logger } = require('@librechat/data-schemas');
const { ContentTypes } = require('librechat-data-provider');
const {
  uaParser,
  checkBan,
  requireJwtAuth,
  messageIpLimiter,
  configMiddleware,
  messageUserLimiter,
} = require('~/server/middleware');
const { saveMessage, getMessage, getConvo } = require('~/models');
const {
  getResearchRun,
  saveResearchRun,
  getLatestResearchRunForConversation,
} = require('~/server/services/ResearchRunStore');
const responses = require('./responses');
const openai = require('./openai');
const { v1 } = require('./v1');
const chat = require('./chat');

const { LIMIT_MESSAGE_IP, LIMIT_MESSAGE_USER } = process.env ?? {};

/** Untenanted jobs (pre-multi-tenancy) remain accessible if the userId check passes. */
function hasTenantMismatch(job, user) {
  return job.metadata?.tenantId != null && job.metadata.tenantId !== user.tenantId;
}

const router = express.Router();

function writeSseMessage(res, event) {
  if (!res.writableEnded) {
    res.write(`event: message\ndata: ${JSON.stringify(event)}\n\n`);
    if (typeof res.flush === 'function') {
      res.flush();
    }
  }
}

function writeSseError(res, error) {
  if (!res.writableEnded) {
    res.write(`event: error\ndata: ${JSON.stringify({ error })}\n\n`);
    if (typeof res.flush === 'function') {
      res.flush();
    }
  }
}

function setSseHeaders(res) {
  res.setHeader('Content-Encoding', 'identity');
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
}

function hasDeepResearchToolCall(content = []) {
  return content.some((part) => {
    const toolCall = part?.[ContentTypes.TOOL_CALL];
    return (
      part?.type === ContentTypes.TOOL_CALL &&
      typeof toolCall?.name === 'string' &&
      toolCall.name.startsWith('deep_research_')
    );
  });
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

function getResearchRunEvents(run) {
  return (run?.events ?? []).filter((event) => event?.event && event?.data);
}

function normalizeResearchRunStep(runStep, responseMessageId) {
  return responseMessageId ? { ...runStep, runId: responseMessageId } : runStep;
}

function normalizeResearchRunEvent(event, responseMessageId) {
  if (event?.event !== 'on_run_step' || !event?.data) {
    return event;
  }

  return {
    ...event,
    data: normalizeResearchRunStep(event.data, responseMessageId),
  };
}

function buildDeepResearchContentFromEvents({ run, fallbackContent = [] }) {
  if (hasDeepResearchToolCall(fallbackContent)) {
    return fallbackContent;
  }

  const toolCallByStepId = new Map();
  const stepIds = [];

  for (const event of getResearchRunEvents(run)) {
    if (event.event === 'on_run_step') {
      const runStep = event.data;
      const toolCall = runStep?.stepDetails?.tool_calls?.[0];
      if (!toolCall?.name?.startsWith?.('deep_research_')) {
        continue;
      }
      if (!toolCallByStepId.has(runStep.id)) {
        stepIds.push(runStep.id);
      }
      toolCallByStepId.set(runStep.id, { ...toolCall });
      continue;
    }

    if (event.event === 'on_run_step_completed') {
      const result = event.data?.result;
      const toolCall = result?.tool_call;
      if (!toolCall?.name?.startsWith?.('deep_research_')) {
        continue;
      }
      if (!toolCallByStepId.has(result.id)) {
        stepIds.push(result.id);
      }
      toolCallByStepId.set(result.id, {
        ...(toolCallByStepId.get(result.id) ?? {}),
        ...toolCall,
      });
    }
  }

  if (run?.status === 'failed' && stepIds.length > 0) {
    const failedStepId =
      [...stepIds].reverse().find((stepId) => {
        const output = parseJsonObject(toolCallByStepId.get(stepId)?.output);
        return output.status !== 'completed';
      }) ?? stepIds[stepIds.length - 1];
    const toolCall = toolCallByStepId.get(failedStepId);
    const output = parseJsonObject(toolCall?.output);
    toolCallByStepId.set(failedStepId, {
      ...toolCall,
      output: JSON.stringify({
        ...output,
        status: 'failed',
        detail: run.error || 'Deep Research failed.',
      }),
    });
  }

  const toolContent = stepIds
    .map((stepId) => toolCallByStepId.get(stepId))
    .filter(Boolean)
    .map((toolCall) => ({
      type: ContentTypes.TOOL_CALL,
      [ContentTypes.TOOL_CALL]: toolCall,
    }));

  return [...toolContent, ...fallbackContent];
}

async function getResearchRunForStream({ req, streamId }) {
  const run =
    (await getResearchRun(streamId)) ||
    (await getLatestResearchRunForConversation({ userId: req.user.id, conversationId: streamId }));
  if (!run || String(run.userId) !== String(req.user.id)) {
    return null;
  }
  return run;
}

function buildResearchResumeState({ run, requestMessage, responseMessage }) {
  const responseMessageId = run.responseMessageId ?? responseMessage?.messageId;
  const runSteps = getResearchRunEvents(run)
    .filter((event) => event?.event === 'on_run_step' && event?.data)
    .map((event) => normalizeResearchRunStep(event.data, responseMessageId));

  return {
    runSteps,
    aggregatedContent: buildDeepResearchContentFromEvents({
      run,
      fallbackContent: responseMessage?.content ?? [],
    }),
    userMessage: requestMessage,
    responseMessageId,
    conversationId: run.conversationId,
    sender: 'Deep Research',
  };
}

function mergeResearchResumeState({ resumeState, run }) {
  if (!run) {
    return { resumeState, pendingEvents: [] };
  }

  const responseMessageId = resumeState?.responseMessageId ?? run.responseMessageId;
  const researchRunSteps = getResearchRunEvents(run)
    .filter((event) => event.event === 'on_run_step')
    .map((event) => normalizeResearchRunStep(event.data, responseMessageId));
  const researchContent = buildDeepResearchContentFromEvents({
    run,
    fallbackContent: resumeState?.aggregatedContent ?? [],
  });
  const hasResumeResearchContent = hasDeepResearchToolCall(resumeState?.aggregatedContent ?? []);
  const pendingEvents = getResearchRunEvents(run).map((event) =>
    normalizeResearchRunEvent(event, responseMessageId),
  );

  return {
    resumeState: {
      ...(resumeState ?? {}),
      runSteps: resumeState?.runSteps?.length ? resumeState.runSteps : researchRunSteps,
      aggregatedContent: hasResumeResearchContent ? resumeState.aggregatedContent : researchContent,
      userMessage: resumeState?.userMessage,
      responseMessageId,
      conversationId: resumeState?.conversationId ?? run.conversationId,
      sender: resumeState?.sender ?? 'Deep Research',
    },
    pendingEvents,
  };
}

async function handleResearchStreamFallback({ req, res, streamId, isResume }) {
  const run = await getResearchRunForStream({ req, streamId });
  if (!run) {
    return false;
  }

  const [conversation, requestMessage, responseMessage] = await Promise.all([
    getConvo(req.user.id, run.conversationId),
    run.requestMessageId
      ? getMessage({ user: req.user.id, messageId: run.requestMessageId })
      : null,
    run.responseMessageId
      ? getMessage({ user: req.user.id, messageId: run.responseMessageId })
      : null,
  ]);

  setSseHeaders(res);

  if (isResume) {
    writeSseMessage(res, {
      sync: true,
      resumeState: buildResearchResumeState({ run, requestMessage, responseMessage }),
      pendingEvents: getResearchRunEvents(run).map((event) =>
        normalizeResearchRunEvent(event, run.responseMessageId),
      ),
    });
  }

  if (run.status === 'completed') {
    writeSseMessage(res, {
      final: true,
      conversation,
      title: conversation?.title,
      requestMessage,
      responseMessage,
    });
    res.end();
    return true;
  }

  if (run.status === 'cancelled') {
    writeSseMessage(res, {
      final: true,
      aborted: true,
      conversation,
      requestMessage,
      responseMessage,
    });
    res.end();
    return true;
  }

  if (run.status === 'running') {
    const failedRun = {
      ...run,
      status: 'failed',
      completedAt: Date.now(),
      error: 'Deep Research was interrupted by a backend restart and cannot continue.',
    };
    await saveResearchRun(failedRun);
    writeSseError(res, failedRun.error);
    res.end();
    return true;
  }

  writeSseError(res, run.error || 'Deep Research failed.');
  res.end();
  return true;
}

/**
 * Open Responses API routes (API key authentication handled in route file)
 * Mounted at /agents/v1/responses (full path: /api/agents/v1/responses)
 * NOTE: Must be mounted BEFORE /v1 to avoid being caught by the less specific route
 * @see https://openresponses.org/specification
 */
router.use('/v1/responses', responses);

/**
 * OpenAI-compatible API routes (API key authentication handled in route file)
 * Mounted at /agents/v1 (full path: /api/agents/v1/chat/completions)
 */
router.use('/v1', openai);

router.use(requireJwtAuth);
router.use(checkBan);
router.use(uaParser);

/**
 * Stream endpoints - mounted before the general v1 router and chatRouter to bypass catch-all
 * route handling and rate limiters
 * These are GET requests and don't need message body validation or rate limiting
 */

/**
 * @route GET /chat/stream/:streamId
 * @desc Subscribe to an ongoing generation job's SSE stream with replay support
 * @access Private
 * @description Sends sync event with resume state, replays missed chunks, then streams live
 * @query resume=true - Indicates this is a reconnection (sends sync event)
 */
router.get('/chat/stream/:streamId', async (req, res) => {
  const { streamId } = req.params;
  const isResume = req.query.resume === 'true';

  const job = await GenerationJobManager.getJob(streamId);
  if (!job) {
    const handledResearchStream = await handleResearchStreamFallback({
      req,
      res,
      streamId,
      isResume,
    });
    if (handledResearchStream) {
      return;
    }

    // Typed error so the client renders the localized "stream expired" copy instead of a
    // generic/raw 404 body. (`type` is what the client error renderer keys on.)
    return res.status(404).json({
      error: 'Stream not found',
      type: ErrorTypes.STREAM_EXPIRED,
      message: 'The generation job does not exist or has expired.',
    });
  }

  if (job.metadata?.userId && job.metadata.userId !== req.user.id) {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  if (hasTenantMismatch(job, req.user)) {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  const streamTelemetry = createSseStreamTelemetry({ req, res, streamId, isResume });

  res.setHeader('Content-Encoding', 'identity');
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  streamTelemetry.recordHeadersFlushed();

  logger.debug(`[AgentStream] Client subscribed to ${streamId}, resume: ${isResume}`);

  const writeEvent = (event, options = {}) => {
    if (!res.writableEnded) {
      const eventName = options.eventName ?? 'message';
      const payload = `event: ${eventName}\ndata: ${JSON.stringify(event)}\n\n`;
      res.write(payload);
      streamTelemetry.recordWrite(payload, { final: options.final });
      if (typeof res.flush === 'function') {
        res.flush();
      }
      return true;
    }

    return false;
  };

  /**
   * Keep the SSE connection alive through proxies/ingress that reap idle connections
   * (e.g. Azure Application Gateway / Front Door idle timeout). During long model
   * "thinking" gaps no bytes flow, so the proxy can drop the connection and return its
   * own HTML error page — which previously surfaced to users as a broken (red) answer.
   * A periodic SSE comment line (ignored by the client parser) keeps the stream warm.
   */
  const HEARTBEAT_MS = 15000;
  const heartbeat = setInterval(() => {
    if (res.writableEnded) {
      clearInterval(heartbeat);
      return;
    }
    res.write(': keepalive\n\n');
    if (typeof res.flush === 'function') {
      res.flush();
    }
  }, HEARTBEAT_MS);

  const onDone = (event) => {
    clearInterval(heartbeat);
    streamTelemetry.recordFinalEventEmitted();
    writeEvent(event, { final: true });
    res.end();
  };

  const onError = (error) => {
    clearInterval(heartbeat);
    if (!res.writableEnded) {
      streamTelemetry.recordErrorEventEmitted();
      writeEvent({ error }, { eventName: 'error' });
      res.end();
    }
  };

  let result;

  if (isResume) {
    const { subscription, resumeState, pendingEvents } =
      await GenerationJobManager.subscribeWithResume(streamId, writeEvent, onDone, onError);

    if (!res.writableEnded) {
      const researchRun = await getResearchRunForStream({ req, streamId });
      const researchResume = mergeResearchResumeState({ resumeState, run: researchRun });
      const mergedPendingEvents = [...researchResume.pendingEvents, ...pendingEvents];

      if (researchResume.resumeState) {
        writeEvent({
          sync: true,
          resumeState: researchResume.resumeState,
          pendingEvents: mergedPendingEvents,
        });
        GenerationJobManager.markSyncSent(streamId);
        logger.debug(
          `[AgentStream] Sent sync event for ${streamId} with ${
            researchResume.resumeState.runSteps?.length ?? 0
          } run steps, ${mergedPendingEvents.length} pending events`,
        );
      } else if (mergedPendingEvents.length > 0) {
        for (const event of mergedPendingEvents) {
          writeEvent(event);
        }
        logger.warn(
          `[AgentStream] Resume state null for ${streamId}, replayed ${mergedPendingEvents.length} gap events directly`,
        );
      }
    }

    result = subscription;
  } else {
    result = await GenerationJobManager.subscribe(streamId, writeEvent, onDone, onError);
  }

  if (!result) {
    streamTelemetry.recordSubscribeFailed();
    onError('Failed to subscribe to stream');
    return;
  }

  req.on('close', () => {
    clearInterval(heartbeat);
    logger.debug(`[AgentStream] Client disconnected from ${streamId}`);
    result.unsubscribe();
  });
});

/**
 * @route GET /chat/active
 * @desc Get all active generation job IDs for the current user
 * @access Private
 * @returns { activeJobIds: string[] }
 */
router.get('/chat/active', async (req, res) => {
  const activeJobIds = await GenerationJobManager.getActiveJobIdsForUser(
    req.user.id,
    req.user.tenantId,
  );
  res.json({ activeJobIds });
});

/**
 * @route GET /chat/status/:conversationId
 * @desc Check if there's an active generation job for a conversation
 * @access Private
 * @returns { active, streamId, status, aggregatedContent, createdAt, resumeState,
 *   abortExactMatch }
 * `abortExactMatch` advertises that POST /chat/abort honours `exactMatch` (no fallback to
 * another job). Automated callers read it, for an unknown identifier, before starting any
 * generation; a server without it must never be sent an abort by those callers.
 */
router.get('/chat/status/:conversationId', async (req, res) => {
  const { conversationId } = req.params;

  // streamId === conversationId, so we can use getJob directly
  const job = await GenerationJobManager.getJob(conversationId);

  if (!job) {
    return res.json({ active: false, abortExactMatch: true });
  }

  if (job.metadata.userId !== req.user.id) {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  if (hasTenantMismatch(job, req.user)) {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  // Get resume state which contains aggregatedContent
  // Avoid calling both getStreamInfo and getResumeState (both fetch content)
  const resumeState = await GenerationJobManager.getResumeState(conversationId);
  const researchRun = await getResearchRunForStream({ req, streamId: conversationId });
  const researchResume = mergeResearchResumeState({ resumeState, run: researchRun });
  const isActive = job.status === 'running';

  res.json({
    active: isActive,
    streamId: conversationId,
    status: job.status,
    aggregatedContent: researchResume.resumeState?.aggregatedContent ?? [],
    createdAt: job.createdAt,
    resumeState: researchResume.resumeState,
    abortExactMatch: true,
  });
});

/**
 * @route POST /chat/abort
 * @desc Abort an ongoing generation job
 * @access Private
 * @description Mounted before chatRouter to bypass buildEndpointOption middleware
 */
router.post('/chat/abort', async (req, res) => {
  logger.debug(`[AgentStream] ========== ABORT ENDPOINT HIT ==========`);
  logger.debug(`[AgentStream] Method: ${req.method}, Path: ${req.path}`);
  logger.debug(`[AgentStream] Body:`, req.body);

  const { streamId, conversationId, abortKey, exactMatch } = req.body;
  const userId = req.user?.id;
  // Opt-in for automated callers: abort only the job with exactly this streamId, never the
  // fallback below, so a job that ended between a status check and this request cannot be
  // swapped for another of the user's active jobs. The web client does not send it.
  const exact = exactMatch === true;
  if (exact && (typeof streamId !== 'string' || !streamId)) {
    return res.status(400).json({
      error: 'stream_id_required',
      code: 'stream_id_required',
      message: {
        en: 'An exact-match abort requires a stream identifier.',
        fr: 'Une annulation par correspondance exacte exige un identifiant de flux.',
      },
    });
  }

  // streamId === conversationId, so try any of the provided IDs
  // Skip "new" as it's a placeholder for new conversations, not an actual ID
  let jobStreamId = exact
    ? streamId
    : streamId || (conversationId !== 'new' ? conversationId : null) || abortKey?.split(':')[0];
  let job = jobStreamId ? await GenerationJobManager.getJob(jobStreamId) : null;

  // Fallback: if job not found and we have a userId, look up active jobs for user
  // This handles the case where frontend sends "new" but job was created with a UUID
  if (!job && userId && !exact) {
    logger.debug(`[AgentStream] Job not found by ID, checking active jobs for user: ${userId}`);
    const activeJobIds = await GenerationJobManager.getActiveJobIdsForUser(
      userId,
      req.user.tenantId,
    );
    if (activeJobIds.length > 0) {
      // Abort the most recent active job for this user
      jobStreamId = activeJobIds[0];
      job = await GenerationJobManager.getJob(jobStreamId);
      logger.debug(`[AgentStream] Found active job for user: ${jobStreamId}`);
    }
  }

  logger.debug(`[AgentStream] Computed jobStreamId: ${jobStreamId}`);

  if (job && jobStreamId) {
    if (job.metadata?.userId && job.metadata.userId !== userId) {
      logger.warn(`[AgentStream] Unauthorized abort attempt for ${jobStreamId} by user ${userId}`);
      return res.status(403).json({ error: 'Unauthorized' });
    }

    if (hasTenantMismatch(job, req.user)) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    logger.debug(`[AgentStream] Job found, aborting: ${jobStreamId}`);
    const abortResult = await GenerationJobManager.abortJob(jobStreamId);
    logger.debug(`[AgentStream] Job aborted successfully: ${jobStreamId}`, {
      abortResultSuccess: abortResult.success,
      abortResultUserMessageId: abortResult.jobData?.userMessage?.messageId,
      abortResultResponseMessageId: abortResult.jobData?.responseMessageId,
    });

    // CRITICAL: Save partial response BEFORE returning to prevent race condition.
    // If user sends a follow-up immediately after abort, the parentMessageId must exist in DB.
    // Only save if we have a valid responseMessageId (skip early aborts before generation started)
    const persistableContent = filterPersistableAbortContent(abortResult.content);
    if (
      abortResult.success &&
      abortResult.jobData?.userMessage?.messageId &&
      abortResult.jobData?.responseMessageId &&
      persistableContent.length > 0
    ) {
      const { jobData, text } = abortResult;
      const responseMessage = {
        messageId: jobData.responseMessageId,
        parentMessageId: jobData.userMessage.messageId,
        conversationId: jobData.conversationId,
        content: persistableContent,
        text: text || '',
        sender: jobData.sender || 'AI',
        endpoint: jobData.endpoint,
        iconURL: jobData.iconURL,
        model: jobData.model,
        unfinished: true,
        error: false,
        isCreatedByUser: false,
        user: userId,
        ...(abortResult.processingTiming && { processingTiming: abortResult.processingTiming }),
      };

      try {
        await saveMessage(
          {
            userId: req?.user?.id,
            isTemporary: req?.body?.isTemporary,
            interfaceConfig: req?.config?.interfaceConfig,
          },
          responseMessage,
          { context: 'api/server/routes/agents/index.js - abort endpoint' },
        );
        logger.debug(`[AgentStream] Saved partial response for: ${jobStreamId}`);
      } catch (saveError) {
        logger.error(`[AgentStream] Failed to save partial response: ${saveError.message}`);
      }
    }

    return res.json({ success: true, aborted: jobStreamId });
  }

  logger.warn(`[AgentStream] Job not found for streamId: ${jobStreamId}`);
  return res.status(404).json({ error: 'Job not found', streamId: jobStreamId });
});

router.use('/', v1);

const chatRouter = express.Router();
chatRouter.use(configMiddleware);

if (isEnabled(LIMIT_MESSAGE_IP)) {
  chatRouter.use(messageIpLimiter);
}

if (isEnabled(LIMIT_MESSAGE_USER)) {
  chatRouter.use(messageUserLimiter);
}

chatRouter.use('/', chat);
router.use('/chat', chatRouter);

module.exports = router;

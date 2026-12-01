const { nanoid } = require('nanoid');
const { OpenAI } = require('openai');
const { logger } = require('@librechat/data-schemas');
const {
  Tools,
  StepTypes,
  UsageEvents,
  FileContext,
  ErrorTypes,
  ContentTypes,
} = require('librechat-data-provider');
const {
  GraphEvents,
  GraphNodeKeys,
  ToolEndHandler,
  CODE_EXECUTION_TOOLS,
  createContentAggregator,
} = require('@librechat/agents');
const {
  CodeArtifactGenerationStatuses,
  HOST_FILE_AUTHORING_ARTIFACT_KEY,
  sendEvent,
  GenerationJobManager,
  writeAttachmentEvent,
  createToolExecuteHandler,
  computeUsageCostUSD,
  getUsageInputTokenDetails,
  createAttributionTracker,
  GuardrailError,
  guardrailsEnabled,
  getGuardrailError,
  withGuardedToolEvents,
  deferGuardrailToolEvent,
  deferGuardrailToolCommit,
  generatedFileWithheldError,
  generatedFilesWithheldError,
} = require('@librechat/api');
const { processFileCitations } = require('~/server/services/Files/Citations');
const {
  processCodeOutput,
  commitCodeOutputs,
  runPreviewFinalize,
  processCodeBufferOutput,
} = require('~/server/services/Files/Code/process');
const { saveBase64Image } = require('~/server/services/Files/process');

/**
 * Measures each outbound model request so its token spend can be attributed.
 *
 * `on_chat_model_start` is the only place the exact payload for a single model
 * call is observable: the SDK pipes `AgentContext.systemRunnable` into the
 * model, so the event's message list is the system message plus everything
 * else that was actually sent. Sizes are handed to the run-scoped tracker,
 * which `ModelEndHandler` drains when the matching usage arrives.
 *
 * Deliberately failure-tolerant: a throw here would propagate into the SDK's
 * stream loop and abort the run, so every step is guarded.
 */
class ModelStartHandler {
  /**
   * @param {import('@librechat/api').AttributionTracker | null} [attributionTracker]
   */
  constructor(attributionTracker = null) {
    this.attributionTracker = attributionTracker;
  }

  /**
   * @param {string} _event
   * @param {{ input?: unknown } | undefined} data
   * @param {Record<string, unknown> | undefined} metadata
   * @param {StandardGraph} [graph]
   * @returns {void}
   */
  handle(_event, data, metadata, graph) {
    if (!this.attributionTracker) {
      return;
    }
    try {
      let agentContext = null;
      try {
        agentContext = graph?.getAgentContext?.(metadata) ?? null;
      } catch {
        /** Non-agent nodes have no context; tool sizes are simply unavailable. */
        agentContext = null;
      }
      this.attributionTracker.recordModelStart({ input: data?.input, agentContext, metadata });
    } catch (error) {
      logger.debug('[ModelStartHandler] Failed to record model call attribution', error);
    }
  }
}

/**
 * Normalizes one provider-reported token counter onto its `*_token_details`
 * key, taking the first candidate the provider actually reported. Candidates
 * are passed most-specific first (Responses API shape before the Chat
 * Completions shape) so a provider that reports both cannot mask the newer
 * field. Returns an empty object when nothing was reported, so a missing
 * counter is never turned into a zero.
 *
 * @param {string} key
 * @param {...unknown} candidates
 * @returns {Record<string, number>}
 */
function pickReportedCount(key, ...candidates) {
  for (const candidate of candidates) {
    if (candidate == null) {
      continue;
    }
    const count = Number(candidate);
    if (Number.isFinite(count) && count >= 0) {
      return { [key]: count };
    }
  }
  return {};
}

class ModelEndHandler {
  /**
   * @param {Array<UsageMetadata>} collectedUsage
   * @param {Record<string, string> | null} [collectedThoughtSignatures] Map of
   *   `tool_call_id → thoughtSignature` accumulated across `chat_model_end`
   *   events. Used to persist Vertex Gemini 3 thought signatures across DB
   *   round-trips so resumed conversations don't 400 on the next API call.
   *   Each `model_end` may emit multiple tool calls (one per LLM cycle in a
   *   tool-using turn); per-id storage preserves the mapping so each tool
   *   call's signature can be restored onto the right reconstructed
   *   AIMessage rather than being concentrated on the last one.
   *   Optional; when `null`, the handler is a no-op for signatures. Non-Vertex
   *   providers don't emit `additional_kwargs.signatures`, so capture is also
   *   a no-op for them even when the map is provided.
   */
  constructor(
    collectedUsage,
    collectedThoughtSignatures = null,
    emitUsageOrNativeOptions = null,
    nativeCodeInterpreterOptions = null,
    attributionTracker = null,
  ) {
    if (!Array.isArray(collectedUsage)) {
      throw new Error('collectedUsage must be an array');
    }
    this.collectedUsage = collectedUsage;
    this.collectedThoughtSignatures = collectedThoughtSignatures;
    this.emitUsage =
      typeof emitUsageOrNativeOptions === 'function' ? emitUsageOrNativeOptions : null;
    this.nativeCodeInterpreterOptions =
      typeof emitUsageOrNativeOptions === 'function'
        ? nativeCodeInterpreterOptions
        : emitUsageOrNativeOptions;
    /** Shared with `ModelStartHandler`; see `createAttributionTracker`.
     *  @type {import('@librechat/api').AttributionTracker | null} */
    this.attributionTracker = attributionTracker;
  }

  /**
   * @param {string | undefined} errorMessage
   * @param {Error | undefined} [policyFailure] - A guardrail failure of this model call's
   *   native outputs; it outranks a provider refusal and reaches the client error channel.
   */
  finalize(errorMessage, policyFailure) {
    if (policyFailure) {
      throw policyFailure;
    }
    if (!errorMessage) {
      return;
    }
    throw new Error(errorMessage);
  }

  /**
   * @param {string} event
   * @param {ModelEndData | undefined} data
   * @param {Record<string, unknown> | undefined} metadata
   * @param {StandardGraph} graph
   * @returns {Promise<void>}
   */
  async handle(event, data, metadata, graph) {
    if (!graph || !metadata) {
      console.warn(`Graph or metadata not found in ${event} event`);
      return;
    }

    /** @type {string | undefined} */
    let errorMessage;
    /** @type {Error | undefined} */
    let policyFailure;
    /**
     * Drained first so a refusal / context-lookup failure below cannot leave a
     * stale record behind and shift attribution onto the next model call.
     * @type {import('@librechat/api').ModelCallAttribution | undefined}
     */
    let attribution;
    try {
      attribution = this.attributionTracker?.takeModelCall(metadata);
    } catch (error) {
      logger.debug('[ModelEndHandler] Failed to read model call attribution', error);
    }
    try {
      const agentContext = graph.getAgentContext(metadata);
      if (data?.output?.additional_kwargs?.stop_reason === 'refusal') {
        const info = { ...data.output.additional_kwargs };
        errorMessage = JSON.stringify({
          type: ErrorTypes.REFUSAL,
          info,
        });
        logger.debug(`[ModelEndHandler] Model refused to respond`, {
          ...info,
          userId: metadata.user_id,
          messageId: metadata.run_id,
          conversationId: metadata.thread_id,
        });
      }

      try {
        await processNativeCodeInterpreterFiles({
          ...(this.nativeCodeInterpreterOptions ?? {}),
          data,
          metadata,
          agentContext,
          signal: graph.signal ?? this.nativeCodeInterpreterOptions?.signal,
        });
      } catch (error) {
        /* Usage is still collected below; the failure is raised once that is done. */
        policyFailure = getGuardrailError(error) ?? new GuardrailError();
      }
      processNativeWebSearchArtifacts({
        ...(this.nativeCodeInterpreterOptions ?? {}),
        data,
        metadata,
      });

      const usage = data?.output?.usage_metadata;
      const responseUsage = data?.output?.response_metadata?.usage;
      if (!usage) {
        return this.finalize(errorMessage, policyFailure);
      }
      const modelName = metadata?.ls_model_name || agentContext.clientOptions?.model;
      /**
       * Raw provider usage as LangChain preserves it on the streamed final
       * chunk (`response_metadata.usage`). The two OpenAI wire formats nest the
       * same counters under different keys:
       *   - Chat Completions: `prompt_tokens_details` / `completion_tokens_details`
       *   - Responses API:    `input_tokens_details` / `output_tokens_details`
       * `usage_metadata` only carries `cached_tokens` and `reasoning_tokens`
       * across, so `cache_write_tokens` has to be read from here.
       */
      const rawInputDetails = responseUsage?.input_tokens_details;
      const rawPromptDetails = responseUsage?.prompt_tokens_details;
      const rawOutputDetails = responseUsage?.output_tokens_details;
      const rawCompletionDetails = responseUsage?.completion_tokens_details;
      const inputTokenDetails = {
        ...(usage.input_token_details ?? {}),
        ...pickReportedCount(
          'cache_read',
          rawInputDetails?.cached_tokens,
          rawPromptDetails?.cached_tokens,
        ),
        /** Attribution only — never billed; see `splitUsage`. */
        ...pickReportedCount(
          'cache_write',
          rawInputDetails?.cache_write_tokens,
          rawPromptDetails?.cache_write_tokens,
        ),
        ...pickReportedCount(
          'audio',
          rawInputDetails?.audio_tokens,
          rawPromptDetails?.audio_tokens,
        ),
      };
      const outputTokenDetails = {
        ...(usage.output_token_details ?? {}),
        ...pickReportedCount(
          'reasoning',
          rawOutputDetails?.reasoning_tokens,
          rawCompletionDetails?.reasoning_tokens,
        ),
        ...pickReportedCount(
          'audio',
          rawOutputDetails?.audio_tokens,
          rawCompletionDetails?.audio_tokens,
        ),
      };
      const normalizedUsage = {
        ...usage,
        ...(Object.keys(inputTokenDetails).length > 0 && {
          input_token_details: inputTokenDetails,
        }),
        ...(Object.keys(outputTokenDetails).length > 0 && {
          output_token_details: outputTokenDetails,
        }),
      };
      if (modelName) {
        normalizedUsage.model = modelName;
      }
      const usageProvider = agentContext.billingProvider ?? agentContext.provider;
      if (usageProvider) {
        normalizedUsage.provider = usageProvider;
      }
      if (agentContext.agentId) {
        normalizedUsage.agentId = agentContext.agentId;
      }
      if (attribution) {
        normalizedUsage.attribution = attribution;
      }

      let taggedUsage = markSummarizationUsage(normalizedUsage, metadata);
      if (
        taggedUsage.usage_type == null &&
        !checkIfLastAgent(metadata?.last_agent_id, metadata?.langgraph_node) &&
        metadata?.hide_sequential_outputs === true
      ) {
        taggedUsage = { ...taggedUsage, usage_type: 'sequential' };
      }

      this.collectedUsage.push(taggedUsage);

      if (this.emitUsage) {
        try {
          await this.emitUsage({
            input_tokens: taggedUsage.input_tokens,
            output_tokens: taggedUsage.output_tokens,
            total_tokens: taggedUsage.total_tokens,
            input_token_details: getUsageInputTokenDetails(taggedUsage),
            model: taggedUsage.model,
            provider: taggedUsage.provider,
            usage_type: taggedUsage.usage_type,
            agentId: taggedUsage.agentId,
            runId: metadata?.run_id,
            seq: this.collectedUsage.length,
          });
        } catch (err) {
          logger.warn('[ModelEndHandler] Failed to emit token usage', err);
        }
      }

      /**
       * `additional_kwargs.signatures` is a flat array indexed by response
       * part position (text + functionCall interleaved). `tool_calls` is
       * just the function calls in their original order. Non-empty
       * signatures correspond 1:1 with `tool_calls` in order — see
       * `partsToSignatures` in `@langchain/google-common`. Walk both in a
       * single pass to map each signature onto the right `tool_call.id`.
       */
      const signatures = data?.output?.additional_kwargs?.signatures;
      const toolCalls = data?.output?.tool_calls;
      if (
        this.collectedThoughtSignatures &&
        Array.isArray(signatures) &&
        Array.isArray(toolCalls)
      ) {
        let toolIdx = 0;
        for (const sig of signatures) {
          if (typeof sig !== 'string' || sig.length === 0) continue;
          if (toolIdx >= toolCalls.length) break;
          const id = toolCalls[toolIdx++]?.id;
          if (id) this.collectedThoughtSignatures[id] = sig;
        }
      }
    } catch (error) {
      logger.error('Error handling model end event:', error);
      return this.finalize(errorMessage, policyFailure);
    }
    return this.finalize(undefined, policyFailure);
  }
}

function isRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function getNativeClientOptions(agentContext) {
  if (!isRecord(agentContext)) {
    return null;
  }
  if (isRecord(agentContext.clientOptions)) {
    return agentContext.clientOptions;
  }
  if (isRecord(agentContext.model_parameters)) {
    return agentContext.model_parameters;
  }
  const sourceInputs = agentContext._sourceInputs;
  if (!isRecord(sourceInputs)) {
    return null;
  }
  if (isRecord(sourceInputs.clientOptions)) {
    return sourceInputs.clientOptions;
  }
  return isRecord(sourceInputs.model_parameters) ? sourceInputs.model_parameters : null;
}

function createNativeCodeInterpreterClient(agentContext) {
  const clientOptions = getNativeClientOptions(agentContext);
  if (!clientOptions || typeof clientOptions.apiKey !== 'string' || clientOptions.apiKey === '') {
    return null;
  }

  const configuration = isRecord(clientOptions.configuration) ? clientOptions.configuration : {};
  const client = new OpenAI({
    ...configuration,
    apiKey: clientOptions.apiKey,
  });

  return typeof client.containers?.files?.content?.retrieve === 'function' ? client : null;
}

const TRUNCATED_URL_MARKERS = ['...', '…', '%E2%80%A6'];

function hasTruncatedUrlMarker(value) {
  const lowerValue = value.toLowerCase();
  return TRUNCATED_URL_MARKERS.some((marker) => lowerValue.includes(marker.toLowerCase()));
}

function normalizeWebSourceUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }
  const trimmed = value.trim();
  if (hasTruncatedUrlMarker(trimmed)) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

function getWebSourceAttribution(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function walkModelOutput(value, visitor, visited = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) {
      walkModelOutput(item, visitor, visited);
    }
    return;
  }
  if (!isRecord(value) || visited.has(value) || Buffer.isBuffer(value)) {
    return;
  }
  visited.add(value);
  visitor(value);
  for (const nested of Object.values(value)) {
    walkModelOutput(nested, visitor, visited);
  }
}

function collectNativeWebSearchData(output) {
  const citationsByUrl = new Map();
  const toolCalls = [];

  walkModelOutput(output, (value) => {
    if (value.type === 'web_search_call') {
      const action = isRecord(value.action) ? value.action : {};
      const sources = Array.isArray(action.sources)
        ? action.sources
            .map((source) => normalizeWebSourceUrl(source?.url))
            .filter((url) => typeof url === 'string')
        : [];
      toolCalls.push({
        id: typeof value.id === 'string' ? value.id : undefined,
        status: value.status,
        query: typeof action.query === 'string' ? action.query : undefined,
        actionType: typeof action.type === 'string' ? action.type : undefined,
        sources,
      });
    }

    if (typeof value.text !== 'string' || !Array.isArray(value.annotations)) {
      return;
    }
    value.annotations.forEach((annotation) => {
      if (!isRecord(annotation) || annotation.type !== 'url_citation') {
        return;
      }
      const url = normalizeWebSourceUrl(annotation.url);
      if (!url) {
        return;
      }
      const start = Number(annotation.start_index);
      const end = Number(annotation.end_index);
      const quote =
        Number.isInteger(start) && Number.isInteger(end) && end > start
          ? value.text.slice(start, end)
          : '';
      citationsByUrl.set(url, {
        title: typeof annotation.title === 'string' ? annotation.title : undefined,
        quote,
      });
    });
  });

  if (toolCalls.length === 0 && citationsByUrl.size === 0) {
    return null;
  }

  const urls = [];
  const seen = new Set();
  const addUrl = (url) => {
    if (!url || seen.has(url)) {
      return;
    }
    seen.add(url);
    urls.push(url);
  };

  toolCalls.forEach((call) => call.sources.forEach(addUrl));
  citationsByUrl.forEach((_citation, url) => addUrl(url));

  const organic = urls.map((url, index) => {
    const citation = citationsByUrl.get(url) ?? {};
    const attribution = getWebSourceAttribution(url);
    return {
      position: index + 1,
      title: citation.title || attribution,
      link: url,
      snippet: citation.quote || '',
      date: '',
      attribution,
      processed: true,
      sourceProvider: 'azure_web_search',
      sourceDomain: attribution,
    };
  });

  const references = organic.map((source) => ({
    type: 'link',
    link: source.link,
    title: source.title,
    attribution: source.attribution,
  }));

  return {
    toolCallId: toolCalls.find((call) => call.id)?.id ?? null,
    query: toolCalls.find((call) => call.query)?.query ?? '',
    toolCalls,
    organic,
    references,
  };
}

function buildNativeWebSearchOutput(searchData) {
  const lines = ['=== Azure Web Search Results, Turn 0 ==='];
  searchData.toolCalls.forEach((call, index) => {
    lines.push(
      '',
      `# Tool Call ${index}: ${call.actionType || 'search'}`,
      `Status: ${call.status || 'completed'}`,
    );
    if (call.query) {
      lines.push(`Query: ${call.query}`);
    }
    if (call.sources.length > 0) {
      lines.push(`Sources returned: ${call.sources.length}`);
    }
  });
  searchData.organic.forEach((source, index) => {
    lines.push(
      '',
      `# Search ${index}: "${source.title}"`,
      `Anchor: \\ue202turn0search${index}`,
      `URL: ${source.link}`,
      `Summary: ${source.snippet}`,
      `Source: ${source.attribution}`,
    );
  });
  return lines.join('\n');
}

function processNativeWebSearchArtifacts({
  req,
  res,
  streamId = null,
  artifactPromises,
  contentParts,
  data,
  metadata,
}) {
  if (!req || !Array.isArray(artifactPromises) || !metadata) {
    return;
  }
  const searchData = collectNativeWebSearchData(data?.output);
  if (!searchData || searchData.organic.length === 0) {
    return;
  }

  const toolCallId = searchData.toolCallId ?? `azure_web_search:${metadata.run_id}`;
  const attachment = {
    type: Tools.web_search,
    messageId: metadata.run_id,
    toolCallId,
    conversationId: metadata.thread_id,
    [Tools.web_search]: {
      turn: 0,
      organic: searchData.organic,
      topStories: [],
      images: [],
      videos: [],
      news: [],
      relatedSearches: searchData.query ? [{ query: searchData.query }] : [],
      places: [],
      shopping: [],
      peopleAlsoAsk: [],
      references: searchData.references,
    },
  };

  const output = buildNativeWebSearchOutput(searchData);
  if (
    Array.isArray(contentParts) &&
    !contentParts.some((part) => part?.[ContentTypes.TOOL_CALL]?.id === toolCallId)
  ) {
    contentParts.unshift({
      type: ContentTypes.TOOL_CALL,
      [ContentTypes.TOOL_CALL]: {
        id: toolCallId,
        name: Tools.web_search,
        args: JSON.stringify({
          query: searchData.query,
          provider: 'azure_web_search',
        }),
        type: ContentTypes.TOOL_CALL,
        progress: 1,
        output,
      },
    });
  }

  artifactPromises.push(Promise.resolve(attachment));
  if (isStreamWritable(res, streamId)) {
    writeAttachment(res, streamId, attachment);
  }
}

function getFilePathAnnotationName(annotation) {
  if (typeof annotation.filename === 'string') {
    return annotation.filename;
  }
  if (typeof annotation.file_path === 'string') {
    return annotation.file_path.split('/').filter(Boolean).pop() || annotation.file_id;
  }
  return annotation.file_id;
}

function getTextAnnotationContainerRef(annotation) {
  if (!isRecord(annotation) || typeof annotation.file_id !== 'string') {
    return null;
  }

  if (
    annotation.type === 'container_file_citation' &&
    typeof annotation.container_id === 'string' &&
    typeof annotation.filename === 'string'
  ) {
    return {
      containerId: annotation.container_id,
      fileId: annotation.file_id,
      filename: annotation.filename,
    };
  }

  if (annotation.type !== 'file_path') {
    return null;
  }

  return {
    containerId: typeof annotation.container_id === 'string' ? annotation.container_id : null,
    fileId: annotation.file_id,
    filename: getFilePathAnnotationName(annotation),
  };
}

function collectNativeCodeInterpreterArtifacts(output) {
  const refCandidates = new Map();
  const toolCallIdsByContainerId = new Map();
  const visited = new Set();

  const walk = (value) => {
    if (!isRecord(value) || visited.has(value) || Buffer.isBuffer(value)) {
      return;
    }
    visited.add(value);

    if (
      value.type === 'code_interpreter_call' &&
      typeof value.container_id === 'string' &&
      typeof value.id === 'string'
    ) {
      toolCallIdsByContainerId.set(value.container_id, value.id);
    }

    const annotationRef = getTextAnnotationContainerRef(value);
    if (annotationRef) {
      refCandidates.set(
        `${annotationRef.containerId || ''}:${annotationRef.fileId}`,
        annotationRef,
      );
    }

    for (const nested of Object.values(value)) {
      if (Array.isArray(nested)) {
        for (const item of nested) {
          walk(item);
        }
      } else {
        walk(nested);
      }
    }
  };

  walk(output);

  const fallbackContainerId =
    toolCallIdsByContainerId.size === 1 ? Array.from(toolCallIdsByContainerId.keys())[0] : null;
  return Array.from(refCandidates.values())
    .map((ref) => ({
      ...ref,
      containerId: ref.containerId || fallbackContainerId,
    }))
    .filter((ref) => typeof ref.containerId === 'string' && ref.containerId)
    .map((ref) => ({
      ...ref,
      toolCallId:
        toolCallIdsByContainerId.get(ref.containerId) ??
        `code_interpreter:${ref.containerId}:${ref.fileId}`,
    }));
}

async function responseToBuffer(response) {
  if (Buffer.isBuffer(response)) {
    return response;
  }
  if (response instanceof ArrayBuffer) {
    return Buffer.from(response);
  }
  if (ArrayBuffer.isView(response)) {
    return Buffer.from(response.buffer, response.byteOffset, response.byteLength);
  }
  if (response && typeof response.arrayBuffer === 'function') {
    return Buffer.from(await response.arrayBuffer());
  }
  return null;
}

/**
 * Downloads and stores the files a native (provider-hosted) code interpreter produced.
 *
 * While guardrails are on, the whole batch is screened before anything is released, like a Nova
 * code tool call (see `releaseGuardedCodeOutputs`): a refusal, or an output that cannot be
 * retrieved, stored or screened completely (`file_withheld`), fails the model call with a
 * `GuardrailError` and nothing of the batch is stored, attached or emitted. Unlike a tool call,
 * a withheld output never recovers here: the files arrive at model end, with no tool result
 * left to tell the model.
 * The caller propagates it to the response's error channel. Provider container and file ids
 * stay out of logs and errors.
 */
async function processNativeCodeInterpreterFiles({
  req,
  res,
  streamId = null,
  artifactPromises,
  data,
  metadata,
  agentContext,
  signal,
}) {
  if (!req || !res || !Array.isArray(artifactPromises) || !metadata) {
    return;
  }

  const guarded = guardrailsEnabled();
  try {
    const refs = collectNativeCodeInterpreterArtifacts(data?.output);
    if (refs.length === 0) {
      return;
    }

    const client = createNativeCodeInterpreterClient(agentContext);
    if (!client) {
      logger.debug(
        '[ModelEndHandler] Native code-interpreter files found but no container client is available',
        {
          messageId: metadata.run_id,
          conversationId: metadata.thread_id,
        },
      );
      if (guarded) {
        throw generatedFileWithheldError({
          cause: 'provider_unavailable',
          outputs: refs.length,
          withheld: refs.length,
        });
      }
      return;
    }

    const retrieveOutput = async (ref, deferStorage = false) => {
      const response = await client.containers.files.content.retrieve(ref.fileId, {
        container_id: ref.containerId,
      });
      const buffer = await responseToBuffer(response);
      if (!buffer) {
        logger.error('[ModelEndHandler] Native code-interpreter file download returned no bytes', {
          messageId: metadata.run_id,
        });
        return { file: null, withheld: true };
      }
      return processCodeBufferOutput({
        req,
        id: ref.fileId,
        name: ref.filename,
        buffer,
        messageId: metadata.run_id,
        toolCallId: ref.toolCallId,
        conversationId: metadata.thread_id,
        metadata: {
          azureCodeInterpreterRef: {
            container_id: ref.containerId,
            file_id: ref.fileId,
          },
        },
        deferStorage,
      });
    };

    const emit = (fileMetadata, result, ref) => {
      if (isStreamWritable(res, streamId)) {
        writeAttachment(res, streamId, fileMetadata);
      }
      runPreviewFinalize({
        finalize: result?.finalize,
        fileId: fileMetadata.file_id,
        previewRevision: result?.previewRevision,
        onResolved: (updated) => {
          writeAttachmentUpdate(res, streamId, {
            ...updated,
            messageId: metadata.run_id,
            toolCallId: ref.toolCallId,
          });
        },
      });
    };

    if (guarded) {
      const jobs = refs.map((ref) => async () => {
        let result;
        try {
          result = await retrieveOutput(ref, true);
        } catch (error) {
          const refusal = getGuardrailError(error);
          if (refusal) {
            throw refusal;
          }
          // Provider errors can name the container; only the run is recorded.
          logger.error('[ModelEndHandler] Native code-interpreter file retrieval failed', {
            messageId: metadata.run_id,
          });
          result = null;
        }
        // Every reference is a File the answer may describe: one not stored is withheld.
        if (result?.pending) {
          return { ...result, ref };
        }
        // The category only labels the content-free log line; this path never recovers.
        return {
          file: null,
          withheld: true,
          withheldCategory: result ? result.withheldCategory : 'unavailable',
        };
      });
      /* The run's cancellation stops the outputs' remaining screening, storage and release.
       * Not recoverable: the files arrive at model end, with no tool result left to amend. */
      await withGuardedToolEvents(
        () =>
          releaseGuardedCodeOutputs({
            jobs,
            artifactPromises,
            release: (attachment, result) => emit(attachment, result, result.ref),
          }),
        signal,
      );
      return;
    }

    for (const ref of refs) {
      artifactPromises.push(
        (async () => {
          const result = await retrieveOutput(ref);
          const fileMetadata = result?.file ?? null;
          if (!fileMetadata) {
            return null;
          }
          emit(fileMetadata, result, ref);
          return fileMetadata;
        })().catch((error) => {
          logger.error('Error processing native code-interpreter output:', error);
          return null;
        }),
      );
    }
  } catch (error) {
    if (guarded) {
      throw getGuardrailError(error) ?? new GuardrailError();
    }
    logger.error('Error scheduling native code-interpreter output processing:', error);
  }
}

/**
 * @deprecated Agent Chain helper
 * @param {string | undefined} [last_agent_id]
 * @param {string | undefined} [langgraph_node]
 * @returns {boolean}
 */
function checkIfLastAgent(last_agent_id, langgraph_node) {
  if (!last_agent_id || !langgraph_node) {
    return false;
  }
  return langgraph_node?.endsWith(last_agent_id);
}

/**
 * Helper to emit events either to res (standard mode) or to job emitter (resumable mode).
 * In Redis mode, awaits the emit to guarantee event ordering (critical for streaming deltas).
 * @param {ServerResponse} res - The server response object
 * @param {string | null} streamId - The stream ID for resumable mode, or null for standard mode
 * @param {Object} eventData - The event data to send
 * @returns {Promise<void>}
 */
async function emitEvent(res, streamId, eventData) {
  if (streamId) {
    await GenerationJobManager.emitChunk(streamId, eventData);
  } else {
    sendEvent(res, eventData);
  }
}

/**
 * Maps a {@link SubagentUpdateEvent} phase to the corresponding
 * {@link GraphEvents} name that the SDK's `createContentAggregator`
 * knows how to consume. Phases that don't carry content (`start`, `stop`,
 * `error`) or whose payload doesn't match a handled event (`run_step`
 * with an `ON_TOOL_EXECUTE`-shaped batch request rather than a RunStep)
 * return `null` so the caller skips them.
 * @param {SubagentUpdateEvent} event
 * @returns {string | null}
 */
function subagentPhaseToGraphEvent(event) {
  switch (event?.phase) {
    case 'run_step':
      /** `ON_RUN_STEP` and `ON_TOOL_EXECUTE` both forward with phase
       *  `run_step`; only the former matches the aggregator's RunStep
       *  schema. Detect by presence of `stepDetails`. */
      return event.data?.stepDetails ? GraphEvents.ON_RUN_STEP : null;
    case 'run_step_delta':
      return GraphEvents.ON_RUN_STEP_DELTA;
    case 'run_step_completed':
      return GraphEvents.ON_RUN_STEP_COMPLETED;
    case 'message_delta':
      return GraphEvents.ON_MESSAGE_DELTA;
    case 'reasoning_delta':
      return GraphEvents.ON_REASONING_DELTA;
    default:
      return null;
  }
}

/**
 * Folds a single {@link SubagentUpdateEvent} into the given content
 * aggregator. Silent no-op for phases outside the aggregator's domain.
 * @param {{ aggregateContent: Function }} aggregator
 * @param {SubagentUpdateEvent} event
 */
function feedSubagentAggregator(aggregator, event) {
  const graphEvent = subagentPhaseToGraphEvent(event);
  if (!graphEvent) return;
  aggregator.aggregateContent({ event: graphEvent, data: event.data });
}

/**
 * @typedef {Object} ToolExecuteOptions
 * @property {(toolNames: string[]) => Promise<{loadedTools: StructuredTool[]}>} loadTools - Function to load tools by name
 * @property {Object} configurable - Configurable context for tool invocation
 */

/**
 * Get default handlers for stream events.
 * @param {Object} options - The options object.
 * @param {ServerRequest} [options.req] - The server request object.
 * @param {ServerResponse} options.res - The server response object.
 * @param {ContentAggregator} options.aggregateContent - Content aggregator function.
 * @param {ToolEndCallback} options.toolEndCallback - Callback to use when tool ends.
 * @param {Array<UsageMetadata>} options.collectedUsage - The list of collected usage metadata.
 * @param {Promise<MongoFile | { filename: string; filepath: string; expires: number;} | null>[]} [options.artifactPromises]
 * @param {string | null} [options.streamId] - The stream ID for resumable mode, or null for standard mode.
 * @param {ToolExecuteOptions} [options.toolExecuteOptions] - Options for event-driven tool execution.
 * @returns {Record<string, t.EventHandler>} The default handlers.
 * @throws {Error} If the request is not found.
 */
function getDefaultHandlers({
  req,
  res,
  aggregateContent,
  toolEndCallback,
  collectedUsage,
  artifactPromises,
  collectedThoughtSignatures = null,
  contentParts = null,
  streamId = null,
  toolExecuteOptions = null,
  summarizationOptions = null,
  subagentAggregatorsByToolCallId = null,
  usageCost = null,
  contextUsageSink = null,
  usageEmitSink = null,
}) {
  if (!res || !aggregateContent) {
    throw new Error(
      `[getDefaultHandlers] Missing required options: res: ${!res}, aggregateContent: ${!aggregateContent}`,
    );
  }
  const emitTokenUsage = ({ agentId, ...data }) => {
    let payload = data;
    if (usageCost?.enabled === true && usageCost.pricing) {
      try {
        const endpointTokenConfig = usageCost.resolveEndpointTokenConfig
          ? usageCost.resolveEndpointTokenConfig({ agentId })
          : usageCost.endpointTokenConfig;
        payload = {
          ...data,
          cost: computeUsageCostUSD(data, usageCost.pricing, endpointTokenConfig),
        };
      } catch (err) {
        logger.warn('[getDefaultHandlers] Failed to compute usage cost', err);
      }
    }
    if (usageEmitSink) {
      usageEmitSink.push(payload);
    }
    return emitEvent(res, streamId, { event: UsageEvents.ON_TOKEN_USAGE, data: payload });
  };
  /** Run-scoped: pairs each `chat_model_start` payload measurement with the
   *  `chat_model_end` usage it belongs to, so every model call in the run is
   *  attributable (iteration, triggering tools, request component sizes). */
  const attributionTracker =
    typeof createAttributionTracker === 'function' ? createAttributionTracker() : null;

  const handlers = {
    [GraphEvents.CHAT_MODEL_START]: new ModelStartHandler(attributionTracker),
    [GraphEvents.CHAT_MODEL_END]: new ModelEndHandler(
      collectedUsage,
      collectedThoughtSignatures,
      emitTokenUsage,
      {
        req,
        res,
        streamId,
        artifactPromises,
        contentParts,
        signal: toolExecuteOptions?.signal,
      },
      attributionTracker,
    ),
    [GraphEvents.TOOL_END]: new ToolEndHandler(toolEndCallback, logger),
    [GraphEvents.ON_RUN_STEP]: {
      /**
       * Handle ON_RUN_STEP event.
       * @param {string} event - The event name.
       * @param {StreamEventData} data - The event data.
       * @param {GraphRunnableConfig['configurable']} [metadata] The runnable metadata.
       */
      handle: async (event, data, metadata) => {
        aggregateContent({ event, data });
        if (data?.stepDetails.type === StepTypes.TOOL_CALLS) {
          await emitEvent(res, streamId, { event, data });
        } else if (checkIfLastAgent(metadata?.last_agent_id, metadata?.langgraph_node)) {
          await emitEvent(res, streamId, { event, data });
        } else if (!metadata?.hide_sequential_outputs) {
          await emitEvent(res, streamId, { event, data });
        } else {
          const agentName = metadata?.name ?? 'Agent';
          const isToolCall = data?.stepDetails.type === StepTypes.TOOL_CALLS;
          const action = isToolCall ? 'performing a task...' : 'thinking...';
          await emitEvent(res, streamId, {
            event: 'on_agent_update',
            data: {
              runId: metadata?.run_id,
              message: `${agentName} is ${action}`,
            },
          });
        }
      },
    },
    [GraphEvents.ON_RUN_STEP_DELTA]: {
      /**
       * Handle ON_RUN_STEP_DELTA event.
       * @param {string} event - The event name.
       * @param {StreamEventData} data - The event data.
       * @param {GraphRunnableConfig['configurable']} [metadata] The runnable metadata.
       */
      handle: async (event, data, metadata) => {
        aggregateContent({ event, data });
        if (data?.delta.type === StepTypes.TOOL_CALLS) {
          await emitEvent(res, streamId, { event, data });
        } else if (checkIfLastAgent(metadata?.last_agent_id, metadata?.langgraph_node)) {
          await emitEvent(res, streamId, { event, data });
        } else if (!metadata?.hide_sequential_outputs) {
          await emitEvent(res, streamId, { event, data });
        }
      },
    },
    [GraphEvents.ON_RUN_STEP_COMPLETED]: {
      /**
       * Handle ON_RUN_STEP_COMPLETED event.
       * @param {string} event - The event name.
       * @param {StreamEventData & { result: ToolEndData }} data - The event data.
       * @param {GraphRunnableConfig['configurable']} [metadata] The runnable metadata.
       */
      handle: async (event, data, metadata) => {
        aggregateContent({ event, data });
        if (data?.result != null) {
          await emitEvent(res, streamId, { event, data });
        } else if (checkIfLastAgent(metadata?.last_agent_id, metadata?.langgraph_node)) {
          await emitEvent(res, streamId, { event, data });
        } else if (!metadata?.hide_sequential_outputs) {
          await emitEvent(res, streamId, { event, data });
        }
      },
    },
    [GraphEvents.ON_MESSAGE_DELTA]: {
      /**
       * Handle ON_MESSAGE_DELTA event.
       * @param {string} event - The event name.
       * @param {StreamEventData} data - The event data.
       * @param {GraphRunnableConfig['configurable']} [metadata] The runnable metadata.
       */
      handle: async (event, data, metadata) => {
        aggregateContent({ event, data });
        if (checkIfLastAgent(metadata?.last_agent_id, metadata?.langgraph_node)) {
          await emitEvent(res, streamId, { event, data });
        } else if (!metadata?.hide_sequential_outputs) {
          await emitEvent(res, streamId, { event, data });
        }
      },
    },
    [GraphEvents.ON_REASONING_DELTA]: {
      /**
       * Handle ON_REASONING_DELTA event.
       * @param {string} event - The event name.
       * @param {StreamEventData} data - The event data.
       * @param {GraphRunnableConfig['configurable']} [metadata] The runnable metadata.
       */
      handle: async (event, data, metadata) => {
        aggregateContent({ event, data });
        if (checkIfLastAgent(metadata?.last_agent_id, metadata?.langgraph_node)) {
          await emitEvent(res, streamId, { event, data });
        } else if (!metadata?.hide_sequential_outputs) {
          await emitEvent(res, streamId, { event, data });
        }
      },
    },
  };

  if (toolExecuteOptions) {
    handlers[GraphEvents.ON_TOOL_EXECUTE] = createToolExecuteHandler(toolExecuteOptions);
  }

  handlers[GraphEvents.ON_SUBAGENT_UPDATE] = {
    /**
     * Forwards subagent progress envelopes to the client stream, and
     * (when a caller-owned aggregator map is provided) also folds each
     * event into a per-tool-call `createContentAggregator`. The
     * resulting `contentParts` are attached to the parent's `subagent`
     * tool_call at message-save time so the child's reasoning / tool
     * calls / final text survive a page refresh — in-memory Recoil
     * atoms alone wouldn't persist that.
     *
     * Aggregation runs regardless of stream visibility (persistence +
     * dialog depend on it), but the SSE forward respects
     * `hide_sequential_outputs` the same way `ON_RUN_STEP`,
     * `ON_MESSAGE_DELTA`, etc. do — so intermediate agents in a
     * sequential chain don't leak their subagent activity when the
     * chain is configured to suppress intermediates.
     */
    handle: async (event, data, metadata) => {
      const isLastAgent = checkIfLastAgent(metadata?.last_agent_id, metadata?.langgraph_node);
      const visible = isLastAgent || !metadata?.hide_sequential_outputs;
      /**
       * Gate BOTH aggregation (persistence) AND streaming on the same
       * visibility rule. If we aggregated for a hidden intermediate
       * agent, `finalizeSubagentContent` would still attach its
       * child's reasoning / tool output to the saved message — so a
       * page refresh would reveal activity that was intentionally
       * suppressed live. Treat hide_sequential_outputs as a
       * consistent "don't record" rule for subagent traces.
       */
      if (!visible) return;
      if (subagentAggregatorsByToolCallId && data?.parentToolCallId) {
        const key = data.parentToolCallId;
        let aggregator = subagentAggregatorsByToolCallId.get(key);
        if (!aggregator) {
          aggregator = createContentAggregator();
          subagentAggregatorsByToolCallId.set(key, aggregator);
        }
        try {
          feedSubagentAggregator(aggregator, data);
        } catch (err) {
          logger.warn(
            `[ON_SUBAGENT_UPDATE] Failed to aggregate phase "${data?.phase}" for tool_call ${key}: ${err?.message ?? err}`,
          );
        }
      }
      await emitEvent(res, streamId, { event, data });
    },
  };

  if (summarizationOptions?.enabled !== false) {
    handlers[GraphEvents.ON_SUMMARIZE_START] = {
      handle: async (_event, data) => {
        await emitEvent(res, streamId, {
          event: GraphEvents.ON_SUMMARIZE_START,
          data,
        });
      },
    };
    handlers[GraphEvents.ON_SUMMARIZE_DELTA] = {
      handle: async (_event, data) => {
        aggregateContent({ event: GraphEvents.ON_SUMMARIZE_DELTA, data });
        await emitEvent(res, streamId, {
          event: GraphEvents.ON_SUMMARIZE_DELTA,
          data,
        });
      },
    };
    handlers[GraphEvents.ON_SUMMARIZE_COMPLETE] = {
      handle: async (_event, data) => {
        aggregateContent({ event: GraphEvents.ON_SUMMARIZE_COMPLETE, data });
        await emitEvent(res, streamId, {
          event: GraphEvents.ON_SUMMARIZE_COMPLETE,
          data,
        });
      },
    };
  }

  handlers[GraphEvents.ON_AGENT_LOG] = { handle: agentLogHandler };

  if (GraphEvents.ON_CONTEXT_USAGE) {
    handlers[GraphEvents.ON_CONTEXT_USAGE] = {
      handle: async (event, data, metadata) => {
        if (
          checkIfLastAgent(metadata?.last_agent_id, metadata?.langgraph_node) ||
          !metadata?.hide_sequential_outputs
        ) {
          if (contextUsageSink) {
            contextUsageSink.latest = data;
            contextUsageSink.count = (contextUsageSink.count ?? 0) + 1;
            contextUsageSink.latestUsageIndex = usageEmitSink?.length ?? 0;
          }
          await emitEvent(res, streamId, { event, data });
        }
      },
    };
  }

  return handlers;
}

/**
 * Helper to write attachment events either to res or to job emitter.
 * Note: Attachments are not order-sensitive like deltas, so fire-and-forget is acceptable.
 * @param {ServerResponse} res - The server response object
 * @param {string | null} streamId - The stream ID for resumable mode, or null for standard mode
 * @param {Object} attachment - The attachment data
 */
function writeAttachment(res, streamId, attachment) {
  if (streamId) {
    GenerationJobManager.emitChunk(streamId, { event: 'attachment', data: attachment });
  } else {
    res.write(`event: attachment\ndata: ${JSON.stringify(attachment)}\n\n`);
  }
}

function getCodeArtifactGenerationStatus(artifact) {
  const exitCode = artifact?.exit_code;
  const incomplete =
    artifact?.timed_out === true || (Number.isInteger(exitCode) && Number(exitCode) !== 0);
  return incomplete
    ? CodeArtifactGenerationStatuses.incomplete
    : CodeArtifactGenerationStatuses.complete;
}

/**
 * Predicate: is it safe to push an SSE write to the caller right now?
 *
 * In `streamId` (resumable) mode, writes go to the job emitter and the
 * `res` state is irrelevant — always writable.
 *
 * In standard mode, the caller's `res` must have headers sent (the
 * stream has been opened) and not yet be `writableEnded` (the response
 * hasn't closed). Writing to a closed stream raises
 * `ERR_STREAM_WRITE_AFTER_END`.
 *
 * Used by deferred preview emits in both `createToolEndCallback`
 * (chat-completions) and `createResponsesToolEndCallback` (Open
 * Responses) so the gate logic stays in one place. (Comprehensive
 * review #3 on PR #12957.)
 */
function isStreamWritable(res, streamId) {
  if (streamId) {
    return true;
  }
  return !!res && res.headersSent && !res.writableEnded;
}

/**
 * Emit an update for an attachment that was previously sent with
 * `status: 'pending'`. Fire-and-forget: if the response stream has
 * already closed (the agent finished generating before the deferred
 * preview resolved) the frontend's React Query polling on
 * `/api/files/:file_id/preview` picks up the resolved record on its
 * next tick. Skipping the write in that case avoids
 * `ERR_STREAM_WRITE_AFTER_END`.
 *
 * Reuses the `attachment` SSE event name with a discriminated payload:
 * the frontend's `useAttachmentHandler` upserts by `file_id`, so a
 * second event with the same id and `status: 'ready' | 'failed'`
 * overwrites the pending placeholder in place. No new event type, no
 * new client listener.
 *
 * @param {ServerResponse} res
 * @param {string | null} streamId
 * @param {Object} attachment - Updated attachment payload (must carry `file_id`).
 */
function writeAttachmentUpdate(res, streamId, attachment) {
  if (!isStreamWritable(res, streamId)) {
    return;
  }
  writeAttachment(res, streamId, attachment);
}

/**
 * Releases one tool call's code outputs while guardrails are on. Every output is screened in
 * full (see `processCodeOutput`) before any of them is stored, so a refusal of one fails the
 * tool call with nothing stored, attached, emitted or added to the response message. A refusal
 * outranks a withheld output in the same call.
 *
 * An output that could not be screened completely, or retrieved for screening (withheld), also
 * releases none of the call, and is thrown before anything is deferred. With `recoverable` (a
 * Code Interpreter tool call) and a known category for every withheld output, the thrown error is
 * the internal recoverable marker, which the tool executor may turn into a notice to the model
 * (`recoverWithheldCodeOutputs`); otherwise, and wherever it is not recovered, the call fails
 * with its own localized reason (`file_withheld`), so the model never reports a File the user
 * cannot have.
 *
 * Nothing is written until the whole call has passed: each output's attachment metadata goes
 * through the tool's guarded event buffer, which also waits for the tool's own output check,
 * and only once every event is approved are the outputs stored and recorded together, in one
 * atomic commit (`commitCodeOutputs`), before any attachment is announced. A refused event or a
 * failed commit leaves no new record, approval or listed object of the batch and no attachment;
 * a previously approved output of the same name is kept as it was.
 *
 * @param {Object} params
 * @param {Array<() => Promise<{ pending?: object, withheld?: boolean }>>} params.jobs - Each
 *   screens one output with `deferStorage`.
 * @param {Promise<object | null>[]} params.artifactPromises
 * @param {(attachment: object, result: object) => void} params.release - Emits one approved output.
 * @param {boolean} [params.recoverable] - Whether a withheld batch may be returned to the model.
 */
async function releaseGuardedCodeOutputs({ jobs, artifactPromises, release, recoverable = false }) {
  // Settle every job first: none writes, and a late one must not outlive the decision.
  const settled = await Promise.allSettled(jobs.map((job) => job()));
  for (const outcome of settled) {
    if (outcome.status === 'rejected') {
      throw getGuardrailError(outcome.reason) ?? new GuardrailError();
    }
  }
  const withheldCategories = [];
  for (const { value: result } of settled) {
    if (!result?.pending) {
      withheldCategories.push(result?.withheldCategory);
    }
  }
  if (withheldCategories.length > 0) {
    throw generatedFilesWithheldError({
      outputs: settled.length,
      categories: withheldCategories,
      recoverable,
    });
  }
  const outputs = settled.map(({ value }) => value);
  if (outputs.length === 0) {
    return;
  }
  /** @type {object[] | undefined} Set only once the whole batch is committed. */
  let committed;
  /* The buffer evaluates every event of the call, then runs its commits, then releases events:
   * the batch is stored only after all checks pass, and announced only once it is committed. */
  deferGuardrailToolCommit(async () => {
    committed = await commitCodeOutputs(outputs.map(({ pending }) => pending));
  });
  // One event per output, so each attachment's metadata is inspected on its own.
  for (let i = 0; i < outputs.length; i++) {
    deferGuardrailToolEvent(outputs[i].pending.inspection, () => {
      const { pending: _pending, ...context } = outputs[i];
      const result = { ...context, ...committed[i] };
      const attachment = { ...result.file };
      artifactPromises.push(Promise.resolve(attachment));
      release(attachment, result);
    });
  }
}

/**
 *
 * @param {Object} params
 * @param {ServerRequest} params.req
 * @param {ServerResponse} params.res
 * @param {Promise<MongoFile | { filename: string; filepath: string; expires: number;} | null>[]} params.artifactPromises
 * @param {string | null} [params.streamId] - The stream ID for resumable mode, or null for standard mode.
 * @returns {ToolEndCallback} The tool end callback.
 */
function createToolEndCallback({ req, res, artifactPromises, streamId = null }) {
  /**
   * @type {ToolEndCallback}
   */
  return async (data, metadata) => {
    const output = data?.output;
    if (!output) {
      return;
    }

    if (!output.artifact) {
      return;
    }

    if (output.artifact[Tools.file_search]) {
      artifactPromises.push(
        (async () => {
          const user = req.user;
          const attachment = await processFileCitations({
            user,
            metadata,
            appConfig: req.config,
            toolArtifact: output.artifact,
            toolCallId: output.tool_call_id,
          });
          if (!attachment) {
            return null;
          }
          if (!streamId && !res.headersSent) {
            return attachment;
          }
          writeAttachment(res, streamId, attachment);
          return attachment;
        })().catch((error) => {
          logger.error('Error processing file citations:', error);
          return null;
        }),
      );
    }

    if (output.artifact[Tools.ui_resources]) {
      artifactPromises.push(
        (async () => {
          const attachment = {
            type: Tools.ui_resources,
            messageId: metadata.run_id,
            toolCallId: output.tool_call_id,
            conversationId: metadata.thread_id,
            [Tools.ui_resources]: output.artifact[Tools.ui_resources].data,
          };
          if (!streamId && !res.headersSent) {
            return attachment;
          }
          writeAttachment(res, streamId, attachment);
          return attachment;
        })().catch((error) => {
          logger.error('Error processing artifact content:', error);
          return null;
        }),
      );
    }

    if (output.artifact[Tools.web_search]) {
      artifactPromises.push(
        (async () => {
          const attachment = {
            type: Tools.web_search,
            messageId: metadata.run_id,
            toolCallId: output.tool_call_id,
            conversationId: metadata.thread_id,
            [Tools.web_search]: { ...output.artifact[Tools.web_search] },
          };
          if (!streamId && !res.headersSent) {
            return attachment;
          }
          writeAttachment(res, streamId, attachment);
          return attachment;
        })().catch((error) => {
          logger.error('Error processing artifact content:', error);
          return null;
        }),
      );
    }

    if (output.artifact.content) {
      /** @type {FormattedContent[]} */
      const content = output.artifact.content;
      for (let i = 0; i < content.length; i++) {
        const part = content[i];
        if (!part) {
          continue;
        }
        if (part.type !== 'image_url') {
          continue;
        }
        const { url } = part.image_url;
        artifactPromises.push(
          (async () => {
            const filename = `${output.name}_img_${nanoid()}`;
            const file_id = output.artifact.file_ids?.[i];
            const file = await saveBase64Image(url, {
              req,
              file_id,
              filename,
              endpoint: metadata.provider,
              context: FileContext.image_generation,
            });
            const fileMetadata = Object.assign(file, {
              messageId: metadata.run_id,
              toolCallId: output.tool_call_id,
              conversationId: metadata.thread_id,
            });
            if (!streamId && !res.headersSent) {
              return fileMetadata;
            }

            if (!fileMetadata) {
              return null;
            }

            writeAttachment(res, streamId, fileMetadata);
            return fileMetadata;
          })().catch((error) => {
            logger.error('Error processing artifact content:', error);
            return null;
          }),
        );
      }
      return;
    }

    const isHostFileAuthoring = output.artifact[HOST_FILE_AUTHORING_ARTIFACT_KEY] === true;
    if (!CODE_EXECUTION_TOOLS.has(output.name) && !isHostFileAuthoring) {
      return;
    }

    if (!output.artifact.files) {
      return;
    }

    const generationStatus = getCodeArtifactGenerationStatus(output.artifact);
    const toolCallId = output.tool_call_id;
    /* Initial emit: ship the attachment to the client immediately (carries
     * `status: 'pending'` for office buckets so the UI shows "preparing
     * preview…"). The shared `isStreamWritable` predicate avoids
     * `ERR_STREAM_WRITE_AFTER_END` after a client disconnect mid-stream.
     *
     * Deferred preview rendering continues even after the HTTP response
     * closes. If the stream is still open when the preview resolves, push an
     * `attachment` update event so the UI patches in place; otherwise React
     * Query polling on `/api/files/:file_id/preview` picks it up. The update
     * overlays the current run's `messageId`/`toolCallId`: the DB record keeps
     * the original `messageId` across cross-turn filename reuse, and routing
     * the update by it would land the patch on a stale message slot. (Codex
     * P1 review on PR #12957.) */
    const emit = (fileMetadata, result) => {
      if (isStreamWritable(res, streamId)) {
        writeAttachment(res, streamId, fileMetadata);
      }
      runPreviewFinalize({
        finalize: result?.finalize,
        fileId: fileMetadata.file_id,
        previewRevision: result?.previewRevision,
        onResolved: (updated) => {
          writeAttachmentUpdate(res, streamId, {
            ...updated,
            messageId: metadata.run_id,
            toolCallId,
          });
        },
      });
    };
    const guarded = guardrailsEnabled();
    const jobs = [];
    for (const file of output.artifact.files) {
      /* `inherited` files are unchanged passthroughs of inputs the caller
       * already owns (skill files, prior session inputs, inherited
       * .dirkeep markers). Skip post-processing: re-downloading with the
       * user's session key 403s when the file is entity-scoped, and the
       * input is already persisted at its origin. They remain available
       * to subsequent calls via primeInvokedSkills / session inheritance. */
      if (file.inherited) {
        continue;
      }
      const { id, name } = file;
      jobs.push(() =>
        processCodeOutput({
          req,
          id,
          name,
          messageId: metadata.run_id,
          toolCallId,
          conversationId: metadata.thread_id,
          generationStatus,
          /**
           * Use the FILE's `storage_session_id` (storage session),
           * not the top-level artifact `session_id` (exec session).
           * The codeapi worker reports two distinct ids on a tool
           * result:
           *   - `artifact.session_id` is the EXEC session — the
           *     sandbox VM that ran the bash command. Files don't
           *     live there; it's torn down post-execution.
           *   - `file.storage_session_id` is the STORAGE session —
           *     the file-server bucket prefix where artifacts
           *     actually live and are served from.
           * `processCodeOutput` builds `/download/{session_id}/{id}`,
           * so passing the exec id resolves to a path the file-server
           * doesn't know about and 404s. Fall back to artifact-level
           * for older worker payloads that may not populate per-file
           * ids.
           */
          session_id: file.storage_session_id ?? output.artifact.session_id,
          deferStorage: guarded,
        }),
      );
    }

    if (guarded) {
      await releaseGuardedCodeOutputs({ jobs, artifactPromises, release: emit, recoverable: true });
      return;
    }

    for (const job of jobs) {
      artifactPromises.push(
        (async () => {
          const result = await job();
          const fileMetadata = result?.file ?? null;
          if (!fileMetadata) {
            return null;
          }
          emit(fileMetadata, result);
          return fileMetadata;
        })().catch((error) => {
          logger.error('Error processing code output:', error);
          return null;
        }),
      );
    }
  };
}

/**
 * Helper to write attachment events in Open Responses format (librechat:attachment)
 * @param {ServerResponse} res - The server response object
 * @param {Object} tracker - The response tracker with sequence number
 * @param {Object} attachment - The attachment data
 * @param {Object} metadata - Additional metadata (messageId, conversationId)
 */
function writeResponsesAttachment(res, tracker, attachment, metadata) {
  const sequenceNumber = tracker.nextSequence();
  writeAttachmentEvent(res, sequenceNumber, attachment, {
    messageId: metadata.run_id,
    conversationId: metadata.thread_id,
  });
}

/**
 * Creates a tool end callback specifically for the Responses API.
 * Emits attachments as `librechat:attachment` events per the Open Responses extension spec.
 *
 * @param {Object} params
 * @param {ServerRequest} params.req
 * @param {ServerResponse} params.res
 * @param {Object} params.tracker - Response tracker with sequence number
 * @param {Promise<MongoFile | { filename: string; filepath: string; expires: number;} | null>[]} params.artifactPromises
 * @returns {ToolEndCallback} The tool end callback.
 */
function createResponsesToolEndCallback({ req, res, tracker, artifactPromises }) {
  /**
   * @type {ToolEndCallback}
   */
  return async (data, metadata) => {
    const output = data?.output;
    if (!output) {
      return;
    }

    if (!output.artifact) {
      return;
    }

    if (output.artifact[Tools.file_search]) {
      artifactPromises.push(
        (async () => {
          const user = req.user;
          const attachment = await processFileCitations({
            user,
            metadata,
            appConfig: req.config,
            toolArtifact: output.artifact,
            toolCallId: output.tool_call_id,
          });
          if (!attachment) {
            return null;
          }
          // For Responses API, emit attachment during streaming
          if (res.headersSent && !res.writableEnded) {
            writeResponsesAttachment(res, tracker, attachment, metadata);
          }
          return attachment;
        })().catch((error) => {
          logger.error('Error processing file citations:', error);
          return null;
        }),
      );
    }

    if (output.artifact[Tools.ui_resources]) {
      artifactPromises.push(
        (async () => {
          const attachment = {
            type: Tools.ui_resources,
            toolCallId: output.tool_call_id,
            [Tools.ui_resources]: output.artifact[Tools.ui_resources].data,
          };
          // For Responses API, always emit attachment during streaming
          if (res.headersSent && !res.writableEnded) {
            writeResponsesAttachment(res, tracker, attachment, metadata);
          }
          return attachment;
        })().catch((error) => {
          logger.error('Error processing artifact content:', error);
          return null;
        }),
      );
    }

    if (output.artifact[Tools.web_search]) {
      artifactPromises.push(
        (async () => {
          const attachment = {
            type: Tools.web_search,
            toolCallId: output.tool_call_id,
            [Tools.web_search]: { ...output.artifact[Tools.web_search] },
          };
          // For Responses API, always emit attachment during streaming
          if (res.headersSent && !res.writableEnded) {
            writeResponsesAttachment(res, tracker, attachment, metadata);
          }
          return attachment;
        })().catch((error) => {
          logger.error('Error processing artifact content:', error);
          return null;
        }),
      );
    }

    if (output.artifact.content) {
      /** @type {FormattedContent[]} */
      const content = output.artifact.content;
      for (let i = 0; i < content.length; i++) {
        const part = content[i];
        if (!part) {
          continue;
        }
        if (part.type !== 'image_url') {
          continue;
        }
        const { url } = part.image_url;
        artifactPromises.push(
          (async () => {
            const filename = `${output.name}_img_${nanoid()}`;
            const file_id = output.artifact.file_ids?.[i];
            const file = await saveBase64Image(url, {
              req,
              file_id,
              filename,
              endpoint: metadata.provider,
              context: FileContext.image_generation,
            });
            const fileMetadata = Object.assign(file, {
              toolCallId: output.tool_call_id,
            });

            if (!fileMetadata) {
              return null;
            }

            // For Responses API, emit attachment during streaming
            if (res.headersSent && !res.writableEnded) {
              const attachment = {
                file_id: fileMetadata.file_id,
                filename: fileMetadata.filename,
                type: fileMetadata.type,
                url: fileMetadata.filepath,
                width: fileMetadata.width,
                height: fileMetadata.height,
                tool_call_id: output.tool_call_id,
              };
              writeResponsesAttachment(res, tracker, attachment, metadata);
            }

            return fileMetadata;
          })().catch((error) => {
            logger.error('Error processing artifact content:', error);
            return null;
          }),
        );
      }
      return;
    }

    const isHostFileAuthoring = output.artifact[HOST_FILE_AUTHORING_ARTIFACT_KEY] === true;
    if (!CODE_EXECUTION_TOOLS.has(output.name) && !isHostFileAuthoring) {
      return;
    }

    if (!output.artifact.files) {
      return;
    }

    const generationStatus = getCodeArtifactGenerationStatus(output.artifact);
    const toolCallId = output.tool_call_id;
    /* Initial emit (Open Responses extension format), then deferred preview
     * rendering: extract HTML in the background and emit a follow-up
     * `librechat:attachment` with the same `file_id` so the client merges the
     * resolved record over the pending placeholder. Fire-and-forget — survives
     * response close; polling covers the post-close gap. */
    const emit = (fileMetadata, result) => {
      if (isStreamWritable(res, null)) {
        writeResponsesAttachment(
          res,
          tracker,
          buildResponsesAttachment(fileMetadata, toolCallId),
          metadata,
        );
      }
      runPreviewFinalize({
        finalize: result?.finalize,
        fileId: fileMetadata.file_id,
        previewRevision: result?.previewRevision,
        onResolved: (updated) => {
          if (!isStreamWritable(res, null)) {
            return;
          }
          writeResponsesAttachment(
            res,
            tracker,
            buildResponsesAttachment(updated, toolCallId),
            metadata,
          );
        },
      });
    };
    const guarded = guardrailsEnabled();
    const jobs = [];
    for (const file of output.artifact.files) {
      /* `inherited` files are unchanged passthroughs of inputs the caller
       * already owns (skill files, prior session inputs, inherited
       * .dirkeep markers). Skip post-processing: re-downloading with the
       * user's session key 403s when the file is entity-scoped, and the
       * input is already persisted at its origin. They remain available
       * to subsequent calls via primeInvokedSkills / session inheritance. */
      if (file.inherited) {
        continue;
      }
      const { id, name } = file;
      jobs.push(() =>
        processCodeOutput({
          req,
          id,
          name,
          messageId: metadata.run_id,
          toolCallId,
          conversationId: metadata.thread_id,
          generationStatus,
          /* The FILE's storage session, not the artifact's exec session; see
           * `createToolEndCallback`. */
          session_id: file.storage_session_id ?? output.artifact.session_id,
          deferStorage: guarded,
        }),
      );
    }

    if (guarded) {
      await releaseGuardedCodeOutputs({ jobs, artifactPromises, release: emit, recoverable: true });
      return;
    }

    for (const job of jobs) {
      artifactPromises.push(
        (async () => {
          const result = await job();
          const fileMetadata = result?.file ?? null;
          if (!fileMetadata) {
            return null;
          }
          emit(fileMetadata, result);
          return fileMetadata;
        })().catch((error) => {
          logger.error('Error processing code output:', error);
          return null;
        }),
      );
    }
  };
}

/**
 * Project a file metadata record into the Open Responses attachment
 * shape. Mirrors the legacy inline projection but adds `status` and
 * `previewError` so deferred preview updates carry the lifecycle
 * signal the client uses to upsert by `file_id`.
 */
function buildResponsesAttachment(fileMetadata, toolCallId) {
  return {
    file_id: fileMetadata.file_id,
    filename: fileMetadata.filename,
    type: fileMetadata.type,
    url: fileMetadata.filepath,
    width: fileMetadata.width,
    height: fileMetadata.height,
    tool_call_id: toolCallId,
    text: fileMetadata.text ?? null,
    textFormat: fileMetadata.textFormat ?? null,
    status: fileMetadata.status,
    previewError: fileMetadata.previewError,
  };
}

const ALLOWED_LOG_LEVELS = new Set(['debug', 'info', 'warn', 'error']);

function agentLogHandler(_event, data) {
  if (!data) {
    return;
  }
  const logFn = ALLOWED_LOG_LEVELS.has(data.level) ? logger[data.level] : logger.debug;
  const meta = typeof data.data === 'object' && data.data != null ? data.data : {};
  logFn(`[agents:${data.scope ?? 'unknown'}] ${data.message ?? ''}`, {
    ...meta,
    runId: data.runId,
    agentId: data.agentId,
  });
}

function markSummarizationUsage(usage, metadata) {
  const node = metadata?.langgraph_node;
  if (typeof node === 'string' && node.startsWith(GraphNodeKeys.SUMMARIZE)) {
    return { ...usage, usage_type: 'summarization' };
  }
  return usage;
}

const agentLogHandlerObj = { handle: agentLogHandler };

/**
 * Builds the three summarization SSE event handlers.
 * In streaming mode, each event is forwarded to the client via `res.write`.
 * In non-streaming mode, the handlers are no-ops.
 * @param {{ isStreaming: boolean, res: import('express').Response }} opts
 */
function buildSummarizationHandlers({ isStreaming, res }) {
  if (!isStreaming) {
    const noop = { handle: () => {} };
    return { on_summarize_start: noop, on_summarize_delta: noop, on_summarize_complete: noop };
  }
  const writeEvent = (name) => ({
    handle: async (_event, data) => {
      if (!res.writableEnded) {
        res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    },
  });
  return {
    on_summarize_start: writeEvent('on_summarize_start'),
    on_summarize_delta: writeEvent('on_summarize_delta'),
    on_summarize_complete: writeEvent('on_summarize_complete'),
  };
}

module.exports = {
  ModelEndHandler,
  ModelStartHandler,
  agentLogHandler,
  agentLogHandlerObj,
  getDefaultHandlers,
  createToolEndCallback,
  getCodeArtifactGenerationStatus,
  isStreamWritable,
  markSummarizationUsage,
  buildSummarizationHandlers,
  createResponsesToolEndCallback,
};

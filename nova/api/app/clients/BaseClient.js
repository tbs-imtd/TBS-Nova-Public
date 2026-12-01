const crypto = require('crypto');
const fetch = require('node-fetch');
const { logger } = require('@librechat/data-schemas');
const {
  countTokens,
  getBalanceConfig,
  buildMessageFiles,
  sanitizeFileForTransmit,
  extractFileContext,
  getReferencedQuotes,
  overlayCodeFileLifecycle,
  encodeAndFormatAudios,
  encodeAndFormatVideos,
  encodeAndFormatDocuments,
  finalizeResponseProcessingTiming,
  guardrailReviewApprovalMetadata,
} = require('@librechat/api');
const {
  Constants,
  ErrorTypes,
  FileSources,
  Tools,
  ContentTypes,
  excludedKeys,
  EModelEndpoint,
  isParamEndpoint,
  isAgentsEndpoint,
  isEphemeralAgentId,
  supportsBalanceCheck,
  isBedrockDocumentType,
} = require('librechat-data-provider');
const {
  clearMessageProcessingTiming,
  updateMessage,
  getMessages,
  saveMessage,
  saveConvo,
  getConvo,
  getFiles,
} = require('~/models');
const { getCadMultiplier, getCadCacheMultiplier } = require('~/models/tx');
const { getStrategyFunctions } = require('~/server/services/Files/strategies');
const { checkBalance } = require('~/models/balanceMethods');
const {
  normalizeBillingEndpoint,
  resolveModelBillingPolicy,
} = require('~/server/services/ModelBillingService');
const { truncateToolCallOutputs } = require('./prompts');
const TextStream = require('./TextStream');

const collectHistoricalFileRefs = (message) => {
  const refs = [];
  if (Array.isArray(message.files)) {
    refs.push(...message.files);
  }
  if (Array.isArray(message.attachments)) {
    refs.push(...message.attachments);
  }
  return refs;
};

const collectHistoricalFileIds = (messages) => {
  const fileIds = new Set();
  for (const message of messages) {
    for (const ref of collectHistoricalFileRefs(message)) {
      if (ref?.file_id) {
        fileIds.add(ref.file_id);
      }
    }
  }
  return Array.from(fileIds);
};

const buildOwnerFileFilter = (fileIds, user) => {
  if (!user?.id || fileIds.length === 0) {
    return null;
  }

  const filter = {
    file_id: { $in: fileIds },
    user: user.id,
  };
  if (user.tenantId) {
    filter.tenantId = user.tenantId;
  }
  return filter;
};

const TOOL_ATTACHMENT_KEYS = [
  Tools.file_search,
  Tools.web_search,
  Tools.ui_resources,
  Tools.memory,
];
const DISPLAY_ATTACHMENT_FIELDS = [
  'filename',
  'filepath',
  'expiresAt',
  'conversationId',
  'messageId',
  'toolCallId',
  'name',
];
const PER_MESSAGE_FILE_ATTACHMENT_FIELDS = ['messageId', 'toolCallId'];

const pickFields = (source, fields) => {
  const picked = {};
  for (const field of fields) {
    if (source?.[field] !== undefined) {
      picked[field] = source[field];
    }
  }
  return picked;
};

const sanitizeDisplayOnlyAttachment = (ref) => {
  if (!ref || ref.file_id) {
    return undefined;
  }

  const attachment = pickFields(ref, DISPLAY_ATTACHMENT_FIELDS);
  if (TOOL_ATTACHMENT_KEYS.includes(ref.type)) {
    attachment.type = ref.type;
  }
  for (const key of TOOL_ATTACHMENT_KEYS) {
    if (ref[key] !== undefined) {
      attachment[key] = ref[key];
    }
  }

  return Object.keys(attachment).length > 0 ? attachment : undefined;
};

const rehydrateMessageFileRefs = (refs, filesById, { preserveDisplayOnly = false } = {}) => {
  if (!Array.isArray(refs)) {
    return undefined;
  }

  const files = [];
  for (const ref of refs) {
    const file = filesById.get(ref?.file_id);
    if (file) {
      files.push({
        ...sanitizeFileForTransmit(file),
        ...pickFields(ref, PER_MESSAGE_FILE_ATTACHMENT_FIELDS),
      });
      continue;
    }

    if (preserveDisplayOnly) {
      const displayOnlyAttachment = sanitizeDisplayOnlyAttachment(ref);
      if (displayOnlyAttachment) {
        files.push(displayOnlyAttachment);
      }
    }
  }
  return files.length > 0 ? files : undefined;
};

const buildUsageCost = async ({
  req,
  promptTokens,
  cachedInputTokens = 0,
  completionTokens,
  model,
  endpoint,
  provider,
  endpointTokenConfig,
  billingPolicy: providedBillingPolicy,
  context,
  assignmentRole,
}) => {
  if (
    !Number.isFinite(promptTokens) ||
    !Number.isFinite(cachedInputTokens) ||
    !Number.isFinite(completionTokens) ||
    !model
  ) {
    return null;
  }

  const billingEndpoint = normalizeBillingEndpoint({ endpoint, provider });
  let billingPolicy = providedBillingPolicy ?? {
    userMultiplier: 1,
    finopsMultiplier: 1,
  };

  if (!providedBillingPolicy) {
    try {
      billingPolicy = await resolveModelBillingPolicy({
        req,
        model,
        endpoint,
        provider,
        context,
        assignmentRole,
      });
    } catch (error) {
      logger.error('[buildUsageCost] Error resolving model billing policy:', error);
    }
  }

  const promptBaseRate =
    billingPolicy.source === 'model_policy'
      ? billingPolicy.pricing.inputCadPerMillion
      : getCadMultiplier({
          tokenType: 'prompt',
          model,
          endpoint: billingEndpoint,
          endpointTokenConfig,
        });
  const completionBaseRate =
    billingPolicy.source === 'model_policy'
      ? billingPolicy.pricing.outputCadPerMillion
      : getCadMultiplier({
          tokenType: 'completion',
          model,
          endpoint: billingEndpoint,
          endpointTokenConfig,
        });
  const cachedInputBaseRate =
    billingPolicy.source === 'model_policy'
      ? (billingPolicy.pricing.cachedInputCadPerMillion ?? billingPolicy.pricing.inputCadPerMillion)
      : (getCadCacheMultiplier({
          cacheType: 'read',
          model,
          endpoint: billingEndpoint,
          endpointTokenConfig,
        }) ?? promptBaseRate);
  const promptRate = promptBaseRate * billingPolicy.userMultiplier;
  const cachedInputRate = cachedInputBaseRate * billingPolicy.userMultiplier;
  const completionRate = completionBaseRate * billingPolicy.userMultiplier;

  const promptCost = promptTokens * promptRate;
  const cachedInputCost = cachedInputTokens * cachedInputRate;
  const completionCost = completionTokens * completionRate;

  const result = {
    promptTokens,
    cachedInputTokens,
    completionTokens,
    promptCost,
    cachedInputCost,
    completionCost,
    totalCost: promptCost + cachedInputCost + completionCost,
    currency: 'CAD',
    isPtuBacked: billingPolicy.isPtuBacked === true,
  };

  return result;
};

const extractReasoningTokens = (usage) => {
  if (usage == null || typeof usage !== 'object') {
    return 0;
  }

  if (typeof usage.reasoning_tokens === 'number') {
    return usage.reasoning_tokens;
  }

  if (typeof usage.completion_tokens_details?.reasoning_tokens === 'number') {
    return usage.completion_tokens_details.reasoning_tokens;
  }

  if (typeof usage.output_tokens_details?.reasoning_tokens === 'number') {
    return usage.output_tokens_details.reasoning_tokens;
  }

  if (typeof usage.output_token_details?.reasoning === 'number') {
    return usage.output_token_details.reasoning;
  }

  if (
    typeof usage.response_metadata?.usage?.completion_tokens_details?.reasoning_tokens === 'number'
  ) {
    return usage.response_metadata.usage.completion_tokens_details.reasoning_tokens;
  }

  return 0;
};

const getResolvedReasoningDebug = (messageMetadata, reasoningTokens) => {
  const forwardedReasoning = messageMetadata?.forwardedReasoning;
  if (forwardedReasoning == null) {
    return reasoningTokens > 0
      ? {
          effort: undefined,
          reasoningTokens,
          apiMode: undefined,
        }
      : null;
  }

  return {
    effort:
      forwardedReasoning.reasoning?.effort ?? forwardedReasoning.reasoning_effort ?? undefined,
    reasoningTokens,
    apiMode: forwardedReasoning.useResponsesApi === true ? 'responses' : 'chat_completions',
  };
};

class BaseClient {
  constructor(apiKey, options = {}) {
    this.apiKey = apiKey;
    this.sender = options.sender ?? 'AI';
    this.contextStrategy = null;
    this.currentDateString = new Date().toLocaleDateString('en-us', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    /** @type {boolean} */
    this.skipSaveConvo = false;
    /** @type {boolean} */
    this.skipSaveUserMessage = false;
    /** @type {string} */
    this.user;
    /** @type {string} */
    this.conversationId;
    /** @type {string} */
    this.responseMessageId;
    /** @type {string} */
    this.parentMessageId;
    /** @type {TAttachment[]} */
    this.attachments;
    /** The key for the usage object's input tokens
     * @type {string} */
    this.inputTokensKey = 'prompt_tokens';
    /** The key for the usage object's output tokens
     * @type {string} */
    this.outputTokensKey = 'completion_tokens';
    /** @type {Set<string>} */
    this.savedMessageIds = new Set();
    /**
     * Flag to determine if the client re-submitted the latest assistant message.
     * @type {boolean | undefined} */
    this.continued;
    /**
     * Flag to determine if the client has already fetched the conversation while saving new messages.
     * @type {boolean | undefined} */
    this.fetchedConvo;
    /** @type {TMessage[]} */
    this.currentMessages = [];
    /** @type {import('librechat-data-provider').VisionModes | undefined} */
    this.visionMode;
  }

  setOptions() {
    throw new Error("Method 'setOptions' must be implemented.");
  }

  async getCompletion() {
    throw new Error("Method 'getCompletion' must be implemented.");
  }

  /** @type {sendCompletion} */
  async sendCompletion() {
    throw new Error("Method 'sendCompletion' must be implemented.");
  }

  getSaveOptions() {
    throw new Error('Subclasses must implement getSaveOptions');
  }

  async buildMessages() {
    throw new Error('Subclasses must implement buildMessages');
  }

  async summarizeMessages() {
    throw new Error('Subclasses attempted to call summarizeMessages without implementing it');
  }

  /**
   * @returns {string}
   */
  getResponseModel() {
    if (isAgentsEndpoint(this.options.endpoint) && this.options.agent && this.options.agent.id) {
      return this.options.agent.id;
    }

    return this.modelOptions?.model ?? this.model;
  }

  /**
   * Abstract method to get the token count for a message. Subclasses must implement this method.
   * @param {TMessage} responseMessage
   * @returns {number}
   */
  getTokenCountForResponse(responseMessage) {
    logger.debug('[BaseClient] `recordTokenUsage` not implemented.', {
      messageId: responseMessage?.messageId,
    });
  }

  /**
   * Abstract method to record token usage. Subclasses must implement this method.
   * If a correction to the token usage is needed, the method should return an object with the corrected token counts.
   * Should only be used if `recordCollectedUsage` was not used instead.
   * @param {string} [model]
   * @param {AppConfig['balance']} [balance]
   * @param {number} promptTokens
   * @param {number} completionTokens
   * @param {string} [messageId]
   * @returns {Promise<void>}
   */
  async recordTokenUsage({ model, balance, promptTokens, completionTokens, messageId }) {
    logger.debug('[BaseClient] `recordTokenUsage` not implemented.', {
      model,
      balance,
      messageId,
      promptTokens,
      completionTokens,
    });
  }

  /**
   * Makes an HTTP request and logs the process.
   *
   * @param {RequestInfo} url - The URL to make the request to. Can be a string or a Request object.
   * @param {RequestInit} [init] - Optional init options for the request.
   * @returns {Promise<Response>} - A promise that resolves to the response of the fetch request.
   */
  async fetch(_url, init) {
    let url = _url;
    if (this.options.directEndpoint) {
      url = this.options.reverseProxyUrl;
    }
    logger.debug(`Making request to ${url}`);
    if (typeof Bun !== 'undefined') {
      return await fetch(url, init);
    }
    return await fetch(url, init);
  }

  getBuildMessagesOptions() {
    throw new Error('Subclasses must implement getBuildMessagesOptions');
  }

  async generateTextStream(text, onProgress, options = {}) {
    const stream = new TextStream(text, options);
    await stream.processTextStream(onProgress);
  }

  /**
   * @returns {[string|undefined, string|undefined]}
   */
  processOverideIds() {
    /** @type {Record<string, string | undefined>} */
    let { overrideConvoId, overrideUserMessageId } = this.options?.req?.body ?? {};
    if (overrideConvoId) {
      const [conversationId, index] = overrideConvoId.split(Constants.COMMON_DIVIDER);
      overrideConvoId = conversationId;
      if (index !== '0') {
        this.skipSaveConvo = true;
      }
    }
    if (overrideUserMessageId) {
      const [userMessageId, index] = overrideUserMessageId.split(Constants.COMMON_DIVIDER);
      overrideUserMessageId = userMessageId;
      if (index !== '0') {
        this.skipSaveUserMessage = true;
      }
    }

    return [overrideConvoId, overrideUserMessageId];
  }

  async setMessageOptions(opts = {}) {
    if (opts && opts.replaceOptions) {
      this.setOptions(opts);
    }

    const [overrideConvoId, overrideUserMessageId] = this.processOverideIds();
    const { isEdited, isContinued } = opts;
    const user = opts.user ?? null;
    this.user = user;
    const saveOptions = this.getSaveOptions();
    this.abortController = opts.abortController ?? new AbortController();
    const requestConvoId = overrideConvoId ?? opts.conversationId;
    const conversationId = requestConvoId ?? crypto.randomUUID();
    const parentMessageId = opts.parentMessageId ?? Constants.NO_PARENT;
    const userMessageId =
      overrideUserMessageId ?? opts.overrideParentMessageId ?? crypto.randomUUID();
    let responseMessageId = opts.responseMessageId ?? crypto.randomUUID();
    let head = isEdited ? responseMessageId : parentMessageId;
    this.currentMessages = (await this.loadHistory(conversationId, head)) ?? [];
    this.conversationId = conversationId;

    if (isEdited && !isContinued) {
      responseMessageId = crypto.randomUUID();
      head = responseMessageId;
      this.currentMessages[this.currentMessages.length - 1].messageId = head;
    }

    if (opts.isRegenerate && responseMessageId.endsWith('_')) {
      responseMessageId = crypto.randomUUID();
    }

    this.responseMessageId = responseMessageId;

    return {
      ...opts,
      user,
      head,
      saveOptions,
      userMessageId,
      requestConvoId,
      conversationId,
      parentMessageId,
      responseMessageId,
    };
  }

  createUserMessage({ messageId, parentMessageId, conversationId, text }) {
    return {
      messageId,
      parentMessageId,
      conversationId,
      sender: 'User',
      text,
      isCreatedByUser: true,
    };
  }

  async handleStartMethods(message, opts) {
    const {
      user,
      head,
      saveOptions,
      userMessageId,
      requestConvoId,
      conversationId,
      parentMessageId,
      responseMessageId,
    } = await this.setMessageOptions(opts);

    const userMessage = opts.isEdited
      ? this.currentMessages[this.currentMessages.length - 2]
      : this.createUserMessage({
          messageId: userMessageId,
          parentMessageId,
          conversationId,
          text: message,
        });

    if (!opts.isEdited) {
      const referencedQuotes = getReferencedQuotes(this.options.req?.body?.quotes);
      if (referencedQuotes != null) {
        userMessage.quotes = referencedQuotes;
      }
    }

    if (typeof opts?.getReqData === 'function') {
      opts.getReqData({
        userMessage,
        conversationId,
        responseMessageId,
        sender: this.sender,
      });
    }

    if (typeof opts?.onStart === 'function') {
      const isNewConvo = !requestConvoId && parentMessageId === Constants.NO_PARENT;
      opts.onStart(userMessage, responseMessageId, isNewConvo);
    }

    return {
      ...opts,
      user,
      head,
      conversationId,
      responseMessageId,
      saveOptions,
      userMessage,
    };
  }

  /**
   * Adds instructions to the messages array. If the instructions object is empty or undefined,
   * the original messages array is returned. Otherwise, the instructions are added to the messages
   * array either at the beginning (default) or preserving the last message at the end.
   *
   * @param {Array} messages - An array of messages.
   * @param {Object} instructions - An object containing instructions to be added to the messages.
   * @param {boolean} [beforeLast=false] - If true, adds instructions before the last message; if false, adds at the beginning.
   * @returns {Array} An array containing messages and instructions, or the original messages if instructions are empty.
   */
  addInstructions(messages, instructions, beforeLast = false) {
    if (!instructions || Object.keys(instructions).length === 0) {
      return messages;
    }

    if (!beforeLast) {
      return [instructions, ...messages];
    }

    // Legacy behavior: add instructions before the last message
    const payload = [];
    if (messages.length > 1) {
      payload.push(...messages.slice(0, -1));
    }

    payload.push(instructions);

    if (messages.length > 0) {
      payload.push(messages[messages.length - 1]);
    }

    return payload;
  }

  async handleTokenCountMap(tokenCountMap) {
    if (this.clientName === EModelEndpoint.agents) {
      return;
    }
    if (this.currentMessages.length === 0) {
      return;
    }

    for (let i = 0; i < this.currentMessages.length; i++) {
      // Skip the last message, which is the user message.
      if (i === this.currentMessages.length - 1) {
        break;
      }

      const message = this.currentMessages[i];
      const { messageId } = message;
      const update = {};

      if (messageId === tokenCountMap.summaryMessage?.messageId) {
        logger.debug(`[BaseClient] Adding summary props to ${messageId}.`);

        update.summary = tokenCountMap.summaryMessage.content;
        update.summaryTokenCount = tokenCountMap.summaryMessage.tokenCount;
      }

      if (message.tokenCount && !update.summaryTokenCount) {
        logger.debug(`[BaseClient] Skipping ${messageId}: already had a token count.`);
        continue;
      }

      const tokenCount = tokenCountMap[messageId];
      if (tokenCount) {
        message.tokenCount = tokenCount;
        update.tokenCount = tokenCount;
        await this.updateMessageInDatabase({ messageId, ...update });
      }
    }
  }

  concatenateMessages(messages) {
    return messages.reduce((acc, message) => {
      const nameOrRole = message.name ?? message.role;
      return acc + `${nameOrRole}:\n${message.content}\n\n`;
    }, '');
  }

  /**
   * This method processes an array of messages and returns a context of messages that fit within a specified token limit.
   * It iterates over the messages from newest to oldest, adding them to the context until the token limit is reached.
   * If the token limit would be exceeded by adding a message, that message is not added to the context and remains in the original array.
   * The method uses `push` and `pop` operations for efficient array manipulation, and reverses the context array at the end to maintain the original order of the messages.
   *
   * @param {Object} params
   * @param {TMessage[]} params.messages - An array of messages, each with a `tokenCount` property. The messages should be ordered from oldest to newest.
   * @param {number} [params.maxContextTokens] - The max number of tokens allowed in the context. If not provided, defaults to `this.maxContextTokens`.
   * @param {{ role: 'system', content: text, tokenCount: number }} [params.instructions] - Instructions already added to the context at index 0.
   * @returns {Promise<{
   *  context: TMessage[],
   *  remainingContextTokens: number,
   *  messagesToRefine: TMessage[],
   * }>} An object with three properties: `context`, `remainingContextTokens`, and `messagesToRefine`.
   *    `context` is an array of messages that fit within the token limit.
   *    `remainingContextTokens` is the number of tokens remaining within the limit after adding the messages to the context.
   *    `messagesToRefine` is an array of messages that were not added to the context because they would have exceeded the token limit.
   */
  async getMessagesWithinTokenLimit({ messages: _messages, maxContextTokens, instructions }) {
    // Every reply is primed with <|start|>assistant<|message|>, so we
    // start with 3 tokens for the label after all messages have been counted.
    let currentTokenCount = 3;
    const instructionsTokenCount = instructions?.tokenCount ?? 0;
    let remainingContextTokens =
      (maxContextTokens ?? this.maxContextTokens) - instructionsTokenCount;
    const messages = [..._messages];

    const context = [];

    if (currentTokenCount < remainingContextTokens) {
      while (messages.length > 0 && currentTokenCount < remainingContextTokens) {
        if (messages.length === 1 && instructions) {
          break;
        }
        const poppedMessage = messages.pop();
        const { tokenCount } = poppedMessage;

        if (poppedMessage && currentTokenCount + tokenCount <= remainingContextTokens) {
          context.push(poppedMessage);
          currentTokenCount += tokenCount;
        } else {
          messages.push(poppedMessage);
          break;
        }
      }
    }

    if (instructions) {
      context.push(_messages[0]);
      messages.shift();
    }

    const prunedMemory = messages;
    remainingContextTokens -= currentTokenCount;

    return {
      context: context.reverse(),
      remainingContextTokens,
      messagesToRefine: prunedMemory,
    };
  }

  async handleContextStrategy({
    instructions,
    orderedMessages,
    formattedMessages,
    buildTokenMap = true,
  }) {
    let _instructions;
    let tokenCount;

    if (instructions) {
      ({ tokenCount, ..._instructions } = instructions);
    }

    _instructions && logger.debug('[BaseClient] instructions tokenCount: ' + tokenCount);
    if (tokenCount && tokenCount > this.maxContextTokens) {
      const info = `${tokenCount} / ${this.maxContextTokens}`;
      const errorMessage = `{ "type": "${ErrorTypes.INPUT_LENGTH}", "info": "${info}" }`;
      logger.warn(`Instructions token count exceeds max token count (${info}).`);
      throw new Error(errorMessage);
    }

    if (this.clientName === EModelEndpoint.agents) {
      const { dbMessages, editedIndices } = truncateToolCallOutputs(
        orderedMessages,
        this.maxContextTokens,
        this.getTokenCountForMessage.bind(this),
      );

      if (editedIndices.length > 0) {
        logger.debug('[BaseClient] Truncated tool call outputs:', editedIndices);
        for (const index of editedIndices) {
          formattedMessages[index].content = dbMessages[index].content;
        }
        orderedMessages = dbMessages;
      }
    }

    let orderedWithInstructions = this.addInstructions(orderedMessages, instructions);

    let { context, remainingContextTokens, messagesToRefine } =
      await this.getMessagesWithinTokenLimit({
        messages: orderedWithInstructions,
        instructions,
      });

    logger.debug('[BaseClient] Context Count (1/2)', {
      remainingContextTokens,
      maxContextTokens: this.maxContextTokens,
    });

    let summaryMessage;
    let summaryTokenCount;
    let { shouldSummarize } = this;

    // Calculate the difference in length to determine how many messages were discarded if any
    let payload;
    let { length } = formattedMessages;
    length += instructions != null ? 1 : 0;
    const diff = length - context.length;
    const firstMessage = orderedWithInstructions[0];
    const usePrevSummary =
      shouldSummarize &&
      diff === 1 &&
      firstMessage?.summary &&
      this.previous_summary.messageId === firstMessage.messageId;

    if (diff > 0) {
      payload = formattedMessages.slice(diff);
      logger.debug(
        `[BaseClient] Difference between original payload (${length}) and context (${context.length}): ${diff}`,
      );
    }

    payload = this.addInstructions(payload ?? formattedMessages, _instructions);

    const latestMessage = orderedWithInstructions[orderedWithInstructions.length - 1];
    if (payload.length === 0 && !shouldSummarize && latestMessage) {
      const info = `${latestMessage.tokenCount} / ${this.maxContextTokens}`;
      const errorMessage = `{ "type": "${ErrorTypes.INPUT_LENGTH}", "info": "${info}" }`;
      logger.warn(`Prompt token count exceeds max token count (${info}).`);
      throw new Error(errorMessage);
    } else if (
      _instructions &&
      payload.length === 1 &&
      payload[0].content === _instructions.content
    ) {
      const info = `${tokenCount + 3} / ${this.maxContextTokens}`;
      const errorMessage = `{ "type": "${ErrorTypes.INPUT_LENGTH}", "info": "${info}" }`;
      logger.warn(
        `Including instructions, the prompt token count exceeds remaining max token count (${info}).`,
      );
      throw new Error(errorMessage);
    }

    if (usePrevSummary) {
      summaryMessage = { role: 'system', content: firstMessage.summary };
      summaryTokenCount = firstMessage.summaryTokenCount;
      payload.unshift(summaryMessage);
      remainingContextTokens -= summaryTokenCount;
    } else if (shouldSummarize && messagesToRefine.length > 0) {
      ({ summaryMessage, summaryTokenCount } = await this.summarizeMessages({
        messagesToRefine,
        remainingContextTokens,
      }));
      summaryMessage && payload.unshift(summaryMessage);
      remainingContextTokens -= summaryTokenCount;
    }

    // Make sure to only continue summarization logic if the summary message was generated
    shouldSummarize = summaryMessage != null && shouldSummarize === true;

    logger.debug('[BaseClient] Context Count (2/2)', {
      remainingContextTokens,
      maxContextTokens: this.maxContextTokens,
    });

    /** @type {Record<string, number> | undefined} */
    let tokenCountMap;
    if (buildTokenMap) {
      const currentPayload = shouldSummarize ? orderedWithInstructions : context;
      tokenCountMap = currentPayload.reduce((map, message, index) => {
        const { messageId } = message;
        if (!messageId) {
          return map;
        }

        if (shouldSummarize && index === messagesToRefine.length - 1 && !usePrevSummary) {
          map.summaryMessage = { ...summaryMessage, messageId, tokenCount: summaryTokenCount };
        }

        map[messageId] = currentPayload[index].tokenCount;
        return map;
      }, {});
    }

    const promptTokens = this.maxContextTokens - remainingContextTokens;

    logger.debug('[BaseClient] tokenCountMap:', tokenCountMap);
    logger.debug('[BaseClient]', {
      promptTokens,
      remainingContextTokens,
      payloadSize: payload.length,
      maxContextTokens: this.maxContextTokens,
    });

    return { payload, tokenCountMap, promptTokens, messages: orderedWithInstructions };
  }

  async sendMessage(message, opts = {}) {
    const appConfig = this.options.req?.config;
    /** @type {Promise<TMessage>} */
    let userMessagePromise;
    const { user, head, isEdited, conversationId, responseMessageId, saveOptions, userMessage } =
      await this.handleStartMethods(message, opts);
    await this.clearReusedResponseProcessingTiming(responseMessageId, opts);

    if (opts.progressCallback) {
      opts.onProgress = opts.progressCallback.call(null, {
        ...(opts.progressOptions ?? {}),
        parentMessageId: userMessage.messageId,
        messageId: responseMessageId,
      });
    }

    const { editedContent } = opts;

    // It's not necessary to push to currentMessages
    // depending on subclass implementation of handling messages
    // When this is an edit, all messages are already in currentMessages, both user and response
    if (isEdited) {
      let latestMessage = this.currentMessages[this.currentMessages.length - 1];
      if (!latestMessage) {
        latestMessage = {
          messageId: responseMessageId,
          conversationId,
          parentMessageId: userMessage.messageId,
          isCreatedByUser: false,
          model: this.modelOptions?.model ?? this.model,
          sender: this.sender,
        };
        this.currentMessages.push(userMessage, latestMessage);
      } else if (editedContent != null) {
        // Handle editedContent for content parts
        if (editedContent && latestMessage.content && Array.isArray(latestMessage.content)) {
          const { index, text, type } = editedContent;
          if (index >= 0 && index < latestMessage.content.length) {
            const contentPart = latestMessage.content[index];
            if (type === ContentTypes.THINK && contentPart.type === ContentTypes.THINK) {
              contentPart[ContentTypes.THINK] = text;
            } else if (type === ContentTypes.TEXT && contentPart.type === ContentTypes.TEXT) {
              contentPart[ContentTypes.TEXT] = text;
            }
          }
        }
      }
      this.continued = true;
    } else {
      this.currentMessages.push(userMessage);
    }

    /**
     * When the userMessage is pushed to currentMessages, the parentMessage is the userMessageId.
     * this only matters when buildMessages is utilizing the parentMessageId, and may vary on implementation
     */
    const parentMessageId = isEdited ? head : userMessage.messageId;
    this.parentMessageId = parentMessageId;
    let {
      prompt: payload,
      tokenCountMap,
      promptTokens,
    } = await this.buildMessages(
      this.currentMessages,
      parentMessageId,
      this.getBuildMessagesOptions(opts),
      opts,
    );

    if (tokenCountMap) {
      if (tokenCountMap[userMessage.messageId]) {
        userMessage.tokenCount = tokenCountMap[userMessage.messageId];
        logger.debug('[BaseClient] userMessage', {
          messageId: userMessage.messageId,
          tokenCount: userMessage.tokenCount,
          conversationId: userMessage.conversationId,
        });
      }

      this.handleTokenCountMap(tokenCountMap);
    }

    if (!isEdited && !this.skipSaveUserMessage) {
      const reqFiles = this.options.req?.body?.files;
      if (reqFiles && Array.isArray(this.options.attachments)) {
        const files = buildMessageFiles(reqFiles, this.options.attachments);
        if (files.length > 0) {
          userMessage.files = files;
        }
        delete userMessage.image_urls;
      }
      /**
       * Persist the user's manual skill picks onto the user message so the
       * frontend `SkillPills` component can render them in history
       * after reload. UI-only metadata — the runtime skill resolution
       * pipeline reads the top-level `req.body.manualSkills` separately.
       * Filter is defense-in-depth on top of Mongoose schema validation:
       * keeps the DB row free of empty/non-string entries even if a
       * crafted payload slips past schema checks upstream.
       */
      const rawManualSkills = this.options.req?.body?.manualSkills;
      if (Array.isArray(rawManualSkills) && rawManualSkills.length > 0) {
        const skills = rawManualSkills.filter((s) => typeof s === 'string' && s.length > 0);
        if (skills.length > 0) {
          userMessage.manualSkills = skills;
        }
      }
      /**
       * Persist the names of skills auto-primed this turn via `always-apply`
       * frontmatter so `SkillPills` can render pinned-variant badges
       * on the user bubble that survive reload and history render. Frozen
       * at turn time (not reconstructed from `Skill.alwaysApply` at render
       * time) because the flag is mutable — historical turns must keep
       * their audit trail even if an admin flips `alwaysApply` off later.
       */
      const alwaysApplySkillPrimes = this.options.agent?.alwaysApplySkillPrimes;
      if (Array.isArray(alwaysApplySkillPrimes) && alwaysApplySkillPrimes.length > 0) {
        const names = alwaysApplySkillPrimes
          .map((p) => p?.name)
          .filter((n) => typeof n === 'string' && n.length > 0);
        if (names.length > 0) {
          userMessage.alwaysAppliedSkills = names;
        }
      }
      // Hits the guardrail reviewer approved while screening this request so far. Server-set
      // status only: the user message is built by the server, never from client metadata.
      const guardrailReview = guardrailReviewApprovalMetadata();
      if (guardrailReview) {
        userMessage.metadata = { ...(userMessage.metadata ?? {}), guardrailReview };
      }
      userMessagePromise = this.saveMessageToDatabase(userMessage, saveOptions, user).catch(
        (err) => {
          logger.error('[BaseClient] Failed to save user message:', err);
          return {};
        },
      );
      this.savedMessageIds.add(userMessage.messageId);
      if (typeof opts?.getReqData === 'function') {
        opts.getReqData({
          userMessagePromise,
        });
      }
    }

    const balanceConfig = getBalanceConfig(appConfig);
    const billingProvider = this.options.agent?.endpoint ?? this.options.agent?.provider;
    const policyModel =
      appConfig?.config?.modelPolicy &&
      (this.options.req?.modelPolicyBillingModel ??
        this.options.agent?.model_parameters?.model ??
        this.options.agent?.model);
    const balanceModel =
      policyModel ?? this.modelOptions?.model ?? this.model ?? this.options.agent?.model;
    // Model approval applies even when quota enforcement is disabled.
    if (appConfig?.config?.modelPolicy) {
      const billingPolicy = await resolveModelBillingPolicy({
        req: this.options.req,
        appConfig,
        endpoint: this.options.endpoint,
        provider: billingProvider,
        model: balanceModel,
      });
      if (this.options.req) {
        this.options.req.modelBillingPolicy = billingPolicy;
      }
    }
    if (
      balanceConfig?.enabled &&
      supportsBalanceCheck[this.options.endpointType ?? this.options.endpoint]
    ) {
      await checkBalance({
        req: this.options.req,
        res: this.options.res,
        txData: {
          user: this.user,
          tokenType: 'prompt',
          amount: promptTokens,
          endpoint: this.options.endpoint,
          provider: billingProvider,
          model: balanceModel,
          endpointTokenConfig: this.options.endpointTokenConfig,
        },
      });
    }

    let completed;
    try {
      completed = await this.sendCompletion(payload, opts);
    } catch (error) {
      // A turn that ends in a block, error or abort after an approval still records it on the
      // user message, so the history shows what continued before the turn stopped.
      try {
        await userMessagePromise;
        await this.recordGuardrailReviewApprovals(userMessage);
      } catch {
        // Status only: never replaces the turn's own error.
      }
      throw error;
    }
    const { completion, metadata: completionMetadata } = completed;
    if (this.abortController) {
      this.abortController.requestCompleted = true;
    }
    /** Marks a response produced by the one explicit guardrail skill retry, so the client never
     *  offers a second omission retry for the same turn, including after a reload. */
    const metadata = this.options.req?.guardrailSkillRetry
      ? { ...(completionMetadata ?? {}), guardrailSkillRetry: true }
      : completionMetadata;

    /** @type {TMessage} */
    const responseMessage = {
      messageId: responseMessageId,
      conversationId,
      parentMessageId: userMessage.messageId,
      isCreatedByUser: false,
      isEdited,
      model: this.getResponseModel(),
      sender: this.sender,
      promptTokens,
      iconURL: this.options.iconURL,
      endpoint: this.options.endpoint,
      ...(this.metadata ?? {}),
      metadata: Object.keys(metadata ?? {}).length > 0 ? metadata : undefined,
    };

    if (typeof completion === 'string') {
      responseMessage.text = completion;
    } else if (
      Array.isArray(completion) &&
      (this.clientName === EModelEndpoint.agents ||
        isParamEndpoint(this.options.endpoint, this.options.endpointType))
    ) {
      responseMessage.text = '';

      if (!opts.editedContent || this.currentMessages.length === 0) {
        responseMessage.content = completion;
      } else {
        const latestMessage = this.currentMessages[this.currentMessages.length - 1];
        if (!latestMessage?.content) {
          responseMessage.content = completion;
        } else {
          const existingContent = [...latestMessage.content];
          const { type: editedType } = opts.editedContent;
          responseMessage.content = this.mergeEditedContent(
            existingContent,
            completion,
            editedType,
          );
        }
      }
    } else if (Array.isArray(completion)) {
      responseMessage.text = completion.join('');
    }

    if (
      tokenCountMap &&
      this.recordTokenUsage &&
      this.getTokenCountForResponse &&
      this.getTokenCount
    ) {
      let completionTokens;

      /**
       * Metadata about input/output costs for the current message. The client
       * should provide a function to get the current stream usage metadata; if not,
       * use the legacy token estimations.
       * @type {StreamUsage | null} */
      const usage = this.getStreamUsage != null ? this.getStreamUsage() : null;

      if (usage != null && Number(usage[this.outputTokensKey]) > 0) {
        responseMessage.tokenCount = usage[this.outputTokensKey];
        completionTokens = responseMessage.tokenCount;
        await this.updateUserMessageTokenCount({
          usage,
          tokenCountMap,
          userMessage,
          userMessagePromise,
          opts,
        });
      } else {
        responseMessage.tokenCount = this.getTokenCountForResponse(responseMessage);
        completionTokens = responseMessage.tokenCount;
        // Use actual model for billing, not display model (agent ID)
        // this.model contains the actual model (e.g., "gpt-5") for agents
        const recordModel = this.model || responseMessage.model;
        await this.recordTokenUsage({
          usage,
          promptTokens,
          completionTokens,
          balance: balanceConfig,
          model: recordModel,
          messageId: this.responseMessageId,
        });
      }

      // Use the actual underlying model for cost calculation, not the display model
      // For agents, responseMessage.model contains the agent ID (e.g., "agent_NOVA_v1_2026")
      // but billing should use the actual model (e.g., "gpt-5") stored in this.model
      const billingModel =
        this.options.req?.modelPolicyBillingModel ??
        this.model ??
        this.options.agent?.model ??
        responseMessage.model;

      // Use actual token counts from API usage when available for accurate display cost
      // The estimated promptTokens from buildMessages may differ from actual API usage
      // especially when there's system prompts, caching, or other middleware processing
      const billableUsage = usage?.billing_usage;
      let actualPromptTokens = promptTokens;
      if (billableUsage != null && Number(billableUsage.input_tokens) >= 0) {
        actualPromptTokens = Number(billableUsage.input_tokens);
      } else if (usage != null && Number(usage[this.inputTokensKey]) > 0) {
        actualPromptTokens = Number(usage[this.inputTokensKey]);
      }
      const cachedInputTokens =
        billableUsage != null && Number(billableUsage.cached_input_tokens) > 0
          ? Number(billableUsage.cached_input_tokens)
          : 0;
      const reasoningTokens = extractReasoningTokens(usage);
      let totalCompletionTokens = completionTokens + reasoningTokens;
      if (billableUsage != null && Number(billableUsage.output_tokens) >= 0) {
        totalCompletionTokens = Number(billableUsage.output_tokens);
      } else if (usage != null && Number(usage[this.outputTokensKey]) > 0) {
        totalCompletionTokens = Number(usage[this.outputTokensKey]);
      }

      const usageCost = await buildUsageCost({
        req: this.options.req,
        promptTokens: actualPromptTokens,
        cachedInputTokens,
        completionTokens: totalCompletionTokens,
        model: billingModel,
        endpoint: this.options.endpoint,
        provider: this.options.agent?.endpoint ?? this.options.agent?.provider,
        endpointTokenConfig: this.options.endpointTokenConfig,
      });

      if (usageCost) {
        responseMessage.metadata = {
          ...(responseMessage.metadata ?? {}),
          usageCost,
        };
      }

      const reasoningDebug = getResolvedReasoningDebug(responseMessage.metadata, reasoningTokens);
      if (reasoningDebug != null) {
        responseMessage.metadata = {
          ...(responseMessage.metadata ?? {}),
          reasoningDebug,
        };
      }
    }

    if (userMessagePromise) {
      await userMessagePromise;
    }
    await this.recordGuardrailReviewApprovals(userMessage);

    if (this.artifactPromises) {
      const attachments = (await Promise.all(this.artifactPromises)).filter((a) => a);
      const fileIds = [
        ...new Set(attachments.map((attachment) => attachment?.file_id).filter(Boolean)),
      ];
      if (fileIds.length === 0) {
        responseMessage.attachments = attachments;
      } else {
        try {
          const files = (await getFiles({ file_id: { $in: fileIds } }, null, { text: 0 })) ?? [];
          responseMessage.attachments = overlayCodeFileLifecycle(attachments, files);
        } catch (error) {
          logger.error('[BaseClient] Error overlaying code file lifecycle onto attachments', error);
          responseMessage.attachments = attachments;
        }
      }
    }

    if (this.options.attachments) {
      try {
        saveOptions.files = this.options.attachments.map((attachments) => attachments.file_id);
      } catch (error) {
        logger.error('[BaseClient] Error mapping attachments for conversation', error);
      }
    }

    // Stop the processing clock immediately before the final save; the same snapshot is
    // persisted and returned for the final stream event.
    const processingTiming = finalizeResponseProcessingTiming({
      collector: this.options.req?.processingTiming,
      aborted: this.abortController?.signal?.aborted,
      content: responseMessage.content,
    });
    if (processingTiming) {
      responseMessage.processingTiming = processingTiming;
    }

    responseMessage.databasePromise = this.saveMessageToDatabase(
      responseMessage,
      saveOptions,
      user,
    );
    this.savedMessageIds.add(responseMessage.messageId);
    delete responseMessage.tokenCount;
    return responseMessage;
  }

  /**
   * Stream usage should only be used for user message token count re-calculation if:
   * - The stream usage is available, with input tokens greater than 0,
   * - the client provides a function to calculate the current token count,
   * - files are being resent with every message (default behavior; or if `false`, with no attachments),
   * - the `promptPrefix` (custom instructions) is not set.
   *
   * In these cases, the legacy token estimations would be more accurate.
   *
   * TODO: included system messages in the `orderedMessages` accounting, potentially as a
   * separate message in the UI. ChatGPT does this through "hidden" system messages.
   * @param {object} params
   * @param {StreamUsage} params.usage
   * @param {Record<string, number>} params.tokenCountMap
   * @param {TMessage} params.userMessage
   * @param {Promise<TMessage>} params.userMessagePromise
   * @param {object} params.opts
   */
  async updateUserMessageTokenCount({
    usage,
    tokenCountMap,
    userMessage,
    userMessagePromise,
    opts,
  }) {
    /** @type {boolean} */
    const shouldUpdateCount =
      this.calculateCurrentTokenCount != null &&
      Number(usage[this.inputTokensKey]) > 0 &&
      (this.options.resendFiles ||
        (!this.options.resendFiles && !this.options.attachments?.length)) &&
      !this.options.promptPrefix;

    if (!shouldUpdateCount) {
      return;
    }

    const userMessageTokenCount = this.calculateCurrentTokenCount({
      currentMessageId: userMessage.messageId,
      tokenCountMap,
      usage,
    });

    if (userMessageTokenCount === userMessage.tokenCount) {
      return;
    }

    userMessage.tokenCount = userMessageTokenCount;
    /*
      Note: `AgentController` saves the user message if not saved here
      (noted by `savedMessageIds`), so we update the count of its `userMessage` reference
    */
    if (typeof opts?.getReqData === 'function') {
      opts.getReqData({
        userMessage,
      });
    }
    /*
      Note: we update the user message to be sure it gets the calculated token count;
      though `AgentController` saves the user message if not saved here
      (noted by `savedMessageIds`), EditController does not
    */
    await userMessagePromise;
    await this.updateMessageInDatabase({
      messageId: userMessage.messageId,
      tokenCount: userMessageTokenCount,
    });
  }

  async loadHistory(conversationId, parentMessageId = null) {
    logger.debug('[BaseClient] Loading history:', { conversationId, parentMessageId });

    const messages =
      (await getMessages({ conversationId, ...(this.user && { user: this.user }) })) ?? [];

    if (messages.length === 0) {
      return [];
    }

    let mapMethod = null;
    if (this.getMessageMapMethod) {
      mapMethod = this.getMessageMapMethod();
    }

    let _messages = this.constructor.getMessagesForConversation({
      messages,
      parentMessageId,
      mapMethod,
    });

    _messages = await this.addPreviousAttachments(_messages);

    if (!this.shouldSummarize) {
      return _messages;
    }

    // Find the latest message with a 'summary' property
    for (let i = _messages.length - 1; i >= 0; i--) {
      if (_messages[i]?.summary) {
        this.previous_summary = _messages[i];
        break;
      }
    }

    if (this.previous_summary) {
      const { messageId, summary, tokenCount, summaryTokenCount } = this.previous_summary;
      logger.debug('[BaseClient] Previous summary:', {
        messageId,
        summary,
        tokenCount,
        summaryTokenCount,
      });
    }

    return _messages;
  }

  /**
   * A continuation reuses the request-supplied response messageId. Partial saves on disconnect
   * or on an abort handled by another replica omit timing, and a worker failure saves nothing,
   * so the previous response's snapshot would otherwise describe the new content. It is removed
   * before generation starts, so it cannot race this request's own final snapshot.
   * @param {string} responseMessageId
   * @param {{ responseMessageId?: string | null }} opts
   */
  async clearReusedResponseProcessingTiming(responseMessageId, opts) {
    const req = this.options?.req;
    if (!req?.processingTiming || !opts.responseMessageId) {
      return;
    }
    if (responseMessageId !== opts.responseMessageId) {
      return;
    }
    try {
      await clearMessageProcessingTiming(req, { messageId: responseMessageId });
    } catch (error) {
      // Timing is a diagnostic; failing to clear it must not block the response.
      logger.warn('[BaseClient] Failed to clear processing timing of a reused response', error);
    }
  }

  /**
   * Records on the saved user message the hits the guardrail reviewer approved during this turn
   * (input, tools, output), when more were approved after the message was first saved. Status
   * only: the turn already continued; a failed update leaves the earlier status.
   */
  async recordGuardrailReviewApprovals(userMessage) {
    const guardrailReview = guardrailReviewApprovalMetadata();
    if (
      !guardrailReview ||
      !userMessage?.messageId ||
      userMessage.metadata?.guardrailReview?.count === guardrailReview.count
    ) {
      return;
    }
    userMessage.metadata = { ...(userMessage.metadata ?? {}), guardrailReview };
    try {
      // `updateMessage` scopes the write to `req.user.id`; the user id string alone is not enough.
      await updateMessage(
        this.options.req,
        { messageId: userMessage.messageId, 'metadata.guardrailReview': guardrailReview },
        { context: 'api/app/clients/BaseClient.js - recordGuardrailReviewApprovals' },
      );
    } catch {
      logger.warn('guardrails.review.status_update_failed');
    }
  }

  /**
   * Save a message to the database.
   * @param {TMessage} message
   * @param {Partial<TConversation>} endpointOptions
   * @param {string | null} user
   */
  async saveMessageToDatabase(message, endpointOptions, user = null) {
    const options = this.options;
    if (!options) {
      return {};
    }

    if (this.user && user !== this.user) {
      throw new Error('User mismatch.');
    }

    const req = options.req;
    const hasAddedConvo = req?.body?.addedConvo != null;
    const savedMessage = await saveMessage(
      req,
      {
        ...message,
        endpoint: options.endpoint,
        unfinished: false,
        user,
        ...(hasAddedConvo && { addedConvo: true }),
      },
      { context: 'api/app/clients/BaseClient.js - saveMessageToDatabase #saveMessage' },
    );

    if (this.skipSaveConvo) {
      return { message: savedMessage };
    }

    const fieldsToKeep = {
      conversationId: message.conversationId,
      endpoint: options.endpoint,
      endpointType: options.endpointType,
      ...endpointOptions,
      classificationMode: req?.body?.classificationMode,
      dataClassification: req?.body?.dataClassification,
    };
    const conversationCreatedAt = req?.conversationCreatedAt;
    const createdAtOnInsert =
      conversationCreatedAt != null ? new Date(conversationCreatedAt) : undefined;
    const validCreatedAtOnInsert =
      createdAtOnInsert && !Number.isNaN(createdAtOnInsert.getTime())
        ? createdAtOnInsert
        : undefined;

    const skippedExistingConvoLookup = this.fetchedConvo === true;
    const hasResolvedConversation =
      req != null && Object.prototype.hasOwnProperty.call(req, 'resolvedConversation');
    let existingConvo = null;
    if (!skippedExistingConvoLookup && hasResolvedConversation) {
      existingConvo = req.resolvedConversation;
    } else if (!skippedExistingConvoLookup) {
      existingConvo = await getConvo(req?.user?.id, message.conversationId);
    }
    if (hasResolvedConversation) {
      delete req.resolvedConversation;
    }
    const shouldSetCreatedAtOnInsert = !skippedExistingConvoLookup && existingConvo == null;

    const unsetFields = {};
    const exceptions = new Set(['spec', 'iconURL']);
    const hasNonEphemeralAgent =
      isAgentsEndpoint(options.endpoint) &&
      endpointOptions?.agent_id &&
      !isEphemeralAgentId(endpointOptions.agent_id);
    if (hasNonEphemeralAgent) {
      exceptions.add('model');
    }
    if (existingConvo != null) {
      this.fetchedConvo = true;
      for (const key in existingConvo) {
        if (!key) {
          continue;
        }
        if (excludedKeys.has(key) && !exceptions.has(key)) {
          continue;
        }

        if (fieldsToKeep[key] === undefined) {
          unsetFields[key] = 1;
        }
      }
    }

    const conversation = await saveConvo(req, fieldsToKeep, {
      context: 'api/app/clients/BaseClient.js - saveMessageToDatabase #saveConvo',
      unsetFields,
      createdAtOnInsert: shouldSetCreatedAtOnInsert ? validCreatedAtOnInsert : undefined,
    });

    return { message: savedMessage, conversation };
  }

  /**
   * Update a message in the database.
   * @param {Partial<TMessage>} message
   */
  async updateMessageInDatabase(message) {
    await updateMessage(this.options.req, message);
  }

  /**
   * Iterate through messages, building an array based on the parentMessageId.
   *
   * This function constructs a conversation thread by traversing messages from a given parentMessageId up to the root message.
   * It handles cyclic references by ensuring that a message is not processed more than once.
   * If the 'summary' option is set to true and a message has a summary content block or legacy 'summary' property,
   * it converts that message into a system message whose content is the summary text. The traversal stops at that summary.
   *
   * Each message object should have an 'id' or 'messageId' property and may have a 'parentMessageId' property.
   * The 'parentMessageId' is the ID of the message that the current message is a reply to.
   * If 'parentMessageId' is not present, null, or is Constants.NO_PARENT,
   * the message is considered a root message.
   *
   * @param {Object} options - The options for the function.
   * @param {TMessage[]} options.messages - An array of message objects. Each object should have either an 'id' or 'messageId' property, and may have a 'parentMessageId' property.
   * @param {string} options.parentMessageId - The ID of the parent message to start the traversal from.
   * @param {Function} [options.mapMethod] - An optional function to map over the ordered messages. Applied conditionally based on mapCondition.
   * @param {(message: TMessage) => boolean} [options.mapCondition] - An optional function to determine whether mapMethod should be applied to a given message. If not provided and mapMethod is set, mapMethod applies to all messages.
   * @param {boolean} [options.summary=false] - If set to true, the traversal converts the nearest summary message into a system message and stops there.
   * @returns {TMessage[]} An array containing the messages in the order they should be displayed, starting with the most recent message with a 'summary' property if the 'summary' option is true, and ending with the message identified by 'parentMessageId'.
   */
  static findSummaryContentBlock(message) {
    if (!message || !Array.isArray(message.content)) {
      return null;
    }

    return (
      message.content.find(
        (part) =>
          part?.type === 'summary' && typeof part.text === 'string' && part.text.trim().length > 0,
      ) ?? null
    );
  }

  static getSummaryMessage(message) {
    const summaryBlock = this.findSummaryContentBlock(message);
    if (summaryBlock) {
      return {
        ...message,
        role: 'system',
        content: [{ type: 'text', text: summaryBlock.text }],
        ...(summaryBlock.tokenCount != null && { tokenCount: summaryBlock.tokenCount }),
      };
    }

    if (typeof message?.summary !== 'string' || message.summary.trim().length === 0) {
      return null;
    }

    return {
      ...message,
      role: 'system',
      content: [{ type: 'text', text: message.summary }],
      ...(message.summaryTokenCount != null && { tokenCount: message.summaryTokenCount }),
    };
  }

  static getMessagesForConversation({
    messages,
    parentMessageId,
    mapMethod = null,
    mapCondition = null,
    summary = false,
  }) {
    if (!messages || messages.length === 0) {
      return [];
    }

    const orderedMessages = [];
    let currentMessageId = parentMessageId;
    const visitedMessageIds = new Set();
    const messagesById = new Map();

    for (const message of messages) {
      const messageId = message.messageId ?? message.id;
      if (messageId != null) {
        messagesById.set(messageId, message);
      }
    }

    while (currentMessageId) {
      if (visitedMessageIds.has(currentMessageId)) {
        break;
      }
      const message = messagesById.get(currentMessageId);

      visitedMessageIds.add(currentMessageId);

      if (!message) {
        break;
      }

      const summaryMessage = summary ? this.getSummaryMessage(message) : null;
      const messageForProcessing = summaryMessage ?? message;

      const shouldMap =
        mapMethod != null && (mapCondition != null ? mapCondition(messageForProcessing) : true);
      const processedMessage = shouldMap ? mapMethod(messageForProcessing) : messageForProcessing;
      orderedMessages.push(processedMessage);

      if (summaryMessage) {
        break;
      }

      currentMessageId =
        message.parentMessageId === Constants.NO_PARENT ? null : message.parentMessageId;
    }

    orderedMessages.reverse();
    return orderedMessages;
  }

  /**
   * Algorithm adapted from "6. Counting tokens for chat API calls" of
   * https://github.com/openai/openai-cookbook/blob/main/examples/How_to_count_tokens_with_tiktoken.ipynb
   *
   * An additional 3 tokens need to be added for assistant label priming after all messages have been counted.
   * In our implementation, this is accounted for in the getMessagesWithinTokenLimit method.
   *
   * The content parts example was adapted from the following example:
   * https://github.com/openai/openai-cookbook/pull/881/files
   *
   * Note: image token calculation is to be done elsewhere where we have access to the image metadata
   *
   * @param {Object} message
   */
  getTokenCountForMessage(message) {
    // Note: gpt-3.5-turbo and gpt-4 may update over time. Use default for these as well as for unknown models
    let tokensPerMessage = 3;
    let tokensPerName = 1;
    const model = this.modelOptions?.model ?? this.model;

    if (model === 'gpt-3.5-turbo-0301') {
      tokensPerMessage = 4;
      tokensPerName = -1;
    }

    const processValue = (value) => {
      if (Array.isArray(value)) {
        for (let item of value) {
          if (
            !item ||
            !item.type ||
            item.type === ContentTypes.THINK ||
            item.type === ContentTypes.ERROR ||
            item.type === ContentTypes.IMAGE_URL
          ) {
            continue;
          }

          if (item.type === ContentTypes.TOOL_CALL && item.tool_call != null) {
            const toolName = item.tool_call?.name || '';
            if (toolName != null && toolName && typeof toolName === 'string') {
              numTokens += this.getTokenCount(toolName);
            }

            const args = item.tool_call?.args || '';
            if (args != null && args && typeof args === 'string') {
              numTokens += this.getTokenCount(args);
            }

            const output = item.tool_call?.output || '';
            if (output != null && output && typeof output === 'string') {
              numTokens += this.getTokenCount(output);
            }
            continue;
          }

          const nestedValue = item[item.type];

          if (!nestedValue) {
            continue;
          }

          processValue(nestedValue);
        }
      } else if (typeof value === 'string') {
        numTokens += this.getTokenCount(value);
      } else if (typeof value === 'number') {
        numTokens += this.getTokenCount(value.toString());
      } else if (typeof value === 'boolean') {
        numTokens += this.getTokenCount(value.toString());
      }
    };

    let numTokens = tokensPerMessage;
    for (let [key, value] of Object.entries(message)) {
      processValue(value);

      if (key === 'name') {
        numTokens += tokensPerName;
      }
    }
    return numTokens;
  }

  /**
   * Merges completion content with existing content when editing TEXT or THINK types
   * @param {Array} existingContent - The existing content array
   * @param {Array} newCompletion - The new completion content
   * @param {string} editedType - The type of content being edited
   * @returns {Array} The merged content array
   */
  mergeEditedContent(existingContent, newCompletion, editedType) {
    if (!newCompletion.length) {
      return existingContent.concat(newCompletion);
    }

    if (editedType !== ContentTypes.TEXT && editedType !== ContentTypes.THINK) {
      return existingContent.concat(newCompletion);
    }

    const lastIndex = existingContent.length - 1;
    const lastExisting = existingContent[lastIndex];
    const firstNew = newCompletion[0];

    if (lastExisting?.type !== firstNew?.type || firstNew?.type !== editedType) {
      return existingContent.concat(newCompletion);
    }

    const mergedContent = [...existingContent];
    if (editedType === ContentTypes.TEXT) {
      mergedContent[lastIndex] = {
        ...mergedContent[lastIndex],
        [ContentTypes.TEXT]:
          (mergedContent[lastIndex][ContentTypes.TEXT] || '') + (firstNew[ContentTypes.TEXT] || ''),
      };
    } else {
      mergedContent[lastIndex] = {
        ...mergedContent[lastIndex],
        [ContentTypes.THINK]:
          (mergedContent[lastIndex][ContentTypes.THINK] || '') +
          (firstNew[ContentTypes.THINK] || ''),
      };
    }

    // Add remaining completion items
    return mergedContent.concat(newCompletion.slice(1));
  }

  async sendPayload(payload, opts = {}) {
    if (opts && typeof opts === 'object') {
      this.setOptions(opts);
    }

    return await this.sendCompletion(payload, opts);
  }

  async addDocuments(message, attachments) {
    const documentResult = await encodeAndFormatDocuments(
      this.options.req,
      attachments,
      {
        provider: this.options.agent?.provider ?? this.options.endpoint,
        endpoint: this.options.agent?.endpoint ?? this.options.endpoint,
        useResponsesApi: this.options.agent?.model_parameters?.useResponsesApi,
      },
      getStrategyFunctions,
    );
    message.documents =
      documentResult.documents && documentResult.documents.length
        ? documentResult.documents
        : undefined;
    return documentResult.files;
  }

  async addVideos(message, attachments) {
    const videoResult = await encodeAndFormatVideos(
      this.options.req,
      attachments,
      {
        provider: this.options.agent?.provider ?? this.options.endpoint,
        endpoint: this.options.agent?.endpoint ?? this.options.endpoint,
      },
      getStrategyFunctions,
    );
    message.videos =
      videoResult.videos && videoResult.videos.length ? videoResult.videos : undefined;
    return videoResult.files;
  }

  async addAudios(message, attachments) {
    const audioResult = await encodeAndFormatAudios(
      this.options.req,
      attachments,
      {
        provider: this.options.agent?.provider ?? this.options.endpoint,
        endpoint: this.options.agent?.endpoint ?? this.options.endpoint,
      },
      getStrategyFunctions,
    );
    message.audios =
      audioResult.audios && audioResult.audios.length ? audioResult.audios : undefined;
    return audioResult.files;
  }

  /**
   * Extracts text context from attachments and sets it on the message.
   * This handles text that was already extracted from files (OCR, transcriptions, document text, etc.)
   * @param {TMessage} message - The message to add context to
   * @param {MongoFile[]} attachments - Array of file attachments
   * @returns {Promise<void>}
   */
  async addFileContextToMessage(message, attachments) {
    const fileContext = await extractFileContext({
      attachments,
      req: this.options?.req,
      tokenCountFn: (text) => countTokens(text),
    });

    if (fileContext) {
      message.fileContext = fileContext;
    }
  }

  async processAttachments(message, attachments) {
    const categorizedAttachments = {
      images: [],
      videos: [],
      audios: [],
      documents: [],
    };

    const allFiles = [];

    const provider = this.options.agent?.provider ?? this.options.endpoint;
    const isBedrock = provider === EModelEndpoint.bedrock;

    for (const file of attachments) {
      /** @type {FileSources} */
      const source = file.source ?? FileSources.local;
      if (source === FileSources.text) {
        allFiles.push(file);
        continue;
      }
      if (
        file.embedded === true ||
        file.metadata?.codeEnvRef != null ||
        file.metadata?.fileIdentifier != null
      ) {
        allFiles.push(file);
        continue;
      }

      if (file.type.startsWith('image/')) {
        categorizedAttachments.images.push(file);
      } else if (file.type === 'application/pdf') {
        categorizedAttachments.documents.push(file);
        allFiles.push(file);
      } else if (isBedrock && isBedrockDocumentType(file.type)) {
        categorizedAttachments.documents.push(file);
        allFiles.push(file);
      } else if (file.type.startsWith('video/')) {
        categorizedAttachments.videos.push(file);
        allFiles.push(file);
      } else if (file.type.startsWith('audio/')) {
        categorizedAttachments.audios.push(file);
        allFiles.push(file);
      }
    }

    const [imageFiles] = await Promise.all([
      categorizedAttachments.images.length > 0
        ? this.addImageURLs(message, categorizedAttachments.images)
        : Promise.resolve([]),
      categorizedAttachments.documents.length > 0
        ? this.addDocuments(message, categorizedAttachments.documents)
        : Promise.resolve([]),
      categorizedAttachments.videos.length > 0
        ? this.addVideos(message, categorizedAttachments.videos)
        : Promise.resolve([]),
      categorizedAttachments.audios.length > 0
        ? this.addAudios(message, categorizedAttachments.audios)
        : Promise.resolve([]),
    ]);

    allFiles.push(...imageFiles);

    const seenFileIds = new Set();
    const uniqueFiles = [];

    for (const file of allFiles) {
      if (file.file_id && !seenFileIds.has(file.file_id)) {
        seenFileIds.add(file.file_id);
        uniqueFiles.push(file);
      } else if (!file.file_id) {
        uniqueFiles.push(file);
      }
    }

    return uniqueFiles;
  }

  /**
   * @param {TMessage[]} _messages
   * @returns {Promise<TMessage[]>}
   */
  async addPreviousAttachments(_messages) {
    if (!this.options.resendFiles) {
      return _messages;
    }

    const contextSeen = new Set();
    const attachmentsProcessed =
      this.options.attachments && !(this.options.attachments instanceof Promise);
    if (attachmentsProcessed) {
      for (const attachment of this.options.attachments) {
        if (attachment?.file_id) {
          contextSeen.add(attachment.file_id);
        }
      }
    }

    const historicalFileIds = collectHistoricalFileIds(_messages);
    const fileFilter = buildOwnerFileFilter(historicalFileIds, this.options.req?.user);
    const authorizedFilesById = new Map();
    if (fileFilter) {
      const files = (await getFiles(fileFilter, {}, {})) ?? [];
      for (const file of files) {
        if (file?.file_id) {
          authorizedFilesById.set(file.file_id, file);
        }
      }
    }

    /**
     *
     * @param {TMessage} message
     */
    const processMessage = async (message) => {
      if (!this.message_file_map) {
        /** @type {Record<string, MongoFile[]> */
        this.message_file_map = {};
      }

      delete message.fileContext;

      const contextFiles = [];
      if (Array.isArray(message.files)) {
        for (const file of message.files) {
          if (!file?.file_id || contextSeen.has(file.file_id)) {
            continue;
          }
          const authorizedFile = authorizedFilesById.get(file.file_id);
          if (authorizedFile) {
            contextFiles.push(authorizedFile);
            contextSeen.add(file.file_id);
          }
        }
      }

      const rehydratedFiles = rehydrateMessageFileRefs(message.files, authorizedFilesById);
      if (rehydratedFiles) {
        message.files = rehydratedFiles;
      } else {
        delete message.files;
      }

      const rehydratedAttachments = rehydrateMessageFileRefs(
        message.attachments,
        authorizedFilesById,
        {
          preserveDisplayOnly: true,
        },
      );
      if (rehydratedAttachments) {
        message.attachments = rehydratedAttachments;
      } else {
        delete message.attachments;
      }

      if (contextFiles.length === 0) {
        return message;
      }

      await this.addFileContextToMessage(message, contextFiles);
      await this.processAttachments(message, contextFiles);

      this.message_file_map[message.messageId] = contextFiles;
      return message;
    };

    const promises = [];

    for (const message of _messages) {
      if (!message.files && !message.attachments) {
        promises.push(message);
        continue;
      }

      promises.push(processMessage(message));
    }

    const messages = await Promise.all(promises);

    this.checkVisionRequest(Object.values(this.message_file_map ?? {}).flat());
    return messages;
  }
}

module.exports = BaseClient;
module.exports.buildUsageCost = buildUsageCost;

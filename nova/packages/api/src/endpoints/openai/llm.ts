import {
  EModelEndpoint,
  ReasoningParameterFormat,
  removeNullishValues,
  removeNullishValuesExcept,
  supportsAdaptiveThinking,
  getAgentMaxOutputTokens,
} from 'librechat-data-provider';
import type { BindToolsInput } from '@librechat/agents/langchain/language_models/chat_models';
import type { AzureOpenAIInput } from '@librechat/agents/langchain/openai';
import type { AgentModelParameters, SettingDefinition } from 'librechat-data-provider';
import type { OpenAI } from 'openai';
import type * as t from '~/types';
import { sanitizeModelName, constructAzureURL } from '~/utils/azure';
import { isEnabled } from '~/utils/common';

type OpenAILLMConfig = Omit<Partial<t.OAIClientOptions>, 'verbosity'> &
  Omit<Partial<t.OpenAIParameters>, 'verbosity'> &
  Omit<Partial<AzureOpenAIInput>, 'verbosity'> & {
    verbosity?: string | null;
    include?: string[] | null;
  };

type WebSearchToolOptions = {
  search_context_size?: 'low' | 'medium' | 'high';
  user_location?: {
    type: 'approximate';
    country?: string;
    region?: string;
    city?: string;
    timezone?: string;
  };
  filters?: {
    allowed_domains?: string[];
    blocked_domains?: string[];
  };
  external_web_access?: boolean;
};

type CodeInterpreterToolOptions = {
  container?: {
    type: 'auto';
    file_ids?: string[];
  };
};

type OpenAIParametersWithWebSearchOptions = Omit<t.OpenAIParameters, 'web_search'> & {
  promptCache?: boolean;
  promptCacheTtl?: '5m' | '1h';
  web_search?: boolean | WebSearchToolOptions;
  code_interpreter?: boolean | CodeInterpreterToolOptions;
};

type AgentMaxOutputTokenAliases = Partial<
  Pick<AgentModelParameters, 'max_output_tokens' | 'maxOutputTokens' | 'max_tokens'>
>;

type OpenAIModelOptionsWithAgentAliases = Partial<OpenAIParametersWithWebSearchOptions> &
  AgentMaxOutputTokenAliases;

const agentMaxOutputTokenAliasKeys = new Set([
  'max_output_tokens',
  'maxOutputTokens',
  'max_tokens',
]);

const CODE_INTERPRETER_OUTPUT_INCLUDE = 'code_interpreter_call.outputs';

function isOpenAIWebSearchModel(model: string): boolean {
  let hasPrefix = false;
  for (let index = 0; index < model.length; index++) {
    const code = model.charCodeAt(index);
    // Preserve RegExp dot's line boundaries without retrying overlapping model prefixes.
    if (code === 10 || code === 13 || code === 0x2028 || code === 0x2029) {
      hasPrefix = false;
    } else if (!hasPrefix && model.startsWith('gpt-4o', index)) {
      hasPrefix = true;
      index += 5;
    } else if (hasPrefix && model.startsWith('search', index)) {
      return true;
    }
  }
  return false;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeWebSearchLocation(value: unknown): WebSearchToolOptions['user_location'] {
  if (!isPlainObject(value) || value.type !== 'approximate') {
    return undefined;
  }

  const location: WebSearchToolOptions['user_location'] = { type: 'approximate' };
  for (const field of ['country', 'region', 'city', 'timezone'] as const) {
    const fieldValue = value[field];
    if (typeof fieldValue === 'string' && fieldValue !== '') {
      location[field] = fieldValue;
    }
  }
  return location;
}

function normalizeWebSearchToolOptions(value: unknown): WebSearchToolOptions | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }

  const options: WebSearchToolOptions = {};
  if (
    value.search_context_size === 'low' ||
    value.search_context_size === 'medium' ||
    value.search_context_size === 'high'
  ) {
    options.search_context_size = value.search_context_size;
  }

  const userLocation = normalizeWebSearchLocation(value.user_location);
  if (userLocation) {
    options.user_location = userLocation;
  }

  if (isPlainObject(value.filters)) {
    const allowedDomains = Array.isArray(value.filters.allowed_domains)
      ? value.filters.allowed_domains.filter(
          (domain): domain is string => typeof domain === 'string' && domain !== '',
        )
      : undefined;
    const blockedDomains = Array.isArray(value.filters.blocked_domains)
      ? value.filters.blocked_domains.filter(
          (domain): domain is string => typeof domain === 'string' && domain !== '',
        )
      : undefined;
    if (allowedDomains?.length || blockedDomains?.length) {
      options.filters = {
        ...(allowedDomains?.length ? { allowed_domains: allowedDomains } : {}),
        ...(blockedDomains?.length ? { blocked_domains: blockedDomains } : {}),
      };
    }
  }

  if (typeof value.external_web_access === 'boolean') {
    options.external_web_access = value.external_web_access;
  }

  return options;
}

function isWebSearchEnabled(value: unknown): boolean {
  return value === true || isPlainObject(value);
}

function normalizeCodeInterpreterToolOptions(value: unknown): CodeInterpreterToolOptions {
  if (!isPlainObject(value)) {
    return { container: { type: 'auto' } };
  }

  const containerValue = value.container;
  if (!isPlainObject(containerValue) || containerValue.type !== 'auto') {
    return { container: { type: 'auto' } };
  }

  const fileIds = Array.isArray(containerValue.file_ids)
    ? containerValue.file_ids.filter((fileId): fileId is string => fileId !== '')
    : undefined;

  return {
    container: {
      type: 'auto',
      ...(fileIds && fileIds.length > 0 ? { file_ids: fileIds } : {}),
    },
  };
}

function isCodeInterpreterEnabled(value: unknown): boolean {
  return value === true || isPlainObject(value);
}

function getNumericAgentMaxOutputTokens(params?: Record<string, unknown>): number | null {
  if (!params) {
    return null;
  }
  return getAgentMaxOutputTokens({
    max_output_tokens:
      typeof params.max_output_tokens === 'number' ? params.max_output_tokens : null,
    maxOutputTokens: typeof params.maxOutputTokens === 'number' ? params.maxOutputTokens : null,
    max_tokens: typeof params.max_tokens === 'number' ? params.max_tokens : null,
  });
}

function normalizeResponsesInclude(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((entry): entry is string => typeof entry === 'string' && entry !== '');
}

function addResponsesInclude(llmConfig: OpenAILLMConfig, include: string): void {
  const includes = normalizeResponsesInclude(llmConfig.include);
  llmConfig.include = includes.includes(include) ? includes : [...includes, include];
}

export const knownOpenAIParams = new Set([
  // Constructor/Instance Parameters
  'model',
  'modelName',
  'temperature',
  'topP',
  'frequencyPenalty',
  'presencePenalty',
  'n',
  'logitBias',
  'stop',
  'stopSequences',
  'user',
  'timeout',
  'stream',
  'maxTokens',
  'maxCompletionTokens',
  'logprobs',
  'topLogprobs',
  'apiKey',
  'organization',
  'audio',
  'modalities',
  'reasoning',
  'zdrEnabled',
  'service_tier',
  'supportsStrictToolCalling',
  'useResponsesApi',
  'configuration',
  // Call-time Options
  'tools',
  'tool_choice',
  'functions',
  'function_call',
  'response_format',
  'seed',
  'stream_options',
  'parallel_tool_calls',
  'strict',
  'prediction',
  'promptIndex',
  // Responses API specific
  'text',
  'truncation',
  'include',
  'previous_response_id',
  // LangChain specific
  '__includeRawResponse',
  'maxConcurrency',
  'maxRetries',
  'verbose',
  'streaming',
  'streamUsage',
  'disableStreaming',
]);

function hasReasoningParams({
  reasoning_effort,
  reasoning_summary,
}: {
  reasoning_effort?: string | null;
  reasoning_summary?: string | null;
}): boolean {
  return (
    (reasoning_effort != null && reasoning_effort !== '') ||
    (reasoning_summary != null && reasoning_summary !== '')
  );
}

function getReasoningObject({
  reasoningEffort,
  reasoningSummary,
}: {
  reasoningEffort?: OpenAILLMConfig['reasoning_effort'];
  reasoningSummary?: OpenAILLMConfig['reasoning_summary'];
}): OpenAI.Reasoning {
  return removeNullishValues(
    {
      effort: reasoningEffort,
      summary: reasoningSummary,
    },
    true,
  ) as OpenAI.Reasoning;
}

function isOpenAIEndpoint(endpoint?: EModelEndpoint | string | null): boolean {
  return endpoint === EModelEndpoint.openAI || endpoint === EModelEndpoint.azureOpenAI;
}

function removeReasoningSummary(target: Record<string, unknown>): void {
  const { reasoning } = target;
  if (!isPlainObject(reasoning)) {
    return;
  }

  const remainingReasoning = { ...reasoning };
  delete remainingReasoning.summary;
  if (Object.keys(remainingReasoning).length === 0) {
    delete target.reasoning;
    return;
  }

  target.reasoning = remainingReasoning;
}

function removeReasoningPayload(target: Record<string, unknown>): void {
  delete target.reasoning;
  delete target.reasoning_effort;
}

function deleteConfigParam({
  param,
  llmConfig,
  modelKwargs,
}: {
  param: string;
  llmConfig: OpenAILLMConfig;
  modelKwargs: Record<string, unknown>;
}): void {
  if (param === 'reasoning_effort') {
    removeReasoningPayload(llmConfig as Record<string, unknown>);
    removeReasoningPayload(modelKwargs);
    return;
  }

  if (param === 'reasoning_summary') {
    delete (llmConfig as Record<string, unknown>).reasoning_summary;
    delete modelKwargs.reasoning_summary;
    removeReasoningSummary(llmConfig as Record<string, unknown>);
    removeReasoningSummary(modelKwargs);
    return;
  }

  if (param in llmConfig) {
    delete llmConfig[param as keyof t.OAIClientOptions];
  }
  delete modelKwargs[param];
}

const openRouterAnthropicVerbosityByEffort: Record<
  string,
  NonNullable<OpenAILLMConfig['verbosity']>
> = {
  minimal: 'low',
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'xhigh',
};

function isStringVerbosity(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function applyVerbosityParam({
  value,
  override,
  llmConfig,
  modelKwargs,
  useOpenRouter,
}: {
  value: unknown;
  override: boolean;
  llmConfig: OpenAILLMConfig;
  modelKwargs: Record<string, unknown>;
  useOpenRouter?: boolean;
}): boolean {
  if (!isStringVerbosity(value)) {
    return false;
  }

  if (useOpenRouter && (override || llmConfig.verbosity === undefined)) {
    llmConfig.verbosity = value;
    return false;
  }

  if (useOpenRouter) {
    return false;
  }

  if (!override && modelKwargs.verbosity !== undefined) {
    return true;
  }

  modelKwargs.verbosity = value;
  return true;
}

function isOpenRouterAnthropicAdaptiveModel(model?: string | null): boolean {
  if (typeof model !== 'string') {
    return false;
  }
  const normalizedModel = normalizeOpenRouterModel(model);
  return normalizedModel.startsWith('anthropic/') && supportsAdaptiveThinking(model);
}

function normalizeOpenRouterModel(model: string): string {
  return model.toLowerCase().replace(/^~/, '');
}

function isOpenRouterClaude46Model(model: string): boolean {
  const normalizedModel = normalizeOpenRouterModel(model);
  return (
    /claude[-.](?:opus|sonnet)[-.]4[-.]6/.test(normalizedModel) ||
    /claude[-.]4[-.]6[-.](?:opus|sonnet)/.test(normalizedModel)
  );
}

function getOpenRouterAnthropicVerbosity(
  reasoningEffort?: string | null,
  model?: string | null,
): OpenAILLMConfig['verbosity'] | undefined {
  if (!reasoningEffort) {
    return undefined;
  }
  const verbosity = openRouterAnthropicVerbosityByEffort[reasoningEffort];
  if (verbosity !== 'xhigh' || typeof model !== 'string') {
    return verbosity;
  }
  return isOpenRouterClaude46Model(model) ? 'max' : 'xhigh';
}

function applyOpenRouterReasoningConfig({
  model,
  llmConfig,
  modelKwargs,
  reasoningEffort,
}: {
  model?: string | null;
  llmConfig: OpenAILLMConfig;
  modelKwargs: Record<string, unknown>;
  reasoningEffort?: string | null;
}): boolean {
  if (!hasReasoningParams({ reasoning_effort: reasoningEffort })) {
    llmConfig.include_reasoning = true;
    return false;
  }

  if (!isOpenRouterAnthropicAdaptiveModel(model)) {
    modelKwargs.reasoning = { effort: reasoningEffort };
    return true;
  }

  const adaptiveVerbosity = getOpenRouterAnthropicVerbosity(reasoningEffort, model);
  if (adaptiveVerbosity != null && llmConfig.verbosity == null) {
    llmConfig.verbosity = adaptiveVerbosity;
  }

  if (reasoningEffort === 'none') {
    llmConfig.include_reasoning = false;
    return false;
  }

  modelKwargs.reasoning = { enabled: true };
  return true;
}

function applyReasoningConfig({
  endpoint,
  llmConfig,
  modelKwargs,
  reasoningEffort,
  reasoningFormat,
  reasoningSummary,
}: {
  endpoint?: EModelEndpoint | string | null;
  llmConfig: OpenAILLMConfig;
  modelKwargs: Record<string, unknown>;
  reasoningEffort?: OpenAILLMConfig['reasoning_effort'];
  reasoningFormat?: ReasoningParameterFormat;
  reasoningSummary?: OpenAILLMConfig['reasoning_summary'];
}): boolean {
  if (
    !hasReasoningParams({
      reasoning_effort: reasoningEffort,
      reasoning_summary: reasoningSummary,
    })
  ) {
    return false;
  }

  if (reasoningFormat === ReasoningParameterFormat.disabled) {
    return false;
  }

  const reasoning = getReasoningObject({ reasoningEffort, reasoningSummary });
  if (isOpenAIEndpoint(endpoint)) {
    if (llmConfig.useResponsesApi === true) {
      llmConfig.reasoning = reasoning;
      return false;
    }
    if (reasoningEffort) {
      llmConfig.reasoning = { effort: reasoningEffort };
      llmConfig.reasoning_effort = reasoningEffort;
    }
    return false;
  }

  if (
    llmConfig.useResponsesApi === true ||
    reasoningFormat === ReasoningParameterFormat.reasoningObject
  ) {
    modelKwargs.reasoning = reasoning;
    return true;
  }

  if (reasoningEffort) {
    modelKwargs.reasoning_effort = reasoningEffort;
    return true;
  }

  return false;
}

function getModelKwargsText(modelKwargs: Record<string, unknown>): Record<string, unknown> {
  const { text } = modelKwargs;
  if (text == null || typeof text !== 'object' || Array.isArray(text)) {
    return {};
  }
  return text as Record<string, unknown>;
}

function applyResponsesVerbosity({
  llmConfig,
  modelKwargs,
  useOpenRouter,
}: {
  llmConfig: OpenAILLMConfig;
  modelKwargs: Record<string, unknown>;
  useOpenRouter?: boolean;
}): boolean {
  if (llmConfig.useResponsesApi !== true) {
    return false;
  }

  if (useOpenRouter && llmConfig.verbosity) {
    modelKwargs.text = {
      ...getModelKwargsText(modelKwargs),
      verbosity: llmConfig.verbosity,
    };
    delete llmConfig.verbosity;
    return true;
  }

  if (!useOpenRouter && modelKwargs.verbosity) {
    modelKwargs.text = {
      ...getModelKwargsText(modelKwargs),
      verbosity: modelKwargs.verbosity,
    };
    delete modelKwargs.verbosity;
    return true;
  }

  return false;
}

/**
 * Extracts default parameters from customParams.paramDefinitions
 * @param paramDefinitions - Array of parameter definitions with key and default values
 * @returns Record of default parameters
 */
export function extractDefaultParams(
  paramDefinitions?: Partial<SettingDefinition>[],
): Record<string, unknown> | undefined {
  if (!paramDefinitions || !Array.isArray(paramDefinitions)) {
    return undefined;
  }

  const defaults: Record<string, unknown> = {};
  for (let i = 0; i < paramDefinitions.length; i++) {
    const param = paramDefinitions[i];
    if (param.key !== undefined && param.default !== undefined) {
      defaults[param.key] = param.default;
    }
  }
  return defaults;
}

/**
 * Applies default parameters to the target object only if the field is undefined
 * @param target - The target object to apply defaults to
 * @param defaults - Record of default parameter values
 */
export function applyDefaultParams(
  target: Record<string, unknown>,
  defaults: Record<string, unknown>,
) {
  for (const [key, value] of Object.entries(defaults)) {
    if (target[key] === undefined) {
      target[key] = value;
    }
  }
}

export function getOpenAILLMConfig({
  azure,
  apiKey,
  baseURL,
  endpoint,
  streaming,
  addParams,
  dropParams,
  defaultParams,
  useOpenRouter,
  reasoningFormat = ReasoningParameterFormat.reasoningEffort,
  modelOptions: _modelOptions,
}: {
  apiKey: string;
  streaming: boolean;
  baseURL?: string | null;
  endpoint?: EModelEndpoint | string | null;
  modelOptions: Partial<t.OpenAIParameters> & AgentMaxOutputTokenAliases;
  addParams?: Record<string, unknown>;
  dropParams?: string[];
  defaultParams?: Record<string, unknown>;
  useOpenRouter?: boolean;
  reasoningFormat?: ReasoningParameterFormat;
  azure?: false | t.AzureOptions;
}): Pick<t.LLMConfigResult, 'llmConfig' | 'tools'> & {
  azure?: t.AzureOptions;
} {
  const hasExplicitReasoningEffort =
    Object.prototype.hasOwnProperty.call(_modelOptions, 'reasoning_effort') &&
    _modelOptions.reasoning_effort != null;

  /** Clean empty strings from model options while preserving explicit Auto for reasoning effort */
  const cleanedModelOptions = removeNullishValuesExcept(_modelOptions, {
    removeEmptyStrings: true,
    preserveEmptyStringKeys: ['reasoning_effort'],
  }) as OpenAIModelOptionsWithAgentAliases;

  const {
    reasoning_effort,
    reasoning_summary,
    verbosity,
    web_search,
    code_interpreter,
    promptCache,
    promptCacheTtl,
    frequency_penalty,
    presence_penalty,
    max_output_tokens: _maxOutputTokens,
    maxOutputTokens: _maxOutputTokensCamel,
    max_tokens: _maxTokens,
    ...modelOptions
  } = cleanedModelOptions;
  const agentMaxOutputTokens = getAgentMaxOutputTokens(cleanedModelOptions);

  let resolvedReasoningEffort = reasoning_effort;
  let resolvedReasoningSummary = reasoning_summary;

  const llmConfig = Object.assign(
    {
      streaming,
      model: modelOptions.model ?? '',
    },
    modelOptions,
  ) as OpenAILLMConfig;

  if (frequency_penalty != null) {
    llmConfig.frequencyPenalty = frequency_penalty;
  }
  if (presence_penalty != null) {
    llmConfig.presencePenalty = presence_penalty;
  }
  if (agentMaxOutputTokens != null) {
    llmConfig.maxTokens = agentMaxOutputTokens;
  }

  const modelKwargs: Record<string, unknown> = {};
  let hasModelKwargs = false;

  if (verbosity != null && verbosity !== '' && useOpenRouter) {
    llmConfig.verbosity = verbosity;
  } else if (verbosity != null && verbosity !== '') {
    modelKwargs.verbosity = verbosity;
    hasModelKwargs = true;
  }

  let enableWebSearch = web_search;
  let enableCodeInterpreter = code_interpreter;
  let enablePromptCache = promptCache;
  let resolvedPromptCacheTtl = promptCacheTtl;

  /** Apply defaultParams first - only if fields are undefined */
  if (defaultParams && typeof defaultParams === 'object') {
    const defaultMaxOutputTokens = getNumericAgentMaxOutputTokens(defaultParams);
    if (defaultMaxOutputTokens != null && llmConfig.maxTokens == null) {
      llmConfig.maxTokens = defaultMaxOutputTokens;
    }
    for (const [key, value] of Object.entries(defaultParams)) {
      if (agentMaxOutputTokenAliasKeys.has(key)) {
        continue;
      }
      if (key === 'web_search') {
        if (enableWebSearch === undefined && (typeof value === 'boolean' || isPlainObject(value))) {
          enableWebSearch = value;
        }
        continue;
      }
      if (key === 'code_interpreter') {
        if (
          enableCodeInterpreter === undefined &&
          (typeof value === 'boolean' || isPlainObject(value))
        ) {
          enableCodeInterpreter = value;
        }
        continue;
      }
      if (key === 'reasoning_effort') {
        if (!hasExplicitReasoningEffort && resolvedReasoningEffort === undefined) {
          resolvedReasoningEffort =
            typeof value === 'string'
              ? (value as t.OpenAIParameters['reasoning_effort'])
              : undefined;
        }
        continue;
      }
      if (key === 'reasoning_summary') {
        if (resolvedReasoningSummary === undefined && typeof value === 'string') {
          resolvedReasoningSummary = value as OpenAILLMConfig['reasoning_summary'];
        }
        continue;
      }
      if (key === 'promptCache') {
        if (enablePromptCache === undefined && typeof value === 'boolean') {
          enablePromptCache = value;
        }
        continue;
      }
      if (key === 'promptCacheTtl') {
        if (resolvedPromptCacheTtl === undefined && (value === '5m' || value === '1h')) {
          resolvedPromptCacheTtl = value;
        }
        continue;
      }
      if (key === 'verbosity') {
        hasModelKwargs =
          applyVerbosityParam({
            value,
            override: false,
            llmConfig,
            modelKwargs,
            useOpenRouter,
          }) || hasModelKwargs;
        continue;
      }

      if (knownOpenAIParams.has(key)) {
        applyDefaultParams(llmConfig as Record<string, unknown>, { [key]: value });
      } else {
        /** Apply to modelKwargs if not a known param */
        if (modelKwargs[key] === undefined) {
          modelKwargs[key] = value;
          hasModelKwargs = true;
        }
      }
    }
  }

  /** Apply addParams - can override defaultParams */
  if (addParams && typeof addParams === 'object') {
    const addedMaxOutputTokens = getNumericAgentMaxOutputTokens(addParams);
    if (addedMaxOutputTokens != null) {
      llmConfig.maxTokens = addedMaxOutputTokens;
    }
    for (const [key, value] of Object.entries(addParams)) {
      if (agentMaxOutputTokenAliasKeys.has(key)) {
        continue;
      }
      if (key === 'web_search') {
        if (typeof value === 'boolean' || isPlainObject(value)) {
          enableWebSearch = value;
        }
        continue;
      }
      if (key === 'code_interpreter') {
        if (typeof value === 'boolean' || isPlainObject(value)) {
          enableCodeInterpreter = value;
        }
        continue;
      }
      if (key === 'reasoning_effort') {
        if (!hasExplicitReasoningEffort) {
          resolvedReasoningEffort =
            typeof value === 'string'
              ? (value as t.OpenAIParameters['reasoning_effort'])
              : undefined;
        }
        continue;
      }
      if (key === 'reasoning_summary') {
        if (typeof value === 'string' || value == null) {
          resolvedReasoningSummary = value as OpenAILLMConfig['reasoning_summary'];
        }
        continue;
      }
      if (key === 'promptCache') {
        if (typeof value === 'boolean') {
          enablePromptCache = value;
        }
        continue;
      }
      if (key === 'promptCacheTtl') {
        if (value === '5m' || value === '1h') {
          resolvedPromptCacheTtl = value;
        }
        continue;
      }
      if (key === 'verbosity') {
        hasModelKwargs =
          applyVerbosityParam({
            value,
            override: true,
            llmConfig,
            modelKwargs,
            useOpenRouter,
          }) || hasModelKwargs;
        continue;
      }
      if (knownOpenAIParams.has(key)) {
        (llmConfig as Record<string, unknown>)[key] = value;
      } else {
        hasModelKwargs = true;
        modelKwargs[key] = value;
      }
    }
  }

  if (useOpenRouter) {
    /**
     * OpenRouter uses a `reasoning` object — `summary` is not supported.
     * ChatOpenRouter treats `reasoning` and `include_reasoning` as mutually exclusive:
     * `include_reasoning` is legacy compat that maps to `{ enabled: true }` only when
     * no `reasoning` object is present, so we intentionally omit it here.
     */
    hasModelKwargs =
      applyOpenRouterReasoningConfig({
        reasoningEffort: resolvedReasoningEffort,
        model: modelOptions.model,
        modelKwargs,
        llmConfig,
      }) || hasModelKwargs;
  }

  if (
    dropParams?.some((param) => agentMaxOutputTokenAliasKeys.has(param) || param === 'maxTokens')
  ) {
    delete llmConfig.maxTokens;
  }

  const tools: BindToolsInput[] = [];

  /** Check if web_search should be disabled via dropParams */
  if (dropParams && dropParams.includes('web_search')) {
    enableWebSearch = false;
  }
  if (dropParams && dropParams.includes('code_interpreter')) {
    enableCodeInterpreter = false;
  }
  if (dropParams && dropParams.includes('promptCache')) {
    enablePromptCache = false;
  }
  if (dropParams && dropParams.includes('promptCacheTtl')) {
    resolvedPromptCacheTtl = undefined;
  }

  if (useOpenRouter && isWebSearchEnabled(enableWebSearch)) {
    /** OpenRouter expects web search as a plugins parameter */
    modelKwargs.plugins = [{ id: 'web' }];
    hasModelKwargs = true;
  } else if (isWebSearchEnabled(enableWebSearch)) {
    /** Standard OpenAI web search uses tools API */
    llmConfig.useResponsesApi = true;
    tools.push({
      type: 'web_search',
      ...normalizeWebSearchToolOptions(enableWebSearch),
    });
  }
  if (!useOpenRouter && isCodeInterpreterEnabled(enableCodeInterpreter)) {
    llmConfig.useResponsesApi = true;
    addResponsesInclude(llmConfig, CODE_INTERPRETER_OUTPUT_INCLUDE);
    tools.push({
      type: 'code_interpreter',
      ...normalizeCodeInterpreterToolOptions(enableCodeInterpreter),
    });
  }
  if (useOpenRouter && enablePromptCache === true) {
    llmConfig.promptCache = true;
    if (resolvedPromptCacheTtl != null) {
      llmConfig.promptCacheTtl = resolvedPromptCacheTtl;
    }
  }

  if (!useOpenRouter) {
    hasModelKwargs =
      applyReasoningConfig({
        endpoint,
        llmConfig,
        modelKwargs,
        reasoningFormat,
        reasoningEffort: resolvedReasoningEffort,
        reasoningSummary: resolvedReasoningSummary,
      }) || hasModelKwargs;
  }

  /** DeepSeek thinking-mode requires `reasoning_content` replay on tool turns (#13366). */
  if (
    typeof modelOptions.model === 'string' &&
    /^deepseek(?:[-/]|$)/i.test(modelOptions.model.replace(/^~/, ''))
  ) {
    llmConfig.includeReasoningContent = true;
  }

  /**
   * Note: OpenAI reasoning models (o1/o3/gpt-5) do not support temperature and other sampling parameters
   * Exception: gpt-5-chat and versioned models like gpt-5.1 DO support these parameters
   */
  if (
    modelOptions.model &&
    /\b(o[13]|gpt-5)(?!\.|-chat)(?:-|$)/.test(modelOptions.model as string)
  ) {
    const reasoningExcludeParams = [
      'frequencyPenalty',
      'presencePenalty',
      'temperature',
      'topP',
      'logitBias',
      'n',
      'logprobs',
    ];

    const updatedDropParams = dropParams || [];
    const combinedDropParams = [...new Set([...updatedDropParams, ...reasoningExcludeParams])];

    combinedDropParams.forEach((param) => deleteConfigParam({ param, llmConfig, modelKwargs }));
  } else if (modelOptions.model && isOpenAIWebSearchModel(modelOptions.model as string)) {
    /**
     * Note: OpenAI Web Search models do not support any known parameters besides `max_tokens`
     */
    const searchExcludeParams = [
      'frequency_penalty',
      'presence_penalty',
      'reasoning',
      'reasoning_effort',
      'temperature',
      'top_p',
      'top_k',
      'stop',
      'logit_bias',
      'seed',
      'response_format',
      'n',
      'logprobs',
      'user',
    ];

    const updatedDropParams = dropParams || [];
    const combinedDropParams = [...new Set([...updatedDropParams, ...searchExcludeParams])];

    combinedDropParams.forEach((param) => deleteConfigParam({ param, llmConfig, modelKwargs }));
  } else if (dropParams && Array.isArray(dropParams)) {
    dropParams.forEach((param) => deleteConfigParam({ param, llmConfig, modelKwargs }));
  }

  hasModelKwargs =
    applyResponsesVerbosity({
      llmConfig,
      modelKwargs,
      useOpenRouter,
    }) || hasModelKwargs;

  if (
    llmConfig.model &&
    /\bgpt-[5-9](?:\.\d+)?\b/i.test(llmConfig.model) &&
    llmConfig.maxTokens != null
  ) {
    const paramName =
      llmConfig.useResponsesApi === true ? 'max_output_tokens' : 'max_completion_tokens';
    modelKwargs[paramName] = llmConfig.maxTokens;
    delete llmConfig.maxTokens;
    hasModelKwargs = true;
  }

  if (hasModelKwargs && Object.keys(modelKwargs).length > 0) {
    llmConfig.modelKwargs = modelKwargs;
  }

  if (!azure) {
    llmConfig.apiKey = apiKey;
    return { llmConfig, tools };
  }

  const useModelName = isEnabled(process.env.AZURE_USE_MODEL_AS_DEPLOYMENT_NAME);
  const updatedAzure = { ...azure };
  updatedAzure.azureOpenAIApiDeploymentName = useModelName
    ? sanitizeModelName(llmConfig.model || '')
    : azure.azureOpenAIApiDeploymentName;

  if (process.env.AZURE_OPENAI_DEFAULT_MODEL) {
    llmConfig.model = process.env.AZURE_OPENAI_DEFAULT_MODEL;
  }

  const constructAzureOpenAIBasePath = () => {
    if (!baseURL) {
      return;
    }
    const azureURL = constructAzureURL({
      baseURL,
      azureOptions: updatedAzure,
    });
    updatedAzure.azureOpenAIBasePath = azureURL.split(
      `/${updatedAzure.azureOpenAIApiDeploymentName}`,
    )[0];
  };

  constructAzureOpenAIBasePath();
  Object.assign(llmConfig, updatedAzure);

  const constructAzureResponsesApi = () => {
    if (!llmConfig.useResponsesApi) {
      return;
    }

    delete llmConfig.azureOpenAIApiDeploymentName;
    delete llmConfig.azureOpenAIApiInstanceName;
    delete llmConfig.azureOpenAIApiVersion;
    delete llmConfig.azureOpenAIBasePath;
    delete llmConfig.azureOpenAIApiKey;
    llmConfig.apiKey = apiKey;
  };

  constructAzureResponsesApi();

  llmConfig.model = updatedAzure.azureOpenAIApiDeploymentName;
  return { llmConfig, tools, azure: updatedAzure };
}

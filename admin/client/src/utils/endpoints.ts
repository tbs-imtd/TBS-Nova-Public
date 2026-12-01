import {
  Constants,
  EModelEndpoint,
  defaultEndpoints,
  modularEndpoints,
  LocalStorageKeys,
  getEndpointField,
  isAgentsEndpoint,
  isEphemeralAgentId,
  isAssistantsEndpoint,
} from 'librechat-data-provider';
import type * as t from 'librechat-data-provider';
import type { LocalizeFunction, IconsRecord } from '~/common';
import { getTimestampedValue } from './timestamps';

/**
 * Clears model for non-ephemeral agent conversations.
 * Agents use their configured model internally, so the conversation model should be undefined.
 * Mutates the template in place.
 */
export function clearModelForNonEphemeralAgent<
  T extends {
    endpoint?: EModelEndpoint | string | null;
    agent_id?: string | null;
    model?: string | null;
  },
>(template: T): void {
  if (
    isAgentsEndpoint(template.endpoint) &&
    template.agent_id &&
    !isEphemeralAgentId(template.agent_id)
  ) {
    template.model = undefined as T['model'];
  }
}

export function ensureAgentsEndpointAgentId<
  T extends
    | {
        endpoint?: EModelEndpoint | string | null;
        agent_id?: string | null;
      }
    | null
    | undefined,
>(template: T): T {
  if (!template) {
    return template;
  }

  if (
    !isAgentsEndpoint(template.endpoint) ||
    (typeof template.agent_id === 'string' && template.agent_id.trim().length > 0)
  ) {
    return template;
  }

  return {
    ...template,
    agent_id: Constants.EPHEMERAL_AGENT_ID,
  } as T;
}

export const getEntityName = ({
  name = '',
  localize,
  isAgent,
}: {
  name?: string;
  isAgent?: boolean;
  localize: LocalizeFunction;
}) => {
  if (name && name.length > 0) {
    return name;
  } else {
    return isAgent === true ? localize('com_ui_agent') : localize('com_ui_assistant');
  }
};

export const getLocalizedAgentName = ({
  agent,
  lang,
}: {
  agent?: Partial<t.Agent> | null;
  lang?: string | null;
}) => {
  if (!agent) {
    return '';
  }
  const normalizedLang = (lang ?? '').toLowerCase();
  const isFrench = normalizedLang.startsWith('fr');
  const applyFrenchBranding = (name: string) => (name === 'TBS Nova' ? 'SCT Nova' : name);
  if (isFrench) {
    const name = agent.name_fr || agent.name_en || agent.name || '';
    return applyFrenchBranding(name);
  }
  return agent.name_en || agent.name_fr || agent.name || '';
};

export const getLocalizedAgentDescription = ({
  agent,
  lang,
}: {
  agent?: Partial<t.Agent> | null;
  lang?: string | null;
}) => {
  if (!agent) {
    return '';
  }
  const normalizedLang = (lang ?? '').toLowerCase();
  const isFrench = normalizedLang.startsWith('fr');
  if (isFrench) {
    return agent.description_fr || agent.description_en || agent.description || '';
  }
  return agent.description_en || agent.description_fr || agent.description || '';
};

export const getLocalizedAgentDescriptionForLanding = ({
  agent,
  lang,
  isDefaultNovaAgent = false,
  fallbackDescription = '',
}: {
  agent?: Partial<t.Agent> | null;
  lang?: string | null;
  isDefaultNovaAgent?: boolean;
  fallbackDescription?: string;
}) => {
  if (!agent) {
    return fallbackDescription;
  }

  const normalizedLang = (lang ?? '').toLowerCase();
  const isFrench = normalizedLang.startsWith('fr');

  if (isDefaultNovaAgent) {
    if (isFrench) {
      return agent.description_fr || fallbackDescription;
    }

    return agent.description_en || agent.description || agent.description_fr || fallbackDescription;
  }

  return getLocalizedAgentDescription({ agent, lang });
};

/**
 * Well-known model ID → human-friendly display name mapping.
 * Keys use lowercase for case-insensitive lookup; values are bilingual (EN/FR).
 * Only the "base" model name (without date suffixes) is stored so that both
 * `claude-sonnet-4-20250514` and `claude-sonnet-4` resolve the same entry.
 */
const MODEL_DISPLAY_NAMES: Record<string, { en: string; fr: string }> = {
  // Anthropic
  'claude-sonnet-4': { en: 'Claude Sonnet 4', fr: 'Claude Sonnet 4' },
  'claude-opus-4': { en: 'Claude Opus 4', fr: 'Claude Opus 4' },
  'claude-haiku-3.5': { en: 'Claude Haiku 3.5', fr: 'Claude Haiku 3.5' },
  'claude-3-5-sonnet': { en: 'Claude 3.5 Sonnet', fr: 'Claude 3.5 Sonnet' },
  'claude-3-5-haiku': { en: 'Claude 3.5 Haiku', fr: 'Claude 3.5 Haiku' },
  'claude-3-opus': { en: 'Claude 3 Opus', fr: 'Claude 3 Opus' },
  'claude-3-sonnet': { en: 'Claude 3 Sonnet', fr: 'Claude 3 Sonnet' },
  'claude-3-haiku': { en: 'Claude 3 Haiku', fr: 'Claude 3 Haiku' },
  // OpenAI / Azure OpenAI
  'gpt-4o': { en: 'GPT-4o', fr: 'GPT-4o' },
  'gpt-4o-mini': { en: 'GPT-4o Mini', fr: 'GPT-4o Mini' },
  'gpt-4-turbo': { en: 'GPT-4 Turbo', fr: 'GPT-4 Turbo' },
  'gpt-4': { en: 'GPT-4', fr: 'GPT-4' },
  'gpt-5': { en: 'GPT-5', fr: 'GPT-5' },
  'gpt-5.1': { en: 'GPT-5.1', fr: 'GPT-5.1' },
  'gpt-5.2': { en: 'GPT-5.2', fr: 'GPT-5.2' },
  o1: { en: 'o1', fr: 'o1' },
  'o1-mini': { en: 'o1 Mini', fr: 'o1 Mini' },
  'o1-preview': { en: 'o1 Preview', fr: 'o1 Preview' },
  o3: { en: 'o3', fr: 'o3' },
  'o3-mini': { en: 'o3 Mini', fr: 'o3 Mini' },
  'o4-mini': { en: 'o4 Mini', fr: 'o4 Mini' },
  // Google
  'gemini-2.0-flash': { en: 'Gemini 2.0 Flash', fr: 'Gemini 2.0 Flash' },
  'gemini-2.5-pro': { en: 'Gemini 2.5 Pro', fr: 'Gemini 2.5 Pro' },
  'gemini-2.5-flash': { en: 'Gemini 2.5 Flash', fr: 'Gemini 2.5 Flash' },
  'gemini-1.5-pro': { en: 'Gemini 1.5 Pro', fr: 'Gemini 1.5 Pro' },
  'gemini-1.5-flash': { en: 'Gemini 1.5 Flash', fr: 'Gemini 1.5 Flash' },
  // Cohere
  'command-r-plus': { en: 'Command R+', fr: 'Command R+' },
  'command-r': { en: 'Command R', fr: 'Command R' },
  // Meta
  'llama-3.1-405b': { en: 'Llama 3.1 405B', fr: 'Llama 3.1 405B' },
  'llama-3.1-70b': { en: 'Llama 3.1 70B', fr: 'Llama 3.1 70B' },
};

/**
 * Strips trailing date suffixes (e.g. `-20250514`, `-v2:0`) from a model ID
 * so that versioned IDs still match the canonical display-name entry.
 */
function stripModelSuffix(modelId: string): string {
  return modelId
    .replace(/-\d{8}$/, '') // date stamp like -20250514
    .replace(/-v\d+(?::\d+)?$/, '') // version tag like -v2 or -v2:0
    .replace(/:latest$/, ''); // :latest tag
}

/**
 * Converts a raw model ID into a user-friendly display name.
 *
 * Lookup order:
 * 1. Exact match in the well-known map (case-insensitive).
 * 2. Match after stripping date/version suffixes.
 * 3. Fallback: strip suffixes, replace hyphens with spaces, and title-case.
 *
 * @param modelId - Raw model identifier (e.g. "claude-sonnet-4-20250514").
 * @param lang    - Current UI language string (defaults to English).
 * @returns A human-readable model name (e.g. "Claude Sonnet 4").
 */
export const getModelDisplayName = (
  modelId: string | null | undefined,
  lang?: string | null,
): string => {
  if (!modelId) {
    return '';
  }

  const key = modelId.toLowerCase();
  const isFrench = (lang ?? '').toLowerCase().startsWith('fr');
  const field = isFrench ? 'fr' : 'en';

  // 1. Exact match
  if (MODEL_DISPLAY_NAMES[key]) {
    return MODEL_DISPLAY_NAMES[key][field];
  }

  // 2. Match after stripping date/version suffixes
  const stripped = stripModelSuffix(key);
  if (MODEL_DISPLAY_NAMES[stripped]) {
    return MODEL_DISPLAY_NAMES[stripped][field];
  }

  // 3. Fallback: clean up the raw ID into a readable string.
  //    e.g. "my-custom-model-20250101" → "My Custom Model"
  return stripModelSuffix(modelId)
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
};

export const getEndpointsFilter = (endpointsConfig: t.TEndpointsConfig) => {
  const filter: Record<string, boolean> = {};
  if (!endpointsConfig) {
    return filter;
  }
  for (const key of Object.keys(endpointsConfig)) {
    filter[key] = !!endpointsConfig[key];
  }
  return filter;
};

export const getAvailableEndpoints = (
  filter: Record<string, boolean>,
  endpointsConfig: t.TEndpointsConfig,
) => {
  const defaultSet = new Set(defaultEndpoints);
  const availableEndpoints: EModelEndpoint[] = [];

  for (const endpoint in endpointsConfig) {
    // Check if endpoint is in the filter or its type is in defaultEndpoints
    if (
      filter[endpoint] ||
      (endpointsConfig[endpoint]?.type &&
        defaultSet.has(endpointsConfig[endpoint]?.type as EModelEndpoint))
    ) {
      availableEndpoints.push(endpoint as EModelEndpoint);
    }
  }

  return availableEndpoints;
};

export function mapEndpoints(endpointsConfig: t.TEndpointsConfig) {
  const filter = getEndpointsFilter(endpointsConfig);
  return getAvailableEndpoints(filter, endpointsConfig).sort(
    (a, b) => (endpointsConfig?.[a]?.order ?? 0) - (endpointsConfig?.[b]?.order ?? 0),
  );
}

const firstLocalConvoKey = LocalStorageKeys.LAST_CONVO_SETUP + '_0';

/**
 * Ensures the last selected model stays up to date, as conversation may
 * update without updating last convo setup when same endpoint */
export function updateLastSelectedModel({
  endpoint,
  model = '',
}: {
  endpoint: string;
  model?: string;
}) {
  if (!model) {
    return;
  }
  /* Note: an empty string value is possible */
  const lastConversationSetup = JSON.parse(
    (localStorage.getItem(firstLocalConvoKey) ?? '{}') || '{}',
  );

  if (lastConversationSetup.endpoint === endpoint) {
    lastConversationSetup.model = model;
    localStorage.setItem(firstLocalConvoKey, JSON.stringify(lastConversationSetup));
  }

  const lastSelectedModels = JSON.parse(
    (localStorage.getItem(LocalStorageKeys.LAST_MODEL) ?? '{}') || '{}',
  );
  lastSelectedModels[endpoint] = model;
  localStorage.setItem(LocalStorageKeys.LAST_MODEL, JSON.stringify(lastSelectedModels));
}

interface ConversationInitParams {
  conversation: t.TConversation | null;
  newEndpoint: EModelEndpoint | string | null;
  endpointsConfig: t.TEndpointsConfig;
  modularChat?: boolean;
}

interface InitiatedTemplateResult {
  template: Partial<t.TPreset>;
  shouldSwitch: boolean;
  isExistingConversation: boolean;
  isCurrentModular: boolean;
  isNewModular: boolean;
  newEndpointType: EModelEndpoint | undefined;
}

/** Get the conditional logic for switching conversations */
export function getConvoSwitchLogic(params: ConversationInitParams): InitiatedTemplateResult {
  const { conversation, newEndpoint, endpointsConfig, modularChat = false } = params;

  const currentEndpoint = conversation?.endpoint;
  const template: Partial<t.TPreset> = {
    ...conversation,
    endpoint: newEndpoint,
    conversationId: 'new',
  };

  // Reset agent_id if switching to a non-agents endpoint but template has a non-ephemeral agent_id
  if (
    !isAgentsEndpoint(newEndpoint) &&
    template.agent_id &&
    !isEphemeralAgentId(template.agent_id)
  ) {
    template.agent_id = Constants.EPHEMERAL_AGENT_ID;
  }

  // Clear model for non-ephemeral agents - agents use their configured model internally
  clearModelForNonEphemeralAgent(template);

  const isAssistantSwitch =
    isAssistantsEndpoint(newEndpoint) &&
    isAssistantsEndpoint(currentEndpoint) &&
    currentEndpoint === newEndpoint;

  const conversationId = conversation?.conversationId ?? '';
  const isExistingConversation = !!(conversationId && conversationId !== 'new');

  const currentEndpointType =
    getEndpointField(endpointsConfig, currentEndpoint, 'type') ?? currentEndpoint;
  const newEndpointType =
    getEndpointField(endpointsConfig, newEndpoint, 'type') ??
    (newEndpoint as EModelEndpoint | undefined);

  const hasEndpoint = modularEndpoints.has(currentEndpoint ?? '');
  const hasCurrentEndpointType = modularEndpoints.has(currentEndpointType ?? '');
  const isCurrentModular = hasEndpoint || hasCurrentEndpointType || isAssistantSwitch;

  const hasNewEndpoint = modularEndpoints.has(newEndpoint ?? '');
  const hasNewEndpointType = modularEndpoints.has(newEndpointType ?? '');
  const isNewModular = hasNewEndpoint || hasNewEndpointType || isAssistantSwitch;

  const endpointsMatch = currentEndpoint === newEndpoint;
  const shouldSwitch = endpointsMatch || modularChat || isAssistantSwitch;

  return {
    template,
    shouldSwitch,
    isExistingConversation,
    isCurrentModular,
    newEndpointType,
    isNewModular,
  };
}

export function getModelSpec({
  specName,
  startupConfig,
}: {
  specName?: string | null;
  startupConfig?: t.TStartupConfig;
}): t.TModelSpec | undefined {
  if (!startupConfig || !specName) {
    return;
  }
  return startupConfig.modelSpecs?.list?.find((spec) => spec.name === specName);
}

export function applyModelSpecEphemeralAgent({
  convoId,
  modelSpec,
  updateEphemeralAgent,
}: {
  convoId?: string | null;
  modelSpec?: t.TModelSpec;
  updateEphemeralAgent: ((convoId: string, agent: t.TEphemeralAgent | null) => void) | undefined;
}) {
  if (!modelSpec || !updateEphemeralAgent) {
    return;
  }
  const key = (convoId ?? Constants.NEW_CONVO) || Constants.NEW_CONVO;
  const agent: t.TEphemeralAgent = {
    mcp: modelSpec.mcpServers ?? [],
    web_search: modelSpec.webSearch ?? false,
    file_search: modelSpec.fileSearch ?? false,
    execute_code: modelSpec.executeCode ?? false,
    artifacts: modelSpec.artifacts === true ? 'default' : modelSpec.artifacts || '',
  };

  // For existing conversations, layer per-conversation localStorage overrides
  // on top of spec defaults so user modifications persist across navigation.
  // If localStorage is empty (e.g., cleared), spec values stand alone.
  if (key !== Constants.NEW_CONVO) {
    const toolStorageMap: Array<[keyof t.TEphemeralAgent, string]> = [
      ['execute_code', LocalStorageKeys.LAST_CODE_TOGGLE_],
      ['web_search', LocalStorageKeys.LAST_WEB_SEARCH_TOGGLE_],
      ['file_search', LocalStorageKeys.LAST_FILE_SEARCH_TOGGLE_],
      ['artifacts', LocalStorageKeys.LAST_ARTIFACTS_TOGGLE_],
    ];

    for (const [toolKey, storagePrefix] of toolStorageMap) {
      const raw = getTimestampedValue(`${storagePrefix}${key}`);
      if (raw !== null) {
        try {
          agent[toolKey] = JSON.parse(raw) as never;
        } catch {
          // ignore parse errors
        }
      }
    }

    const mcpRaw = localStorage.getItem(`${LocalStorageKeys.LAST_MCP_}${key}`);
    if (mcpRaw !== null) {
      try {
        const parsed = JSON.parse(mcpRaw);
        if (Array.isArray(parsed)) {
          agent.mcp = parsed;
        }
      } catch {
        // ignore parse errors
      }
    }
  }

  updateEphemeralAgent(key, agent);
}

/**
 * Gets default model spec from config and user preferences.
 * Priority: admin default → last selected → first spec (when prioritize=true or modelSelect disabled).
 * Otherwise: admin default or last conversation spec.
 */
export function getDefaultModelSpec(startupConfig?: t.TStartupConfig):
  | {
      default?: t.TModelSpec;
      last?: t.TModelSpec;
    }
  | undefined {
  const { modelSpecs, interface: interfaceConfig } = startupConfig ?? {};
  const { list, prioritize } = modelSpecs ?? {};
  if (!list) {
    return;
  }
  const defaultSpec = list?.find((spec) => spec.default);
  if (prioritize === true || !interfaceConfig?.modelSelect) {
    const lastSelectedSpecName = localStorage.getItem(LocalStorageKeys.LAST_SPEC);
    const lastSelectedSpec = list?.find((spec) => spec.name === lastSelectedSpecName);
    return { default: defaultSpec || lastSelectedSpec || list?.[0] };
  } else if (defaultSpec) {
    return { default: defaultSpec };
  }
  const lastConversationSetup = JSON.parse(
    localStorage.getItem(LocalStorageKeys.LAST_CONVO_SETUP + '_0') ?? '{}',
  );
  if (!lastConversationSetup.spec) {
    return;
  }
  return { last: list?.find((spec) => spec.name === lastConversationSetup.spec) };
}

export function getModelSpecPreset(modelSpec?: t.TModelSpec) {
  if (!modelSpec) {
    return;
  }
  return {
    ...modelSpec.preset,
    spec: modelSpec.name,
    iconURL: getModelSpecIconURL(modelSpec),
  };
}

/** Fields set by a model spec that should be cleared when switching to a non-spec conversation. */
export const specDisplayFieldReset = {
  spec: null as string | null,
  iconURL: null as string | null,
  modelLabel: null as string | null,
  greeting: undefined as string | undefined,
};

/**
 * Merges a spec preset base with URL query settings, clearing spec display fields
 * when the query doesn't explicitly set a spec. Prevents spec contamination on
 * agent/assistant share links.
 */
export function mergeQuerySettingsWithSpec(
  specPreset: t.TPreset | undefined,
  querySettings: t.TPreset,
): t.TPreset {
  return {
    ...specPreset,
    ...querySettings,
    ...(specPreset != null && querySettings.spec == null ? specDisplayFieldReset : {}),
  };
}

/** Gets the model spec iconURL by explicit icon, preset icon, then preset endpoint. */
export function getModelSpecIconURL(modelSpec: t.TModelSpec) {
  return modelSpec.iconURL ?? modelSpec.preset?.iconURL ?? modelSpec.preset?.endpoint ?? '';
}

/** Gets the default frontend-facing endpoint, dependent on iconURL definition.
 *
 * If the iconURL is defined in the endpoint config, use it, otherwise use the endpoint
 */
export function getIconEndpoint({
  endpointsConfig,
  iconURL,
  endpoint,
}: {
  endpointsConfig?: t.TEndpointsConfig;
  iconURL?: string | null;
  endpoint?: string | null;
}) {
  return (endpointsConfig?.[iconURL ?? ''] ? (iconURL ?? endpoint) : endpoint) ?? '';
}

/** Gets the key to use for the default endpoint iconURL, as defined by the custom config */
export function getIconKey({
  endpoint,
  endpointType: _eType,
  endpointsConfig,
  endpointIconURL: iconURL,
}: {
  endpoint?: string | null;
  endpointsConfig?: t.TEndpointsConfig | null;
  endpointType?: string | null;
  endpointIconURL?: string;
}): keyof IconsRecord {
  const endpointType = _eType ?? getEndpointField(endpointsConfig, endpoint, 'type') ?? '';
  const endpointIconURL = iconURL ?? getEndpointField(endpointsConfig, endpoint, 'iconURL') ?? '';
  if (endpointIconURL && EModelEndpoint[endpointIconURL] != null) {
    return endpointIconURL;
  }
  return endpointType ? 'unknown' : (endpoint ?? 'unknown');
}

export const getEntity = ({
  endpoint,
  assistant_id,
  agent_id,
  agentsMap,
  assistantMap,
}: {
  endpoint: EModelEndpoint | string | null | undefined;
  assistant_id: string | undefined;
  agent_id: string | undefined;
  agentsMap: t.TAgentsMap | undefined;
  assistantMap: t.TAssistantsMap | undefined;
}): {
  entity: t.Agent | t.Assistant | undefined | null;
  isAgent: boolean;
  isAssistant: boolean;
} => {
  const isAgent = isAgentsEndpoint(endpoint);
  const isAssistant = isAssistantsEndpoint(endpoint);

  if (isAgent) {
    const agent = agentsMap?.[agent_id ?? ''];
    return { entity: agent, isAgent, isAssistant };
  } else if (isAssistant) {
    const assistant = assistantMap?.[endpoint ?? '']?.[assistant_id ?? ''];
    return { entity: assistant, isAgent, isAssistant };
  }
  return { entity: null, isAgent, isAssistant };
};

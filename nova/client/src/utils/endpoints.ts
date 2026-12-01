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
import type { ModelSelectionSource } from '~/store/families';
import { isInteractionModeManagedCapability } from '~/common/interactionCapabilities';
import { AGENT_IDS } from '~/constants/agents';
import { getTimestampedValue } from './timestamps';

export const CLASSIFIED_M365_SERVER_NAME = 'classified-m365';

export const filterProtectedBMCPServers = (servers?: readonly string[]): string[] =>
  servers?.filter((server) => server === CLASSIFIED_M365_SERVER_NAME) ?? [];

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
  'gpt-5.4': { en: 'GPT-5.4', fr: 'GPT-5.4' },
  'gpt-5.5': { en: 'GPT-5.5', fr: 'GPT-5.5' },
  'gpt-6-astra': { en: 'GPT-6 Astra', fr: 'GPT-6 Astra' },
  'gpt-6-sol': { en: 'GPT-6 Sol', fr: 'GPT-6 Sol' },
  'gpt-6-luna': { en: 'GPT-6 Luna', fr: 'GPT-6 Luna' },
  'gpt-5.6': { en: 'GPT-5.6', fr: 'GPT-5.6' },
  'gpt-5.6-sol': { en: 'GPT-5.6 Sol', fr: 'GPT-5.6 Sol' },
  'gpt-5.6-terra': { en: 'GPT-5.6 Terra', fr: 'GPT-5.6 Terra' },
  'gpt-5.6-luna': { en: 'GPT-5.6 Luna', fr: 'GPT-5.6 Luna' },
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
    .replace(/\bGpt\b/g, 'GPT')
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

type StoredModelSelection = Pick<
  t.TConversation,
  | 'endpoint'
  | 'model'
  | 'spec'
  | 'agent_id'
  | 'assistant_id'
  | 'classificationMode'
  | 'classification'
  | 'dataClassification'
  | 'interactionMode'
  | 'reasoning_effort'
  | 'promptPrefix'
> & {
  modelSelectionSource?: ModelSelectionSource;
};

function hasSelectionValue(value?: string | null): boolean {
  return typeof value === 'string' && value.trim() !== '';
}

function parseStoredModelSelection(
  value: string | null,
): Partial<StoredModelSelection> | undefined {
  if (!value) {
    return;
  }

  try {
    return JSON.parse(value) as Partial<StoredModelSelection>;
  } catch {
    return;
  }
}

export function getStoredModelSelection(index = 0): Partial<StoredModelSelection> | undefined {
  return parseStoredModelSelection(
    localStorage.getItem(`${LocalStorageKeys.LAST_CONVO_SETUP}_${index}`),
  );
}

function isProtectedBStoredSelection(selection?: Partial<StoredModelSelection>): boolean {
  return (
    selection?.classificationMode === 'protected_b' ||
    selection?.classification === 'protected_b' ||
    selection?.dataClassification === 'protected_b'
  );
}

export function hasModelSelection(selection?: Partial<StoredModelSelection> | null): boolean {
  if (!selection) {
    return false;
  }

  return (
    hasSelectionValue(selection.spec) ||
    hasSelectionValue(selection.agent_id) ||
    hasSelectionValue(selection.assistant_id) ||
    hasSelectionValue(selection.model) ||
    hasSelectionValue(selection.endpoint)
  );
}

/**
 * Whether the selector offers any ephemeral endpoint → model options.
 * False when the endpoints menu is hidden (`modelSelect` disabled) or only
 * agents/assistants picks remain; an empty endpoints config means not loaded.
 */
function hasEphemeralModelOptions({
  endpointsConfig,
  addedEndpoints,
  modelSelect,
}: {
  endpointsConfig?: t.TEndpointsConfig;
  addedEndpoints?: Array<EModelEndpoint | string>;
  modelSelect?: boolean;
}): boolean {
  if (!modelSelect) {
    return false;
  }
  const included = new Set(addedEndpoints ?? []);
  const includesEphemeral =
    included.size === 0 ||
    [...included].some(
      (endpoint) => !isAgentsEndpoint(endpoint) && !isAssistantsEndpoint(endpoint),
    );
  if (!includesEphemeral) {
    return false;
  }
  if (endpointsConfig == null || Object.keys(endpointsConfig).length === 0) {
    return true;
  }
  return Object.entries(endpointsConfig).some(
    ([endpoint, config]) =>
      config != null &&
      !isAgentsEndpoint(endpoint) &&
      !isAssistantsEndpoint(endpoint) &&
      (included.size === 0 || included.has(endpoint)),
  );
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

export function getInteractionModeDefaultModelSpec({
  interactionMode,
  startupConfig,
}: {
  interactionMode: t.InteractionMode;
  startupConfig?: t.TStartupConfig;
}): t.TModelSpec | undefined {
  const specName = startupConfig?.modelSpecs?.interactionModeDefaults?.[interactionMode];
  return getModelSpec({ specName, startupConfig });
}

export function getModelSelectionSourceForConversation({
  conversation,
  startupConfig,
}: {
  conversation?: Partial<t.TConversation> | null;
  startupConfig?: t.TStartupConfig;
}): ModelSelectionSource {
  if (
    conversation?.classificationMode === 'protected_b' ||
    conversation?.classification === 'protected_b' ||
    conversation?.dataClassification === 'protected_b'
  ) {
    return 'automatic';
  }

  const interactionMode = conversation?.interactionMode ?? 'chat';
  const modeDefaultSpec = getInteractionModeDefaultModelSpec({ interactionMode, startupConfig });
  if (!modeDefaultSpec || conversation?.spec !== modeDefaultSpec.name) {
    return 'user';
  }

  const defaultEffort = modeDefaultSpec.preset.reasoning_effort;
  if (
    conversation.reasoning_effort != null &&
    defaultEffort != null &&
    conversation.reasoning_effort !== defaultEffort
  ) {
    return 'user';
  }

  return 'automatic';
}

export function getLocalizedModelSpecLabel(
  modelSpec: t.TModelSpec | undefined,
  lang?: string | null,
): string {
  if (!modelSpec) {
    return '';
  }
  return lang?.toLowerCase().startsWith('fr') && modelSpec.labelFr
    ? modelSpec.labelFr
    : modelSpec.label;
}

export function getLocalizedModelSpecDescription(
  modelSpec: t.TModelSpec | undefined,
  lang?: string | null,
): string {
  if (!modelSpec) {
    return '';
  }
  return lang?.toLowerCase().startsWith('fr') && modelSpec.descriptionFr
    ? modelSpec.descriptionFr
    : (modelSpec.description ?? '');
}

export function getLocalizedModelMetadataDisplayName(
  metadata: Pick<t.TModelMetadata, 'displayNameEn' | 'displayNameFr'> | null | undefined,
  lang?: string | null,
): string {
  const displayNameEn = metadata?.displayNameEn?.trim() ?? '';
  const displayNameFr = metadata?.displayNameFr?.trim() ?? '';

  return lang?.toLowerCase().startsWith('fr')
    ? displayNameFr || displayNameEn
    : displayNameEn || displayNameFr;
}

export function getModelDisplayPresentation({
  technicalId,
  metadata,
  lang,
  modelSpecLabel,
  fallbackLabel,
}: {
  technicalId?: string | null;
  metadata?: Pick<t.TModelMetadata, 'displayNameEn' | 'displayNameFr'> | null;
  lang?: string | null;
  modelSpecLabel?: string | null;
  fallbackLabel?: string | null;
}): { primaryLabel: string; technicalLabel?: string } {
  const normalizedTechnicalId = technicalId?.trim() ?? '';
  const adminDisplayName = getLocalizedModelMetadataDisplayName(metadata, lang);
  const primaryLabel =
    adminDisplayName || modelSpecLabel?.trim() || fallbackLabel?.trim() || normalizedTechnicalId;
  const technicalLabel =
    adminDisplayName &&
    normalizedTechnicalId &&
    adminDisplayName.toLocaleLowerCase() !== normalizedTechnicalId.toLocaleLowerCase()
      ? normalizedTechnicalId
      : undefined;

  return { primaryLabel, technicalLabel };
}

export function applyModelSpecEphemeralAgent({
  convoId,
  interactionMode = 'chat',
  isProtectedB = false,
  modelSpec,
  updateEphemeralAgent,
}: {
  convoId?: string | null;
  interactionMode?: t.InteractionMode;
  isProtectedB?: boolean;
  modelSpec?: t.TModelSpec;
  updateEphemeralAgent: ((convoId: string, agent: t.TEphemeralAgent | null) => void) | undefined;
}) {
  if (!modelSpec || !updateEphemeralAgent) {
    return;
  }
  const key = (convoId ?? Constants.NEW_CONVO) || Constants.NEW_CONVO;
  const isWorkMode = interactionMode === 'work';
  let artifacts = '';
  if (isWorkMode && modelSpec.artifacts) {
    artifacts = modelSpec.artifacts === true ? 'default' : modelSpec.artifacts;
  }
  const agent: t.TEphemeralAgent = {
    mcp: modelSpec.mcpServers ?? [],
    web_search: !isProtectedB && (modelSpec.webSearch ?? false),
    file_search: modelSpec.fileSearch ?? false,
    execute_code: isWorkMode && (modelSpec.executeCode ?? false),
    artifacts,
    skills: modelSpec.skills !== false,
  };

  // For existing conversations, layer user-owned per-conversation preferences on top of spec
  // defaults. Interaction-mode capabilities remain governed by Chat/Work so the visible mode and
  // the tools available to the next response cannot disagree.
  if (key !== Constants.NEW_CONVO) {
    const toolStorageMap: Array<[keyof t.TEphemeralAgent, string]> = [
      ['execute_code', LocalStorageKeys.LAST_CODE_TOGGLE_],
      ['web_search', LocalStorageKeys.LAST_WEB_SEARCH_TOGGLE_],
      ['file_search', LocalStorageKeys.LAST_FILE_SEARCH_TOGGLE_],
      ['artifacts', LocalStorageKeys.LAST_ARTIFACTS_TOGGLE_],
    ];

    for (const [toolKey, storagePrefix] of toolStorageMap) {
      if (isInteractionModeManagedCapability(toolKey)) {
        continue;
      }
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

  const clampedAgent = clampEphemeralAgentCapabilities({
    agent,
    isProtectedB,
    modelSpec,
  });

  if (!isWorkMode) {
    clampedAgent.execute_code = false;
    clampedAgent.artifacts = '';
  }

  updateEphemeralAgent(key, clampedAgent);
}

export function clampEphemeralAgentCapabilities({
  agent,
  isProtectedB = false,
  modelSpec,
}: {
  agent: t.TEphemeralAgent | null | undefined;
  isProtectedB?: boolean;
  modelSpec?: t.TModelSpec;
}): t.TEphemeralAgent {
  const nextAgent = { ...(agent ?? {}) };

  if (isProtectedB || modelSpec?.webSearch === false) {
    nextAgent.web_search = false;
  }

  if (isProtectedB) {
    nextAgent.mcp = filterProtectedBMCPServers(nextAgent.mcp);
  }

  return nextAgent;
}

/**
 * Resolves the default model spec for a new chat. Priority: hard admin default →
 * the most recent conversation's own selection → soft default → legacy first spec.
 *
 * `LAST_CONVO_SETUP_0` is the single source of truth for prior intent: a setup naming
 * the soft spec is the soft default re-arming, any other spec/agent/endpoint is a
 * selection to carry forward, and an empty setup is a fresh start (clearing chats
 * wipes the selection, so a new chat then falls to the soft default). The soft default
 * also wins whenever the selector offers no ephemeral endpoint → model options, so a
 * stale agent never strands it. The legacy first-spec fallback applies only when specs
 * are prioritized (or the model menu is hidden) and no soft default is configured.
 */
export function getDefaultModelSpec(
  startupConfig?: t.TStartupConfig,
  endpointsConfig?: t.TEndpointsConfig,
  selectionSourceOverride?: ModelSelectionSource,
):
  | {
      default?: t.TModelSpec;
      last?: t.TModelSpec;
      softDefault?: t.TModelSpec;
    }
  | undefined {
  const { modelSpecs, interface: interfaceConfig } = startupConfig ?? {};
  const { list, prioritize, addedEndpoints } = modelSpecs ?? {};
  if (!list) {
    return;
  }

  const defaultSpec = list.find((spec) => spec.default);
  if (defaultSpec) {
    return { default: defaultSpec };
  }

  const softDefaultSpec = list.find((spec) => spec.softDefault);
  const lastSetup = getStoredModelSelection();
  const storedSelectionSource = localStorage.getItem(
    `${LocalStorageKeys.MODEL_SELECTION_SOURCE_PREFIX}0`,
  );
  const selectionSource =
    lastSetup?.modelSelectionSource ??
    selectionSourceOverride ??
    (storedSelectionSource === 'automatic' || storedSelectionSource === 'user'
      ? storedSelectionSource
      : undefined);
  const isProtectedBLastSetup = isProtectedBStoredSelection(lastSetup);
  const isLegacyNovaDefaultSelection =
    Boolean(modelSpecs?.interactionModeDefaults?.chat) &&
    !isProtectedBLastSetup &&
    lastSetup?.endpoint === EModelEndpoint.agents &&
    lastSetup.agent_id === AGENT_IDS.DEFAULT &&
    !hasSelectionValue(lastSetup.spec);
  const lastSpec =
    !isProtectedBLastSetup && hasSelectionValue(lastSetup?.spec)
      ? list.find((spec) => spec.name === lastSetup?.spec)
      : undefined;

  if (
    lastSpec &&
    (selectionSource === 'user' ||
      (selectionSource === undefined && lastSpec.name !== softDefaultSpec?.name))
  ) {
    return { last: lastSpec };
  }

  if (softDefaultSpec) {
    if (lastSpec?.name === softDefaultSpec.name) {
      return { softDefault: softDefaultSpec };
    }
    const yieldsToSelection =
      !isLegacyNovaDefaultSelection &&
      !isProtectedBLastSetup &&
      selectionSource !== 'automatic' &&
      hasModelSelection(lastSetup) &&
      hasEphemeralModelOptions({
        endpointsConfig,
        addedEndpoints,
        modelSelect: interfaceConfig?.modelSelect,
      });
    return yieldsToSelection ? undefined : { softDefault: softDefaultSpec };
  }

  if (prioritize === true || interfaceConfig?.modelSelect !== true) {
    return { default: list[0] };
  }
  return;
}

export function getModelSpecPreset(modelSpec?: t.TModelSpec, lang?: string | null) {
  if (!modelSpec) {
    return;
  }
  return {
    ...modelSpec.preset,
    spec: modelSpec.name,
    iconURL: getModelSpecIconURL(modelSpec),
    modelLabel: getLocalizedModelSpecLabel(modelSpec, lang),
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

import {
  Constants,
  EModelEndpoint,
  actionDelimiter,
  ClassificationMode,
  DataClassification,
  classificationExemptToolIds,
} from 'librechat-data-provider';
import type {
  Agent,
  KnowledgeBase,
  TConversation,
  TPreset,
  TStartupConfig,
} from 'librechat-data-provider';

import { AGENT_IDS } from '~/constants/agents';

type ClassificationValue =
  | TConversation['classification']
  | TConversation['dataClassification']
  | TConversation['classificationMode']
  | Agent['dataClassification']
  | null
  | undefined;

type ProviderValue = string | { value?: string | null } | null | undefined;
type ModelsByProvider = Record<string, string[] | undefined>;
type AttachmentClassificationState = {
  attached?: boolean | null;
  chatClassification?: 'unclassified' | 'protected_b' | null;
  metadata?: {
    chatClassification?: 'unclassified' | 'protected_b' | null;
  } | null;
};
type ConversationClassificationState = Pick<
  TConversation,
  'classificationMode' | 'classification' | 'dataClassification'
>;
type ConversationClassificationTarget = 'unclassified' | 'protected_b';
type ExplicitConversationClassification = ConversationClassificationTarget | null;
type ConversationSelectionPreset = Pick<
  TPreset,
  | 'agent_id'
  | 'assistant_id'
  | 'endpoint'
  | 'endpointType'
  | 'iconURL'
  | 'model'
  | 'modelLabel'
  | 'promptPrefix'
  | 'reasoning_effort'
  | 'reasoning_summary'
  | 'spec'
  | 'verbosity'
>;

type StartupClassificationConfig = Pick<
  Partial<TStartupConfig>,
  'classificationPolicies' | 'protectedB'
>;
type ClassificationPolicy = NonNullable<TStartupConfig['classificationPolicies']>['protected_b'];

const isProtectedBDefaultAgentId = (agentId?: string | null) =>
  agentId === AGENT_IDS.PROTECTED_B_DEFAULT;
const getProviderValue = (provider?: ProviderValue) =>
  typeof provider === 'string' ? provider : (provider?.value ?? '');
const normalizeClassification = (value?: ClassificationValue): ConversationClassificationTarget =>
  isProtectedBClassification(value) ? 'protected_b' : 'unclassified';
const toClassificationMode = (classification: ConversationClassificationTarget) =>
  classification === 'protected_b'
    ? ClassificationMode.protected_b
    : ClassificationMode.unclassified;
const toDataClassification = (classification: ConversationClassificationTarget) =>
  classification === 'protected_b'
    ? DataClassification.protected_b
    : DataClassification.unclassified;
const hasExplicitProviderModelPolicy = (policy: ClassificationPolicy, provider: string) =>
  Object.prototype.hasOwnProperty.call(policy.allowedModels ?? {}, provider);
const normalizeConversationEndpoint = (
  endpoint?: ConversationSelectionPreset['endpoint'] | null,
): TConversation['endpoint'] => {
  if (typeof endpoint === 'string' && endpoint.trim() !== '') {
    return endpoint;
  }

  return EModelEndpoint.agents;
};

const getClassificationPolicyConfig = (
  startupConfig?: StartupClassificationConfig | null,
  classification: ConversationClassificationTarget = 'unclassified',
): ClassificationPolicy => {
  const classificationPolicy = startupConfig?.classificationPolicies?.[classification];
  if (classificationPolicy) {
    return {
      ...classificationPolicy,
      enabled: classification === 'unclassified' ? true : classificationPolicy.enabled === true,
    };
  }

  if (classification === 'protected_b' && startupConfig?.protectedB) {
    return {
      ...startupConfig.protectedB,
      allowActions: startupConfig.protectedB.allowActions ?? false,
      defaultAgentId: startupConfig.protectedB.defaultAgentId ?? AGENT_IDS.PROTECTED_B_DEFAULT,
    };
  }

  return {
    enabled: classification === 'unclassified',
    allowedModels: {},
    allowedTools: [],
    allowActions: false,
    defaultAgentId: classification === 'protected_b' ? AGENT_IDS.PROTECTED_B_DEFAULT : null,
  };
};

export const isProtectedBClassification = (value: ClassificationValue) => value === 'protected_b';

const getCommittedConversationClassification = (
  conversation?: Partial<TConversation> | null,
): ExplicitConversationClassification => {
  if (
    conversation?.classification === 'protected_b' ||
    conversation?.dataClassification === 'protected_b'
  ) {
    return 'protected_b';
  }

  if (
    conversation?.classification === 'unclassified' ||
    conversation?.dataClassification === 'unclassified'
  ) {
    return 'unclassified';
  }

  if (conversation?.classificationMode === 'protected_b') {
    return 'protected_b';
  }

  if (conversation?.classificationMode === 'unclassified') {
    return 'unclassified';
  }

  return null;
};

export const isProtectedBConversation = (conversation?: Partial<TConversation> | null) => {
  const committedClassification = getCommittedConversationClassification(conversation);
  return committedClassification === 'protected_b';
};

export const isProtectedBConversationLocked = (conversation?: Partial<TConversation> | null) => {
  if (!isProtectedBConversation(conversation)) {
    return false;
  }

  const conversationId = conversation?.conversationId ?? '';
  const isPersistedConversation = conversationId !== '' && conversationId !== Constants.NEW_CONVO;

  return isPersistedConversation || (conversation?.messages?.length ?? 0) > 0;
};

export const isProtectedBAgent = (agent?: Partial<Agent> | null) =>
  isProtectedBClassification(agent?.dataClassification) || isProtectedBDefaultAgentId(agent?.id);

export const isProtectedBEnabled = (startupConfig?: StartupClassificationConfig | null) =>
  getClassificationPolicyConfig(startupConfig, 'protected_b').enabled === true;

export const hasProtectedBPolicyConfig = (startupConfig?: StartupClassificationConfig | null) =>
  startupConfig?.classificationPolicies?.protected_b != null || startupConfig?.protectedB != null;

export const isProtectedBExplicitlyDisabled = (
  startupConfig?: StartupClassificationConfig | null,
) =>
  hasProtectedBPolicyConfig(startupConfig) &&
  getClassificationPolicyConfig(startupConfig, 'protected_b').enabled === false;

export const isClassificationEnabled = (
  startupConfig?: StartupClassificationConfig | null,
  classification: ConversationClassificationTarget = 'unclassified',
) => getClassificationPolicyConfig(startupConfig, classification).enabled === true;

export const areActionsAllowedForClassification = ({
  startupConfig,
  dataClassification,
}: {
  startupConfig?: StartupClassificationConfig | null;
  dataClassification?: ClassificationValue;
}) =>
  getClassificationPolicyConfig(startupConfig, normalizeClassification(dataClassification))
    .allowActions === true;

export const getDefaultClassificationMode = (
  _startupConfig?: StartupClassificationConfig | null,
): NonNullable<TConversation['classificationMode']> => ClassificationMode.unclassified;

export const getNormalizedConversationClassification = ({
  startupConfig: _startupConfig,
  conversation,
}: {
  startupConfig?: StartupClassificationConfig | null;
  conversation?: Partial<TConversation> | null;
}): ConversationClassificationState => {
  const committedClassification = getCommittedConversationClassification(conversation);

  if (committedClassification === 'protected_b') {
    return {
      classificationMode: ClassificationMode.protected_b,
      classification: DataClassification.protected_b,
      dataClassification: DataClassification.protected_b,
    };
  }

  return {
    classificationMode:
      conversation?.classificationMode === ClassificationMode.protected_b
        ? ClassificationMode.protected_b
        : ClassificationMode.unclassified,
    classification: DataClassification.unclassified,
    dataClassification: DataClassification.unclassified,
  };
};

export const getConversationClassificationTarget = ({
  startupConfig,
  conversation,
}: {
  startupConfig?: StartupClassificationConfig | null;
  conversation?: Partial<TConversation> | null;
}): ConversationClassificationTarget => {
  const normalizedClassification = getNormalizedConversationClassification({
    startupConfig,
    conversation,
  });

  return normalizedClassification.classificationMode === ClassificationMode.protected_b ||
    normalizedClassification.dataClassification === DataClassification.protected_b
    ? 'protected_b'
    : 'unclassified';
};

export const applyConversationClassificationSelection = ({
  conversation,
  classification,
  protectedBDefaultAgentId,
  protectedBAgentId,
  fallbackAgentId = AGENT_IDS.DEFAULT,
  unclassifiedSelection,
  commitProtectedB = false,
}: {
  conversation: Partial<TConversation>;
  classification: ConversationClassificationTarget;
  protectedBDefaultAgentId: string;
  protectedBAgentId?: string | null;
  fallbackAgentId?: string;
  unclassifiedSelection?: Partial<ConversationSelectionPreset> | null;
  commitProtectedB?: boolean;
}): Partial<TConversation> => {
  const committedClassification = getCommittedConversationClassification(conversation);
  if (
    committedClassification === 'protected_b' &&
    classification === 'unclassified' &&
    isProtectedBConversationLocked(conversation)
  ) {
    return {
      ...conversation,
      classificationMode: ClassificationMode.protected_b,
      classification: DataClassification.protected_b,
      dataClassification: DataClassification.protected_b,
    };
  }

  const nextCommittedClassification =
    classification === 'protected_b' &&
    (commitProtectedB || committedClassification === 'protected_b')
      ? 'protected_b'
      : 'unclassified';
  const conversationOverride: Partial<TConversation> = {
    ...conversation,
    classificationMode: toClassificationMode(classification),
    classification: toDataClassification(nextCommittedClassification),
    dataClassification: toDataClassification(nextCommittedClassification),
  };
  const protectedBTargetAgentId =
    protectedBAgentId ??
    ((conversation.classificationMode === ClassificationMode.protected_b ||
      committedClassification === 'protected_b') &&
    conversation.agent_id
      ? conversation.agent_id
      : protectedBDefaultAgentId);

  if (classification === 'protected_b') {
    return {
      ...conversationOverride,
      endpoint: EModelEndpoint.agents,
      agent_id: protectedBTargetAgentId,
      model: '',
      assistant_id: '',
      spec: null,
      iconURL: null,
      modelLabel: null,
    };
  }

  if (
    conversation.classificationMode === 'protected_b' ||
    isProtectedBConversation(conversation) ||
    conversation.agent_id === protectedBAgentId ||
    conversation.agent_id === protectedBDefaultAgentId
  ) {
    const unclassifiedConversation = getConversationSelectionOverride({
      selection: unclassifiedSelection,
      fallbackAgentId,
    });

    return {
      ...conversationOverride,
      ...unclassifiedConversation,
    };
  }

  return conversationOverride;
};

export const synchronizeConversationClassification = ({
  startupConfig,
  conversation,
  classification,
  protectedBAgentId,
  fallbackAgentId,
  unclassifiedSelection,
  commitProtectedB,
}: {
  startupConfig?: StartupClassificationConfig | null;
  conversation: Partial<TConversation>;
  classification?: ConversationClassificationTarget;
  protectedBAgentId?: string | null;
  fallbackAgentId?: string;
  unclassifiedSelection?: Partial<ConversationSelectionPreset> | null;
  commitProtectedB?: boolean;
}): Partial<TConversation> => {
  const normalizedClassification = getNormalizedConversationClassification({
    startupConfig,
    conversation,
  });
  const targetClassification =
    classification ??
    (normalizedClassification.classificationMode === ClassificationMode.protected_b
      ? 'protected_b'
      : normalizeClassification(normalizedClassification.dataClassification));
  const nextConversation = applyConversationClassificationSelection({
    conversation: {
      ...conversation,
      ...normalizedClassification,
    },
    classification: targetClassification,
    protectedBDefaultAgentId: getProtectedBDefaultAgentId(startupConfig),
    protectedBAgentId,
    fallbackAgentId,
    unclassifiedSelection,
    commitProtectedB,
  });

  if (classification == null && targetClassification === 'unclassified') {
    nextConversation.classificationMode = normalizedClassification.classificationMode;
  }

  return nextConversation;
};

export const isConversationClassificationSelectionLocked = (
  conversation?: Partial<TConversation> | null,
) => isProtectedBConversationLocked(conversation);

export const applyConversationClassificationToggleSelection = ({
  startupConfig,
  conversation,
  classification,
  unclassifiedSelection,
  currentAgent,
}: {
  startupConfig?: StartupClassificationConfig | null;
  conversation: Partial<TConversation>;
  classification: ConversationClassificationTarget;
  unclassifiedSelection?: Partial<ConversationSelectionPreset> | null;
  currentAgent?: Partial<Agent> | null;
}) => {
  if (classification === 'unclassified') {
    return synchronizeConversationClassification({
      startupConfig,
      conversation,
      classification,
      fallbackAgentId: AGENT_IDS.DEFAULT,
      unclassifiedSelection,
    });
  }

  const defaultAgentId = getProtectedBDefaultAgentId(startupConfig);
  const preserveCurrentAgentId =
    conversation.agent_id && isProtectedBAgent(currentAgent) ? conversation.agent_id : null;
  const targetAgentId = preserveCurrentAgentId ?? defaultAgentId;

  return synchronizeConversationClassification({
    startupConfig,
    conversation: {
      ...conversation,
      endpoint: EModelEndpoint.agents,
      agent_id: targetAgentId,
      model: '',
      assistant_id: '',
      spec: null,
      iconURL: null,
      modelLabel: null,
    },
    classification,
    protectedBAgentId: targetAgentId,
    fallbackAgentId: AGENT_IDS.DEFAULT,
  });
};

const getConversationSelectionOverride = ({
  selection,
  fallbackAgentId = AGENT_IDS.DEFAULT,
}: {
  selection?: Partial<ConversationSelectionPreset> | null;
  fallbackAgentId?: string;
}): Partial<TConversation> => {
  const endpoint = normalizeConversationEndpoint(selection?.endpoint);

  return {
    endpoint,
    endpointType: selection?.endpointType,
    agent_id: endpoint === EModelEndpoint.agents ? (selection?.agent_id ?? fallbackAgentId) : '',
    model: selection?.model ?? '',
    assistant_id: selection?.assistant_id ?? '',
    spec: selection?.spec ?? null,
    iconURL: selection?.iconURL ?? null,
    modelLabel: selection?.modelLabel ?? null,
    promptPrefix: selection?.promptPrefix,
    reasoning_effort: selection?.reasoning_effort,
    reasoning_summary: selection?.reasoning_summary,
    verbosity: selection?.verbosity,
  };
};

export const hasProtectedBAttachedFile = (
  files?: Iterable<AttachmentClassificationState> | null,
): boolean => {
  if (!files) {
    return false;
  }

  for (const file of files) {
    const chatClassification = file.chatClassification ?? file.metadata?.chatClassification ?? null;
    if ((file.attached ?? true) && chatClassification === 'protected_b') {
      return true;
    }
  }

  return false;
};

export const isConversationClassificationSelectionAllowed = ({
  conversation,
  classification,
  files,
  protectedBEnabled,
}: {
  conversation?: Partial<TConversation> | null;
  classification: 'unclassified' | 'protected_b';
  files?: Iterable<AttachmentClassificationState> | null;
  protectedBEnabled?: boolean;
}): boolean => {
  if (classification === 'protected_b') {
    return protectedBEnabled === true && !isConversationClassificationSelectionLocked(conversation);
  }

  return (
    !isConversationClassificationSelectionLocked(conversation) && !hasProtectedBAttachedFile(files)
  );
};

export const shouldShowProtectedBOption = (
  startupConfig?: StartupClassificationConfig | null,
  value?: ClassificationValue,
) => isProtectedBEnabled(startupConfig) || isProtectedBClassification(value);

export const shouldHideProtectedBAgent = (
  startupConfig?: StartupClassificationConfig | null,
  agent?: Partial<Agent> | null,
) => isProtectedBExplicitlyDisabled(startupConfig) && isProtectedBAgent(agent);

export const getProtectedBDefaultAgentId = (startupConfig?: StartupClassificationConfig | null) =>
  getClassificationPolicyConfig(startupConfig, 'protected_b').defaultAgentId ||
  AGENT_IDS.PROTECTED_B_DEFAULT;

export const isAgentAllowedForClassification = ({
  startupConfig,
  dataClassification,
  agent,
  agentId,
}: {
  startupConfig?: StartupClassificationConfig | null;
  dataClassification?: ClassificationValue;
  agent?: Partial<Agent> | null;
  agentId?: string | null;
}) => {
  const classification = normalizeClassification(dataClassification);
  if (!isClassificationEnabled(startupConfig, classification)) {
    return false;
  }

  const resolvedAgentId = agent?.id ?? agentId;
  const isProtectedBTarget =
    isProtectedBAgent(agent) || resolvedAgentId === getProtectedBDefaultAgentId(startupConfig);

  const matchesClassification =
    classification === 'protected_b' ? isProtectedBTarget : !isProtectedBTarget;
  if (!matchesClassification) {
    return false;
  }

  const provider = getProviderValue(agent?.provider);
  const model = agent?.model ?? '';
  if (!provider || !model) {
    return true;
  }

  return getAllowedModelsForClassification({
    startupConfig,
    dataClassification: classification,
    provider,
    modelsByProvider: { [provider]: [model] },
  }).includes(model);
};

export const isAllowedProtectedBModel = (
  startupConfig: StartupClassificationConfig | null | undefined,
  endpoint: string | null | undefined,
  model: string | null | undefined,
) => {
  if (!endpoint || !model) {
    return false;
  }

  const allowedModels = getClassificationPolicyConfig(startupConfig, 'protected_b').allowedModels[
    endpoint
  ];
  return Array.isArray(allowedModels) && allowedModels.includes(model);
};

export const getAllowedProvidersForClassification = ({
  startupConfig,
  dataClassification,
  providers,
}: {
  startupConfig?: StartupClassificationConfig | null;
  dataClassification?: ClassificationValue;
  providers?: ProviderValue[] | null;
}) => {
  const availableProviders = (providers ?? [])
    .map((provider) => getProviderValue(provider))
    .filter((provider) => provider !== '');
  const classification = normalizeClassification(dataClassification);
  const policy = getClassificationPolicyConfig(startupConfig, classification);
  if (!policy.enabled) {
    return [];
  }

  return availableProviders.filter((provider) => {
    if (classification === 'unclassified' && !hasExplicitProviderModelPolicy(policy, provider)) {
      return true;
    }

    return (policy.allowedModels?.[provider]?.length ?? 0) > 0;
  });
};

export const getAllowedModelsForClassification = ({
  startupConfig,
  dataClassification,
  provider,
  modelsByProvider,
}: {
  startupConfig?: StartupClassificationConfig | null;
  dataClassification?: ClassificationValue;
  provider?: string | null;
  modelsByProvider?: ModelsByProvider | null;
}) => {
  if (!provider) {
    return [];
  }

  const providerModels = modelsByProvider?.[provider] ?? [];
  const classification = normalizeClassification(dataClassification);
  const policy = getClassificationPolicyConfig(startupConfig, classification);
  if (!policy.enabled) {
    return [];
  }

  if (classification === 'unclassified' && !hasExplicitProviderModelPolicy(policy, provider)) {
    return providerModels;
  }

  const allowedModels = policy.allowedModels?.[provider] ?? [];
  return providerModels.filter((model) => allowedModels.includes(model));
};

export const normalizeAgentModelSelectionForClassification = ({
  startupConfig,
  dataClassification,
  providers,
  modelsByProvider,
  provider,
  model,
}: {
  startupConfig?: StartupClassificationConfig | null;
  dataClassification?: ClassificationValue;
  providers?: ProviderValue[] | null;
  modelsByProvider?: ModelsByProvider | null;
  provider?: ProviderValue;
  model?: string | null;
}) => {
  const availableProviders = getAllowedProvidersForClassification({
    startupConfig,
    dataClassification,
    providers,
  });
  const currentProvider = getProviderValue(provider);
  const nextProvider = availableProviders.includes(currentProvider)
    ? currentProvider
    : (availableProviders[0] ?? '');
  const availableModels = getAllowedModelsForClassification({
    startupConfig,
    dataClassification,
    provider: nextProvider,
    modelsByProvider,
  });
  const nextModel =
    typeof model === 'string' && availableModels.includes(model)
      ? model
      : (availableModels[0] ?? '');

  return {
    provider: nextProvider,
    model: nextModel,
  };
};

export const isProtectedBEndpointSelectionAllowed = ({
  startupConfig,
  endpoint,
  model,
  agent,
}: {
  startupConfig?: StartupClassificationConfig | null;
  endpoint?: string | null;
  model?: string | null;
  agent?: Partial<Agent> | null;
}) => {
  if (agent) {
    return isAgentAllowedForClassification({
      startupConfig,
      dataClassification: 'protected_b',
      agent,
    });
  }

  return isAllowedProtectedBModel(startupConfig, endpoint, model);
};

export const isProtectedBOnlyTool = (
  startupConfig: StartupClassificationConfig | null | undefined,
  toolId: string | null | undefined,
) => {
  if (!toolId) {
    return false;
  }

  const protectedBPolicy = getClassificationPolicyConfig(startupConfig, 'protected_b');
  const unclassifiedPolicy = getClassificationPolicyConfig(startupConfig, 'unclassified');

  return (
    protectedBPolicy.allowedTools?.includes(toolId) === true &&
    unclassifiedPolicy.allowedTools?.includes(toolId) !== true
  );
};

export const isToolAllowedForClassification = ({
  startupConfig,
  dataClassification,
  toolId,
}: {
  startupConfig?: StartupClassificationConfig | null;
  dataClassification?: ClassificationValue;
  toolId?: string | null;
}) => {
  if (!toolId) {
    return false;
  }
  const classification = normalizeClassification(dataClassification);
  const policy = getClassificationPolicyConfig(startupConfig, classification);
  if (!policy.enabled) {
    return false;
  }

  if (classificationExemptToolIds.has(toolId)) {
    return true;
  }

  if (toolId.includes(actionDelimiter)) {
    return policy.allowActions === true;
  }

  return policy.allowedTools?.includes(toolId) === true;
};

export const filterToolsForClassification = ({
  startupConfig,
  dataClassification,
  tools,
}: {
  startupConfig?: StartupClassificationConfig | null;
  dataClassification?: ClassificationValue;
  tools?: string[] | null;
}) =>
  (tools ?? []).filter((toolId) =>
    isToolAllowedForClassification({
      startupConfig,
      dataClassification,
      toolId,
    }),
  );

export const normalizeAgentToolStateForClassification = ({
  startupConfig,
  dataClassification,
  tools,
  executeCode,
  fileSearch,
  webSearch,
}: {
  startupConfig?: StartupClassificationConfig | null;
  dataClassification?: ClassificationValue;
  tools?: string[] | null;
  executeCode?: boolean | null;
  fileSearch?: boolean | null;
  webSearch?: boolean | null;
}) => ({
  tools: filterToolsForClassification({
    startupConfig,
    dataClassification,
    tools,
  }),
  executeCode:
    executeCode === true &&
    isToolAllowedForClassification({
      startupConfig,
      dataClassification,
      toolId: 'execute_code',
    }),
  fileSearch:
    fileSearch === true &&
    isToolAllowedForClassification({
      startupConfig,
      dataClassification,
      toolId: 'file_search',
    }),
  webSearch:
    webSearch === true &&
    isToolAllowedForClassification({
      startupConfig,
      dataClassification,
      toolId: 'web_search',
    }),
});

export const isProtectedBKnowledgeBase = (knowledgeBase?: Partial<KnowledgeBase> | null) =>
  knowledgeBase?.dataClassification === 'protected_b';

export const shouldShowKnowledgeBaseForClassification = ({
  dataClassification,
  knowledgeBase,
}: {
  dataClassification?: ClassificationValue;
  knowledgeBase?: Partial<KnowledgeBase> | null;
}) =>
  isProtectedBClassification(dataClassification)
    ? isProtectedBKnowledgeBase(knowledgeBase)
    : !isProtectedBKnowledgeBase(knowledgeBase);

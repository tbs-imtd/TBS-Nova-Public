import { AgentCapabilities, mergeFileConfig } from 'librechat-data-provider';
import type { TAgentsEndpoint, TFileConfig, TStartupConfig } from 'librechat-data-provider';
import type { LearningCapability, LearningClassification } from '~/content/learning';

export type LearningCapabilityState = 'available' | 'conditional' | 'unavailable';

export type LearningCapabilityStatus = {
  capability: LearningCapability;
  state: LearningCapabilityState;
  classificationStates?: LearningClassificationCapabilityStates;
};

export type LearningClassificationCapabilityStates = Record<
  LearningClassification,
  LearningCapabilityState
>;

type ClassificationRestrictedCapability = 'web-search' | 'deep-research' | 'source-analysis';

const classificationRestrictedCapabilities = new Set<LearningCapability>([
  'web-search',
  'deep-research',
  'source-analysis',
]);

const isClassificationRestrictedCapability = (
  capability: LearningCapability,
): capability is ClassificationRestrictedCapability =>
  classificationRestrictedCapabilities.has(capability);

export type LearningClassificationToolMatrix = Record<
  ClassificationRestrictedCapability,
  LearningClassificationCapabilityStates
>;

type CapabilityContext = {
  startupConfig?: TStartupConfig;
  agentsConfig?: TAgentsEndpoint | null;
  fileConfig?: TFileConfig;
  protectedBEnabled: boolean;
  permissions?: {
    agentsUse?: boolean;
    agentsCreate?: boolean;
    skillsUse?: boolean;
    memoriesUse?: boolean;
    memoriesRead?: boolean;
    webSearchUse?: boolean;
    runCodeUse?: boolean;
    knowledgeBasesUse?: boolean;
  };
};

const resolveBoolean = (value: boolean | undefined): LearningCapabilityState => {
  if (value === true) {
    return 'available';
  }
  if (value === false) {
    return 'unavailable';
  }
  return 'conditional';
};

const resolveInterfaceSetting = (
  value: boolean | { use?: boolean } | undefined,
): LearningCapabilityState => {
  if (typeof value === 'boolean') {
    return resolveBoolean(value);
  }
  return resolveBoolean(value?.use);
};

const resolveBackendCapability = (
  backendEnabled: boolean | undefined,
  interfaceEnabled: boolean | undefined,
): LearningCapabilityState => {
  if (backendEnabled === false || interfaceEnabled === false) {
    return 'unavailable';
  }
  if (backendEnabled === true) {
    return 'available';
  }
  return 'conditional';
};

const resolvePermission = (
  state: LearningCapabilityState,
  permission: boolean | undefined,
): LearningCapabilityState => {
  if (state === 'unavailable' || permission === false) {
    return 'unavailable';
  }
  if (state === 'available' && permission === true) {
    return 'available';
  }
  return 'conditional';
};

const requireAdditionalContext = (state: LearningCapabilityState): LearningCapabilityState =>
  state === 'available' ? 'conditional' : state;

const resolveFilesCapability = (fileConfig: TFileConfig | undefined): LearningCapabilityState => {
  if (fileConfig === undefined) {
    return 'conditional';
  }

  const endpointStates = Object.values(mergeFileConfig(fileConfig).endpoints).map(
    (endpoint) =>
      endpoint.disabled !== true &&
      (endpoint.fileLimit ?? 0) > 0 &&
      (endpoint.fileSizeLimit ?? 0) > 0 &&
      (endpoint.totalSizeLimit ?? 0) > 0 &&
      (endpoint.supportedMimeTypes?.length ?? 0) > 0,
  );
  if (endpointStates.every(Boolean)) {
    return 'available';
  }
  return endpointStates.some(Boolean) ? 'conditional' : 'unavailable';
};

const combinePermissions = (permissions: (boolean | undefined)[]): boolean | undefined => {
  if (permissions.some((permission) => permission === false)) {
    return false;
  }
  if (permissions.every((permission) => permission === true)) {
    return true;
  }
  return undefined;
};

const resolveAgentFeature = (
  interfaceState: LearningCapabilityState,
  agentsAvailable: boolean,
  permission: boolean | undefined,
): LearningCapabilityState => {
  if (interfaceState === 'unavailable') {
    return 'unavailable';
  }
  return resolvePermission(agentsAvailable ? 'available' : 'conditional', permission);
};

const resolveAgentCapability = (
  agentsConfig: TAgentsEndpoint | null | undefined,
  capability: AgentCapabilities,
  interfaceState: LearningCapabilityState,
  permission: boolean | undefined,
): LearningCapabilityState => {
  if (interfaceState === 'unavailable') {
    return 'unavailable';
  }
  if (agentsConfig == null) {
    return resolvePermission('conditional', permission);
  }
  const state = hasAgentCapability(agentsConfig, capability) ? 'available' : 'unavailable';
  return resolvePermission(state, permission);
};

const hasAgentCapability = (
  agentsConfig: TAgentsEndpoint | null | undefined,
  capability: AgentCapabilities,
) => agentsConfig?.capabilities?.includes(capability) ?? false;

const resolveClassificationToolMatrix = ({
  startupConfig,
  agentsConfig,
  protectedBEnabled,
  permissions,
}: CapabilityContext): LearningClassificationToolMatrix => {
  const interfaceConfig = startupConfig?.interface;
  const webSearchState = resolveAgentCapability(
    agentsConfig,
    AgentCapabilities.web_search,
    resolveBoolean(interfaceConfig?.webSearch),
    permissions?.webSearchUse,
  );
  const deepResearchState = resolveBackendCapability(
    startupConfig?.deepResearch?.enabled,
    interfaceConfig?.deepResearch,
  );
  const sourceAnalysisState =
    protectedBEnabled && startupConfig?.protectedBResearch?.enabled === true
      ? 'conditional'
      : 'unavailable';

  return {
    'web-search': {
      unclassified: requireAdditionalContext(webSearchState),
      'protected-b': 'unavailable',
    },
    'deep-research': {
      unclassified: requireAdditionalContext(deepResearchState),
      'protected-b': 'unavailable',
    },
    'source-analysis': {
      unclassified: 'unavailable',
      'protected-b': sourceAnalysisState,
    },
  };
};

export const resolveLearningCapabilityStatuses = ({
  startupConfig,
  agentsConfig,
  fileConfig,
  protectedBEnabled,
  permissions,
}: CapabilityContext): LearningCapabilityStatus[] => {
  const interfaceConfig = startupConfig?.interface;
  const agentsAvailable = agentsConfig != null;
  const agentsInterfaceState = resolveInterfaceSetting(interfaceConfig?.agents);
  const skillsInterfaceState = resolveInterfaceSetting(interfaceConfig?.skills);
  let codeInterpreterEnabled: boolean | undefined;
  if (startupConfig?.codeInterpreter?.enabled === false) {
    codeInterpreterEnabled = false;
  } else if (
    startupConfig?.codeInterpreter?.enabled === true ||
    hasAgentCapability(agentsConfig, AgentCapabilities.execute_code)
  ) {
    codeInterpreterEnabled = true;
  }
  const classificationEnabled =
    protectedBEnabled ||
    startupConfig?.classificationPolicies?.protected_b.enabled === true ||
    startupConfig?.classificationPolicies?.unclassified.enabled === true;
  const classificationState =
    startupConfig?.classificationPolicies || protectedBEnabled
      ? resolveBoolean(classificationEnabled)
      : 'conditional';
  const agentBuilderInterfaceState =
    agentsConfig?.disableBuilder === true ? 'unavailable' : agentsInterfaceState;
  const agentBuilderPermission = combinePermissions([
    permissions?.agentsUse,
    permissions?.agentsCreate,
  ]);
  const memoryPermission = combinePermissions([
    permissions?.memoriesUse,
    permissions?.memoriesRead,
  ]);
  const classificationToolMatrix = resolveClassificationToolMatrix({
    startupConfig,
    agentsConfig,
    protectedBEnabled,
    permissions,
  });
  const artifactsState = requireAdditionalContext(
    resolveAgentCapability(
      agentsConfig,
      AgentCapabilities.artifacts,
      agentsInterfaceState,
      permissions?.agentsUse,
    ),
  );

  const states: Record<LearningCapability, LearningCapabilityState> = {
    chat: 'available',
    work: 'available',
    classification: classificationState,
    'protected-b': protectedBEnabled ? 'available' : 'unavailable',
    files: resolveFilesCapability(fileConfig),
    'knowledge-bases': resolvePermission(
      resolveBoolean(interfaceConfig?.knowledgeBases),
      permissions?.knowledgeBasesUse,
    ),
    memory: resolvePermission(resolveBoolean(interfaceConfig?.memories), memoryPermission),
    'reasoning-effort': 'conditional',
    'web-search': classificationToolMatrix['web-search'].unclassified,
    'deep-research': classificationToolMatrix['deep-research'].unclassified,
    'source-analysis': classificationToolMatrix['source-analysis']['protected-b'],
    agents: resolveAgentFeature(agentsInterfaceState, agentsAvailable, permissions?.agentsUse),
    'agent-builder': resolveAgentFeature(
      agentBuilderInterfaceState,
      agentsAvailable,
      agentBuilderPermission,
    ),
    skills: resolveAgentCapability(
      agentsConfig,
      AgentCapabilities.skills,
      skillsInterfaceState,
      permissions?.skillsUse,
    ),
    subagents: resolveAgentCapability(
      agentsConfig,
      AgentCapabilities.subagents,
      agentsInterfaceState,
      permissions?.agentsUse,
    ),
    'code-interpreter': resolvePermission(
      resolveBackendCapability(codeInterpreterEnabled, interfaceConfig?.runCode),
      permissions?.runCodeUse,
    ),
    artifacts: artifactsState,
    'bilingual-output': 'available',
    accessibility: 'available',
    'human-review': 'available',
  };

  return Object.entries(states).map(([capability, state]) => {
    const typedCapability = capability as LearningCapability;
    const classificationStates = isClassificationRestrictedCapability(typedCapability)
      ? classificationToolMatrix[typedCapability]
      : undefined;
    return {
      capability: typedCapability,
      state,
      ...(classificationStates ? { classificationStates } : {}),
    };
  });
};

export const getCapabilityState = (
  statuses: LearningCapabilityStatus[],
  capability: LearningCapability,
): LearningCapabilityState =>
  statuses.find((status) => status.capability === capability)?.state ?? 'conditional';

export const getClassificationCapabilityState = (
  statuses: LearningCapabilityStatus[],
  capability: LearningCapability,
  classification: LearningClassification,
): LearningCapabilityState => {
  const status = statuses.find((item) => item.capability === capability);
  return status?.classificationStates?.[classification] ?? status?.state ?? 'conditional';
};

export const getExperienceAvailability = (
  statuses: LearningCapabilityStatus[],
  capabilities: LearningCapability[],
): LearningCapabilityState => {
  if (
    capabilities.some((capability) => getCapabilityState(statuses, capability) === 'unavailable')
  ) {
    return 'unavailable';
  }
  if (
    capabilities.some((capability) => getCapabilityState(statuses, capability) === 'conditional')
  ) {
    return 'conditional';
  }
  return 'available';
};

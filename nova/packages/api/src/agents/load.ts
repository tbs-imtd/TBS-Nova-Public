import { logger } from '@librechat/data-schemas';
import {
  Tools,
  Constants,
  InteractionMode,
  DataClassification,
  isAgentsEndpoint,
  isEphemeralAgentId,
  encodeEphemeralAgentId,
} from 'librechat-data-provider';
import type {
  AgentModelParameters,
  TEphemeralAgent,
  TModelSpec,
  Agent,
} from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import { requiresEphemeralUserConnection } from '~/mcp/utils';
import { getCustomEndpointConfig } from '~/app/config';
import { isWebSearchEnabled } from './webSearch';

const { mcp_all, mcp_delimiter } = Constants;
type ModelParametersWithPromptPrefix = AgentModelParameters & { promptPrefix?: string | null };

export interface LoadAgentDeps {
  getAgent: (searchParameter: { id: string }) => Promise<Agent | null>;
  getMCPServerTools: (
    userId: string,
    serverName: string,
  ) => Promise<Record<string, unknown> | null>;
}

export interface LoadAgentParams {
  req: {
    user?: { id?: string };
    config?: AppConfig;
    body?: {
      promptPrefix?: string;
      ephemeralAgent?: TEphemeralAgent;
      classification?: DataClassification;
      dataClassification?: DataClassification;
      interactionMode?: InteractionMode;
    };
  };
  spec?: string;
  agent_id: string;
  endpoint: string;
  model_parameters?: AgentModelParameters & { model?: string };
}

export function isProtectedBAgentRequest(
  body: LoadAgentParams['req']['body'],
  agent?: Pick<Agent, 'dataClassification'> | null,
): boolean {
  return (
    body?.dataClassification === DataClassification.protected_b ||
    body?.classification === DataClassification.protected_b ||
    agent?.dataClassification === DataClassification.protected_b
  );
}

export function applyAgentInteractionModeCapabilities(
  agent: Agent,
  body: LoadAgentParams['req']['body'],
): Agent {
  const isChatRequest = body?.interactionMode === InteractionMode.chat;
  const isProtectedBNonWorkRequest =
    isProtectedBAgentRequest(body, agent) && body?.interactionMode !== InteractionMode.work;

  if (!isChatRequest && !isProtectedBNonWorkRequest) {
    return agent;
  }

  const { artifacts: _artifacts, ...safeAgent } = agent;
  return {
    ...safeAgent,
    tools: (agent.tools ?? []).filter((tool) => tool !== Tools.execute_code),
  } as Agent;
}

async function loadSelectedMCPTools(
  req: LoadAgentParams['req'],
  deps: LoadAgentDeps,
  serverNames?: readonly string[],
): Promise<string[]> {
  const tools: string[] = [];
  const userId = req.user?.id ?? '';

  for (const mcpServer of new Set(serverNames)) {
    const overlayConfig = req.config?.mcpConfig?.[mcpServer];
    const serverTools =
      overlayConfig && requiresEphemeralUserConnection(overlayConfig)
        ? null
        : await deps.getMCPServerTools(userId, mcpServer);
    if (!serverTools) {
      tools.push(`${mcp_all}${mcp_delimiter}${mcpServer}`);
      continue;
    }
    tools.push(...Object.keys(serverTools));
  }

  return tools;
}

/**
 * Load an ephemeral agent based on the request parameters.
 */
export async function loadEphemeralAgent(
  { req, spec, endpoint, model_parameters: _m }: Omit<LoadAgentParams, 'agent_id'>,
  deps: LoadAgentDeps,
): Promise<Agent | null> {
  const { model, ...model_parameters } = _m ?? ({} as unknown as AgentModelParameters);
  const modelSpecs = req.config?.modelSpecs as { list?: TModelSpec[] } | undefined;
  let modelSpec: TModelSpec | null = null;
  if (spec != null && spec !== '') {
    modelSpec = modelSpecs?.list?.find((s) => s.name === spec) ?? null;
  }
  const ephemeralAgent: TEphemeralAgent | undefined = req.body?.ephemeralAgent;
  const mcpServers = new Set<string>(ephemeralAgent?.mcp);
  if (modelSpec?.mcpServers) {
    for (const mcpServer of modelSpec.mcpServers) {
      mcpServers.add(mcpServer);
    }
  }
  const tools: string[] = [];
  if ((ephemeralAgent?.execute_code ?? modelSpec?.executeCode) === true) {
    tools.push(Tools.execute_code);
  }
  if ((ephemeralAgent?.file_search ?? modelSpec?.fileSearch) === true) {
    tools.push(Tools.file_search);
  }
  const webSearchEnabled =
    ephemeralAgent?.web_search !== undefined
      ? isWebSearchEnabled(ephemeralAgent.web_search)
      : modelSpec?.webSearch === true;
  if (webSearchEnabled) {
    tools.push(Tools.web_search);
  }

  tools.push(...(await loadSelectedMCPTools(req, deps, [...mcpServers])));

  const requestPromptPrefix = req.body?.promptPrefix;
  const { promptPrefix: modelPromptPrefix, ...safeModelParameters } =
    model_parameters as ModelParametersWithPromptPrefix;
  const instructions =
    typeof modelPromptPrefix === 'string' ? modelPromptPrefix : requestPromptPrefix;

  // Get endpoint config for modelDisplayLabel fallback
  const appConfig = req.config;
  const endpoints = appConfig?.endpoints;
  let endpointConfig = endpoints?.[endpoint as keyof typeof endpoints];
  if (!isAgentsEndpoint(endpoint) && !endpointConfig) {
    try {
      endpointConfig = getCustomEndpointConfig({ endpoint, appConfig });
    } catch (err) {
      logger.error('[loadEphemeralAgent] Error getting custom endpoint config', err);
    }
  }

  // For ephemeral agents, use modelLabel if provided, then model spec's label,
  // then modelDisplayLabel from endpoint config, otherwise empty string to show model name
  const sender =
    (model_parameters as AgentModelParameters & { modelLabel?: string })?.modelLabel ??
    modelSpec?.label ??
    (endpointConfig as { modelDisplayLabel?: string } | undefined)?.modelDisplayLabel ??
    '';

  // Encode ephemeral agent ID with endpoint, model, and computed sender for display
  const ephemeralId = encodeEphemeralAgentId({
    endpoint,
    model: model as string,
    sender: sender as string,
  });

  const result: Partial<Agent> = {
    id: ephemeralId,
    instructions,
    provider: endpoint,
    model_parameters: safeModelParameters as AgentModelParameters,
    model,
    tools,
    dataClassification: isProtectedBAgentRequest(req.body)
      ? DataClassification.protected_b
      : DataClassification.unclassified,
  };

  if (ephemeralAgent?.artifacts) {
    result.artifacts = ephemeralAgent.artifacts;
  }
  if (modelSpec?.subagents) {
    result.subagents = modelSpec.subagents;
  }
  if (modelSpec && Object.prototype.hasOwnProperty.call(modelSpec, 'skills')) {
    if (modelSpec.skills === true) {
      result.skills_enabled = true;
    } else if (modelSpec.skills === false) {
      result.skills_enabled = false;
      result.skills = [];
    } else if (Array.isArray(modelSpec.skills)) {
      result.skills_enabled = true;
      result.skills = [];
    }
  }
  return applyAgentInteractionModeCapabilities(result as Agent, req.body);
}

/**
 * Load an agent based on the provided ID.
 * For ephemeral agents, builds a synthetic agent from request parameters.
 * For persistent agents, fetches from the database.
 */
export async function loadAgent(
  params: LoadAgentParams,
  deps: LoadAgentDeps,
): Promise<Agent | null> {
  const { req, spec, agent_id, endpoint, model_parameters } = params;
  if (!agent_id) {
    return null;
  }
  if (isEphemeralAgentId(agent_id)) {
    return loadEphemeralAgent({ req, spec, endpoint, model_parameters }, deps);
  }
  const agent = await deps.getAgent({ id: agent_id });

  if (!agent) {
    return null;
  }

  const selectedMCPTools = await loadSelectedMCPTools(req, deps, req.body?.ephemeralAgent?.mcp);
  const agentWithRequestTools = selectedMCPTools.length
    ? { ...agent, tools: [...new Set([...(agent.tools ?? []), ...selectedMCPTools])] }
    : agent;

  // Set version count from versions array length
  const agentWithVersion = agentWithRequestTools as Agent & {
    versions?: unknown[];
    version?: number;
  };
  agentWithVersion.version = agentWithVersion.versions ? agentWithVersion.versions.length : 0;
  return applyAgentInteractionModeCapabilities(agentWithVersion, req.body);
}

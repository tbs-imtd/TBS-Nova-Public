import {
  isAgentsEndpoint,
  isEphemeralAgentId,
  getModelVisionSupport,
} from 'librechat-data-provider';
import type { Agent, TConversation, TStartupConfig } from 'librechat-data-provider';
import { getProtectedBDefaultAgentId } from './protectedB';
import { getModelSpec } from './endpoints';

/**
 * Image-input support of the model a conversation will run, from the server-derived catalogue
 * map. `undefined` when unknown (no catalogue, or the agent is not loaded yet): the client then
 * leaves the decision to the chat route, which always enforces it.
 */
export function resolveConversationVisionSupport({
  startupConfig,
  conversation,
  agent,
}: {
  startupConfig?: TStartupConfig | null;
  conversation?: Pick<TConversation, 'endpoint' | 'model' | 'spec' | 'agent_id'> | null;
  agent?: Pick<Agent, 'provider' | 'model'> | null;
}): boolean | undefined {
  const modelVision = startupConfig?.modelVision;
  if (!modelVision || !conversation) {
    return undefined;
  }

  const spec = getModelSpec({ specName: conversation.spec, startupConfig });
  const endpoint = spec?.preset?.endpoint ?? conversation.endpoint;
  const agentId = conversation.agent_id ?? spec?.preset?.agent_id;
  if (isAgentsEndpoint(endpoint) && agentId && !isEphemeralAgentId(agentId)) {
    // The server replaces the Protected B default agent's model with its policy assignment.
    if (
      agentId === getProtectedBDefaultAgentId(startupConfig) &&
      modelVision.protectedBDefaultAgent != null
    ) {
      return modelVision.protectedBDefaultAgent;
    }
    return getModelVisionSupport(modelVision.models, agent?.provider, agent?.model);
  }

  return getModelVisionSupport(
    modelVision.models,
    endpoint,
    spec?.preset?.model ?? conversation.model,
  );
}

export type ModelImageInputSupport = {
  supportsVision: boolean | undefined;
  resendsHistory: boolean;
};

type ImageInputConversation = Pick<
  TConversation,
  'endpoint' | 'model' | 'spec' | 'agent_id' | 'resendFiles'
>;

/** Match the server: stored agents use their own attachment parameters. */
export function resolveConversationImageInputSupport({
  startupConfig,
  conversation,
  agent,
}: {
  startupConfig?: TStartupConfig | null;
  conversation?: ImageInputConversation | null;
  agent?:
    | (Pick<Agent, 'provider' | 'model'> & { model_parameters?: { resendFiles?: boolean } | null })
    | null;
}): ModelImageInputSupport {
  const spec = getModelSpec({
    specName: conversation?.spec,
    startupConfig: startupConfig ?? undefined,
  });
  const endpoint = spec?.preset?.endpoint ?? conversation?.endpoint;
  const agentId = conversation?.agent_id ?? spec?.preset?.agent_id;
  const storedAgent = isAgentsEndpoint(endpoint) && agentId && !isEphemeralAgentId(agentId);
  return {
    supportsVision: resolveConversationVisionSupport({ startupConfig, conversation, agent }),
    resendsHistory:
      conversation != null &&
      (storedAgent
        ? agent?.model_parameters?.resendFiles !== false
        : conversation.resendFiles !== false),
  };
}

/** Every model sharing the conversation must support the images it resends. */
export function isImageHistoryUnsupported(
  ...models: (ModelImageInputSupport | null | undefined)[]
): boolean {
  return models.some((model) => model?.supportsVision === false && model.resendsHistory);
}

import { useMemo } from 'react';
import { isAgentsEndpoint, isEphemeralAgentId } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import type { ModelImageInputSupport } from '~/utils/modelVision';
import { resolveConversationImageInputSupport } from '~/utils/modelVision';
import { useGetAgentByIdQuery, useGetStartupConfig } from '~/data-provider';
import { useAgentsMapContext } from '~/Providers/AgentsMapContext';

/** Image input and history handling for the effective model or stored agent. */
export function useModelImageInputSupport(
  conversation?: Pick<
    TConversation,
    'endpoint' | 'model' | 'spec' | 'agent_id' | 'resendFiles'
  > | null,
): ModelImageInputSupport {
  const { data: startupConfig } = useGetStartupConfig();
  const agentsMap = useAgentsMapContext();
  const agentId = conversation?.agent_id;
  const mappedAgent = agentId ? agentsMap?.[agentId] : undefined;
  const needsAgent =
    startupConfig?.modelVision != null &&
    isAgentsEndpoint(conversation?.endpoint) &&
    !!agentId &&
    !isEphemeralAgentId(agentId) &&
    // List projections omit history settings; fetch the safe VIEW details when needed.
    !(
      mappedAgent?.provider &&
      mappedAgent.model &&
      typeof mappedAgent.model_parameters?.resendFiles === 'boolean'
    );
  const { data: fetchedAgent } = useGetAgentByIdQuery(agentId, { enabled: needsAgent });
  const agent = fetchedAgent ?? mappedAgent;

  return useMemo(
    () => resolveConversationImageInputSupport({ startupConfig, conversation, agent }),
    [agent, conversation, startupConfig],
  );
}

/** Uploads check new images regardless of whether history is resent. */
export default function useModelVisionSupport(
  conversation?: Pick<
    TConversation,
    'endpoint' | 'model' | 'spec' | 'agent_id' | 'resendFiles'
  > | null,
): boolean | undefined {
  return useModelImageInputSupport(conversation).supportsVision;
}

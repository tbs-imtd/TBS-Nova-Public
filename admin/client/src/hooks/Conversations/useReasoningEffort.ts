import { useMemo } from 'react';
import {
  EModelEndpoint,
  isEphemeralAgentId,
  parseEphemeralAgentId,
  ReasoningEffort,
  resolveReasoningState,
} from 'librechat-data-provider';
import type { TConversation, TReasoningAgentContext } from 'librechat-data-provider';
import { useGetAgentByIdQuery, useGetEndpointsQuery } from '~/data-provider';
import { useAgentsMapContext } from '~/Providers';

const isReasoningEffort = (value?: string | null): value is ReasoningEffort =>
  typeof value === 'string' && Object.values(ReasoningEffort).includes(value as ReasoningEffort);

export default function useReasoningEffort(conversation: TConversation | null) {
  const { data: endpointsConfig } = useGetEndpointsQuery();
  const agentsMap = useAgentsMapContext();
  const selectedAgentId = conversation?.agent_id ?? '';
  const agentFromMap = selectedAgentId ? agentsMap?.[selectedAgentId] : undefined;
  const isRealAgent =
    conversation?.endpoint === EModelEndpoint.agents &&
    !!selectedAgentId &&
    !isEphemeralAgentId(selectedAgentId);

  const { data: fetchedAgent } = useGetAgentByIdQuery(selectedAgentId, {
    enabled: isRealAgent && agentFromMap == null,
  });

  const agentContext = useMemo((): TReasoningAgentContext | null => {
    if (conversation?.endpoint !== EModelEndpoint.agents) {
      return null;
    }

    if (selectedAgentId && isEphemeralAgentId(selectedAgentId)) {
      const parsedAgent = parseEphemeralAgentId(selectedAgentId);
      return {
        provider: parsedAgent?.endpoint ?? null,
        model: parsedAgent?.model ?? null,
      };
    }

    const agent = fetchedAgent ?? agentFromMap;
    if (!agent) {
      return null;
    }
    let configuredReasoningEffort: ReasoningEffort | null = null;
    if (isReasoningEffort(agent.reasoning_effort)) {
      configuredReasoningEffort = agent.reasoning_effort;
    } else if (isReasoningEffort(agent.model_parameters?.reasoning_effort)) {
      configuredReasoningEffort = agent.model_parameters.reasoning_effort;
    }

    return {
      provider: agent.provider ?? (agent.endpoint as string | null | undefined) ?? null,
      model: (agent.model_parameters?.model as string | null | undefined) ?? agent.model ?? null,
      hasConfiguredReasoningEffort: configuredReasoningEffort != null,
      configuredReasoningEffort,
      allowReasoningEffortOverride: agent.allow_reasoning_effort_override !== false,
    };
  }, [agentFromMap, conversation?.endpoint, fetchedAgent, selectedAgentId]);

  return useMemo(
    () =>
      resolveReasoningState({
        conversation,
        endpointsConfig,
        agentContext,
      }),
    [agentContext, conversation, endpointsConfig],
  );
}

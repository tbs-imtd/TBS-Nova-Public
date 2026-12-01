import type { TAgentsMap } from 'librechat-data-provider';
import { isEphemeralAgent } from '~/common';

export function resolveAgentSkillIds(
  agentId: string | null | undefined,
  agentsMap: TAgentsMap | undefined,
): string[] | undefined {
  if (!agentId || isEphemeralAgent(agentId)) {
    return undefined;
  }
  if (!agentsMap) {
    return [];
  }
  const agent = agentsMap[agentId];
  if (!agent || agent.skills_enabled !== true) {
    return [];
  }
  return Array.isArray(agent.skills) && agent.skills.length > 0 ? agent.skills : undefined;
}

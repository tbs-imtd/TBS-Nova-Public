import type { Agent, AgentGovernanceStatus } from './types/assistants';

const inactiveAgentGovernanceStatuses = new Set<AgentGovernanceStatus>([
  'archived',
  'disabled',
  'deleted',
]);

export function isAgentRuntimeActive(agent: Pick<Agent, 'governance'> | null | undefined): boolean {
  if (agent == null) {
    return false;
  }
  const status = agent.governance?.status;
  return status == null || !inactiveAgentGovernanceStatuses.has(status);
}

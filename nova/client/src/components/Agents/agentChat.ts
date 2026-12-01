import type t from 'librechat-data-provider';

export const getAgentChatPath = (agentId: string) =>
  `/c/new?${new URLSearchParams({ agent_id: agentId }).toString()}`;

export const getAgentChatUrl = (agentId: string, origin = window.location.origin) =>
  new URL(getAgentChatPath(agentId), origin).toString();

export const launchAgentChat = ({
  agent,
  navigate,
}: {
  agent: Pick<t.Agent, 'id'> & t.Agent;
  navigate: (path: string) => void;
}) => {
  navigate(getAgentChatPath(agent.id));
};

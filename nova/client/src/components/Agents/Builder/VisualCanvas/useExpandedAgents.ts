import { useMemo, useRef } from 'react';
import { useQueries } from '@tanstack/react-query';
import { QueryKeys, dataService } from 'librechat-data-provider';
import type { Agent } from 'librechat-data-provider';
import type { AgentFrame } from './useCanvasGraph';

interface UseExpandedAgentsResult {
  /** Canvas frames for every child agent whose config has loaded. */
  childFrames: Map<string, AgentFrame>;
  /** Ids still in flight, rendered as a spinner on the node. */
  loadingAgentIds: Set<string>;
  /** Ids whose fetch failed — typically a permission change since the list loaded. */
  failedAgentIds: Set<string>;
}

/**
 * Loads the full configuration of expanded child agents.
 *
 * Uses the same query key as `useGetExpandedAgentByIdQuery` so the cache is
 * shared with the rest of the builder. The endpoint requires EDIT permission
 * (`api/server/routes/agents/v1.js`), which is why the canvas only offers an
 * expand affordance for agents the user can edit.
 */
export default function useExpandedAgents(
  expandedAgentIds: Set<string>,
  rootAgentId: string,
): UseExpandedAgentsResult {
  const agentIds = useMemo(
    () => Array.from(expandedAgentIds).filter((id) => id && id !== rootAgentId),
    [expandedAgentIds, rootAgentId],
  );

  const results = useQueries({
    queries: agentIds.map((agentId) => ({
      queryKey: [QueryKeys.agent, agentId, 'expanded'],
      queryFn: () => dataService.getExpandedAgentById({ agent_id: agentId }),
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: false,
      staleTime: 1000 * 30,
    })),
  });

  /**
   * `useQueries` returns a fresh array every render, so memoizing on it directly
   * would rebuild the graph — and rerun dagre — on every render. The signature
   * changes only when a query's status or payload actually changes.
   */
  const resultsRef = useRef(results);
  resultsRef.current = results;
  const signature = results
    .map((result, index) => `${agentIds[index]}:${result.status}:${result.dataUpdatedAt ?? 0}`)
    .join('|');

  return useMemo(() => {
    const childFrames = new Map<string, AgentFrame>();
    const loadingAgentIds = new Set<string>();
    const failedAgentIds = new Set<string>();

    resultsRef.current.forEach((result, index) => {
      const agentId = agentIds[index];

      if (!agentId) {
        return;
      }

      if (result.isLoading) {
        loadingAgentIds.add(agentId);
        return;
      }

      if (result.isError || !result.data) {
        failedAgentIds.add(agentId);
        return;
      }

      childFrames.set(agentId, toAgentFrame(agentId, result.data as Agent));
    });

    return { childFrames, loadingAgentIds, failedAgentIds };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentIds, signature]);
}

/** Projects a fetched agent document into the shape the canvas builder consumes. */
export function toAgentFrame(agentId: string, agent: Agent): AgentFrame {
  const tools = agent.tools ?? [];

  return {
    agentId,
    edges: agent.edges ?? [],
    chainAgentIds: agent.agent_ids ?? [],
    subagents: agent.subagents,
    skills: agent.skills,
    skillsEnabled: agent.skills_enabled,
    /**
     * `execute_code`, `web_search`, and `file_search` live inside `tools` on the
     * persisted document — the form splits them into booleans, but a fetched
     * child agent has not been through `normalizeAgentForm`.
     */
    tools: tools.filter((tool) => !CAPABILITY_TOOL_IDS.has(tool)),
    artifacts: agent.artifacts,
    executeCode: tools.includes('execute_code'),
    webSearch: tools.includes('web_search'),
    fileSearch: tools.includes('file_search'),
    knowledgeCount: countKnowledgeFiles(agent),
  };
}

const CAPABILITY_TOOL_IDS = new Set(['execute_code', 'web_search', 'file_search']);

function countKnowledgeFiles(agent: Agent): number {
  const resources = agent.tool_resources ?? {};
  const contextIds = resources.context?.file_ids?.length ?? 0;
  const ocrIds = resources.ocr?.file_ids?.length ?? 0;
  const fileSearchIds = resources.file_search?.file_ids?.length ?? 0;
  return contextIds + ocrIds + fileSearchIds;
}

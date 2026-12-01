import type { Edge } from '@xyflow/react';
import type { GraphEdge } from 'librechat-data-provider';

export const MAX_VISUAL_HANDOFFS = 10;
export const MAX_VISUAL_CHAIN_AGENTS = 10;

type VisualConnectionStatus = 'invalid' | 'duplicate' | 'max' | 'ok';

export function getEdgeToId(to: string | string[]): string {
  return Array.isArray(to) ? to[0] : to;
}

export function getEdgeFromId(from: string | string[]): string {
  return Array.isArray(from) ? from[0] : from;
}

export function getConnectedAgentIds(edges: GraphEdge[], currentAgentId: string): string[] {
  const ids = new Set<string>();
  for (const edge of edges) {
    const from = getEdgeFromId(edge.from);
    const to = getEdgeToId(edge.to);
    if (from === currentAgentId) {
      ids.add(to);
    } else if (to === currentAgentId) {
      ids.add(from);
    }
  }
  return Array.from(ids);
}

export function canToggleVisualEdgeToChain(edge: GraphEdge): boolean {
  if (Array.isArray(edge.from) || Array.isArray(edge.to)) {
    return false;
  }

  if ((edge.edgeType ?? 'handoff') !== 'handoff') {
    return false;
  }

  return !edge.description && !edge.prompt && !edge.promptKey && !edge.excludeResults;
}

export function getCurrentAgentHandoffCount(edges: GraphEdge[], currentAgentId: string): number {
  let count = 0;

  for (const edge of edges) {
    if (getEdgeFromId(edge.from) === currentAgentId) {
      count += 1;
    }
  }

  return count;
}

export function getCurrentAgentHandoffTargetIds(
  edges: GraphEdge[],
  currentAgentId: string,
  excludeEdgeIndex?: number,
): Set<string> {
  const targetIds = new Set<string>();

  for (let index = 0; index < edges.length; index += 1) {
    if (excludeEdgeIndex === index) {
      continue;
    }

    const edge = edges[index];
    if (getEdgeFromId(edge.from) === currentAgentId) {
      targetIds.add(getEdgeToId(edge.to));
    }
  }

  return targetIds;
}

export function removeItemAtIndex<T>(items: T[], index: number): T[] {
  return items.filter((_, itemIndex) => itemIndex !== index);
}

export function getVisualHandoffStatus({
  currentAgentId,
  edges,
  chainAgentIds,
  targetAgentId,
  excludeChainIndex,
  excludeEdgeIndex,
}: {
  currentAgentId: string;
  edges: GraphEdge[];
  chainAgentIds: string[];
  targetAgentId: string;
  excludeChainIndex?: number;
  excludeEdgeIndex?: number;
}): VisualConnectionStatus {
  if (!currentAgentId || !targetAgentId || targetAgentId === currentAgentId) {
    return 'invalid';
  }

  const remainingChainAgentIds =
    excludeChainIndex == null ? chainAgentIds : removeItemAtIndex(chainAgentIds, excludeChainIndex);

  if (remainingChainAgentIds.includes(targetAgentId)) {
    return 'duplicate';
  }

  const handoffTargetIds = getCurrentAgentHandoffTargetIds(edges, currentAgentId, excludeEdgeIndex);
  if (handoffTargetIds.has(targetAgentId)) {
    return 'duplicate';
  }

  const handoffCount = getCurrentAgentHandoffCount(edges, currentAgentId);
  if (excludeEdgeIndex == null && handoffCount >= MAX_VISUAL_HANDOFFS) {
    return 'max';
  }

  return 'ok';
}

export function getVisualChainStatus({
  currentAgentId,
  edges,
  chainAgentIds,
  targetAgentId,
  excludeEdgeIndex,
}: {
  currentAgentId: string;
  edges: GraphEdge[];
  chainAgentIds: string[];
  targetAgentId: string;
  excludeEdgeIndex?: number;
}): VisualConnectionStatus {
  if (!currentAgentId || !targetAgentId || targetAgentId === currentAgentId) {
    return 'invalid';
  }

  if (chainAgentIds.includes(targetAgentId)) {
    return 'duplicate';
  }

  if (getCurrentAgentHandoffTargetIds(edges, currentAgentId, excludeEdgeIndex).has(targetAgentId)) {
    return 'duplicate';
  }

  if (chainAgentIds.length >= MAX_VISUAL_CHAIN_AGENTS) {
    return 'max';
  }

  return 'ok';
}

export function graphEdgesToFlowEdges(edges: GraphEdge[], currentAgentId: string): Edge[] {
  return edges
    .filter((edge) => {
      const from = getEdgeFromId(edge.from);
      return from === currentAgentId;
    })
    .map((edge, idx) => {
      const from = getEdgeFromId(edge.from);
      const to = getEdgeToId(edge.to);
      return {
        id: `e-${from}-${to}-${idx}`,
        source: from,
        target: to,
        type: 'handoff',
        data: {
          edgeType: edge.edgeType ?? 'handoff',
          edgeIndex: idx,
          canToggleToChain: canToggleVisualEdgeToChain(edge),
        },
        animated: edge.edgeType === 'direct',
      };
    });
}

import { useMemo } from 'react';
import dagre from '@dagrejs/dagre';
import type { Node, Edge } from '@xyflow/react';
import type { Agent, GraphEdge, TAgentsMap } from 'librechat-data-provider';
import type { OptionWithIcon } from '~/common';
import {
  canToggleVisualEdgeToChain,
  getConnectedAgentIds,
  getEdgeFromId,
  getEdgeToId,
} from './canvasUtils';

const NODE_WIDTH = 200;
const NODE_HEIGHT = 80;

export interface AgentNodeData {
  [key: string]: unknown;
  agent: Agent | undefined;
  label: string;
  isCurrent: boolean;
  isChainMember?: boolean;
  connectionType?: 'chain' | 'handoff' | 'direct';
  edgeIndex?: number;
  chainIndex?: number;
  canToggleToChain?: boolean;
  onDeleteConnection?: (agentId: string) => void;
  onToggleConnectionType?: (agentId: string) => void;
  onAddChainAfter?: (agentId: string, nextAgentId: string) => void;
  chainAddOptions?: OptionWithIcon[];
}

export default function useAutoLayout(
  edges: GraphEdge[],
  chainAgentIds: string[],
  currentAgentId: string,
  agentsMap: TAgentsMap | undefined,
): { nodes: Node<AgentNodeData>[]; flowEdges: Edge[] } {
  return useMemo(() => {
    if (!agentsMap || !currentAgentId) {
      return { nodes: [], flowEdges: [] };
    }

    const handoffIds = getConnectedAgentIds(edges, currentAgentId);
    const chainIds = chainAgentIds.filter((id) => id !== currentAgentId);
    const allIds = new Set([currentAgentId, ...handoffIds, ...chainIds]);

    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: 'TB', nodesep: 80, ranksep: 120 });
    g.setDefaultEdgeLabel(() => ({}));

    for (const id of allIds) {
      g.setNode(id, { width: NODE_WIDTH, height: NODE_HEIGHT });
    }

    for (const edge of edges) {
      const from = getEdgeFromId(edge.from);
      const to = getEdgeToId(edge.to);
      if (from === currentAgentId && allIds.has(to)) {
        g.setEdge(from, to);
      }
    }

    for (let i = 0; i < chainIds.length; i++) {
      const from = i === 0 ? currentAgentId : chainIds[i - 1];
      g.setEdge(from, chainIds[i]);
    }

    dagre.layout(g);

    const nodes: Node<AgentNodeData>[] = Array.from(allIds).map((id) => {
      const pos = g.node(id);
      const agent = agentsMap[id];
      return {
        id,
        type: 'agent',
        position: { x: (pos?.x ?? 0) - NODE_WIDTH / 2, y: (pos?.y ?? 0) - NODE_HEIGHT / 2 },
        data: {
          agent,
          label: agent?.name ?? id,
          isCurrent: id === currentAgentId,
          isChainMember: chainIds.includes(id),
        },
      };
    });

    const flowEdges: Edge[] = [];

    edges.forEach((edge, idx) => {
      const from = getEdgeFromId(edge.from);
      const to = getEdgeToId(edge.to);
      if (from === currentAgentId && allIds.has(to)) {
        flowEdges.push({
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
        });
      }
    });

    chainIds.forEach((id, i) => {
      const from = i === 0 ? currentAgentId : chainIds[i - 1];
      flowEdges.push({
        id: `chain-${from}-${id}`,
        source: from,
        target: id,
        type: 'handoff',
        data: {
          edgeType: 'chain' as 'handoff' | 'direct',
          edgeIndex: -1,
          chainIndex: i,
          canToggleToChain: true,
        },
        animated: true,
      });
    });

    return { nodes, flowEdges };
  }, [edges, chainAgentIds, currentAgentId, agentsMap]);
}

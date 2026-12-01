import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Node } from '@xyflow/react';
import type { CanvasNode } from './types';
import type { CanvasViewState } from './canvasStorage';
import { readCanvasViewState, writeCanvasViewState } from './canvasStorage';

interface UseCanvasViewStateResult {
  /** Expanded child agents. Feeds the child-config fetch, so it must not depend on the graph. */
  expandedAgentIds: Set<string>;
  toggleExpanded: (agentId: string) => void;
  /** Records a drag so it survives graph rebuilds and page reloads. */
  onNodeDragStop: (event: unknown, node: Node) => void;
  /** Discards drag overrides and returns to the computed dagre layout. */
  resetLayout: () => void;
  hasManualLayout: boolean;
  /** Layers manual positions over the computed layout. */
  applyPositions: (nodes: CanvasNode[]) => CanvasNode[];
}

/**
 * Owns canvas view state: which children are expanded and any manually dragged
 * node positions, both persisted per agent.
 *
 * Kept deliberately free of graph data. Expansion state is an *input* to graph
 * construction (it decides which child agents to fetch), while positions are
 * applied to the *output* — mixing them into one hook would create a cycle.
 *
 * The previous implementation recomputed dagre on every graph change and pushed
 * the result straight into react-flow, so a drag was discarded the moment any
 * connection changed. Here dagre output is the base and drags are overrides.
 */
export default function useCanvasViewState(agentId: string): UseCanvasViewStateResult {
  const [view, setView] = useState<CanvasViewState>(() => readCanvasViewState(agentId));

  /** Re-read when switching to a different agent without remounting. */
  const loadedAgentIdRef = useRef(agentId);
  useEffect(() => {
    if (loadedAgentIdRef.current === agentId) {
      return;
    }

    loadedAgentIdRef.current = agentId;
    setView(readCanvasViewState(agentId));
  }, [agentId]);

  const commit = useCallback(
    (update: (current: CanvasViewState) => CanvasViewState) => {
      setView((current) => {
        const next = update(current);
        writeCanvasViewState(agentId, next);
        return next;
      });
    },
    [agentId],
  );

  const onNodeDragStop = useCallback(
    (_event: unknown, node: Node) => {
      /** Only agents are draggable; attachments follow the agent they belong to. */
      if (node.type !== 'agent') {
        return;
      }

      commit((current) => ({
        ...current,
        positions: { ...current.positions, [node.id]: { x: node.position.x, y: node.position.y } },
      }));
    },
    [commit],
  );

  const resetLayout = useCallback(() => {
    commit((current) => ({ ...current, positions: {} }));
  }, [commit]);

  const toggleExpanded = useCallback(
    (targetAgentId: string) => {
      commit((current) => {
        const isExpanded = current.expandedAgentIds.includes(targetAgentId);
        return {
          ...current,
          expandedAgentIds: isExpanded
            ? current.expandedAgentIds.filter((id) => id !== targetAgentId)
            : [...current.expandedAgentIds, targetAgentId],
        };
      });
    },
    [commit],
  );

  const expandedAgentIds = useMemo(() => new Set(view.expandedAgentIds), [view.expandedAgentIds]);

  /**
   * Layers manual agent positions over the computed layout, and shifts each
   * agent's attachment nodes by the same delta so skills and tools travel with
   * the agent they belong to. Attachments hold absolute coordinates rather than
   * being react-flow children, because parent-relative positions made `fitView`
   * compute the wrong bounds.
   */
  const applyPositions = useCallback(
    (nodes: CanvasNode[]) => {
      if (Object.keys(view.positions).length === 0) {
        return nodes;
      }

      const deltas = new Map<string, { x: number; y: number }>();
      for (const node of nodes) {
        const override = view.positions[node.id];
        if (node.type === 'agent' && override) {
          deltas.set(node.id, {
            x: override.x - node.position.x,
            y: override.y - node.position.y,
          });
        }
      }

      return nodes.map((node) => {
        if (node.type === 'agent') {
          const override = view.positions[node.id];
          return override ? ({ ...node, position: override } as CanvasNode) : node;
        }

        const ownerAgentId = (node.data as { ownerAgentId?: string } | undefined)?.ownerAgentId;
        const delta = ownerAgentId ? deltas.get(ownerAgentId) : undefined;

        return delta
          ? ({
              ...node,
              position: { x: node.position.x + delta.x, y: node.position.y + delta.y },
            } as CanvasNode)
          : node;
      });
    },
    [view.positions],
  );

  return {
    expandedAgentIds,
    toggleExpanded,
    onNodeDragStop,
    resetLayout,
    hasManualLayout: Object.keys(view.positions).length > 0,
    applyPositions,
  };
}

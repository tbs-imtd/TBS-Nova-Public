/**
 * Per-agent canvas view state (node positions, which children are expanded).
 *
 * Deliberately kept in `localStorage` rather than on the agent document: saving
 * an agent snapshots the whole document into `versions[]`
 * (packages/data-schemas/src/schema/agent.ts), so persisting layout server-side
 * would mint a new version every time someone nudged a node.
 */

const STORAGE_PREFIX = 'nova:agent-canvas-layout:';

export interface CanvasViewState {
  positions: Record<string, { x: number; y: number }>;
  expandedAgentIds: string[];
}

const EMPTY_STATE: CanvasViewState = { positions: {}, expandedAgentIds: [] };

function storageKey(agentId: string): string {
  return `${STORAGE_PREFIX}${agentId}`;
}

function isPosition(value: unknown): value is { x: number; y: number } {
  const candidate = value as { x?: unknown; y?: unknown } | null;
  return (
    candidate != null &&
    typeof candidate === 'object' &&
    Number.isFinite(candidate.x) &&
    Number.isFinite(candidate.y)
  );
}

export function readCanvasViewState(agentId: string): CanvasViewState {
  if (!agentId || typeof window === 'undefined') {
    return EMPTY_STATE;
  }

  try {
    const raw = window.localStorage.getItem(storageKey(agentId));

    if (!raw) {
      return EMPTY_STATE;
    }

    const parsed = JSON.parse(raw) as Partial<CanvasViewState>;
    const positions: CanvasViewState['positions'] = {};

    for (const [nodeId, position] of Object.entries(parsed.positions ?? {})) {
      if (isPosition(position)) {
        positions[nodeId] = { x: position.x, y: position.y };
      }
    }

    return {
      positions,
      expandedAgentIds: Array.isArray(parsed.expandedAgentIds)
        ? parsed.expandedAgentIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    /** Corrupt or unavailable storage should never break the canvas. */
    return EMPTY_STATE;
  }
}

export function writeCanvasViewState(agentId: string, state: CanvasViewState): void {
  if (!agentId || typeof window === 'undefined') {
    return;
  }

  try {
    const isEmpty =
      Object.keys(state.positions).length === 0 && state.expandedAgentIds.length === 0;

    if (isEmpty) {
      window.localStorage.removeItem(storageKey(agentId));
      return;
    }

    window.localStorage.setItem(storageKey(agentId), JSON.stringify(state));
  } catch {
    /** Quota or private-mode failures are not worth surfacing. */
  }
}
